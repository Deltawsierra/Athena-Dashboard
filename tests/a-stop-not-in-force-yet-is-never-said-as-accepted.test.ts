import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";

import { makeApp, signIn } from "./helpers";
import { readAcceptance, saysNotInForce } from "@shared/stop-acceptance";

/**
 * An engine answers a run's stop 2xx in three ways, and says which:
 *
 *   - the stop is in force: the run's work ends at its next check. The headers
 *     say when, by the engine's clock, and carry a signature of it;
 *   - the run was not running, so nothing was stopped;
 *   - it has the stop, and the stop is NOT IN FORCE YET: the process that
 *     answered does not hold the run, and the write that stops it has not
 *     completed (a 202, `recorded: false`, no time, and why). The run goes on.
 *
 * The third was read as the first: "The engine accepted the stop", a run that
 * was not running any more, logged `aborted`; and a delete of the scan went
 * through over a run still going. It is now said, recorded and acted on as what
 * it is, on both abort routes, in a delete and in the kill switch. And the time
 * the engine says it took a stop into force is served beside when this server
 * read its answer, as sent, never made up, and never as when the run ended.
 *
 * The answers here are athena-engine's own (api/server.py abort_scan,
 * _abort_elsewhere; engine/evidence/stop_acceptance.py headers), as its code
 * writes them.
 */

const AT = "2026-12-20T09:00:00.123456+00:00";
const NOT_IN_FORCE = "this engine does not hold the run and the registry write that stops it has not completed, so the stop is not in force yet";
const NOTHING_TO_STOP = "the run is not running, so no stop was taken into force";
const UNREACHED = "This engine process does not hold this run, so only the abort registry can stop it, and writing the stop there did not " +
  "complete -- it was not confirmed within 2s. It is retried until it can be made, and whose run it is is decided in that same write.";
const signed = (attested: "yes" | "no" = "yes") => `keyid=boot-7f3a; sig=${"A".repeat(86)}==; attested=${attested}`;

interface Answer { status: number; headers: Array<[string, string]>; body: Record<string, unknown> | null }
const inForce = (runId: string): Answer => ({
  status: 200, headers: [["X-Stop-Accepted-At", AT], ["X-Stop-Acceptance", signed()]],
  body: { run_id: runId, state: "aborting", reason: "stopped by an operator", recorded: true, flushed: true },
});
const notInForce = (runId: string): Answer => ({
  status: 202, headers: [["X-Stop-Acceptance", "unavailable"], ["X-Stop-Acceptance-Unavailable", NOT_IN_FORCE]],
  body: { run_id: runId, state: null, reason: "stopped by an operator", recorded: false, flushed: true, detail: UNREACHED },
});
const notRunning = (runId: string): Answer => ({
  status: 200, headers: [["X-Stop-Acceptance", "unavailable"], ["X-Stop-Acceptance-Unavailable", NOTHING_TO_STOP]],
  body: { run_id: runId, state: "completed", detail: "not running", flushed: true },
});

const answers = new Map<string, Answer>();
const stopsSent: string[] = [];
let active: unknown[] = [];
const engine = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(req.url ?? "");
    const json = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (!abort || req.method !== "POST") return json(200, req.url === "/api/scans/active" ? { active } : { status: "ok" });
    const runId = decodeURIComponent(abort[1]);
    stopsSent.push(runId);
    const answer = answers.get(runId);
    if (!answer) return json(404, { detail: "No such scan run" });
    res.writeHead(answer.status, [["Content-Type", "application/json"], ...answer.headers].flat());
    if (answer.body === null) return void res.write('{"run_id":'); // the rest never comes
    res.end(JSON.stringify(answer.body));
  });
});

let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let storage: (typeof import("../server/storage-unified"))["storage"];
let clientId = "";
let rows = 0;

