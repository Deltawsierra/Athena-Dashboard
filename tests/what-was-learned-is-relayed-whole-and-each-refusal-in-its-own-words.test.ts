import { afterAll, beforeAll, expect, it } from "vitest";
import request from "supertest";

import { LEARNED_SAMPLE as S } from "../client/src/sample/learned";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";

/** The console's server between the page "What we learned" and Athena-Backend (server/learned.ts). */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const, saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const D = "00000000-0000-4000-8000-00000000d001", LESSONS = "/api/assurance/learned", HERE = `/api/assurance/deployments/${D}/handovers`, ALL = "/api/handovers/learned/", THERE = `/api/handovers/deployments/${D}/`, JSON_TYPE = "application/json";
const ONE = { kind: "permission_not_checked", place: "tool_call", name: "permission" }, ORDER = `${THERE}proposed/?kind=${ONE.kind}&place=${ONE.place}`;
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>;

beforeAll(async () => {
  const read = (name: string, path: string, body: unknown) => ({ name, method: "GET", path, status: 200, content_type: JSON_TYPE, body: JSON.stringify(body) });
  backend = await economicsStandIn([read("lessons", ALL, S.lessons), read("own", `${THERE}learned/`, S.system), read("order", ORDER, S.proposed)] as never);
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in" }); // pragma: allowlist secret
  const app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
}, 60_000);
afterAll(async () => {
  (await import("../server/product-stops"))._haltForTests();
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("hands the three answers on as they came, and sends a step with its own words and nothing else", async () => {
  expect((await admin.get(LESSONS)).text).toBe(JSON.stringify(S.lessons));
  expect((await admin.get(`${HERE}/learned`)).text).toBe(JSON.stringify(S.system));
  expect((await admin.get(`${HERE}/proposed`).query({ kind: ONE.kind, place: ONE.place })).text).toBe(JSON.stringify(S.proposed));
  backend.answer(`${ALL}hold/`, 201, JSON_TYPE, JSON.stringify(S.lessons));
  const came = await admin.post(`${LESSONS}/set-aside`).send({ reason: "one product twice", ...ONE });
  expect([came.status, came.body.done, came.body.answer.lessons.length]).toEqual([201, true, S.lessons.lessons instanceof Array ? S.lessons.lessons.length : -1]);
  expect(JSON.parse(String(backend.seen.at(-1)!.body))).toEqual({ reason: "one product twice", ...ONE });
  const sent = backend.seen.length;
  for (const body of [{}, { reason: "x", kind: ONE.kind }, { reason: "x", everything: true }]) expect((await admin.post(`${LESSONS}/set-aside`).send(body)).body.code).toBe("refused_here");
  expect((await admin.get(`${HERE}/proposed`).query({ kind: "../x", place: ONE.place })).status).toBe(400);
  expect(backend.seen).toHaveLength(sent);
});

it("says each refusal in the backend's own words, of a read and of a step, and a missing route apart", async () => {
  for (const [status, words] of [[403, "This is for an administrator or an analyst."], [503, "2 others are reading handovers; nothing was done"]] as const) {
    backend.answer(ALL, status, JSON_TYPE, JSON.stringify({ detail: words }));
    const came = await admin.get(LESSONS);
    expect([came.status, came.body.error]).toEqual([status, expect.stringContaining(words)]);
  }
  backend.answer(ALL, 404, "text/html", "<h1>Not Found</h1>");
  expect((await admin.get(LESSONS)).body).toMatchObject({ code: "not_served", error: expect.stringContaining("no such route at this backend version") });
  const allow = async (status: number, words: string) => { backend.answer(`${THERE}learned/allow/`, status, JSON_TYPE, JSON.stringify({ detail: words })); const came = await admin.post(`${HERE}/learned/allow`).send({ contract: "MSA 1" }); return [came.status, came.body.done, came.body.said]; };
  for (const [status, words] of [[403, "This is an administrator's to do."], [409, "the file of pairs does not say which customer this system is of"], [422, "a contract is named by its number"], [503, "nothing was done"]] as const) expect(await allow(status, words)).toEqual([status, false, words]);
});

it("SAFETY: an engaged kill switch refuses a yes and a lesson that is to count again, and lets a customer's yes be taken back", async () => {
  expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
  const sent = () => backend.seen.filter((one) => one.method === "POST" && one.path.startsWith("/api/handovers/")).length, before = sent();
  expect((await admin.post(`${HERE}/learned/allow`).send({ contract: "MSA-1" })).status).toBe(503);
  expect((await admin.post(`${LESSONS}/count-again`).send({ reason: "x" })).status).toBe(503);
  expect(sent()).toBe(before);
  backend.answer(`${THERE}learned/take-back/`, 201, JSON_TYPE, JSON.stringify({ ...S.system, allowed: null }));
  expect((await admin.post(`${HERE}/learned/take-back`).send({})).body).toMatchObject({ done: true, answer: { allowed: null } });
  expect(sent()).toBe(before + 1);
}, 60_000);
