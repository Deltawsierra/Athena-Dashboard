import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn, type ChildProcess } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import request from "supertest";
import Database from "better-sqlite3";
import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";
import { noteDatabase, releaseAndRemove } from "./helpers/databases-in-use";
import { LOCK_TURN_MS } from "./helpers/hold-the-write-lock";

/** The temporary directories this file made, each removed when the file is done -- passed or failed. Only these. */
const madeDirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(prefix);
  madeDirs.push(dir);
  return dir;
}
afterAll(async () => {
  // Every database this file loaded is closed first (the server's connection and the checkpointer threads' connections
  // hold the files open, and Windows will not remove an open file), then the directories are removed.
  await releaseAndRemove(madeDirs);
});

/**
 * No commit on the event loop starts the write-ahead log over (server/
 * db-sqlite.ts, connect() and CHECKPOINTER_SOURCE).
 *
 * The first commit after a checkpoint that moved the whole log into the
 * database starts the log over, and SQLite syncs the log's new header then,
 * on the committing connection, whatever `synchronous` says. On Windows that
 * sync (FlushFileBuffers) held the loop 54-73 ms at the start of a burst of
 * writes draining after a lock was let go. So the checkpointer thread starts
 * the log over itself, with a one-row write of its own, and the loop's
 * commits only append.
 *
 * Whether a commit started the log over is read from the log file's header:
 * starting it over writes new salts there (and syncs it). A commit that
 * appends leaves the header as it was.
 *
 *   - After the thread's checkpoint, and after a lock held elsewhere is let
 *     go, a commit on the loop leaves the header as it was.
 *   - Idle, the thread writes nothing -- nor do two dashboards' threads on one
 *     file write to each other.
 *   - The thread never waits on the lock: with the lock held elsewhere, its
 *     turn is refused at once, counted as skipped, and writes nothing.
 *   - A Stop pressed while the thread holds the write lock for its write
 *     reaches the engine within the bound a Stop under a held lock has
 *     (tests/a-stop-reaches-the-engine-while-the-database-is-locked.test.ts).
 */

const calls: Array<{ line: string; at: number }> = [];
let child: ChildProcess;
let port = 0;