beforeAll(async () => {
  await new Promise<void>((r) => engine.listen(0, "127.0.0.1", r));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "dashboard-key";
  vi.resetModules();
  app = await makeApp();
  admin = await signIn(app);
  storage = (await import("../server/storage-unified")).storage;
  (await import("../server/engine")).engineTimeouts.abortBodyMs = 200;
  clientId = (await admin.post("/api/clients").send({ name: "Elsewhere", company: "Elsewhere", email: "e@x.test" })).body.id;
}, 60_000);
afterEach(async () => {
  active = [];
  if ((await admin.get("/api/ai-control")).body.killSwitchEnabled) {
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
  }
});
afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  engine.closeAllConnections();
  await new Promise<void>((r) => engine.close(() => r()));
});

async function aScan(answer: (runId: string) => Answer) {
  rows += 1;
  const runId = `run-${rows}`;
  answers.set(runId, answer(runId));
  const test = await storage.createTest({
    clientId, testType: "vulnerability-scan", status: "running", findings: { runId, target: "https://elsewhere.example/", results: [] },
  });
  return { testId: test.id, runId };
}
const logOf = async (testId: string, action: string) => vi.waitFor(async () => {
  const one = (await storage.getActivityLogsByEntity("test", testId)).find((log) => log.action === action);
  expect(one, `a log entry ${action}`).toBeDefined();
  return one!.details as Record<string, unknown>;
});

describe("a scan's Stop the engine has and does not have in force yet", () => {
  it("is answered as that, with the engine's reason: never accepted, and the run may still be running", async () => {
    const { testId, runId } = await aScan(notInForce);
    const res = await admin.post(`/api/scans/${testId}/abort`);
    expect(stopsSent).toContain(runId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({
      stopped: false, notInForce: true, mayStillBeRunning: true, runId,
      detail: `the engine has the stop and says it is not in force yet: ${NOT_IN_FORCE}`,
      acceptance: { engineAcceptedAt: null, signature: "unavailable", keyId: null, attested: null, why: NOT_IN_FORCE },
      // The engine has not said that it took it: owed, and sent again.
      sentAgain: true,
      readAt: expect.any(String),
    });
  });

  it("is recorded as that, never as aborted, with what the engine said", async () => {
    const { testId } = await aScan(notInForce);
    await admin.post(`/api/scans/${testId}/abort`);
    expect(await logOf(testId, "abort_not_in_force")).toMatchObject({
      via: "stop", detail: expect.stringContaining("not in force yet"), acceptance: { engineAcceptedAt: null, why: NOT_IN_FORCE },
    });
    expect((await storage.getActivityLogsByEntity("test", testId)).map((log) => log.action)).not.toContain("aborted");
  });

  it("does not let the scan be deleted as one that has stopped", async () => {
    const { testId, runId } = await aScan(notInForce);
    const refused = await admin.delete(`/api/tests/${testId}`);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toMatch(new RegExp(`Nothing was deleted\\. Engine run ${runId} .*may still be running: the engine has the stop and says it is not in force yet`));
    expect(await storage.getTest(testId)).toBeDefined();
    // Once the engine says it is in force, the delete goes.
    answers.set(runId, inForce(runId));
    expect((await admin.delete(`/api/tests/${testId}`)).status).toBe(200);
  });

  it("is said by an engine from before the headers in its body alone, in the engine's words", async () => {
    const { testId } = await aScan((runId) => ({ ...notInForce(runId), headers: [] }));
    const res = await admin.post(`/api/scans/${testId}/abort`);
    expect(res.body).toMatchObject({ stopped: false, notInForce: true, mayStillBeRunning: true });
    expect(res.body.detail).toContain("writing the stop there did not complete");
  });
});

describe("the kill switch", () => {
  it("counts a stop not in force yet apart: neither accepted nor over", async () => {
    const held = await aScan(inForce);
    const elsewhere = await aScan(notInForce);
    active = [{ run_id: "listed-1", target: "https://listed.example/", state: "running", kind: "scan" }];
    answers.set("listed-1", notInForce("listed-1"));
    const res = await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const scans = res.body.stops.scans as Array<Record<string, unknown>>;
    expect(scans.find((one) => one.runId === held.runId)).toMatchObject({ stopped: true });
    expect(scans.find((one) => one.runId === elsewhere.runId)).toMatchObject({
      stopped: false, notInForce: true, detail: expect.stringContaining("not in force yet"),
    });
    expect(res.body.engineRuns.runs).toEqual([expect.objectContaining({ runId: "listed-1", stopped: false, notInForce: true })]);
    // The switch's own entry in the log counts them apart, as the answer does.
    const waiting = scans.filter((one) => one.notInForce === true).length;
    const counted = await vi.waitFor(async () => {
      const one = (await storage.getAllActivityLogs()).map((entry) => (entry.details as { stops?: Record<string, unknown> } | null)?.stops)
        .find((stops) => stops?.notInForce !== undefined);
      expect(one, "the switch's own entry").toBeDefined();
      return one!;
    });
    expect(counted).toMatchObject({ sent: scans.length, accepted: scans.filter((one) => one.stopped === true).length, notInForce: waiting });
  });
});

describe("a retest's Stop the engine does not have in force yet", () => {
  it("is answered as that, and the retest is not said to be stopping", async () => {
    const { testId, runId } = await aScan(notInForce);
    const watcher = app.locals.retestWatcher as import("../server/retests").RetestWatcher;
    watcher.start({
      engineRunId: runId, testId, clientId, twinId: 1, engagementRef: "elsewhere.example", requestedBy: null, requestedFrom: null,
      engineState: "running",
    });
    const res = await admin.post(`/api/retests/${runId}/abort`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ stopped: false, notInForce: true, mayStillBeRunning: true, runId, acceptance: { why: NOT_IN_FORCE } });
    const view = await admin.get(`/api/retests/${runId}`);
    expect(JSON.stringify(view.body)).not.toMatch(/accepted a stop/);
    expect(view.body.stopAcceptedAt ?? null).toBeNull();
    expect(await logOf(testId, "abort_not_in_force")).toMatchObject({ via: "retest_stop" });
  });
});

