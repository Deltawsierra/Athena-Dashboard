import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";

import { makeApp, signIn } from "./helpers";

/**
 * sendStop (server/routes.ts) sends a run its stop for a delete, and for a
 * start that could not be recorded here, and writes what came of it. It
 * waited for that record before it handed the outcome back: the stop had
 * already reached the engine, but a slow or stalled write held the delete's
 * answer for as long as the write took, and a write that never finished held
 * it for ever.
 *
 * Now the outcome comes back as soon as the engine has answered. The record
 * is still written, beside the answer, and a record that could not be written
 * is said in the log.
 */

type Call = { method: string; url: string };

/** An engine whose runs stay running until stopped. */
function stubEngine() {
  const calls: Call[] = [];
  const runs = new Map<string, string>();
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
        if (runs.get(id) !== "running") return json(404, { detail: "No such scan run" });
        runs.set(id, "aborted");
        return json(200, { state: "aborting" });
      }
      return json(404, { detail: "Not Found" });
    });
  });
  return { server, calls, runs, aborts: (runId: string) => calls.filter((one) => one.method === "POST" && one.url === `/api/scans/${runId}/abort`) };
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
  clientId = (await admin.post("/api/clients").send({ name: "Held", company: "Held", email: "held@x.test" })).body.id;
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  (app.locals.collectWatcher as { halt(): void } | undefined)?.halt();
  engine.server.closeAllConnections?.();
  await new Promise<void>((r) => engine.server.close(() => r()));
});

/** A scan this dashboard dispatched itself, recorded running, whose run the engine has running. */
async function aRunningScan() {
  rows += 1;
  const runId = `held-${rows}`;
  engine.runs.set(runId, "running");
  const test = await storage.createTest({
    clientId, testType: "vulnerability-scan", status: "running",
    findings: { runId, target: "https://held.example/", results: [] },
  } as any);
  return { testId: test.id, runId };
}

/** The stop's record write held or failed as `how`; every other log line is written as usual. */
function stopRecordWrites(how: () => Promise<never>) {
  const write = storage.createActivityLog.bind(storage);
  const stopRecords: Array<{ action: string; details: unknown }> = [];
  vi.spyOn(storage, "createActivityLog").mockImplementation(((entry: { action: string; details: unknown }) => {
    if (entry.action.startsWith("abort")) {
      stopRecords.push(entry);
      return how();
    }
    return write(entry as never);
  }) as never);
  return stopRecords;
}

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

describe("a delete's stop", () => {
  it("is answered at once while the write of its record never finishes, and the record was started", async () => {
    const { testId, runId } = await aRunningScan();
    const stopRecords = stopRecordWrites(() => new Promise<never>(() => undefined));
    const started = Date.now();
    const deleted = await within(admin.delete(`/api/tests/${testId}`), 2_000);
    expect(deleted, "the delete's answer waited on the stop's record").not.toBe("held");
    if (deleted === "held") return;
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    expect(deleted.body).toMatchObject({ success: true, stops: [{ testId, runId, stopped: true }] });
    expect(engine.aborts(runId)).toHaveLength(1);
    expect(stopRecords).toEqual([expect.objectContaining({ action: "aborted", details: expect.objectContaining({ runId, via: "delete" }) })]);
  });

  it("is answered as before when the write of its record fails, and the failure is said in the log", async () => {
    const { testId, runId } = await aRunningScan();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    stopRecordWrites(() => Promise.reject(new Error("SQLITE_FULL: database or disk is full")));
    const deleted = await admin.delete(`/api/tests/${testId}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toMatchObject({ success: true, stops: [{ testId, runId, stopped: true }] });
    await vi.waitFor(() => expect(errors.mock.calls.map((one) => String(one[0]))).toContainEqual(
      expect.stringContaining(`the record of the stop sent to run ${runId} could not be written: SQLITE_FULL`),
    ));
  });

  it("still writes its record when the write goes through", async () => {
    const { testId, runId } = await aRunningScan();
    expect((await admin.delete(`/api/tests/${testId}`)).status).toBe(200);
    const logs = async () => (await admin.get(`/api/logs?entityType=test&entityId=${testId}`)).body as Array<{ action: string; details: Record<string, unknown> }>;
    await vi.waitFor(async () => expect((await logs()).map((one) => one.action)).toContain("aborted"));
    expect((await logs()).find((one) => one.action === "aborted")!.details).toMatchObject({ runId, via: "delete" });
  });
});
