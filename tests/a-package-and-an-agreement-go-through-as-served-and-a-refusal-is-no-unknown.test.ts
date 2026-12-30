import { afterAll, beforeAll, expect, it } from "vitest";
import request from "supertest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";

/** The console's server for packages on one workflow and the agreement a test runs under (server/workflow-packages.ts). */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const D = "00000000-0000-4000-8000-00000000d001", P = "00000000-0000-4000-8000-00000000f001", DIGEST = `sha256:${"0a".repeat(32)}`;
const AT = `/api/assurance/deployments/${D}`;
const AGREEMENT = {
  contract: "A", from: "2026-12-01T00:00:00.000000Z", until: null, agreed: { name: "Somebody made up", role: "Head of support" },
  measured: ["Whether ordinary refunds still finish"], text_digest: DIGEST,
};
const PACKAGE = { key: "refunds", title: "Refunds", from: "2026-10-01T00:00:00+00:00", workflows: ["refund"] };
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>, member: ReturnType<typeof request.agent>;

beforeAll(async () => {
  backend = await economicsStandIn([]);
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc", ATHENA_FAILSAFE_PASSWORD: "made-up-for-a-test" }); // pragma: allowlist secret
  const app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
  await admin.post("/api/users").send({ username: "member.one", password: "a-Long-made-up-1", role: "user" }); // pragma: allowlist secret
  member = request.agent(app);
  await member.post("/api/auth/login").send({ username: "member.one", password: "a-Long-made-up-1" }); // pragma: allowlist secret
}, 60_000);
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("sends an administrator's agreement and package once and as they are, and nobody else's at all", async () => {
  const sent = () => backend.seen.filter((one) => one.path.startsWith(AT) || one.path.startsWith("/api/assurance/agreements"));
  expect((await member.post(`${AT}/agreement`).send(AGREEMENT)).status).toBe(403);
  expect((await member.post(`${AT}/workflow-packages`).send(PACKAGE)).status).toBe(403);
  expect((await member.get("/api/assurance/agreements")).status).toBe(403);
  expect((await admin.post(`${AT}/agreement`).send({ ...AGREEMENT, contract: "C" })).status).toBe(400);
  expect(sent()).toEqual([]);
  backend.answer(`${AT}/agreement/`, 201, "application/json", JSON.stringify({ recorded: true, version: 1 }));
  expect((await admin.post(`${AT}/agreement`).send(AGREEMENT)).status).toBe(201);
  backend.answer(`${AT}/workflow-packages/`, 201, "application/json", JSON.stringify({ recorded: true, package: { uuid: P } }));
  expect((await admin.post(`${AT}/workflow-packages`).send(PACKAGE)).body).toEqual({ recorded: true, number: P });
  expect(sent().map((one) => JSON.parse(String(one.body)))).toEqual([AGREEMENT, PACKAGE]);
});

it("says that nothing was made where the backend says so, and not that it is not known", async () => {
  for (const [status, code] of [[429, "too_many_packages"], [503, "took_too_long"]] as const) {
    backend.answer(`${AT}/workflow-packages/`, status, "application/json", JSON.stringify({ code, detail: `${code}: nothing was kept`, recorded: false }));
    const got = await admin.post(`${AT}/workflow-packages`).send(PACKAGE);
    expect([got.status, got.body.code, got.body.said]).toEqual([status, code, "nothing was kept"]);
  }
});

it("passes the file on byte for byte, and the page as one in which nothing can run", async () => {
  const file = `{"package": {"b": 1, "a": 2},\n "digest": "${DIGEST}"}`, page = "<!doctype html><title>Refunds</title><script>1</script>";
  backend.answer(`${AT}/workflow-packages/${P}/file/`, 200, "application/json", file);
  backend.answer(`${AT}/workflow-packages/${P}/page/`, 200, "text/html; charset=utf-8", page);
  expect((await admin.get(`${AT}/workflow-packages/${P}/file`)).text).toBe(file);
  const got = await admin.get(`${AT}/workflow-packages/${P}/page`);
  expect([got.text, got.headers["content-disposition"]]).toEqual([page, `attachment; filename="package-${P}.html"`]);
  expect(got.headers["content-security-policy"]).toMatch(/default-src 'none'.*sandbox/);
  expect((await admin.get(`${AT}/workflow-packages/not-one/page`)).status).toBe(400);
});

it("hands the agreement on beside the release decision, and calls lines it cannot read not known", async () => {
  const ask = async (tested_under?: unknown) => {
    backend.answer(`${AT}/decision-support/`, 200, "application/json", JSON.stringify({ decision: "ready", claims: {}, ...(tested_under === undefined ? {} : { tested_under }) }));
    return (await admin.get(`${AT}/decision-support`)).body.testedUnder;
  };
  expect(await ask({ known: true, lines: ["One.", "Two."], warning: "One." })).toEqual({ known: true, lines: ["One.", "Two."], warning: "One." });
  expect((await ask({ known: true, lines: ["One.", 2] })).known).toBe(false);
  expect(await ask()).toBeUndefined();
});
