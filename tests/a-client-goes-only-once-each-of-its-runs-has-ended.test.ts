import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";

import { makeApp, signIn, TEST_ADMIN_PASSWORD } from "./helpers";
import type { IStorage } from "../server/storage";
import type { RetestWatcher } from "../server/retests";

/**
 * SAFETY: a client's delete sends every running scan and retest of it a stop, and takes the
 * client only once the engine has said that each run has ended. A stop that was accepted is
 * not an end: deleted then, the run went on with no row to stop it by, and what it found was
 * filed for a client that was gone. This engine's runs take their time: a stop is accepted,
 * and the run ends when the test says so.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const runs = new Map<string, "running" | "aborting" | "ended">();
const refusing = new Set<string>();
let aborts: string[] = [];
const engine = http.createServer((req, res) => {
  const json = (code: number, body: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
  const [, id, abort] = /^\/api\/scans\/([^/]+)(\/abort)?$/.exec(req.url ?? "") ?? [];
  if (id === "active") return json(200, { active: Array.from(runs).filter(([, state]) => state !== "ended").map(([run_id, state]) => ({ run_id, target: null, kind: "scan", state })) });
  const state = id === undefined ? undefined : runs.get(id);
  if (abort !== undefined) aborts.push(id);
  if (state === undefined) return json(404, { detail: "No such scan run" });
  if (abort === undefined) return json(200, { run_id: id, state: state === "ended" ? "aborted" : state, result: null });
  if (refusing.has(id)) return json(500, { detail: "no" });
  if (state === "ended") return json(200, { state: "aborted", detail: "not running" });
  runs.set(id, "aborting");
  json(200, { run_id: id, state: "aborting" });
});

let app: Express;
let storage: IStorage;
let watcher: RetestWatcher;
let admin: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, { ATHENA_ENGINE_URL: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "ce_op_test" }); // pragma: allowlist secret
  vi.resetModules();
  app = await makeApp();
  watcher = app.locals.retestWatcher;
  // The watch reads nothing by itself here: what ends a client's retest for its delete is the engine's answer to the stop.
  (await import("../server/retests")).retestWatch.intervalMs = 60_000;
  ({ storage } = await import("../server/storage-unified"));
  admin = await signIn(app);
});
afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  engine.closeAllConnections();
  await new Promise<void>((done) => engine.close(() => done()));
});
beforeEach(() => { aborts = []; });
afterEach(() => {
  vi.restoreAllMocks();
  runs.clear();
  refusing.clear();
  watcher.reset();
  app.locals.unreadRunHandles.clear();
  app.locals.retestsHeld.clear();
});

let made = 0;
/** A client with a finding, a scan and a retest of it, each running unless said. */
async function aClient({ scan = "running", retest = "running" }: { scan?: "running" | "completed"; retest?: "running" | null } = {}) {
  made += 1;
  const id = (await admin.post("/api/clients").send({ name: `C${made}`, company: "C", email: `c${made}@c.test` })).body.id as string;
  const [scanRun, retestRun] = [`scan-${made}`, `retest-${made}`];
  const test = await storage.createTest({ clientId: id, testType: "vulnerability-scan", status: scan, findings: { runId: scanRun, target: `https://c${made}.example/`, results: [] } });
  const finding = await storage.createFinding({ fingerprint: `f${made}`, clientId: id, engagementRef: id, type: "xss", status: "open" } as never);
  await storage.recordSighting(finding.id, scanRun, test.id, true);
  if (scan === "running") runs.set(scanRun, "running");
  if (retest !== null) {
    runs.set(retestRun, "running");
    watcher.start({ engineRunId: retestRun, testId: test.id, clientId: id, twinId: 1, engagementRef: null, requestedBy: null, requestedFrom: null, engineState: "running" });
    await vi.waitFor(async () => expect(await storage.getRetestWatch(retestRun)).toBeDefined());
  }
  return { id, test, finding, scanRun, retestRun };
}
const remove = (id: string, query = "") => admin.delete(`/api/clients/${id}${query}`);
const whole = async ({ id, test, finding }: Awaited<ReturnType<typeof aClient>>) =>
  [await storage.getClient(id), await storage.getTest(test.id), await storage.getFinding(finding.id)].every((one) => one !== undefined);

