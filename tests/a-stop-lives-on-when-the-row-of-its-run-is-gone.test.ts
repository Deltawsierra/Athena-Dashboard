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
import { saidOfRun, type RunStop } from "../shared/product-stops";
import type { RetestWatcher } from "../server/retests";
import { noteDatabase, releaseAndRemove } from "./helpers/databases-in-use";

/**
 * SAFETY: the stop sent because a test, a site or a client goes is owed as every other is: nobody answers it, and it is
 * sent again without the row, by the console that starts next as well, to the engine the run was at and to no other.
 * No delete waits for it and none says "stopped" for it.
 */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

type Answer = { status: number; body: unknown } | "hangs up" | null;
/** A server that keeps the path of each stop and answers it by its path; null is no answer, ever. */
async function peer(first: (path: string) => Answer) {
  const seen: string[] = [];
  const state = { answer: first };
  const server = http.createServer((req, res) => {
    req.resume().on("end", () => {
      const at = req.url ?? "/";
      const json = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      if (at.startsWith("/api/token/")) return json(200, { access: "a", refresh: "r" });
      if (!/\/(abort|stop\/|engagements\/\d+\/|recompute\/)$/.test(at)) return json(200, at.includes("/active") ? { active: [] } : {});
      seen.push(at);
      const answer = state.answer(at);
      if (answer === "hangs up") req.socket.destroy();
      else if (answer !== null) json(answer.status, answer.body);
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
const NOT_KNOWN = () => ({ status: 404, body: { detail: "No such scan run" } });
const DELIVERED = () => ({ status: 200, body: { stop: { state: "delivered", detail: "done" } } });

let engine: Awaited<ReturnType<typeof peer>>;
let backend: Awaited<ReturnType<typeof peer>>;
let another: Awaited<ReturnType<typeof peer>>;
let dir: string;
let now: Awaited<ReturnType<typeof start>>;
beforeAll(async () => {
  engine = await peer(TAKEN);
  backend = await peer(DELIVERED);
  another = await peer(NOT_KNOWN);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "athena-stops-with-no-row-"));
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
  await Promise.all([engine.close(), backend.close(), another.close()]);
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
  return { stops, agent, watcher: app.locals.retestWatcher as RetestWatcher, storage: (await import("../server/storage-unified")).storage };
}
const owed = async () => (await now.storage.getOwedPauses()).map((row) => row.deploymentUuid).sort();
interface Run { runId: string; because?: { why: string; gone: boolean }; atBackend?: boolean; last: { state: string; why: string | null; notes: string[]; held?: string } }
const runOf = async (runId: string, atBackend = false) =>
  ((await now.agent.get("/api/stop-list")).body.products.scans.runs as Run[]).find((one) => one.runId === runId && (one.atBackend ?? false) === atBackend);

async function aScan(over: Record<string, unknown> = {}) {
  const runId = randomUUID();
  const { id } = await now.storage.createTest({ clientId: null, testType: "vulnerability-scan", status: "running", findings: { runId, target: "https://offline.invalid/", results: [], ...over } });
  return { id, runId };
}
const said = (run: Run | undefined) => saidOfRun(run as unknown as RunStop, () => "then");
/** The console stops, and the next one starts on the same database, with this engine set. */
async function restart(engineUrl: string) {
  now.stops._haltForTests();
  await new Promise((over) => setTimeout(over, 400));
  process.env.ATHENA_ENGINE_URL = engineUrl;
  now = await start();
}
const until = (what: () => unknown) => vi.waitFor(what, { timeout: 10_000 });

describe("the stop of a run whose record goes", () => {
  it("SAFETY: a deleted test's lives on without the row, through a restart, at its own engine alone, and ends when that one answers", async () => {
    engine.answer = SILENT;
    const scan = await aScan();
    const gone = await now.agent.delete(`/api/tests/${scan.id}`);
    expect(gone.status).toBe(200);
    expect(gone.body.stops).toMatchObject([{ runId: scan.runId, stopped: false, sentAgain: true, detail: "no answer came within 0.2 s" }]);
    expect(gone.body.detail).toMatch(/was not confirmed stopped and may still be running.*is owed/);
    expect((await now.agent.get(`/api/tests/${scan.id}`)).status).toBe(404);
    expect(said(await runOf(scan.runId))).toMatch(/^The test was deleted; its scan was not confirmed stopped\. Sent, no answer/);

    // Another engine is set: it is sent nothing, and that it would not know the run ends nothing.
    await restart(another.url);
    await until(async () => expect((await runOf(scan.runId))?.last.held).toMatch(/address of the engine was changed/));
    expect(said(await runOf(scan.runId))).toMatch(/^The test was deleted; its scan was not confirmed stopped\..*It is owed and is not being sent now/);
    await new Promise((over) => setTimeout(over, 500));
    expect(another.seen).toEqual([]);
    expect(await owed()).toEqual([`stop:scan:${scan.runId}`]);

    // Its own again: sent on, and over once that one says that it does not know the run it had named itself.
    const before = engine.sentTo(scan.runId);
    await restart(engine.url);
    await until(() => expect(engine.sentTo(scan.runId)).toBeGreaterThan(before));
    engine.answer = NOT_KNOWN;
    await until(async () => expect(await owed()).toEqual([]));
    expect((await runOf(scan.runId))?.last.state).toBe("taken");
    expect(said(await runOf(scan.runId))).toBe("The test was deleted. The engine does not know this run: it has ended, or it never ran.");
  });

  it("SAFETY: a scan started at another engine than the one set now is not over because this one does not know it", async () => {
    engine.answer = NOT_KNOWN;
    const scan = await aScan({ engineMark: "0123456789ab" });
    expect((await now.agent.delete(`/api/tests/${scan.id}`)).body.stops).toMatchObject([{ stopped: false, sentAgain: true }]);
    await until(async () => expect((await runOf(scan.runId))?.last.held).toMatch(/address of the engine was changed/));
    expect(engine.sentTo(scan.runId)).toBe(1);
    await now.storage.endOwedPause(`stop:scan:${scan.runId}`, "refused", new Date());
  });

  it("one the engine refuses is not owed, so its test stays, with its Stop", async () => {
    engine.answer = () => ({ status: 403, body: {} });
    const scan = await aScan();
    expect((await now.agent.delete(`/api/tests/${scan.id}`)).status).toBe(409);
    expect((await now.agent.get(`/api/tests/${scan.id}`)).status).toBe(200);
    expect(await owed()).toEqual([]);
  });

  it("a site taken out waits for no silent engine; its client stays until the run's end is known, and then its engagement's withdrawal is owed", async () => {
    engine.answer = SILENT;
    const client = await now.storage.createClient({ name: "C", company: "C", email: "c@x.test" } as never);
    const site = await now.storage.createSite({ clientId: client.id, name: "S", url: "https://offline.invalid" } as never);
    const scan = await aScan();
    await now.storage.updateTest(scan.id, { clientId: client.id, siteId: site.id });
    const out = await now.agent.delete(`/api/sites/${site.id}`);
    expect(out.body).toMatchObject({ success: true, runs: [{ runId: scan.runId, state: "not_known" }] });
    expect(said(await runOf(scan.runId))).toMatch(/^Its stop was sent because its site was taken out .*was not confirmed stopped/);

    await now.storage.updateClient(client.id, { backendEngagementId: 41 } as never);
    backend.answer = () => ({ status: 500, body: {} });
    // No answer, or a 5xx: the end of the run is not known.
    for (const answer of [SILENT, () => ({ status: 500, body: {} })]) {
      engine.answer = answer;
      const held = await now.agent.delete(`/api/clients/${client.id}`);
      expect([held.status, held.body.message]).toEqual([409, expect.stringMatching(/^Nothing was deleted\..*The client stays until the end of its runs is known\. The stop is owed: this server sends it again/)]);
      expect(await now.storage.getClient(client.id)).toBeDefined();
      expect(await owed()).toEqual([`stop:scan:${scan.runId}`]);
    }
    engine.answer = () => ({ status: 200, body: { state: "aborted", detail: "not running" } });
    expect((await now.agent.delete(`/api/clients/${client.id}`)).status).toBe(200);
    await until(async () => expect(await owed()).toEqual(["stop:engagement:41"]));
    expect(said(await runOf("engagement 41"))).toMatch(/^The client was deleted; it is not confirmed/);
    backend.answer = () => ({ status: 200, body: { id: 41 } });
    await until(async () => expect(await owed()).toEqual([]));
  });

  it("SAFETY: a retest started at another engine is not over because the one set now does not know it, and its client stays", async () => {
    engine.answer = NOT_KNOWN;
    const client = await now.storage.createClient({ name: "R", company: "R", email: "r@x.test" } as never);
    const scan = await aScan();
    await now.storage.updateTest(scan.id, { clientId: client.id, status: "completed" });
    const run = randomUUID();
    process.env.ATHENA_ENGINE_URL = another.url;
    now.watcher.start({ engineRunId: run, testId: scan.id, clientId: client.id, twinId: 1, engagementRef: null, requestedBy: null, requestedFrom: null, engineState: "running" });
    process.env.ATHENA_ENGINE_URL = engine.url;
    const held = await now.agent.delete(`/api/clients/${client.id}`);
    expect([held.status, held.body.message]).toEqual([409, expect.stringContaining("was at another address, so that is no end")]);
    await until(async () => expect((await runOf(run))?.last.held).toMatch(/address of the engine was changed/));
    expect(engine.sentTo(run)).toBe(1);
    await now.storage.endOwedPause(`stop:scan:${run}`, "refused", new Date());
  });

  it("many at once hold up no new stop, and each is owed once", async () => {
    engine.answer = SILENT;
    const scans = await Promise.all(Array.from({ length: 60 }, () => aScan()));
    expect((await Promise.all(scans.map((one) => now.agent.delete(`/api/tests/${one.id}`)))).map((one) => one.status)).toEqual(scans.map(() => 200));
    await until(async () => expect(await owed()).toHaveLength(60));
    engine.answer = (at) => (scans.some((one) => at.includes(one.runId)) ? null : TAKEN());
    const fresh = await aScan();
    const pressed = await now.agent.post(`/api/scans/${fresh.id}/abort`);
    expect(pressed.body).toMatchObject({ stopped: true });
    expect(engine.sentTo(fresh.runId)).toBe(1);
  });
});

describe("a deployment's pause nobody answered", () => {
  it("is owed too, is never said as paused, and ends with the answer that it is in force", async () => {
    backend.answer = () => "hangs up";
    const pause = await now.agent.post(`/api/assurance/deployments/${randomUUID()}/recompute`).send({ paused: true });
    expect([pause.status, pause.body.reason, pause.body.paused]).toEqual([503, "pause_owed", false]);
    backend.answer = () => ({ status: 200, body: { decision: "paused", decision_label: "Paused" } });
    await until(async () => expect(await owed()).toEqual([]));
  });
});
