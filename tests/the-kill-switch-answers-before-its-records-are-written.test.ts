import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import request from "supertest";
import type { IncomingMessage, Server, ServerResponse } from "http";
import type { AddressInfo } from "net";
import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";

/**
 * SAFETY, the owner's ruling of 1 December: the kill switch answers the
 * operator once every stop is answered, not once its records are written.
 *
 * Its stops already left before any store work of its own
 * (tests/the-kill-switch-s-stops-leave-before-its-own-store-work.test.ts), but
 * the ANSWER waited for the records of the stops -- a log line each, the
 * watches' notes, and the log line of the press itself -- to be written: about
 * 3 s under a stalled disk. Now the answer goes first, says how many records
 * are being written, and carries no record failures. A record that could not
 * be written is said on the next read of the switch's state (GET
 * /api/ai-control `writeFailures`), and stays said there: never lost, and
 * never read as written while it is still being written
 * (`killSwitchRecordsBeingWritten`).
 *
 * The records are held here as a stalled disk holds them: each write of a log
 * line waits on a gate the test opens. The engine is a stand-in that answers
 * each stop at once. The bound on the answer is the stop bound the kill switch
 * is held to elsewhere (250 ms), with room for its own reads: 1 s, against the
 * 3 s the records are held.
 */

const HELD_MS = 3_000;
const ANSWER_MS = 1_000;

const calls: Array<{ line: string; at: number }> = [];
let engine: Server;
let admin: ReturnType<typeof request.agent>;
let storage: import("../server/storage").IStorage;
let clientId: string;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(read: () => T | Promise<T>, ok: (value: T) => boolean, ms = 10_000): Promise<T> {
  const deadline = Date.now() + ms;
  let last = await read();
  while (!ok(last) && Date.now() < deadline) {
    await sleep(20);
    last = await read();
  }
  return last;
}

beforeAll(async () => {
  engine = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      calls.push({ line: `${req.method} ${url}`, at: Date.now() });
      res.writeHead(200, { "Content-Type": "application/json" });
      if (url === "/api/scans/active") return res.end(JSON.stringify({ active: [] }));
      if (url === "/health") return res.end(JSON.stringify({ status: "ok" }));
      return res.end(JSON.stringify({}));
    });
  });
  await new Promise<void>((r) => engine.listen(0, "127.0.0.1", r));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  vi.resetModules();
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  const app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  admin = request.agent(app);
  expect((await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  storage = (await import("../server/storage-unified")).storage;
  clientId = (await storage.createClient({ name: "Records", company: "Records", email: "r@r.test" })).id;
});

afterAll(async () => {
  vi.restoreAllMocks();
  delete process.env.ATHENA_ENGINE_URL;
  delete process.env.ATHENA_ENGINE_KEY;
  engine.closeAllConnections?.();
  await new Promise<void>((r) => engine.close(() => r()));
});

beforeEach(() => {
  vi.restoreAllMocks();
  calls.length = 0;
});

/**
 * Running scans this dashboard holds in memory, as the console's poll of
 * /api/tests has left them. A stop does not end a scan's row, so each case
 * first ends the ones an earlier case left running: each press then stops
 * exactly the scans its case made.
 */
async function running(prefix: string, n: number): Promise<string[]> {
  for (const test of await storage.getAllTests()) {
    if (test.status === "running") await storage.updateTest(test.id, { status: "completed", completedAt: new Date() });
  }
  const runIds = Array.from({ length: n }, (_, i) => `${prefix}-${i}-${Date.now()}`);
  for (const runId of runIds) {
    await storage.createTest({ clientId, testType: "vulnerability-scan", status: "running", findings: { runId, target: "https://offline.invalid/", results: [] } });
  }
  await storage.getAllTests();
  return runIds;
}

/**
 * Every log line written from now on waits until the gate is opened, then
 * fails with `failure` (or goes in, when it is null), as a write meets a
 * stalled disk. Returns how to open it, and how many writes it held.
 */
function holdTheRecords(failure: string | null) {
  let open!: () => void;
  const gate = new Promise<void>((r) => { open = r; });
  const write = storage.createActivityLog.bind(storage);
  let held = 0;
  vi.spyOn(storage, "createActivityLog").mockImplementation(async (log) => {
    held += 1;
    await gate;
    if (failure !== null) throw new Error(failure);
    return write(log);
  });
  return { open: () => { open(); vi.restoreAllMocks(); }, held: () => held };
}

