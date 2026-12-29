import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";

import { makeApp, signIn } from "./helpers";

/**
 * A scan's own Stop had no branch for the engine's 404 "No such scan run":
 * it answered 502 "the engine did not accept the stop" and wrote no record,
 * while the retest Stop read the same 404 as an end for an id the engine had
 * given in an answer that was read (a watched retest). The same 404 refused
 * the scan's delete ("may still be running and could not be stopped"), so a
 * run the engine no longer knows could be neither stopped nor deleted here.
 *
 * Now the scan's Stop reads it by the retest Stop's rule:
 *   - for a row whose run id the engine gave this dashboard's key, the 404 is
 *     an end: answered 200 `unknownRun`, in the retest Stop's words, and
 *     recorded (`abort_run_unknown`) after the answer;
 *   - for a row whose run this key could never read (`stop: "backend"`), it is
 *     no end: answered 502 as a stop that did not take, as before;
 *   - any other 404 is a stop the engine did not accept, and is owed;
 *   - a delete goes through where the 404 is an end, and is refused where it
 *     is not.
 * None of it waits on the record: its write is after the answer.
 */

type Call = { method: string; url: string };

/** An engine that knows only the runs the test gives it; `notFoundOther` runs are answered a 404 that is not the engine's own words. */
function stubEngine() {
  const calls: Call[] = [];
  const runs = new Map<string, string>();
  const notFoundOther = new Set<string>();
  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    req.on("data", () => undefined);
    req.on("end", () => {
      const url = req.url ?? "";
      calls.push({ method: req.method ?? "GET", url });
      const json = (code: number, body: unknown) => {
        res.writeHead(code, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (url === "/health") return json(200, { status: "ok" });
      if (url === "/api/scans/active") return json(200, { active: [] });
      const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(url);
      if (abort) {
        const id = decodeURIComponent(abort[1]);
        if (notFoundOther.has(id)) return json(404, { detail: "Not Found" });
        const state = runs.get(id);
        if (state === undefined) return json(404, { detail: "No such scan run" });
        runs.set(id, "aborted");
        return json(200, { state: "aborting" });
      }
      return json(404, { detail: "No such scan run" });
    });
  });
  return {
    server, calls, runs, notFoundOther,
    aborts: (runId: string) => calls.filter((one) => one.method === "POST" && one.url === `/api/scans/${runId}/abort`),
  };
}

let engine: ReturnType<typeof stubEngine>;
let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let storage: typeof import("../server/storage-unified").storage;
let clientId = "";
let rows = 0;

beforeAll(async () => {
  engine = stubEngine();
  await new Promise<void>((r) => engine.server.listen(0, "127.0.0.1", r));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(engine.server.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "dashboard-key";
  vi.resetModules();
  app = await makeApp();
  admin = await signIn(app);
  storage = (await import("../server/storage-unified")).storage;
  clientId = (await admin.post("/api/clients").send({ name: "Forgot", company: "Forgot", email: "forgot@x.test" })).body.id;
});

afterEach(() => {
  vi.restoreAllMocks();
  engine.notFoundOther.clear();
});

afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  (app.locals.collectWatcher as { halt(): void } | undefined)?.halt();
  engine.server.closeAllConnections?.();
  await new Promise<void>((r) => engine.server.close(() => r()));
});

/** A scan recorded running whose run the engine does not know. */
async function aForgottenScan(extra: Record<string, unknown> = {}) {
  rows += 1;
  const runId = `forgot-${rows}`;
  const test = await storage.createTest({
    clientId, testType: "vulnerability-scan", status: "running",
    findings: { runId, target: "https://forgot.example/", results: [], ...extra },
  } as any);
  return { testId: test.id, runId };
}

const stop = (testId: string) => admin.post(`/api/scans/${testId}/abort`);
const logsOf = async (testId: string) =>
  ((await admin.get(`/api/logs?entityType=test&entityId=${testId}`)).body as Array<{ action: string; details: Record<string, unknown> }>);

/** The answer, or "held" when none came within `ms`. */
async function within<T>(pending: PromiseLike<T>, ms: number): Promise<T | "held"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const held = new Promise<"held">((r) => { timer = setTimeout(() => r("held"), ms); });
  try {
    return await Promise.race([Promise.resolve(pending), held]);
  } finally {
    clearTimeout(timer);
  }
}