beforeAll(async () => {
  child = spawn(process.execPath, [path.join(__dirname, "helpers", "engine-in-its-own-process.cjs")], { stdio: ["ignore", "pipe", "inherit"] });
  let buffer = "";
  await new Promise<void>((ready) => {
    child.stdout!.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      let at: number;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const one = JSON.parse(buffer.slice(0, at));
        buffer = buffer.slice(at + 1);
        if (one.port) { port = one.port; ready(); } else calls.push(one);
      }
    });
  });
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${port}`;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
});
afterAll(() => {
  delete process.env.ATHENA_ENGINE_URL;
  delete process.env.ATHENA_ENGINE_KEY;
  process.env.ATHENA_STORAGE = "memory";
  delete process.env.ATHENA_DB_PATH;
  child.kill();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The child's lines arrive through this process's loop: wait for them. */
async function arrived(line: string, ms = 3_000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const one = calls.find((c) => c.line === line);
    if (one || Date.now() > deadline) return one;
    await sleep(5);
  }
}

/** A dashboard on a fresh SQLite file, signed in, with one engine scan recorded as running, and its checkpointer thread running. */
async function boot(runId: string) {
  process.env.ATHENA_STORAGE = "sqlite";
  const dbPath = path.join(tempDir(path.join(os.tmpdir(), "athena-log-restart-")), "athena.db");
  process.env.ATHENA_DB_PATH = dbPath;
  vi.resetModules();
  await noteDatabase();
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  const app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  const agent = request.agent(app);
  expect((await agent.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  const storage = (await import("../server/storage-unified")).storage;
  const client = await storage.createClient({ name: "Log", company: "Log", email: "l@l.test" });
  const test = await storage.createTest({
    clientId: client.id, testType: "vulnerability-scan", status: "running",
    findings: { runId, target: "https://offline.invalid/", results: [] },
  });
  await storage.getAllTests();
  const dbm = await import("../server/db-sqlite");
  const deadline = Date.now() + 3_000;
  while (dbm.checkpointer.state !== "on" && Date.now() < deadline) await sleep(20);
  expect(dbm.checkpointer.state).toBe("on");
  const watcher = app.locals.retestWatcher as import("../server/retests").RetestWatcher;
  return { agent, watcher, dbPath, dbm, storage, testId: test.id };
}

/** The log header's checkpoint sequence number and salts: starting the log over writes new ones. */
function logHeader(dbPath: string): string {
  const fd = fs.openSync(`${dbPath}-wal`, "r");
  try {
    const header = Buffer.alloc(32);
    fs.readSync(fd, header, 0, 32, 0);
    return header.subarray(12, 24).toString("hex");
  } finally {
    fs.closeSync(fd);
  }
}

async function someWrites(storage: Awaited<ReturnType<typeof boot>>["storage"], what: string, n = 20) {
  for (let i = 0; i < n; i += 1) {
    await storage.createActivityLog({ action: what, entityType: "test", entityId: String(i), details: null });
  }
}

/** Another connection's `PRAGMA data_version`: it changes whenever any other connection commits. */
function commitsSeenBy(probe: Database.Database): number {
  return probe.pragma("data_version", { simple: true }) as number;
}

/**
 * The last write before an idle window, and then the checkpointer's answer to
 * it: waited for, not slept for. `marker` (another connection, as any writer
 * is to the thread) commits `restarted_at = 0` to the one log_restarts row;
 * only a checkpointer thread writes that row with a time, and it writes it in
 * the turn that starts the log over. So `restarted_at > 0` read afterwards
 * means a turn that began after this commit -- it read it -- has checkpointed
 * the whole log and started it over: the one commit the writes call for. That
 * turn settled on a data_version that already holds every write, and its own
 * commit does not change its data_version, so the next idle window owes the
 * thread nothing. `counted`, where given, waits too for the turn as the thread
 * reports it (checkpointerTurns), so a turn that was not counted is not taken
 * for one that was.
 *
 * Bounded (10 s, many of the thread's 1 s turns), and fails loudly at the
 * bound: a thread that never answers the writes is a failure, not a wait.
 * This replaced a fixed 1.5 s sleep, which a loaded Windows runner's late
 * turn overran (the turn's restart landed inside the idle window: "expected
 * 3 to be 2").
 */
async function theThreadAnswered(marker: Database.Database, counted?: () => number, ms = 10_000) {
  const restartsBefore = counted?.();
  const deadline = Date.now() + ms;
  // Tried again off this loop while a lock is held (busy_timeout 0): a busy wait here would block the loop.
  marker.pragma("busy_timeout = 0");
  const zero = marker.prepare("INSERT INTO log_restarts (id, restarted_at) VALUES (1, 0) ON CONFLICT(id) DO UPDATE SET restarted_at = 0");
  for (;;) {
    try {
      zero.run();
      break;
    } catch (cause) {
      if ((cause as { code?: string }).code !== "SQLITE_BUSY" || Date.now() > deadline) throw cause;
      await sleep(10);
    }
  }
  const restartedAt = () => (marker.prepare("SELECT restarted_at FROM log_restarts WHERE id = 1").get() as { restarted_at: number }).restarted_at;
  while (!(restartedAt() > 0 && (counted === undefined || counted() > (restartsBefore as number)))) {
    if (Date.now() > deadline) {
      throw new Error(`no checkpointer turn started the log over within ${ms} ms of the last write ` +
        `(restarted_at ${restartedAt()}, restarts counted ${counted?.() ?? "not read"} from ${restartsBefore ?? "not read"})`);
    }
    await sleep(10);
  }
}

/**
 * Asks `round` three times whether the loop's commit left the log's header as it was. The thread's own turn may fall
 * between that commit and the look at the header: it starts the log over, rightly, and says so in its row. Such a
 * round measured nothing (null), and is held again. A commit of the loop that starts the log over writes no such row.
 */
async function threeRounds(round: (name: string) => Promise<{ before: string; after: string } | null>) {
  for (let measured = 0, tried = 0; measured < 3; tried += 1) {
    if (tried === 12) throw new Error(`the thread's own turn fell into ${tried - measured} of ${tried} rounds`);
    const seen = await round(`${measured}-${tried}`);
    if (seen === null) continue;
    expect(seen.after, `round ${measured}`).toBe(seen.before);
    measured += 1;
  }
}
const restartRow = (marker: Database.Database): number =>
  (marker.prepare("SELECT restarted_at FROM log_restarts WHERE id = 1").get() as { restarted_at: number } | undefined)?.restarted_at ?? 0;

