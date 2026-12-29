import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";

import { makeApp, signIn } from "./helpers";

/**
 * A scan's own Stop wrote no activity record when the engine could not be
 * reached (503) or did not accept the stop (502): a failed stop attempt left
 * no trace in the activity log.
 *
 * Now each is recorded (`abort_failed`, via `stop`, with the reason), and the
 * record is written only once the answer has gone out: a record write that
 * never finishes, or that fails, leaves the answer exactly as it was and as
 * prompt, and a failure is said in the log.
 */

type Call = { method: string; url: string };

/** An engine whose runs stay running; `refuse` runs are answered 500, `drop` runs have their connection cut. */
function stubEngine() {
  const calls: Call[] = [];
  const refuse = new Set<string>();
  const drop = new Set<string>();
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
        if (drop.has(id)) return void req.socket.destroy();
        if (refuse.has(id)) return json(500, { detail: "abort registry locked" });
        return json(200, { state: "aborting" });
      }
      return json(404, { detail: "Not Found" });
    });
  });
  return {
    server, calls, refuse, drop,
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
  clientId = (await admin.post("/api/clients").send({ name: "Failed", company: "Failed", email: "failed@x.test" })).body.id;
});

afterEach(() => {
  vi.restoreAllMocks();
  engine.refuse.clear();
  engine.drop.clear();
});

afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  (app.locals.collectWatcher as { halt(): void } | undefined)?.halt();
  engine.server.closeAllConnections?.();
  await new Promise<void>((r) => engine.server.close(() => r()));
});

/** A scan recorded running whose stop goes as `how`. */
async function aScanWhoseStop(how: "refused" | "unreached") {
  rows += 1;
  const runId = `failed-${rows}`;
  (how === "refused" ? engine.refuse : engine.drop).add(runId);
  const test = await storage.createTest({
    clientId, testType: "vulnerability-scan", status: "running",
    findings: { runId, target: "https://failed.example/", results: [] },
  } as any);
  return { testId: test.id, runId };
}

const stop = (testId: string) => admin.post(`/api/scans/${testId}/abort`);
const logsOf = async (testId: string) =>
  ((await admin.get(`/api/logs?entityType=test&entityId=${testId}`)).body as Array<{ action: string; details: Record<string, unknown> }>);

/** The stop's record write held or failed as `how`; every other log line is written as usual. */
function stopRecordWrites(how: () => Promise<never>) {
  const write = storage.createActivityLog.bind(storage);
  const stopRecords: Array<{ action: string; details: Record<string, unknown> }> = [];
  vi.spyOn(storage, "createActivityLog").mockImplementation(((entry: { action: string; details: Record<string, unknown> }) => {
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

const NOT_ACCEPTED = { error: "the engine did not accept the stop; the scan may still be running. The stop is owed: this server sends it again until the engine answers", sentAgain: true };

describe("a scan's own Stop that did not take", () => {
  // Counted here is what the press itself sends: what the server sends again after it is another file's (every-stop-nobody-answered).
  beforeAll(async () => { (await import("../server/product-stops"))._haltForTests(); });

  it("is recorded when the engine did not accept it (502), after the answer", async () => {
    const { testId, runId } = await aScanWhoseStop("refused");
    const answer = await stop(testId);
    expect(engine.aborts(runId)).toHaveLength(1);
    expect(answer.status).toBe(502);
    expect(answer.body).toEqual(NOT_ACCEPTED);
    await vi.waitFor(async () => expect((await logsOf(testId)).map((one) => one.action)).toEqual(["abort_failed"]));
    expect((await logsOf(testId))[0].details).toMatchObject({
      runId, via: "stop", detail: "the engine did not accept the stop; the scan may still be running",
    });
  });

  it("is recorded when the engine could not be reached (503), after the answer", async () => {
    const { testId, runId } = await aScanWhoseStop("unreached");
    const answer = await stop(testId);
    expect(engine.aborts(runId).length).toBeGreaterThanOrEqual(1);
    expect(answer.status).toBe(503);
    expect(typeof answer.body.error).toBe("string");
    await vi.waitFor(async () => expect((await logsOf(testId)).map((one) => one.action)).toEqual(["abort_failed"]));
    const { detail } = (await logsOf(testId))[0].details;
    expect((await logsOf(testId))[0].details).toMatchObject({ runId, via: "stop", detail: expect.stringMatching(/could not reach the engine/) });
    expect(answer.body, "with the same words, and that it is owed").toMatchObject({ error: expect.stringContaining(detail as string), sentAgain: true });
  });

  for (const how of ["refused", "unreached"] as const) {
    const status = how === "refused" ? 502 : 503;
    it(`(${status}) is answered as before, and at once, while the write of its record never finishes`, async () => {
      const { testId, runId } = await aScanWhoseStop(how);
      const stopRecords = stopRecordWrites(() => new Promise<never>(() => undefined));
      const started = Date.now();
      const answer = await within(stop(testId), 2_000);
      expect(answer, "the Stop's answer waited on its record").not.toBe("held");
      if (answer === "held") return;
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(answer.status).toBe(status);
      if (how === "refused") expect(answer.body).toEqual(NOT_ACCEPTED);
      await vi.waitFor(() => expect(stopRecords).toEqual([
        expect.objectContaining({ action: "abort_failed", details: expect.objectContaining({ runId, via: "stop" }) }),
      ]));
    });

    it(`(${status}) is answered as before when the write of its record throws, and the failure is said in the log`, async () => {
      const { testId, runId } = await aScanWhoseStop(how);
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      stopRecordWrites(() => { throw new Error("SQLITE_FULL: database or disk is full"); });
      const answer = await within(stop(testId), 2_000);
      expect(answer).not.toBe("held");
      if (answer === "held") return;
      expect(answer.status).toBe(status);
      if (how === "refused") expect(answer.body).toEqual(NOT_ACCEPTED);
      await vi.waitFor(() => expect(errors.mock.calls.map((one) => String(one[0]))).toContainEqual(
        expect.stringContaining(`[abort] the record of the stop sent to run ${runId} could not be written: SQLITE_FULL`),
      ));
    });
  }
});
