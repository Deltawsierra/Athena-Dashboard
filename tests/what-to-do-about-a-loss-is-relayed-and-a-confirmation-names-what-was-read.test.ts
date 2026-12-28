import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { makeApp, signIn, signInToBackend, TEST_ADMIN_PASSWORD } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import { AT } from "./helpers/economics-exposure";

/**
 * The console's routes over what to do about a loss, against a stand-in for Athena-Backend with
 * answers in the real shapes: each read and the question about repairs come back byte for byte; a
 * confirmation carries the digest of what was read, and the refusal of one that changed comes back.
 */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const held = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "economics-what-to-do.json"), "utf8"));
const OTHERS = "/api/assurance/economics/incidents", id = "6305c338-93ae-4c8e-8d25-151d887a1629", digest = `sha256:${"a".repeat(64)}`;
const READS: Array<[asked: string, answer: unknown]> = [
  ...["repairs", "insurance-check", "insurance-watch", "duties", "dates-ahead"].map((one): [string, unknown] => [`${AT}/${one}`, held[`${AT}/${one}`]]),
  [`${AT}/provider-concentration?hours=24&source=a+day`, held[`${AT}/provider-concentration?hours=24`]],
  [`${OTHERS}?state=draft`, held[`${OTHERS}?state=draft`]], [`${OTHERS}/use`, held[`${OTHERS}/use`]], ["/api/assurance/economics/watches", held["/api/assurance/economics/watches"]],
];
const there = (asked: string) => { const [at, query] = asked.split("?"); return `${at}/${query === undefined ? "" : `?${query}`}`; };
let backend: EconomicsStandIn, app: Awaited<ReturnType<typeof makeApp>>, admin: ReturnType<typeof request.agent>;
const seen = () => backend.seen.filter((one) => one.path.includes("/economics/"));

beforeAll(async () => {
  backend = await economicsStandIn(READS.map(([asked, body]) => ({ name: asked, method: "GET", path: `${asked.split("?")[0]}/`, status: 200, content_type: "application/json", body: JSON.stringify(body) }) as never));
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
}, 60_000);
beforeEach(() => { backend.seen.length = 0; });
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("each part and the question about repairs are asked as the person and passed on as they came", async () => {
  for (const [asked, body] of READS) {
    const res = await admin.get(`${asked}${asked.includes("?") ? "&" : "?"}tenant=all`);
    expect([res.status, res.text], asked).toEqual([200, JSON.stringify(body)]);
  }
  expect(seen().map((one) => `${one.path}${one.query}`)).toEqual(READS.map(([asked]) => there(asked)));
  const question = { budget: { amount: "150000", currency: "USD" }, years: 3, seed: 7 }, best = `${AT}/repairs/${id}/best`;
  backend.answer(`${best}/`, 200, "application/json", JSON.stringify(held.best));
  const answer = await admin.post(best).send(question);
  expect([answer.status, answer.text]).toEqual([200, JSON.stringify(held.best)]);
  expect(JSON.parse(seen().at(-1)!.body)).toEqual(question);
  for (const one of seen()) expect(one.bearer).toMatch(/^access-/);
  backend.answer(`${best}/`, 503, "application/json", JSON.stringify({ code: "economics_capacity", detail: "full" }));
  expect((await admin.post(best).send(question)).body).toMatchObject({ code: "economics_capacity" });
  const before = seen().length;
  for (const wrong of [{ ...question, budget: { amount: 150000, currency: "USD" } }, { ...question, years: 6 }]) expect((await admin.post(best).send(wrong)).status).toBe(400);
  expect((await admin.get(`${AT}/provider-concentration?hours=x`)).status).toBe(400);
  expect(seen().length).toBe(before);
});

it("a confirmation goes with the digest of what was read; what changed is refused; and only an administrator accepts a draft", async () => {
  for (const path_ of [`${AT}/tolerance/${id}/confirm`, `${AT}/losses/${id}/confirm`, `${AT}/forecasts/complete/${id}/confirm`]) {
    backend.answer(`${path_}/`, 409, "application/json", JSON.stringify(held.differs));
    const res = await admin.post(path_).send({ digest });
    expect([res.status, res.body.code], path_).toEqual([409, "stated_read_differs"]);
    expect(JSON.parse(seen().at(-1)!.body)).toEqual({ digest });
    expect((await admin.post(path_).send({ digest: "sha256:other" })).status).toBe(400);
  }
  const accept = `${OTHERS}/reports/${id}/accept`, who = { username: "finance", password: `${TEST_ADMIN_PASSWORD}-finance` };
  backend.answer(`${accept}/`, 201, "application/json", JSON.stringify({ uuid: id }));
  expect((await admin.post(accept).send({ why: "read the order" })).status).toBe(201);
  await admin.post("/api/users").send({ ...who, role: "user" }).expect(201);
  const finance = request.agent(app);
  await finance.post("/api/auth/login").send(who).expect(200);
  const before = seen().length;
  expect((await finance.post(accept).send({ why: "x" })).status).toBe(403);
  expect(seen().length).toBe(before);
});