describe("deleting a client whose scan and retest are running", () => {
  it("SAFETY: sends both their stops and deletes nothing yet; each keeps its own Stop; once both have ended, the client goes with its findings", async () => {
    const one = await aClient();
    const first = await remove(one.id);
    expect(aborts.sort()).toEqual([one.retestRun, one.scanRun].sort());
    expect([first.status, first.body.reason]).toEqual([409, "still_ending"]);
    expect(first.body.message).toBe(`Nothing is deleted yet. 2 runs of this client were sent a stop and have not been seen to end: scan run ${one.scanRun} ` +
      `(https://c${made}.example/), retest run ${one.retestRun}. Until a run has ended, its record here is what it is stopped by. Delete the client again in a moment.`);
    expect(await whole(one)).toBe(true);
    aborts = [];
    expect((await admin.post(`/api/scans/${one.test.id}/abort`)).body).toMatchObject({ stopped: true });
    expect((await admin.post(`/api/retests/${one.retestRun}/abort`)).body).toMatchObject({ stopped: true });
    expect(aborts).toEqual([one.scanRun, one.retestRun]);

    runs.set(one.scanRun, "ended");
    expect((await remove(one.id)).body.message).toContain(`A run of this client was sent a stop and has not been seen to end: retest run ${one.retestRun}.`);
    expect(await whole(one)).toBe(true);

    runs.set(one.retestRun, "ended");
    const gone = await remove(one.id);
    expect([gone.status, gone.body]).toEqual([200, expect.objectContaining({
      success: true, backendEngagementId: null,
      removed: { findings: 1, sightings: 1, checks: 0, retests: 1, tests: 1, collections: 0, sites: 0, documents: 0 },
    })]);
    expect(await storage.getFinding(one.finding.id)).toBeUndefined();
    expect(await storage.getSightings(one.finding.id)).toEqual([]);
    const line = (await storage.getActivityLogsByEntity("client", one.id)).find((each) => each.action === "deleted");
    expect(line?.details).toMatchObject({ cascaded: { tests: [one.test.id] }, removed: { findings: 1 }, notRunning: [one.scanRun, one.retestRun] });

    // Nothing of it is held in memory: no kill switch is sent to a run of a client that is gone, and no row of it is written again.
    aborts = [];
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
    expect(aborts).toEqual([]);
    expect(await storage.getRetestWatch(one.retestRun)).toBeUndefined();
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
  });

  it("SAFETY: neither stop waits for the retests on record to be read; unread, nothing is deleted and it says so", async () => {
    const one = await aClient();
    let answer!: (cause: Error) => void;
    vi.spyOn(storage, "getOpenRetestWatches").mockReturnValue(new Promise((_, fail) => { answer = fail; }));
    const pressed = remove(one.id).then((res) => res);
    await vi.waitFor(() => expect(aborts.sort()).toEqual([one.retestRun, one.scanRun].sort()));
    for (const run of [one.scanRun, one.retestRun]) runs.set(run, "ended");
    answer(new Error("disk I/O error"));
    // Accepted, not ended: that comes first. Asked again, with both ended, what could not be read is what is left.
    expect((await pressed).status).toBe(409);
    vi.spyOn(storage, "getOpenRetestWatches").mockRejectedValue(new Error("disk I/O error"));
    const unread = await remove(one.id);
    expect([unread.status, unread.body.message]).toEqual([503, "Nothing was deleted. The retests on record could not be read (disk I/O error), so whether one of " +
      "this client's is running is not known. Delete the client again in a moment."]);
    expect(await whole(one)).toBe(true);
  });

  it("a retest that did not take its stop, or whose answer only named it, keeps the client and is named", async () => {
    const one = await aClient({ scan: "completed" });
    refusing.add(one.retestRun);
    const refused = await remove(one.id);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toContain(`Nothing was deleted. Engine run ${one.retestRun} may still be running and could not be stopped`);
    expect(await whole(one)).toBe(true);

    const other = await aClient({ scan: "completed", retest: null });
    app.locals.unreadRunHandles.set("kept", { runId: "only-named", testId: other.test.id, twinId: 1, requestedBy: null, since: new Date(), namedBy: null, firstStop: "", ended: null });
    const named = await remove(other.id);
    expect([named.status, named.body.message]).toEqual([409, expect.stringContaining("Engine run only-named may still be running")]);
    expect(await whole(other)).toBe(true);
  });

  it("a retest the engine never answered for keeps the client: no stop can name it", async () => {
    const one = await aClient({ scan: "completed", retest: null });
    app.locals.retestsHeld.set(`${one.test.id}:1`, { scope: [], since: Date.now() });
    const refused = await remove(one.id);
    expect([refused.status, refused.body.message]).toEqual([409, "Nothing was deleted. 1 retest of this client is being started, or may be running with no answer read. Delete the client again in a moment."]);
    app.locals.retestsHeld.clear();
    expect((await remove(one.id)).status).toBe(200);
  });

  it("a scan that began while this was asked for keeps the client, and is said", async () => {
    const one = await aClient({ scan: "completed", retest: null });
    const read = storage.getTestsByClient.bind(storage);
    vi.spyOn(storage, "getTestsByClient").mockImplementationOnce(async (id) => {
      const before = await read(id);
      await storage.createTest({ clientId: id, testType: "vulnerability-scan", status: "running", findings: { runId: "began", target: null } });
      return before;
    });
    const refused = await remove(one.id);
    expect([refused.status, refused.body.message]).toEqual([409, "Nothing was deleted. 1 scan or retest of this client began while this was asked for. Delete the client again to send each its stop."]);
    expect(await whole(one)).toBe(true);
  });

  it("deleted with its line in the log not written, it says that: never that it failed", async () => {
    const one = await aClient({ scan: "completed", retest: null });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(storage, "createActivityLog").mockRejectedValue(new Error("database or disk is full"));
    const gone = await remove(one.id);
    expect([gone.status, gone.body]).toEqual([200, expect.objectContaining({ success: true, notRecorded: true })]);
    expect(await storage.getClient(one.id)).toBeUndefined();
  });
});