const disengage = () => admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "operational" });

describe("the kill switch answers before its records are written", () => {
  it(`its records held ${HELD_MS / 1000} s: the stops reach the engine, the answer comes within ${ANSWER_MS} ms, says its records are being written and carries no record failures`, async () => {
    const runIds = await running("ks-answer-first", 3);
    const records = holdTheRecords("disk stalled");
    const opener = setTimeout(records.open, HELD_MS);
    try {
      const pressed = Date.now();
      const answer = await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
      const answeredAfter = Date.now() - pressed;
      console.log(`[kill switch, records held ${HELD_MS} ms] answered ${answer.status} after ${answeredAfter} ms`);
      expect(answer.status).toBe(200);
      expect(answeredAfter).toBeLessThan(ANSWER_MS);
      for (const runId of runIds) expect(calls.map((one) => one.line)).toContain(`POST /api/scans/${runId}/abort`);
      expect(answer.body.killSwitchEnabled).toBe(true);
      expect(answer.body.stops.scans.filter((one: { runId: string }) => runIds.includes(one.runId))).toHaveLength(3);
      // Three stops' log lines and the press's own: being written, none said as failed or as written.
      expect(answer.body.recordsBeingWritten).toBe(4);
      expect(answer.body.writeFailures).toBeUndefined();
    } finally {
      clearTimeout(opener);
      records.open();
      await disengage();
    }
  }, 20_000);

  it("a record still being written is said on the next read of the switch's state, never read as written; one that could not be written is said there once it fails, and stays said", async () => {
    await running("ks-read-after", 2);
    const records = holdTheRecords("disk stalled, read after");
    try {
      const answer = await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
      expect(answer.status).toBe(200);
      expect(answer.body.writeFailures).toBeUndefined();
      const before = (await admin.get("/api/ai-control")).body;
      expect(before.killSwitchEnabled).toBe(true);
      expect(before.killSwitchRecordsBeingWritten).toBe(answer.body.recordsBeingWritten);
      expect(before.writeFailures ?? []).not.toEqual(expect.arrayContaining([expect.stringMatching(/disk stalled, read after/)]));
      records.open();
      const after = await until(async () => (await admin.get("/api/ai-control")).body,
        (body) => body.killSwitchRecordsBeingWritten === undefined);
      expect(after.killSwitchRecordsBeingWritten).toBeUndefined();
      const stalled = (after.writeFailures as string[]).filter((one) => /could not be written: disk stalled, read after$/.test(one));
      // Two stops' log lines and the press's own.
      expect(stalled).toHaveLength(3);
      expect(stalled).toEqual(expect.arrayContaining([expect.stringMatching(/^the record of engaging the kill switch could not be written: disk stalled, read after$/)]));
      // Read again: still said.
      expect(((await admin.get("/api/ai-control")).body.writeFailures as string[]).filter((one) => /disk stalled, read after$/.test(one))).toHaveLength(3);
    } finally {
      records.open();
      await disengage();
    }
  }, 20_000);

  it("records that go in: once written, the read says none is being written and adds no failure, and every record is on the log", async () => {
    const runIds = await running("ks-written", 2);
    const failedBefore = ((await admin.get("/api/ai-control")).body.writeFailures ?? []).length;
    const records = holdTheRecords(null);
    try {
      const answer = await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
      expect(answer.status).toBe(200);
      expect(answer.body.recordsBeingWritten).toBe(3);
      expect((await admin.get("/api/ai-control")).body.killSwitchRecordsBeingWritten).toBe(3);
      records.open();
      const after = await until(async () => (await admin.get("/api/ai-control")).body,
        (body) => body.killSwitchRecordsBeingWritten === undefined);
      expect(after.killSwitchRecordsBeingWritten).toBeUndefined();
      expect((after.writeFailures ?? []).length).toBe(failedBefore);
      const logs = await storage.getAllActivityLogs();
      for (const runId of runIds) {
        expect(logs.filter((one) => (one.details as { runId?: string; via?: string } | null)?.runId === runId
          && (one.details as { via?: string }).via === "kill_switch")).toHaveLength(1);
      }
    } finally {
      records.open();
      await disengage();
    }
  }, 20_000);
});