describe("the time the engine says it took a stop into force", () => {
  it("is served as sent beside when this server read the answer, and recorded with the stop", async () => {
    const { testId, runId } = await aScan(inForce);
    const res = await admin.post(`/api/scans/${testId}/abort`);
    const acceptance = { engineAcceptedAt: AT, signature: "signed", keyId: "boot-7f3a", attested: true, why: null };
    expect(res.body).toEqual({ stopped: true, runId, acceptance, readAt: expect.any(String) });
    expect(await logOf(testId, "aborted")).toMatchObject({ acceptance });
  });

  it("is not stated for a run that was not running: the answer stays that, with the engine's reason", async () => {
    const { testId } = await aScan(notRunning);
    const res = await admin.post(`/api/scans/${testId}/abort`);
    expect(res.body).toMatchObject({ stopped: false, alreadyFinished: true, acceptance: { engineAcceptedAt: null, why: NOTHING_TO_STOP } });
    expect(res.body).not.toHaveProperty("notInForce");
  });

  it("stays a stop whose answer was not read when only the headers came: the time is what the headers said", async () => {
    const { testId } = await aScan((runId) => ({ ...inForce(runId), body: null }));
    const res = await admin.post(`/api/scans/${testId}/abort`);
    expect(res.body).toMatchObject({ stopped: true, answerUnread: true, acceptance: { engineAcceptedAt: AT } });
  });

  it("is never made up: for an engine that sends no such header, nothing of it is served", async () => {
    const { testId, runId } = await aScan((id) => ({ ...inForce(id), headers: [] }));
    const res = await admin.post(`/api/scans/${testId}/abort`);
    expect(res.body).toEqual({ stopped: true, runId, readAt: expect.any(String) });
  });

  it("with no signature sent beside it, is served as that", async () => {
    const { testId } = await aScan((runId) => ({ ...inForce(runId), headers: [["X-Stop-Accepted-At", AT]] }));
    const res = await admin.post(`/api/scans/${testId}/abort`);
    expect(res.body.acceptance).toEqual({ engineAcceptedAt: AT, signature: "not_sent", keyId: null, attested: null, why: null });
  });

  it.each([
    ["sent twice", [["X-Stop-Accepted-At", AT], ["X-Stop-Accepted-At", AT], ["X-Stop-Acceptance", signed()]]],
    ["not a time", [["X-Stop-Accepted-At", "a moment ago"], ["X-Stop-Acceptance", signed()]]],
    ["with no offset, so of no clock", [["X-Stop-Accepted-At", "2026-12-20T09:00:00.123456"], ["X-Stop-Acceptance", signed()]]],
  ] as Array<[string, Array<[string, string]>]>)("%s, it changes nothing about the stop's answer, and is said to be unreadable", async (_how, headers) => {
    const { testId, runId } = await aScan((id) => ({ ...inForce(id), headers }));
    const res = await admin.post(`/api/scans/${testId}/abort`);
    expect(res.body).toMatchObject({ stopped: true, runId, acceptance: { engineAcceptedAt: null, timeUnreadable: true } });
  });
});

