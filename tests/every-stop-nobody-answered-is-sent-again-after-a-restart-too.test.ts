import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";
import { signIn, signInToBackend } from "./helpers";
import { newServiceToken } from "./helpers/control-plane-stand-in";
import { noteDatabase, releaseAndRemove } from "./helpers/databases-in-use";

/**
 * SAFETY: the stop of a scan, of a retest, and the kill switch's of either, that nobody answered is
 * owed: sent again until it is answered, by the console that starts next as well, and by its own run
 * id alone. A refusal is said and not repeated. The first send waits for none of it, and a store that
 * stands still or throws costs the sending again and never the stop.
 */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

type Answer = { status: number; body: unknown } | null;
/** A server that keeps the path of each stop and answers it by its path; null is no answer, ever. */
async function peer(first: (path: string) => Answer) {
  const seen: string[] = [];
  const state = { answer: first };
  const server = http.createServer((req, res) => {
    req.resume().on("end", () => {
      const at = req.url ?? "/";
      const json = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      if (at.startsWith("/api/token/")) return json(200, { access: "a", refresh: "r" });
      if (!/\/(abort|stop\/)$/.test(at)) return json(at.includes("/active") ? 200 : 503, at.includes("/active") ? { active: [] } : {});
      seen.push(at);
      const answer = state.answer(at);
      if (answer !== null) json(answer.status, answer.body);
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return Object.assign(state, {
    seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, sentTo: (run: string) => seen.filter((one) => one.includes(run)).length,
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  });
}
const SILENT = () => null;
const TAKEN = () => ({ status: 200, body: { state: "aborting" } });
const DELIVERED = () => ({ status: 200, body: { stop: { state: "delivered", detail: "done" } } });

let engine: Awaited<ReturnType<typeof peer>>;
let backend: Awaited<ReturnType<typeof peer>>;
let dir: string;
let now: Awaited<ReturnType<typeof start>>;
beforeAll(async () => {
  engine = await peer(TAKEN);
  backend = await peer(DELIVERED);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "athena-owed-stops-"));
  Object.assign(process.env, {
    ATHENA_STORAGE: "sqlite", ATHENA_DB_PATH: path.join(dir, "athena.db"), SESSION_SECRET: "test-secret-that-is-at-least-32-characters", // pragma: allowlist secret
    ATHENA_ENGINE_URL: engine.url, ATHENA_ENGINE_KEY: "ce_op_test", ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_SERVICE_TOKEN: newServiceToken(),
  });
  now = await start();
});
afterAll(async () => {
  now.stops._haltForTests();
  for (const name of ["ATHENA_DB_PATH", "ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_SERVICE_TOKEN"]) delete process.env[name];
  process.env.ATHENA_STORAGE = "memory";
  await Promise.all([engine.close(), backend.close()]);
  await releaseAndRemove([dir]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  engine.answer = TAKEN;
  backend.answer = DELIVERED;
  await vi.waitFor(async () => expect(await owed()).toEqual([]), { timeout: 15_000 });
});

/** A console, its modules loaded anew as in a process of its own, on the one database file. */
async function start() {
  vi.resetModules();
  await noteDatabase();
  const { createApp } = await import("../server/app");
  const stops = await import("../server/product-stops");
  Object.assign(stops.productStopTiming, { answerMs: 200, againMs: 100 });
  Object.assign((await import("../server/owed-pauses")).owedPauseTiming, { answerMs: 200, storeRetryMs: 100 });
  const app = createApp();
  await (await import("../server/init-data")).initializeDefaultData();
  await adminHasSetPassword();
  const agent = await signIn(app, "admin", TEST_ADMIN_PASSWORD);
  await signInToBackend(agent);
  return { stops, agent, storage: (await import("../server/storage-unified")).storage };
}
const owed = async () => (await now.storage.getOwedPauses()).map((row) => row.deploymentUuid).sort();
interface Run { runId: string; atBackend?: boolean; last: { state: string; why: string | null; notes: string[] } }
const runOf = async (runId: string, atBackend = false) =>
  ((await now.agent.get("/api/stop-list")).body.products.scans.runs as Run[]).find((one) => one.runId === runId && (one.atBackend ?? false) === atBackend);

async function aScan(over: Record<string, unknown> = {}) {
  const runId = randomUUID();
  const { id } = await now.storage.createTest({ clientId: null, testType: "vulnerability-scan", status: "running", findings: { runId, target: "https://offline.invalid/", results: [], ...over } });
  return { id, runId };
}
const pressScan = (id: string) => now.agent.post(`/api/scans/${id}/abort`);
const pressRetest = (runId: string) => now.agent.post(`/api/retests/${runId}/abort`);
/** Pressed, and not waited for: the engine is silent. */
const pressing = (request: { then: (ok: () => void, no: () => void) => unknown }) => void request.then(() => undefined, () => undefined);

describe("a stop nobody answered", () => {
  it("of a scan, of a retest and of both ways to stop an adopted scan, is sent on by the console that starts next, and ends with its answer", async () => {
    engine.answer = SILENT;
    backend.answer = SILENT;
    const [plain, backendScanId, retest] = [await aScan(), randomUUID(), randomUUID()];
    const adopted = await aScan({ backendScanId, source: "backend" });
    pressing(pressScan(plain.id));
    pressing(pressScan(adopted.id));
    pressing(pressRetest(retest));
    const rows = [`stop:backend-scan:${backendScanId}`, `stop:scan:${plain.runId}`, `stop:scan:${adopted.runId}`, `stop:scan:${retest}`].sort();
    await vi.waitFor(async () => expect(await owed()).toEqual(rows), { timeout: 10_000 });
    now.stops._haltForTests();
    await new Promise((over) => setTimeout(over, 400));

    const before = [plain.runId, adopted.runId, retest].map(engine.sentTo);
    const beforeAtBackend = backend.sentTo(backendScanId);
    now = await start();
    await vi.waitFor(() => {
      [plain.runId, adopted.runId, retest].forEach((run, at) => expect(engine.sentTo(run)).toBeGreaterThan(before[at]));
      expect(backend.sentTo(backendScanId)).toBeGreaterThan(beforeAtBackend);
    }, { timeout: 10_000 });
    // The next console says of which scan it is, to a session it never saw press: the page of that scan says it is owed.
    await vi.waitFor(async () => expect(await runOf(plain.runId)).toMatchObject({ testId: plain.id, last: { state: "sending_again" } }), { timeout: 10_000 });
    await vi.waitFor(async () => expect(await runOf(adopted.runId, true) ?? await runOf(backendScanId, true)).toMatchObject({ testId: adopted.id, last: { state: "sending_again" } }), { timeout: 10_000 });
    engine.answer = TAKEN;
    backend.answer = DELIVERED;
    await vi.waitFor(async () => expect(await owed()).toEqual([]), { timeout: 10_000 });
    expect((await runOf(plain.runId))?.last.state).toBe("taken");
    expect((await runOf(adopted.runId, true))?.last.state).toBe("taken");
    // What came of it is on the scan's own record, by the console that was not there when it was pressed.
    await vi.waitFor(async () => expect((await now.storage.getActivityLogsByEntity("test", plain.id)).map((one) => one.action)).toContain("aborted"));
    await vi.waitFor(async () => expect((await now.storage.getTest(adopted.id))!.findings).toMatchObject({ backendMirror: { mirrored: true, stop: { state: "delivered" } } }));
    const sent = engine.seen.length;
    await new Promise((over) => setTimeout(over, 500));
    expect(engine.seen.length, "sent again after it was taken").toBe(sent);
  });

  it("that the kill switch sent, to a scan or to a run only the engine lists, is owed too", async () => {
    engine.answer = () => ({ status: 500, body: {} });
    const scan = await aScan();
    try {
      const pressed = await now.agent.patch("/api/ai-control").send({ killSwitchEnabled: true });
      expect(pressed.body.stops.scans).toContainEqual(expect.objectContaining({ runId: scan.runId, stopped: false, sentAgain: true }));
      await vi.waitFor(async () => expect(await owed()).toContain(`stop:scan:${scan.runId}`), { timeout: 10_000 });
      engine.answer = TAKEN;
      await vi.waitFor(async () => expect((await runOf(scan.runId))?.last.state).toBe("taken"), { timeout: 10_000 });
    } finally {
      await now.agent.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
    }
  });

  it("goes by its own run id alone: it ends once that run's record has an end, and never reaches the run started after it", async () => {
    engine.answer = () => ({ status: 500, body: {} });
    const [old, other] = [await aScan(), await aScan()];
    expect((await pressScan(old.id)).body).toMatchObject({ sentAgain: true });
    expect((await pressScan(other.id)).body).toMatchObject({ sentAgain: true });
    // The first is started anew: its row has another run by now, which says nothing of the old one.
    const anew = randomUUID();
    await now.storage.updateTest(old.id, { status: "completed", findings: { runId: anew, target: "https://offline.invalid/", results: [] } });
    // The second has ended by itself.
    await now.storage.updateTest(other.id, { status: "completed" });
    await vi.waitFor(async () => expect((await runOf(other.runId))?.last).toMatchObject({ state: "taken", notes: [expect.stringMatching(/its record says that it has ended/i)] }), { timeout: 10_000 });
    const before = engine.sentTo(old.runId);
    await vi.waitFor(() => expect(engine.sentTo(old.runId)).toBeGreaterThan(before), { timeout: 10_000 });
    expect(engine.sentTo(anew), "the new run is not the one that was stopped").toBe(0);
  });
});

describe("a stop that is not sent again", () => {
  it.each([["a scan's", async () => { const one = await aScan(); return { runId: one.runId, press: () => pressScan(one.id) }; }],
    ["a retest's", async () => { const runId = randomUUID(); return { runId, press: () => pressRetest(runId) }; }]] as const)("%s, refused by the engine, says so", async (_whose, make) => {
    engine.answer = () => ({ status: 403, body: {} });
    const { runId, press } = await make();
    const said = await press();
    expect(said.status).toBe(502);
    expect(said.body.error).toMatch(/It is not sent again: the engine refused it \(403\)/);
    expect(said.body).not.toHaveProperty("sentAgain");
    await new Promise((over) => setTimeout(over, 500));
    expect(engine.sentTo(runId)).toBe(1);
  });

  it("nor is one with no engine to send it to", async () => {
    const scan = await aScan();
    const { ATHENA_ENGINE_URL: url } = process.env;
    delete process.env.ATHENA_ENGINE_URL;
    try {
      const said = await pressScan(scan.id);
      expect(said.status).toBe(503);
      expect(said.body).not.toHaveProperty("sentAgain");
      await new Promise((over) => setTimeout(over, 500));
      expect(await owed()).toEqual([]);
    } finally {
      process.env.ATHENA_ENGINE_URL = url;
    }
  });
});

describe("the first send, with a store that does not keep what is owed", () => {
  it.each([["stands still", () => new Promise<never>(() => undefined)], ["throws", () => { throw new Error("disk full"); }]])("one that %s: the stop leaves, is answered and is sent again all the same", async (_how, broken) => {
    const names = ["saveOwedPause", "noteOwedPause", "endOwedPause", "createActivityLog"] as const;
    for (const name of names) vi.spyOn(now.storage, name).mockImplementation(broken as never);
    engine.answer = () => ({ status: 500, body: {} });
    const [scan, retest] = [await aScan(), randomUUID()];
    // The store answers nothing here, so a stop that waited for it would have no answer.
    const [one, two] = await Promise.all([pressScan(scan.id), pressRetest(retest)]);
    expect([one.status, two.status]).toEqual([502, 502]);
    await vi.waitFor(() => expect(Math.min(engine.sentTo(scan.runId), engine.sentTo(retest))).toBeGreaterThan(2), { timeout: 10_000 });
    engine.answer = TAKEN;
    await vi.waitFor(async () => expect((await runOf(scan.runId))?.last.state).toBe("taken"), { timeout: 10_000 });
  });

  it("nor does a keeper that fails cost the stop its answer", async () => {
    const { OwedPauses } = await import("../server/owed-pauses");
    vi.spyOn(OwedPauses.prototype, "owe").mockImplementation(() => { throw new Error("the keeper broke"); });
    vi.spyOn(OwedPauses.prototype, "answered").mockImplementation(() => { throw new Error("the keeper broke"); });
    const [taken, refused] = [await aScan(), await aScan()];
    expect((await pressScan(taken.id)).body).toMatchObject({ stopped: true });
    engine.answer = () => ({ status: 500, body: {} });
    expect((await pressScan(refused.id)).status).toBe(502);
    expect(engine.sentTo(refused.runId)).toBe(1);
  });
});