describe("what a client's delete would take", () => {
  it("is counted beforehand, with what runs, and reading it stops and writes nothing", async () => {
    const one = await aClient();
    const read = await admin.get(`/api/clients/${one.id}/holdings`);
    expect([read.status, read.body]).toEqual([200, {
      goes: { findings: 1, sightings: 1, checks: 0, retests: 1, tests: 1, collections: 0, sites: 0, documents: 0 },
      activityLines: 1, backendEngagementId: null, running: { scans: 1, retests: 1 },
    }]);
    expect(aborts).toEqual([]);
    expect((await admin.get("/api/clients/nobody/holdings")).status).toBe(404);
  });

  it("what earlier deletes left is counted for anybody signed in, and removed by an administrator alone, on the record", async () => {
    await storage.createFinding({ fingerprint: "left", clientId: "long-gone", engagementRef: "x", type: "xss", status: "open" } as never);
    await storage.createUser({ username: "reader", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true } as never);
    const reader = request.agent(app);
    expect((await reader.post("/api/auth/login").send({ username: "reader", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
    const left = { findings: 1, sightings: 0, checks: 0, retests: 0, collections: 0 };
    expect((await reader.get("/api/left-behind")).body).toEqual(left);
    expect((await reader.delete("/api/left-behind")).status).toBe(403);
    expect((await admin.get("/api/left-behind")).body).toEqual(left);
    expect((await admin.delete("/api/left-behind")).body).toEqual({ removed: left });
    expect((await admin.get("/api/left-behind")).body.findings).toBe(0);
    expect((await storage.getAllActivityLogs())[0]).toMatchObject({ action: "deleted", entityType: "left_behind", details: left });
  });
});