describe("a scan's own Stop, answered 404 \"No such scan run\"", () => {
  it("is an end for a run the engine gave this dashboard's key: answered as the retest Stop answers it, and recorded after the answer", async () => {
    const { testId, runId } = await aForgottenScan();
    const answer = await stop(testId);
    expect(engine.aborts(runId)).toHaveLength(1);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body).toEqual({
      stopped: false, unknownRun: true, runId,
      detail: "the engine does not know this run -- it has ended or never ran -- so there was nothing to stop",
      readAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
    });
    await vi.waitFor(async () => expect((await logsOf(testId)).map((one) => one.action)).toEqual(["abort_run_unknown"]));
    expect((await logsOf(testId))[0].details).toMatchObject({ runId, via: "stop", detail: answer.body.detail });
    // Nothing is written on the row: its end is a person's act (record-not-known) or its delete.
    expect((await storage.getTest(testId))!.status).toBe("running");
  });

  it("is answered at once while the write of its record never finishes", async () => {
    const { testId, runId } = await aForgottenScan();
    const write = storage.createActivityLog.bind(storage);
    const held: string[] = [];
    vi.spyOn(storage, "createActivityLog").mockImplementation(((entry: { action: string }) => {
      if (entry.action.startsWith("abort")) {
        held.push(entry.action);
        return new Promise(() => undefined);
      }
      return write(entry as never);
    }) as never);
    const answer = await within(stop(testId), 2_000);
    expect(answer, "the Stop's answer waited on its record").not.toBe("held");
    if (answer === "held") return;
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ stopped: false, unknownRun: true, runId });
    await vi.waitFor(() => expect(held).toEqual(["abort_run_unknown"]));
  });

  it("is no end for a row whose run this dashboard's key could never read (stop: backend): answered as a stop that did not take", async () => {
    const { testId, runId } = await aForgottenScan({ stop: "backend" });
    const answer = await stop(testId);
    expect(engine.aborts(runId)).toHaveLength(1);
    expect(answer.status).toBe(502);
    expect(answer.body).toEqual({ error: "the engine did not accept the stop; the scan may still be running" });
  });

  it("any other 404 is a stop the engine did not accept, and is owed", async () => {
    const { testId, runId } = await aForgottenScan();
    engine.notFoundOther.add(runId);
    const answer = await stop(testId);
    expect(answer.status).toBe(502);
    expect(answer.body).toEqual({ error: "the engine did not accept the stop; the scan may still be running. The stop is owed: this server sends it again until the engine answers", sentAgain: true });
  });
});

describe("deleting a scan whose run the engine answers 404 \"No such scan run\"", () => {
  it("goes through where the 404 is an end, says so, and records the stop", async () => {
    const { testId, runId } = await aForgottenScan();
    const deleted = await admin.delete(`/api/tests/${testId}`);
    expect(engine.aborts(runId)).toHaveLength(1);
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    expect(deleted.body).toMatchObject({ success: true, stops: [{ testId, runId, stopped: false, unknownRun: true }] });
    expect(await storage.getTest(testId)).toBeUndefined();
    await vi.waitFor(async () => expect((await logsOf(testId)).map((one) => one.action).sort()).toEqual(["abort_run_unknown", "deleted"]));
    const logs = await logsOf(testId);
    expect(logs.find((one) => one.action === "deleted")!.details).toEqual({ notKnownToEngine: [runId] });
    expect(logs.find((one) => one.action === "abort_run_unknown")!.details).toMatchObject({ runId, via: "delete" });
  });

  it("is refused where it is not (stop: backend), naming why, and the row stays", async () => {
    const { testId, runId } = await aForgottenScan({ stop: "backend" });
    const deleted = await admin.delete(`/api/tests/${testId}`);
    expect(engine.aborts(runId)).toHaveLength(1);
    expect(deleted.status).toBe(409);
    expect(deleted.body.message).toContain(`Engine run ${runId} (https://forgot.example/) may still be running and could not be stopped: ` +
      "the engine answered \"No such scan run\" to this dashboard's engine key, which could not read this run");
    expect(deleted.body.stops).toEqual([expect.objectContaining({ runId, stopped: false })]);
    expect(deleted.body.stops[0]).not.toHaveProperty("unknownRun");
    expect(await storage.getTest(testId)).toBeDefined();
    await vi.waitFor(async () => expect((await logsOf(testId)).map((one) => one.action)).toEqual(["abort_failed"]));
  });

  it("deleting a client counts such a run as ended too", async () => {
    const own = (await admin.post("/api/clients").send({ name: "Gone", company: "Gone", email: "gone@x.test" })).body.id as string;
    rows += 1;
    const runId = `forgot-${rows}`;
    await storage.createTest({
      clientId: own, testType: "vulnerability-scan", status: "running",
      findings: { runId, target: "https://gone.example/", results: [] },
    } as any);
    const deleted = await admin.delete(`/api/clients/${own}`);
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    expect(deleted.body.stops).toEqual([expect.objectContaining({ runId, unknownRun: true })]);
  });
});
