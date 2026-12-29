import { afterAll, beforeAll, expect, it } from "vitest";
import request from "supertest";

import { HANDOVERS_SAMPLE } from "../client/src/sample/handovers";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";

/**
 * The console's server between the page "From Achilles" and Athena-Backend's handovers (server/handovers.ts): what goes
 * on, what comes of a step, and which one step an engaged kill switch lets through.
 */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const, saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const D = "00000000-0000-4000-8000-00000000d001", H = "00000000-0000-4000-8000-0000000a0003", HERE = `/api/assurance/deployments/${D}/handovers`, THERE = `/api/handovers/deployments/${D}/`;
const DIGEST = `sha256:${"ab".repeat(32)}`, THREAD = JSON.stringify(HANDOVERS_SAMPLE.threads[H]), JSON_TYPE = "application/json";
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>;
const step = (name: string, body: object) => admin.post(`${HERE}/${H}/${name}`).send(body);

beforeAll(async () => {
  backend = await economicsStandIn([
    { name: "list", method: "GET", path: THERE, status: 200, content_type: JSON_TYPE, body: JSON.stringify(HANDOVERS_SAMPLE.list) },
    { name: "words", method: "GET", path: `${THERE}${H}/words/?document=${encodeURIComponent(DIGEST)}`, status: 200, content_type: JSON_TYPE, body: "{}" },
  ] as never);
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

it("reads as served, and sends a yes with the number of its draft and with nothing else", async () => {
  expect((await admin.get(HERE)).text).toBe(JSON.stringify(HANDOVERS_SAMPLE.list));
  expect((await admin.get(`${HERE}/${H}/words`).query({ document: DIGEST })).status).toBe(200);
  backend.answer(`${THERE}${H}/hand-over/`, 201, JSON_TYPE, THREAD);
  const came = await step("hand-over", { draft: 31 });
  expect([came.status, came.body.done, came.body.answer.thread.handover]).toEqual([201, true, H]);
  expect(JSON.parse(String(backend.seen.at(-1)!.body))).toEqual({ draft: 31 });
  const sent = backend.seen.length;
  for (const body of [{}, { draft: "31" }, { draft: 31, sure: true }]) expect((await step("hand-over", body)).body.code).toBe("refused_here");
  expect((await step("close", {})).status).toBe(404);
  expect(backend.seen).toHaveLength(sent);
});

it("says done, not done and not known apart, and done where the weak spot could not be read back", async () => {
  const at = `${THERE}${H}/hand-over/`, say = async (status: number, type: string, body: string) => { backend.answer(at, status, type, body); const came = await step("hand-over", { draft: 31 }); return [came.status, came.body.done, came.body.said ?? null]; };
  expect(await say(201, JSON_TYPE, JSON.stringify({ thread: null, detail: "it was done, and the thread could not be read back" }))).toEqual([201, true, null]);
  expect(await say(409, JSON_TYPE, JSON.stringify({ detail: "a newer draft stands", stopped: null }))).toEqual([409, false, "a newer draft stands"]);
  expect(await say(503, JSON_TYPE, JSON.stringify({ detail: "2 others are reading handovers; nothing was done" }))).toEqual([503, false, "2 others are reading handovers; nothing was done"]);
  expect(await say(502, "text/html", "<p>a proxy</p>")).toEqual([503, null, null]);
});

it("SAFETY: an engaged kill switch refuses a yes, a taking on and a draft, and lets a yes be taken back", async () => {
  expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
  const sent = () => backend.seen.filter((one) => one.path.startsWith(THERE) && one.method === "POST").length, before = sent();
  for (const [name, body] of [["hand-over", { draft: 31 }], ["take-on", { document: DIGEST }], ["not-for-us", { document: DIGEST, why: "seen_already" }], ["answer", { way_in: "not_found" }]] as const) expect((await step(name, body)).status, name).toBe(503);
  expect((await admin.post(`${HERE}/drafts`).send({ pair: H, finding: H })).status).toBe(503);
  expect(sent()).toBe(before);
  backend.answer(`${THERE}${H}/take-back/`, 200, JSON_TYPE, THREAD);
  expect((await step("take-back", { document: DIGEST })).body.done).toBe(true);
  expect(sent()).toBe(before + 1);
}, 60_000);