describe("no commit on the event loop starts the write-ahead log over", () => {
  it("after the checkpointer thread has moved the whole log into the database, and then sat idle, a commit on the loop appends to the log", async () => {
    const { dbPath, dbm, storage, watcher } = await boot("restart-after-checkpoint");
    const marker = new Database(dbPath);
    try {
      await threeRounds(async (round) => {
        await someWrites(storage, `round${round}`);
        // The thread's checkpoint and its write, waited for; then at least one idle second.
        await theThreadAnswered(marker, () => dbm.checkpointerTurns.counts.restarted ?? 0);
        await sleep(1_100);
        const row = restartRow(marker), before = logHeader(dbPath);
        await storage.createActivityLog({ action: `after${round}`, entityType: "test", entityId: "x", details: null });
        const after = logHeader(dbPath);
        return restartRow(marker) === row ? { before, after } : null;
      });
    } finally {
      marker.close();
      watcher.halt();
    }
  }, 60_000);

  it("after another connection held the write lock across the thread's turns, the first commit on the loop once it is let go appends to the log", async () => {
    const { dbPath, dbm, storage, watcher } = await boot("restart-after-lock");
    const marker = new Database(dbPath);
    const refused = () => dbm.checkpointerTurns.counts["skipped: busy"] ?? 0;
    try {
      await threeRounds(async (round) => {
        await someWrites(storage, `locked${round}`);
        const lock = new Database(dbPath);
        let before: string, row: number;
        try {
          lock.pragma(`busy_timeout = ${LOCK_TURN_MS}`);
          lock.exec("BEGIN IMMEDIATE");
          // At least one of the thread's turns falls while the lock is held: waited for. Where its turn for these writes
          // came before the lock, it has nothing left to do and is refused nothing.
          const seen = refused(), deadline = Date.now() + 3_000;
          while (refused() === seen && Date.now() < deadline) await sleep(10);
          row = restartRow(marker);
          before = logHeader(dbPath);
          lock.exec("ROLLBACK");
        } finally {
          lock.close();
        }
        await storage.createActivityLog({ action: `released${round}`, entityType: "test", entityId: "x", details: null });
        const after = logHeader(dbPath);
        return restartRow(marker) === row ? { before, after } : null;
      });
    } finally {
      marker.close();
      watcher.halt();
    }
  }, 60_000);
});

describe("the checkpointer thread writes nothing while the database is idle, and never waits on the lock", () => {
  it("idle -- with one dashboard's thread, and with two dashboards' threads on one file -- nothing is committed", async () => {
    const { dbPath, dbm, storage, watcher } = await boot("idle");
    const second = new Database(dbPath);
    const probe = new Database(dbPath);
    try {
      await someWrites(storage, "before-idle");
      // The thread's checkpoint and its write, waited for (counted), then nothing.
      const marker = new Database(dbPath);
      try {
        await theThreadAnswered(marker, () => dbm.checkpointerTurns.counts.restarted ?? 0);
      } finally {
        marker.close();
      }
      let seen = commitsSeenBy(probe);
      await sleep(2_500);
      expect(commitsSeenBy(probe)).toBe(seen);

      // A second dashboard's thread on the same file.
      dbm.startCheckpointer(second, dbPath);
      await someWrites(storage, "two-threads");
      // One of the two threads starts the log over after the writes; the other then finds a log of one frame and
      // writes nothing. Waited for by the row alone: the store thread's report of its turns replaces this
      // thread's counts on the event loop (store-client.ts), so a count here is not one thread's.
      const marker2 = new Database(dbPath);
      try {
        await theThreadAnswered(marker2);
      } finally {
        marker2.close();
      }
      seen = commitsSeenBy(probe);
      await sleep(3_000);
      expect(commitsSeenBy(probe)).toBe(seen);
    } finally {
      probe.close();
      watcher.halt();
      await dbm.closeDatabase();
      second.close();
    }
  }, 30_000);

  it("with the write lock held elsewhere, the thread's turn is refused the lock at once (20 ms at most), is counted as skipped, and writes no log_restarts row", async () => {
    const { dbPath, dbm, storage, watcher } = await boot("busy");
    const lock = new Database(dbPath);
    const probe = new Database(dbPath);
    const restartedAt = () => (probe.prepare("SELECT restarted_at FROM log_restarts WHERE id = 1").get() as { restarted_at: number } | undefined)?.restarted_at ?? null;
    const turns = () => Object.values(dbm.checkpointerTurns.counts).reduce((all, n) => all + n, 0);
    try {
      await someWrites(storage, "before-lock");
      // The thread's turn for those writes, then more: its next turn has work to do.
      await sleep(1_300);
      await someWrites(storage, "under-lock");
      lock.pragma(`busy_timeout = ${LOCK_TURN_MS}`);
      lock.exec("BEGIN IMMEDIATE");
      const before = restartedAt();
      const skipped = dbm.checkpointerTurns.counts["skipped: busy"] ?? 0;
      const seen = turns();
      try {
        // The thread's next turn comes within 1 s; one that waited on the lock would not end until it is let go.
        const deadline = Date.now() + 2_500;
        while (turns() === seen && Date.now() < deadline) await sleep(10);
        expect(restartedAt()).toBe(before);
      } finally {
        lock.exec("ROLLBACK");
      }
      // A turn that waited ends once the lock is let go: wait for it, so that what it came to is what is asserted.
      const deadline = Date.now() + 3_000;
      while (turns() === seen && Date.now() < deadline) await sleep(10);
      const last = dbm.checkpointerTurns.last;
      expect(last).not.toBeNull();
      // busy_timeout 0: SQLite refuses at once (microseconds). 20 ms covers a thread preempted for one
      // Windows scheduler quantum (15.6 ms); a turn that waited on the lock took the whole hold (over 1 s).
      expect(last!.lockMs).toBeLessThanOrEqual(20);
      expect(last!.outcome).toBe("skipped: busy");
      expect(dbm.checkpointerTurns.counts["skipped: busy"]).toBe(skipped + 1);
    } finally {
      if (lock.inTransaction) lock.exec("ROLLBACK");
      lock.close();
      probe.close();
      watcher.halt();
    }
  }, 30_000);
});

