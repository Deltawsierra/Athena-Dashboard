import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { newServiceToken } from "./helpers/control-plane-stand-in";

/**
 * SAFETY: a scan adopted from Athena-Backend's record has two stops, the direct one and the
 * backend's own. Pressed, both leave in the same moment, whether or not this console could
 * read the run before; neither waits for the other; and one that did not arrive is owed and
 * sent again until it is answered.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

type Answer = { status: number; body: unknown } | "never";
/** A server that keeps the path of each stop it is sent, and answers it by `answer`: "never" holds it until letGo. */
async function peer() {
  const seen: string[] = [];
  const held: Array<() => void> = [];
  const state: { answer: Answer } = { answer: "never" };
  const server = http.createServer((req, res) => {
    req.resume().on("end", () => {
      const json = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      const path = req.url ?? "/";
      if (path.startsWith("/api/token/")) return json(200, { access: "access-1", refresh: "refresh-1" });
      if (!/\/(abort|stop\/)$/.test(path)) return json(200, path.includes("/active") ? { active: [] } : []);
      seen.push(path);
      const { answer } = state;
      if (answer !== "never") return json(answer.status, answer.body);
      held.push(() => { if (state.answer !== "never") json(state.answer.status, state.answer.body); });
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return Object.assign(state, {
    seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    letGo: (answer: Exclude<Answer, "never">) => { state.answer = answer; held.splice(0).forEach((one) => one()); },
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  });
}

const TAKEN = { status: 200, body: { state: "aborting" } };
const DELIVERED = { status: 200, body: { status: "pending", stop: { state: "delivered", detail: "the engine answered 200" } } };
const BROKEN = { status: 500, body: { detail: "broken" } };

let engine: Awaited<ReturnType<typeof peer>>;
let backend: Awaited<ReturnType<typeof peer>>;
let admin: Awaited<ReturnType<typeof signIn>>;
let storage: typeof import("../server/storage-unified").storage;
beforeAll(async () => {
  engine = await peer();
  backend = await peer();
  Object.assign(process.env, { ATHENA_ENGINE_URL: engine.url, ATHENA_ENGINE_KEY: "ce_op_test", ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_SERVICE_TOKEN: newServiceToken() });
  vi.resetModules();
  admin = await signIn(await makeApp());
  await signInToBackend(admin);
  ({ storage } = await import("../server/storage-unified"));
  const { productStopTiming } = await import("../server/product-stops");
  Object.assign(productStopTiming, { answerMs: 300, againMs: 100 });
});
afterAll(async () => {
  (await import("../server/product-stops"))._haltForTests();
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_SERVICE_TOKEN"]) delete process.env[name];
  await engine.close();
  await backend.close();
});
beforeEach(() => { engine.answer = TAKEN; backend.answer = DELIVERED; engine.seen.length = 0; backend.seen.length = 0; });
/** Nothing is left owed for the next test. */
afterEach(async () => {
  engine.letGo(TAKEN);
  backend.letGo(DELIVERED);
  await vi.waitFor(async () => expect((await runs()).filter((one) => one.last.state === "sending_again")).toEqual([]), { timeout: 10_000 });
});

interface Run { runId: string; atBackend?: boolean; last: { state: string } }
const runs = async (): Promise<Run[]> => (await admin.get("/api/stop-list")).body.products.scans.runs;
/** A scan adopted from the backend's record, whose run this console has read since: the row carries no `stop: "backend"`. */
async function adopted(runId: string | null = randomUUID()) {
  const backendScanId = randomUUID();
  const findings = { runId, target: "https://offline.invalid/", results: [], backendScanId, source: "backend", adoptedAt: new Date().toISOString() };
  const { id } = await storage.createTest({ clientId: null, testType: "penetration_test", status: "running", findings });
  return { id, runId, abort: `/api/scans/${runId}/abort`, stop: `/api/pentest/scans/${backendScanId}/stop/` };
}
const direct = (id: string) => admin.post(`/api/scans/${id}/abort`);
const onRow = async (id: string) => ((await storage.getTest(id))!.findings as { backendMirror?: Record<string, unknown> }).backendMirror;

describe("an adopted scan's two stops", () => {
  it("with a backend that never answers: the direct one is answered at once, and the backend's is sent again until it is answered", async () => {
    backend.answer = "never";
    const scan = await adopted();
    expect((await direct(scan.id)).body).toMatchObject({ stopped: true, runId: scan.runId });
    expect(engine.seen).toEqual([scan.abort]);
    await vi.waitFor(() => expect(backend.seen.length).toBeGreaterThan(1), { timeout: 10_000 });
    expect(new Set(backend.seen), "this scan's own, and no other").toEqual(new Set([scan.stop]));
    expect((await runs()).find((one) => one.runId === scan.runId && one.atBackend)).toMatchObject({ last: { state: "sending_again" } });
    backend.letGo(DELIVERED);
    await vi.waitFor(async () => expect(await onRow(scan.id)).toMatchObject({ mirrored: true, stop: { state: "delivered" } }));
    expect(engine.seen, "nothing more to an engine that took it").toEqual([scan.abort]);
  });

  it("with a backend that answers 500: its own Stop says so and that it is owed, and is sent again", async () => {
    backend.answer = BROKEN;
    const scan = await adopted();
    const said = await admin.post(`/api/scans/${scan.id}/backend-stop`);
    expect(said.status).toBe(502);
    expect(said.body).toMatchObject({ sentAgain: true, error: expect.stringMatching(/did not take the stop.*It is owed/) });
    await vi.waitFor(async () => expect(await onRow(scan.id)).toMatchObject({ mirrored: false, sentAgain: true }));
    backend.answer = DELIVERED;
    await vi.waitFor(async () => expect(await onRow(scan.id)).toMatchObject({ mirrored: true, stop: { state: "delivered" } }), { timeout: 10_000 });
    expect(engine.seen).toEqual([]);
  });

  it("with an engine that answers late: the backend is asked in the same moment, and the direct one is sent again meanwhile", async () => {
    engine.answer = "never";
    const scan = await adopted();
    let answered = false;
    const pressed = direct(scan.id).then((answer) => { answered = true; return answer; });
    await vi.waitFor(() => expect(backend.seen).toEqual([scan.stop]));
    await vi.waitFor(() => expect(engine.seen.length).toBeGreaterThan(1), { timeout: 10_000 });
    expect(answered, "the engine has said nothing, and so has this server").toBe(false);
    expect(new Set(engine.seen)).toEqual(new Set([scan.abort]));
    engine.letGo(TAKEN);
    expect((await pressed).body).toMatchObject({ stopped: true });
  });

  it("with an engine that is broken: said as not stopped and owed, and sent again until the engine takes it", async () => {
    engine.answer = BROKEN;
    const scan = await adopted();
    const said = await direct(scan.id);
    expect(said.status).toBe(502);
    expect(said.body).toMatchObject({ sentAgain: true });
    engine.answer = TAKEN;
    await vi.waitFor(async () => expect((await runs()).find((one) => one.runId === scan.runId && !one.atBackend)).toMatchObject({ last: { state: "taken" } }), { timeout: 10_000 });
  });

  it("with no run this console knows: said, and the backend is asked for its own", async () => {
    const scan = await adopted(null);
    const said = await direct(scan.id);
    expect(said.status).toBe(409);
    expect(said.body).toMatchObject({ stop: "failsafe", backendAsked: true, error: expect.stringMatching(/without a run id/) });
    await vi.waitFor(() => expect(backend.seen).toEqual([scan.stop]));
    expect(engine.seen).toEqual([]);
    expect((await admin.get("/api/stop-list")).body.scans).toContainEqual(expect.objectContaining({ testId: scan.id, runId: null, atBackend: true }));
  });
});