describe("reading the headers", () => {
  const from = (headers: Record<string, string[]>) => readAcceptance((name) => headers[name] ?? []);

  it("a signature in another shape, or sent twice, is unreadable, and names no key", () => {
    for (const value of [["keyid=k"], ["sig=AAAA; keyid=k; attested=yes"], [`keyid=a b; sig=AAAA; attested=yes`], ["keyid=k; sig=AAAA; attested=maybe"], [signed(), signed()]]) {
      expect(from({ "X-Stop-Accepted-At": [AT], "X-Stop-Acceptance": value }), JSON.stringify(value))
        .toEqual({ engineAcceptedAt: AT, signature: "unreadable", keyId: null, attested: null, why: null });
    }
  });

  it("an unattested key is said with why, and the engine's words are bounded and one line", () => {
    const why = `no evidence key is configured\r\n${"x".repeat(1_000)}`;
    const read = from({ "X-Stop-Accepted-At": [AT], "X-Stop-Acceptance": [signed("no")], "X-Stop-Acceptance-Unattested": [why] });
    expect(read).toMatchObject({ signature: "signed", attested: false });
    expect(read.why!.length).toBe(300);
    expect(read.why).not.toMatch(/[\r\n]/);
  });

  it("tells a stop in force but not yet on the registry's record from one that is not in force", () => {
    const none = from({});
    // A run the answering process holds: its work is stopping, and only the record is missing.
    expect(saysNotInForce(from({ "X-Stop-Accepted-At": [AT], "X-Stop-Acceptance": [signed()] }), { recorded: false, state: "aborting" })).toBe(false);
    expect(saysNotInForce(none, { recorded: false, state: "aborting" })).toBe(false);
    expect(saysNotInForce(none, { recorded: false, state: null })).toBe(true);
    expect(saysNotInForce(none, { recorded: true, state: "aborting" })).toBe(false);
    expect(saysNotInForce(none, { state: "aborting" })).toBe(false);
    expect(saysNotInForce(none, null)).toBe(false);
    const said = from({ "X-Stop-Acceptance": ["unavailable"], "X-Stop-Acceptance-Unavailable": [NOT_IN_FORCE] });
    expect(saysNotInForce(said, null), "a body not read leaves what the headers said").toBe(true);
    const over = from({ "X-Stop-Acceptance": ["unavailable"], "X-Stop-Acceptance-Unavailable": [NOTHING_TO_STOP] });
    expect(saysNotInForce(over, { state: "completed", detail: "not running" })).toBe(false);
  });
});