describe("a Stop while the checkpointer thread holds the write lock", () => {
  it("reaches the engine in under 250 ms", async () => {
    const { agent, dbPath, dbm, storage, watcher, testId } = await boot("held-by-the-thread");
    // A thread that holds the write lock 1.5 s before each of its writes.
    const holder = new Database(dbPath);
    const probe = new Database(dbPath);
    probe.pragma("busy_timeout = 0");
    let writing = true;
    const writes = (async () => {
      let i = 0;
      while (writing) {
        await storage.createActivityLog({ action: "steady", entityType: "test", entityId: String(i), details: null }).catch(() => undefined);
        i += 1;
        await sleep(20);
      }
    })();
    const lockedNow = () => {
      try {
        probe.exec("BEGIN IMMEDIATE");
        probe.exec("ROLLBACK");
        return false;
      } catch {
        return true;
      }
    };
    try {
      dbm.startCheckpointer(holder, dbPath, undefined, 1_500);
      // Held for 300 ms and more: the holding thread, not a commit or a checkpointer's write of a few ms.
      const deadline = Date.now() + 8_000;
      let heldSince = 0;
      while (Date.now() < deadline) {
        if (!lockedNow()) heldSince = 0;
        else if (heldSince === 0) heldSince = Date.now();
        else if (Date.now() - heldSince >= 300) break;
        await sleep(10);
      }
      expect(heldSince > 0 && Date.now() - heldSince >= 300).toBe(true);
      calls.length = 0;
      const pressed = Date.now();
      const stop = agent.post(`/api/scans/${testId}/abort`).then((r) => r);
      const reached = await arrived("POST /api/scans/held-by-the-thread/abort", 5_000);
      const stillHeld = lockedNow();
      expect(reached).toBeDefined();
      console.log(`[log-restart] a Stop pressed while the checkpointer thread held the write lock reached the engine after ${reached!.at - pressed} ms`);
      expect(reached!.at - pressed).toBeLessThan(250);
      // And the thread held the lock all the while.
      expect(stillHeld).toBe(true);
      expect((await stop).status).toBe(200);
    } finally {
      writing = false;
      await writes;
      // Close only once both threads have settled (the lock free for 2.5 s): no thread is then mid-turn.
      const deadline = Date.now() + 15_000;
      let freeSince = Date.now();
      while (Date.now() - freeSince < 2_500 && Date.now() < deadline) {
        if (lockedNow()) freeSince = Date.now();
        await sleep(20);
      }
      probe.close();
      watcher.halt();
      await dbm.closeDatabase();
      holder.close();
    }
  }, 30_000);
});
