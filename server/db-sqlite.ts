import Database from "better-sqlite3";
import type { Database as DatabaseType } from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@shared/schema";
import path from "path";
import fs from "fs";
import os from "os";
import { Worker } from "worker_threads";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import {
  checkpointer, checkpointerChanged, checkpointerTurns, endStoreThreads, noteStoreThread, openReport, resolveDbPath, watchCheckpointer,
} from "./db-report";

// What the event loop reads of the database without loading its driver (db-report.ts), and what this module keeps of it.
export { checkpointer, checkpointerTurns, noteStoreThread, openReport, resolveDbPath, watchCheckpointer };

/**
 * The connection is opened on first use, not on import.
 *
 * Opening it at module load meant that importing this file for any reason
 * created and locked a database: ATHENA_STORAGE=memory still wrote ./athena.db,
 * and every forked test worker contended on the developer's real database file.
 */
type Connection = { sqlite: DatabaseType; db: ReturnType<typeof drizzle> };

/**
 * The longest one statement may hold the event loop waiting for another
 * connection's lock: none. A statement the lock refuses fails at once
 * (SQLITE_BUSY) and is tried again off the loop (storage-sqlite.ts
 * withBusyRetry). 10 ms per statement was still 10 ms per write started in one
 * turn of the loop: 200 writes started together held it 2.2 s.
 */
export const BUSY_TIMEOUT_MS = 0;

let connection: Connection | null = null;
/** The path last said in the log: said once, not at each of the tries a database that does not open is given. */
let pathSaid: string | null = null;

function connect(): Connection {
  if (connection) return connection;

  const dbPath = resolveDbPath();
  if (dbPath !== ":memory:" && dbPath !== pathSaid) {
    console.log(`[db] SQLite database: ${dbPath}`);
    pathSaid = dbPath;
  }

  let handle: DatabaseType;
  try {
    handle = openWithItsIndex(dbPath);
  } catch (cause) {
    const opened = openAlone(dbPath, cause);
    if (opened === null) throw cause;
    alone = true;
    connection = { sqlite: opened, db: drizzle(opened, { schema }) };
    return connection;
  }
  // From here on, a statement never waits for a lock another connection
  // holds (BUSY_TIMEOUT_MS is 0): it is tried once and refused at once.
  // better-sqlite3 is synchronous: its busy wait blocks the whole event loop,
  // and with 5000 every write attempted while a backup, the sqlite3 shell or
  // another dashboard held the write lock stalled every request for 5 s -- a
  // Stop included. The storage layer does all the waiting, asynchronously
  // (storage-sqlite.ts withBusyRetry), so no statement on the loop ever waits
  // on the lock.
  handle.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  // How commits reach the disk (startCheckpointer). With SQLite's default
  // (FULL), every commit synced the write-ahead log to disk on the event
  // loop: 3.5 ms a write on average and up to 28 ms here, and a burst of 1000
  // writes draining after a lock was let go held the loop 51 ms at a time on
  // a slower disk. So commits are made with NORMAL: a commit does not sync the
  // log; the checkpointer thread's checkpoint, once a second, syncs it and
  // then the database, off the loop. If the thread cannot start, or stops,
  // commits are FULL again, as before -- and the first of them syncs the log
  // whole, every commit before it included.
  //
  // What that costs: a commit survives the process crashing, but one made in
  // the last second or so before the machine itself loses power, or its OS
  // crashes, may be rolled back -- in the moment before the thread first
  // runs, too, and longer only while a read is still open when a checkpoint
  // runs (a checkpoint does not sync the log past a reader's snapshot). The
  // database stays consistent either way (SQLite's WAL + NORMAL guarantee).
  // A kill switch engaged in that window may read as off after such a power
  // loss; its stops had already gone to the engine before its flag was
  // written.
  //
  // And no commit on the loop syncs anything. The first commit after a
  // checkpoint that moved the whole log into the database starts the log
  // over, and SQLite syncs the log's new header then, on the committing
  // connection, whatever `synchronous` says. That commit used to be the
  // loop's: Windows' FlushFileBuffers held the loop 54-73 ms at the start of
  // a burst of writes draining after a lock was let go. So the checkpointer
  // thread starts the log over itself, with a one-row write of its own
  // (log_restarts) made right after such a checkpoint, and the loop's
  // commits only ever append. If the thread cannot take the write lock at
  // once it skips that second -- it never waits on the lock -- and a commit
  // here may then start the log over and sync, as before.
  handle.pragma("synchronous = NORMAL");
  if (dbPath !== ":memory:") startCheckpointer(handle, dbPath);
  alone = false;
  connection = { sqlite: handle, db: drizzle(handle, { schema }) };
  return connection;
}

/** Open the database as it always is: its write-ahead log, and beside it the index of the log that connections share. */
function openWithItsIndex(dbPath: string): DatabaseType {
  const handle = new Database(dbPath);
  try {
    handle.pragma("journal_mode = WAL");
    // Opening may wait for the schema; nothing else is running yet.
    handle.pragma("busy_timeout = 5000");
    createSchema(handle);
    return handle;
  } catch (cause) {
    handle.close();
    throw cause;
  }
}

/** How often a database opened alone is tried again as it always is. */
const OPEN_AS_USUAL_EVERY_MS = 10_000;
/** The connection is the one openAlone made. */
let alone = false;
let openingAsUsual: ReturnType<typeof setInterval> | null = null;

/**
 * SAFETY: open a database whose index cannot be written -- on a full disk -- so
 * that what is in it can still be read: the accounts above all. SQLite makes the
 * index before its first read, so a server started on a full disk could read
 * nothing, nobody could sign in, and no Stop could be pressed in its console.
 *
 * A connection that locks the database to itself keeps the index in its own memory
 * and needs no file for it (SQLite, "WAL without shared memory"). It reads what is
 * there, the log a server that ended suddenly left included, and its writes are
 * tried and fail as the disk has it, or are kept once there is room: nothing is
 * written another way. The checkpointer's own connections have no place beside it,
 * so its commits are synced when they are made. It is given up for the usual one as
 * soon as that opens.
 *
 * Null when this is no such failure, or it opens nothing that holds accounts: the
 * caller throws the first cause.
 */
function openAlone(dbPath: string, cause: unknown): DatabaseType | null {
  const code = String((cause as { code?: unknown } | null)?.code);
  if (dbPath === ":memory:" || !/^SQLITE_(FULL|IOERR|CANTOPEN|READONLY)/.test(code)) return null;
  let handle: DatabaseType | null = null;
  try {
    handle = new Database(dbPath, { fileMustExist: true });
    handle.pragma("locking_mode = EXCLUSIVE");
    handle.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
    handle.pragma("synchronous = FULL");
    handle.prepare("SELECT id FROM users LIMIT 1").get();
  } catch {
    handle?.close();
    return null;
  }
  const why = cause instanceof Error ? cause.message : String(cause);
  if (openingAsUsual === null) {
    console.error(`[db] the database could not be opened as usual (${why}), as on a full disk: it is open for this server alone, so that ` +
      `what is in it can be read; trying as usual again every ${OPEN_AS_USUAL_EVERY_MS / 1000} s`);
    // A turn of its own, between two calls: no statement or transaction of theirs is on the connection it closes.
    openingAsUsual = setInterval(openAsUsual, OPEN_AS_USUAL_EVERY_MS);
    openingAsUsual.unref();
  }
  try {
    // A newer release's additions, when there is room for them; what they are for fails until there is.
    createSchema(handle);
  } catch (failed) {
    console.error(`[db] the schema could not be brought up to date: ${failed instanceof Error ? failed.message : String(failed)}`);
  }
  return handle;
}

/** Give the connection that is alone up for the usual one, if that opens now; else have it back (connect). */
function openAsUsual(): void {
  if (connection?.sqlite.inTransaction) return;
  try {
    connection?.sqlite.close();
  } catch {
    // Already closed.
  }
  connection = null;
  try {
    connect();
  } catch {
    // Not at all, now: the next call tries, and so does the next turn of this.
    return;
  }
  if (alone) return;
  if (openingAsUsual !== null) clearInterval(openingAsUsual);
  openingAsUsual = null;
  console.log("[db] the database is open as usual again");
}

/** How often the checkpointer moves the write-ahead log into the database, off the loop. */
export const CHECKPOINT_EVERY_MS = 1_000;

/**
 * The checkpointer threads this copy of the module has started and that are
 * still running. `intentional` is set by closeDatabase before it ends one, so
 * that an exit it caused is not read as the thread failing.
 */
const checkpointerThreads = new Map<Worker, { intentional: boolean }>();

/**
 * Move the write-ahead log into the database from a thread of its own, on
 * connections of its own (a PASSIVE checkpoint: it waits on no lock, and
 * holds up no reader), so the checkpoint's writes and its fsyncs never run
 * on the event loop. SQLite's own checkpoints -- made by whichever commit
 * crosses 1000 pages of log, on the loop -- are switched off only once the
 * thread is running, and back on if it fails.
 *
 * The thread also starts the log over itself (CHECKPOINTER_SOURCE), so that
 * the sync SQLite makes then is made on the thread, never by a commit on the
 * loop (see connect()). For that it holds the write lock while it
 * checkpoints, when anything was committed since its last turn: a write on
 * the loop meanwhile is refused at once and waits its turn off the loop
 * (storage-sqlite.ts withBusyRetry), as under any other connection's lock.
 * A Stop waits on no write.
 *
 * `holdForTestsMs`, for tests only: how much longer the thread holds the
 * write lock on each such turn, so a test can press a Stop while it does.
 */
export function startCheckpointer(handle: DatabaseType, dbPath: string, modulePathForTests?: string, holdForTestsMs = 0): void {
  const loopCheckpoints = (why: string) => {
    checkpointer.state = "failed";
    checkpointer.detail = why;
    try {
      // Every commit synced again when it is made (FULL), and checkpointed by SQLite on the loop: nothing waits on the thread.
      handle.pragma("synchronous = FULL");
      handle.pragma("wal_autocheckpoint = 1000");
    } catch {
      // The connection is gone; nothing checkpoints on it any more.
    }
    console.error(`[db] the checkpointer thread is not running (${why}); every commit is synced to disk on the event loop ` +
      "(synchronous FULL), and SQLite checkpoints there, as before");
    checkpointerChanged();
  };
  let worker: Worker;
  try {
    const here = typeof __filename === "string" ? __filename : fileURLToPath(import.meta.url);
    const modulePath = modulePathForTests ?? createRequire(here).resolve("better-sqlite3");
    worker = new Worker(CHECKPOINTER_SOURCE, {
      eval: true,
      workerData: { modulePath, dbPath, everyMs: CHECKPOINT_EVERY_MS, holdForTestsMs },
    });
  } catch (cause) {
    loopCheckpoints(cause instanceof Error ? cause.message : String(cause));
    return;
  }
  worker.unref();
  const thread = { intentional: false };
  checkpointerThreads.set(worker, thread);
  worker.on("message", (message: unknown) => {
    if (thread.intentional) return;
    if (message === "running" && checkpointer.state === "off") {
      try {
        handle.pragma("wal_autocheckpoint = 0");
        checkpointer.state = "on";
        console.log(`[db] the checkpointer thread is running: the write-ahead log is synced and checkpointed off the event loop every ${CHECKPOINT_EVERY_MS} ms (commits synchronous NORMAL)`);
        checkpointerChanged();
      } catch (cause) {
        loopCheckpoints(cause instanceof Error ? cause.message : String(cause));
      }
    } else if (typeof message === "object" && message !== null && "turn" in message) {
      const { turn, lockMs } = message as { turn: string; lockMs: number };
      checkpointerTurns.counts[turn] = (checkpointerTurns.counts[turn] ?? 0) + 1;
      checkpointerTurns.last = { outcome: turn, lockMs };
      checkpointerChanged();
    } else if (typeof message === "object" && message !== null && "failed" in message) {
      loopCheckpoints(String((message as { failed: unknown }).failed));
    }
  });
  worker.on("error", (cause) => {
    if (!thread.intentional) loopCheckpoints(cause instanceof Error ? cause.message : String(cause));
  });
  worker.on("exit", (code) => {
    checkpointerThreads.delete(worker);
    if (!thread.intentional && checkpointer.state !== "failed") loopCheckpoints(`its thread exited (${code})`);
  });
}

/**
 * Release the database file: end the store's worker thread(s) (each closes
 * its connection and its checkpointer thread first), end this copy's own
 * checkpointer thread(s), close the connection, and forget it, so the next
 * query opens the database afresh (and starts a new thread). The state is
 * reset to `off`, so the new thread can report `on` again. An exit caused
 * here is not a failure: nothing falls back to FULL syncs and nothing is
 * logged. Never throws.
 *
 * For tests, which remove their database file afterwards: Windows will not
 * remove or rename a file while a handle on it is open, and each thread holds
 * a connection of its own. Nothing in the server calls this, and the Stop
 * paths do not reach it.
 */
export async function closeDatabase(): Promise<void> {
  try {
    const ending: Array<Promise<unknown>> = [endStoreThreads()];
    for (const [worker, thread] of Array.from(checkpointerThreads.entries())) {
      thread.intentional = true;
      checkpointerThreads.delete(worker);
      ending.push(Promise.resolve(worker.terminate()).catch(() => undefined));
    }
    // terminate() settles once the thread has stopped, and with it the connection it held.
    await Promise.all(ending);
    if (openingAsUsual !== null) clearInterval(openingAsUsual);
    openingAsUsual = null;
    const open = connection;
    connection = null;
    try {
      open?.sqlite.close();
    } catch {
      // Already closed.
    }
    checkpointer.state = "off";
    checkpointer.detail = "";
  } catch {
    // Closing is best effort; there is nothing a caller could do about a failure.
  }
}

/**
 * The checkpointer's thread: two connections of its own (`db` checkpoints,
 * `lock` takes the write lock and writes); once a second, a PASSIVE
 * checkpoint, and then the log started over by a write of its own.
 *
 *   - Idle, nothing: when no other connection has committed since the thread
 *     last left the log with nothing to do (`PRAGMA data_version` on `lock`
 *     is unchanged), it neither checkpoints nor writes. An idle server writes
 *     nothing.
 *   - It never waits on the lock (busy_timeout 0): `lock` takes the write
 *     lock at once, or this second is skipped. A checkpoint made while
 *     another connection held it would move the whole log while only that
 *     connection could write, leaving the log to be started over by its next
 *     commit -- the loop's, once a held lock is let go.
 *   - Holding the write lock, `db` checkpoints. No commit lands between the
 *     checkpoint and the write that starts the log over: a write on the loop
 *     meanwhile was refused, and waits 10-30 ms off the loop before it tries
 *     again.
 *   - After a checkpoint that moved every frame of a log holding more than
 *     one, `lock` lets the lock go and takes it again at once (a transaction
 *     begun after the checkpoint is the one SQLite lets start the log over)
 *     and writes its one row (log_restarts). That write starts the log over,
 *     and SQLite syncs the new log header on this thread; the commits that
 *     follow on the loop append to the log, and sync nothing. If the lock was
 *     taken in between, it skips (that commit may start the log over, as
 *     before).
 *   - A log of one frame is not started over again: a log just started over
 *     by a checkpointer -- this one, or another dashboard's on the same file
 *     -- holds one frame, and two dashboards that started each other's log
 *     over would write to each other every second for ever.
 *   - Every turn that is not idle tells the parent what it came to, and how
 *     long its ask for the write lock took (checkpointerTurns).
 */
const CHECKPOINTER_SOURCE = `
const { parentPort, workerData } = require("worker_threads");
let db;
let lock;
let restart = null;
try {
  const Database = require(workerData.modulePath);
  db = new Database(workerData.dbPath, { fileMustExist: true });
  db.pragma("busy_timeout = 0");
  db.pragma("synchronous = NORMAL");
  lock = new Database(workerData.dbPath, { fileMustExist: true });
  lock.pragma("busy_timeout = 0");
  lock.pragma("synchronous = NORMAL");
  parentPort.postMessage("running");
} catch (cause) {
  parentPort.postMessage({ failed: cause && cause.message ? cause.message : String(cause) });
  process.exit(1);
}
try {
  restart = lock.prepare("INSERT INTO log_restarts (id, restarted_at) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET restarted_at = excluded.restarted_at");
} catch {
  // A database without the table (not one this dashboard made): checkpoints only.
}
const held = new Int32Array(new SharedArrayBuffer(4));
let settled = null;
setInterval(() => {
  try {
    const version = lock.pragma("data_version", { simple: true });
    if (version === settled) return;
    const asked = performance.now();
    try {
      lock.exec("BEGIN IMMEDIATE");
    } catch (cause) {
      if (!cause || cause.code !== "SQLITE_BUSY") throw cause;
      parentPort.postMessage({ turn: "skipped: busy", lockMs: performance.now() - asked });
      return;
    }
    const lockMs = performance.now() - asked;
    let outcome = "checkpointed";
    try {
      if (workerData.holdForTestsMs > 0) Atomics.wait(held, 0, 0, workerData.holdForTestsMs);
      const [done] = db.pragma("wal_checkpoint(PASSIVE)");
      lock.exec("ROLLBACK");
      if (done.busy !== 0 || done.checkpointed < done.log) {
        parentPort.postMessage({ turn: "checkpointed part of the log", lockMs });
        return;
      }
      if (done.log > 1 && restart) {
        lock.exec("BEGIN IMMEDIATE");
        restart.run(Date.now());
        lock.exec("COMMIT");
        outcome = "restarted";
      }
    } finally {
      if (lock.inTransaction) lock.exec("ROLLBACK");
    }
    settled = version;
    parentPort.postMessage({ turn: outcome, lockMs });
  } catch {
    // Busy, or the file is gone: tried again next time.
  }
}, workerData.everyMs);
`;

/** Open the database now, rather than on the first query. */
export function openDatabase(): void {
  connect();
}

function lazy<T extends object>(pick: (c: Connection) => T): T {
  return new Proxy({} as T, {
    get(_target, property, receiver) {
      const value = Reflect.get(pick(connect()) as object, property, receiver);
      return typeof value === "function" ? value.bind(pick(connect())) : value;
    },
    has: (_target, property) => property in (pick(connect()) as object),
  });
}

export const sqlite: DatabaseType = lazy((c) => c.sqlite);
export const db = lazy((c) => c.db) as ReturnType<typeof drizzle>;

/** Create tables and indexes if they do not exist. Idempotent. */
function createSchema(handle: DatabaseType): void {
  handle.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      email TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      company TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      last_test_date INTEGER,
      notes TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0,
      backend_engagement_id INTEGER,
      testing_window_start INTEGER,
      testing_window_end INTEGER
    );

    CREATE TABLE IF NOT EXISTS sites (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      url TEXT NOT NULL,
      name TEXT NOT NULL,
      environment TEXT NOT NULL DEFAULT 'production',
      status TEXT NOT NULL DEFAULT 'active',
      created_at INTEGER NOT NULL,
      is_sample INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_sites_client_id ON sites(client_id);

    CREATE TABLE IF NOT EXISTS tests (
      id TEXT PRIMARY KEY,
      -- Null only for a scan adopted from the backend record whose engagement
      -- no client here names (shared/schema.ts tests.clientId).
      client_id TEXT,
      site_id TEXT,
      test_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      severity TEXT,
      started_at INTEGER NOT NULL,
      completed_at INTEGER,
      summary TEXT,
      findings TEXT,
      vulnerabilities_found INTEGER NOT NULL DEFAULT 0,
      critical_count INTEGER NOT NULL DEFAULT 0,
      high_count INTEGER NOT NULL DEFAULT 0,
      medium_count INTEGER NOT NULL DEFAULT 0,
      low_count INTEGER NOT NULL DEFAULT 0,
      executed_by TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_tests_client_id ON tests(client_id);

    CREATE TABLE IF NOT EXISTS findings (
      id TEXT PRIMARY KEY,
      fingerprint TEXT NOT NULL,
      client_id TEXT NOT NULL,
      site_id TEXT,
      engagement_ref TEXT NOT NULL,
      type TEXT NOT NULL,
      severity TEXT,
      message TEXT,
      target TEXT,
      endpoint TEXT,
      header TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      owner_id TEXT,
      status_note TEXT,
      status_changed_by TEXT,
      status_changed_at INTEGER,
      first_seen_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      times_seen INTEGER NOT NULL DEFAULT 1,
      last_test_id TEXT,
      last_run_id TEXT,
      fixed_at INTEGER,
      fixed_by_run_id TEXT,
      fixed_verdict TEXT,
      reopened_at INTEGER,
      source TEXT NOT NULL DEFAULT 'dashboard-direct',
      is_sample INTEGER NOT NULL DEFAULT 0
    );
    -- One row per issue per customer. The uniqueness is the dedupe: a rescan
    -- that finds the same thing updates the row it collides with instead of
    -- adding a second copy. Keyed on the client rather than the engagement
    -- reference, because scanning a host with the site named and again
    -- without it produces two engagement strings for one issue.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_findings_fingerprint
      ON findings(client_id, fingerprint);
    CREATE INDEX IF NOT EXISTS idx_findings_client_id ON findings(client_id);
    CREATE INDEX IF NOT EXISTS idx_findings_status ON findings(status);

    -- What each run observed, kept for ever. A seen value of 0 means the run
    -- went to the target and did not report the finding, which is not the same
    -- as fixed and closes nothing.
    CREATE TABLE IF NOT EXISTS finding_sightings (
      id TEXT PRIMARY KEY,
      finding_id TEXT NOT NULL,
      run_id TEXT,
      test_id TEXT,
      seen INTEGER NOT NULL,
      observed_at INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'dashboard-direct'
    );
    CREATE INDEX IF NOT EXISTS idx_sightings_finding ON finding_sightings(finding_id);
    -- Whether a test filed anything, asked by the findings summary of each
    -- client's latest completed test.
    CREATE INDEX IF NOT EXISTS idx_sightings_test ON finding_sightings(test_id);
    -- One observation per finding per run, so a poll that fires twice on the
    -- same run does not write the same fact again.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sightings_finding_run
      ON finding_sightings(finding_id, run_id);

    -- Every retest as its own record. The answer given in March is not
    -- replaced by the answer given in June.
    CREATE TABLE IF NOT EXISTS finding_checks (
      id TEXT PRIMARY KEY,
      finding_id TEXT NOT NULL,
      verdict TEXT NOT NULL,
      detail TEXT,
      run_id TEXT,
      inventory_digest TEXT,
      checked_by TEXT,
      checked_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_checks_finding ON finding_checks(finding_id);

    -- A retest the engine answered 202 for, watched until it ends. On disk, so
    -- a restart resumes it (server/retests.ts).
    CREATE TABLE IF NOT EXISTS retest_watches (
      engine_run_id TEXT PRIMARY KEY,
      test_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      twin_id INTEGER NOT NULL,
      finding_id TEXT,
      engagement_ref TEXT,
      requested_by TEXT,
      requested_from TEXT,
      started_at INTEGER NOT NULL,
      deadline_at INTEGER NOT NULL,
      state TEXT NOT NULL,
      engine_state TEXT,
      reason TEXT,
      error TEXT,
      last_read_at INTEGER,
      last_read_error TEXT,
      stop_accepted_at INTEGER,
      stop_unread_at INTEGER,
      ended_at INTEGER,
      result TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_retest_watches_state ON retest_watches(state);
    CREATE INDEX IF NOT EXISTS idx_tests_site_id ON tests(site_id);

    -- A scan started through Athena-Backend whose run has ended, watched until
    -- the backend has collected its record. On disk, so a restart resumes it
    -- (server/collect-watch.ts).
    CREATE TABLE IF NOT EXISTS collect_watches (
      backend_scan_id TEXT PRIMARY KEY,
      test_id TEXT NOT NULL,
      engine_run_id TEXT,
      started_at INTEGER NOT NULL,
      deadline_at INTEGER NOT NULL,
      state TEXT NOT NULL,
      last_answer TEXT,
      last_read_at INTEGER,
      last_read_error TEXT,
      ended_at INTEGER,
      record TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_collect_watches_state ON collect_watches(state);
    CREATE INDEX IF NOT EXISTS idx_collect_watches_test ON collect_watches(test_id);

    -- A deployment's pause that Athena-Backend could not save yet, sent again
    -- until it is in force. On disk, so a restart goes on sending it
    -- (server/owed-pauses.ts).
    CREATE TABLE IF NOT EXISTS owed_pauses (
      deployment_uuid TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      first_pressed_at INTEGER NOT NULL,
      presses INTEGER NOT NULL,
      times_sent INTEGER NOT NULL,
      last_sent_at INTEGER NOT NULL,
      last_answer TEXT,
      decision TEXT,
      user_id TEXT,
      ip_address TEXT,
      ended_at INTEGER,
      pressed_by TEXT,
      about TEXT
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      document_type TEXT NOT NULL,
      file_url TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      created_by TEXT,
      is_sample INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_documents_client_id ON documents(client_id);

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      user_id TEXT,
      details TEXT,
      ip_address TEXT,
      timestamp INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_activity_logs_timestamp ON activity_logs(timestamp);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_entity ON activity_logs(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS idx_activity_logs_action ON activity_logs(action);

    CREATE TABLE IF NOT EXISTS ai_health_metrics (
      id TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL,
      cpu_usage INTEGER NOT NULL,
      memory_usage INTEGER NOT NULL,
      active_scans INTEGER NOT NULL DEFAULT 0,
      total_scans_today INTEGER NOT NULL DEFAULT 0,
      success_rate INTEGER,
      average_response_time INTEGER,
      models_loaded TEXT,
      last_training_date INTEGER,
      detection_accuracy INTEGER,
      false_positive_rate INTEGER,
      guards_checked INTEGER,
      guards_failing INTEGER,
      benchmark TEXT,
      benchmark_unmeasured TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_ai_health_metrics_timestamp ON ai_health_metrics(timestamp);

    CREATE TABLE IF NOT EXISTS ai_control_settings (
      id TEXT PRIMARY KEY,
      system_status TEXT NOT NULL DEFAULT 'active',
      kill_switch_enabled INTEGER NOT NULL DEFAULT 0,
      override_mode INTEGER NOT NULL DEFAULT 0,
      active_systems TEXT,
      max_concurrent_tests INTEGER NOT NULL DEFAULT 5,
      auto_shutdown_threshold INTEGER NOT NULL DEFAULT 90,
      last_modified_by TEXT,
      last_modified_at INTEGER NOT NULL
    );

    -- Where this deployment talks to, and with what. One row.
    --
    -- The keys are stored as written: encrypting them with something else on
    -- the same disk would be theatre, since anything the app can decrypt
    -- unattended so can anyone holding the file. The file's own permissions
    -- are what protect them, and the API never sends one back.
    CREATE TABLE IF NOT EXISTS connection_settings (
      id TEXT PRIMARY KEY,
      engine_url TEXT,
      engine_key TEXT,
      assistant_url TEXT,
      assistant_key TEXT,
      assistant_model TEXT,
      updated_at INTEGER NOT NULL,
      updated_by TEXT
    );

    CREATE TABLE IF NOT EXISTS ai_chat_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      message TEXT NOT NULL,
      sender TEXT NOT NULL,
      attachments TEXT,
      timestamp INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_user_id ON ai_chat_messages(user_id);

    -- Each time something was allowed or taken back (server/permissions.ts): rows are only added.
    CREATE TABLE IF NOT EXISTS permission_changes (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      permission TEXT NOT NULL,
      scope TEXT NOT NULL,
      allowed INTEGER NOT NULL,
      bound_to TEXT,
      bound_words TEXT,
      changed_by TEXT,
      because TEXT,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_permission_changes_scope ON permission_changes(permission, scope, seq);

    CREATE TABLE IF NOT EXISTS classifiers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      accuracy INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      training_data_size INTEGER NOT NULL DEFAULT 0,
      last_trained_at INTEGER,
      created_at INTEGER NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      created_by TEXT,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER,
      revoked_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS provider_identities (
      id TEXT PRIMARY KEY,
      issuer TEXT NOT NULL,
      subject TEXT NOT NULL,
      user_id TEXT UNIQUE,
      name TEXT,
      email TEXT,
      first_seen_at INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      times_seen INTEGER NOT NULL,
      linked_by TEXT,
      linked_at INTEGER,
      UNIQUE (issuer, subject)
    );

    CREATE TABLE IF NOT EXISTS known_deployments (
      uuid TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      environment TEXT NOT NULL,
      seen_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS emergency_accounts (
      id TEXT PRIMARY KEY,
      holder TEXT NOT NULL,
      code_hash TEXT NOT NULL UNIQUE,
      created_by TEXT,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER,
      last_used_from TEXT,
      last_use_was_drill INTEGER,
      last_drill_at INTEGER,
      acknowledged_at INTEGER,
      acknowledged_by TEXT,
      revoked_at INTEGER
    );

    -- One row, written only by the checkpointer thread: the write it makes to
    -- start the write-ahead log over off the event loop (startCheckpointer).
    -- Nothing reads it.
    CREATE TABLE IF NOT EXISTS log_restarts (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      restarted_at INTEGER NOT NULL
    );
  `);
  addMissingColumns(handle);
  createCheckRunIndex(handle);
  relaxHealthMetricColumns(handle);
  relaxTestsClientColumn(handle);
  // After the rebuild above: DROP TABLE takes the table's indexes with it.
  createBackendScanIndex(handle);
}

/**
 * One test row per backend scan: a unique index over the backend scan uuid a
 * row's findings name (`backendScanId`, shared/engine-record.ts), so a scan
 * started through Athena-Backend is recorded by its launch or adopted from the
 * backend's list ONCE, however many dashboards share this file
 * (server/backend-adoption.ts). Only rows whose findings are JSON and name a
 * scan are indexed: a person's test names none.
 *
 * As for the check-run index: a database that already holds two rows for one
 * backend scan cannot take it, and creating it anyway would fail the open -- a
 * dashboard that cannot open stops nothing. So duplicates are looked for
 * first, reported (openReport, and the log), and the index is left off until
 * they are dealt with; adoption's own read of the rows still adopts each scan
 * once. A findings cell that is not JSON (an earlier version wrote none, but
 * nothing here depends on that) fails the look-up, which is reported the same
 * way, and the index is left off.
 */
function createBackendScanIndex(handle: DatabaseType): void {
  const named = "json_valid(findings) AND json_extract(findings, '$.backendScanId') IS NOT NULL";
  try {
    const duplicates = handle.prepare(
      `SELECT json_extract(findings, '$.backendScanId') AS id FROM tests WHERE ${named} ` +
      "GROUP BY json_extract(findings, '$.backendScanId') HAVING COUNT(*) > 1",
    ).all() as Array<{ id: string }>;
    openReport.duplicateBackendScanIds = duplicates.map((one) => one.id);
    if (duplicates.length > 0) {
      console.error(
        `[db] tests holds more than one row for backend scan(s) ${openReport.duplicateBackendScanIds.join(", ")}; ` +
        "the index that records one row per backend scan was not created. Remove the extra rows to create it.",
      );
      return;
    }
    handle.exec(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_tests_backend_scan ON tests(json_extract(findings, '$.backendScanId')) WHERE ${named}`,
    );
    openReport.backendScanIndexNotCreated = null;
  } catch (cause) {
    openReport.backendScanIndexNotCreated = cause instanceof Error ? cause.message : String(cause);
    console.error(`[db] the index that records one row per backend scan could not be created: ${openReport.backendScanIndexNotCreated}`);
  }
}

/**
 * Drop NOT NULL from tests.client_id: a scan adopted from the backend's record
 * whose engagement no client here names is recorded with no client, and no
 * client is made up for it (shared/schema.ts tests.clientId). The same
 * copy-and-rename as relaxHealthMetricColumns, run only while the old shape is
 * on disk, inside a transaction, copying every row and every column -- the
 * ones addMissingColumns added included, which is why it runs after it -- and
 * the table's index with them.
 */
function relaxTestsClientColumn(handle: DatabaseType): void {
  const columns = handle
    .prepare("PRAGMA table_info(tests)")
    .all() as Array<{ name: string; notnull: number }>;
  if (!columns.some((one) => one.name === "client_id" && one.notnull === 1)) return;

  handle.transaction(() => {
    handle.exec(`
      CREATE TABLE tests_rebuilt (
        id TEXT PRIMARY KEY,
        client_id TEXT,
        site_id TEXT,
        test_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        severity TEXT,
        started_at INTEGER NOT NULL,
        completed_at INTEGER,
        summary TEXT,
        findings TEXT,
        vulnerabilities_found INTEGER NOT NULL DEFAULT 0,
        critical_count INTEGER NOT NULL DEFAULT 0,
        high_count INTEGER NOT NULL DEFAULT 0,
        medium_count INTEGER NOT NULL DEFAULT 0,
        low_count INTEGER NOT NULL DEFAULT 0,
        executed_by TEXT,
        is_sample INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO tests_rebuilt (
        id, client_id, site_id, test_type, status, severity, started_at, completed_at, summary, findings,
        vulnerabilities_found, critical_count, high_count, medium_count, low_count, executed_by, is_sample
      )
      SELECT id, client_id, site_id, test_type, status, severity, started_at, completed_at, summary, findings,
             vulnerabilities_found, critical_count, high_count, medium_count, low_count, executed_by, is_sample
      FROM tests;
      DROP TABLE tests;
      ALTER TABLE tests_rebuilt RENAME TO tests;
      CREATE INDEX IF NOT EXISTS idx_tests_client_id ON tests(client_id);
      CREATE INDEX IF NOT EXISTS idx_tests_site_id ON tests(site_id);
    `);
  })();
  console.log("[db] tests rebuilt: client_id accepts null (a scan adopted from the backend record whose engagement no client here names)");
}

/**
 * One check per engine run: a unique index, created once the column exists on
 * every database, old ones included, so a retest run is filed as one check
 * whichever dashboard collected it.
 *
 * A database that already holds two checks for one engine run cannot take the
 * index, and creating it anyway would fail the open -- and a dashboard that
 * cannot open stops nothing. So duplicates are looked for first, reported
 * (openReport, and the log), and the index is left off until they are dealt
 * with. A trigger keeps the rule there meanwhile: it refuses a check for a run
 * that has one, in the index's own words, and reads only the rows already
 * filed, so the ones filed twice stay as they are. It goes when the index is
 * created.
 */
function createCheckRunIndex(handle: DatabaseType): void {
  const duplicates = handle.prepare(
    "SELECT engine_run_id AS id FROM finding_checks WHERE engine_run_id IS NOT NULL " +
    "GROUP BY engine_run_id HAVING COUNT(*) > 1",
  ).all() as Array<{ id: string }>;
  openReport.duplicateEngineRunIds = duplicates.map((one) => one.id);
  if (duplicates.length > 0) {
    console.error(
      `[db] finding_checks holds more than one check for engine run(s) ${openReport.duplicateEngineRunIds.join(", ")}; ` +
      "the index that files one check per engine run was not created. Remove the extra checks to create it. " +
      "Until then a further check for a run that has one is refused.",
    );
    try {
      handle.exec(`
        CREATE TRIGGER IF NOT EXISTS trg_checks_engine_run BEFORE INSERT ON finding_checks
        WHEN NEW.engine_run_id IS NOT NULL AND EXISTS (SELECT 1 FROM finding_checks WHERE engine_run_id = NEW.engine_run_id)
        BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed: finding_checks.engine_run_id'); END;
      `);
    } catch (cause) {
      // Never the reason the open fails: the claim on the watch still files each run once.
      console.error(`[db] a further check for a run that has one could not be refused: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
    return;
  }
  handle.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_checks_engine_run ON finding_checks(engine_run_id) " +
    "WHERE engine_run_id IS NOT NULL",
  );
  handle.exec("DROP TRIGGER IF EXISTS trg_checks_engine_run");
}

/**
 * Columns added to a table after somebody's database was already created.
 *
 * CREATE TABLE IF NOT EXISTS does nothing at all to a table that exists, so a
 * column added above reaches new installs and no others: every query naming it
 * answers "no such column" on a database from the previous version, which is
 * every database anybody is actually using. Each entry here is applied once
 * and skipped when the column is already present, so this stays idempotent
 * and safe to run on every open.
 *
 * Additive only. A column that has to change type or lose a constraint needs
 * a table rebuild, and that is not something to do silently at startup.
 */
function addMissingColumns(handle: DatabaseType): void {
  const additions: ReadonlyArray<readonly [string, string, string]> = [
    ["clients", "is_sample", "INTEGER NOT NULL DEFAULT 0"],
    ["sites", "is_sample", "INTEGER NOT NULL DEFAULT 0"],
    ["tests", "is_sample", "INTEGER NOT NULL DEFAULT 0"],
    ["documents", "is_sample", "INTEGER NOT NULL DEFAULT 0"],
    ["ai_health_metrics", "guards_checked", "INTEGER"],
    ["ai_health_metrics", "guards_failing", "INTEGER"],
    ["ai_health_metrics", "benchmark", "TEXT"],
    ["ai_health_metrics", "benchmark_unmeasured", "TEXT"],
    ["finding_checks", "engine_run_id", "TEXT"],
    ["finding_checks", "filed_via", "TEXT"],
    ["finding_checks", "requested_at", "INTEGER"],
    // What the engine said a retest came to (shared/scan-verdict.ts): a row from before has none.
    ["finding_checks", "scan_verdict", "TEXT"],
    ["findings", "fixed_scan_word", "TEXT"],
    ["retest_watches", "stop_unread_at", "INTEGER"],
    ["retest_watches", "engine_mark", "TEXT"],
    ["users", "must_change_password", "INTEGER NOT NULL DEFAULT 0"],
    // The Option 1 hybrid: the client's backend engagement and testing window.
    ["clients", "backend_engagement_id", "INTEGER"],
    ["clients", "testing_window_start", "INTEGER"],
    ["clients", "testing_window_end", "INTEGER"],
    // The ledger's source (shared/schema.ts): every row already here was filed by
    // this dashboard directly from the engine, and is labelled so.
    ["findings", "source", "TEXT NOT NULL DEFAULT 'dashboard-direct'"],
    ["finding_sightings", "source", "TEXT NOT NULL DEFAULT 'dashboard-direct'"],
    // The name that goes with a stop sent again (server/product-stops.ts): a row from before has none.
    ["owed_pauses", "pressed_by", "TEXT"],
    // What a stop sent again needs where its run has no row here (shared/product-stops.ts AboutRun).
    ["owed_pauses", "about", "TEXT"],
  ];
  for (const [table, column, definition] of additions) {
    const present = handle
      .prepare(`PRAGMA table_info(${table})`)
      .all() as Array<{ name: string }>;
    if (present.some((one) => one.name === column)) continue;
    handle.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    console.log(`[db] added ${table}.${column}`);
  }
}

/** Open the connection and create the schema if it is not there yet. */
export function initDatabase(): void {
  connect();
}

/**
 * Drop NOT NULL from the four health columns that have no source.
 *
 * SQLite cannot relax a constraint in place, so this is the copy-and-rename
 * every schema tool emits for the same change. It is here rather than in
 * addMissingColumns because that list is deliberately additive: adding a
 * column cannot lose anything, and rebuilding a table can, so this one is
 * written out where it can be read.
 *
 * It runs only when the old shape is still on disk, inside a transaction, and
 * it copies every row and every column -- the ones addMissingColumns added
 * included, which is why it runs after it -- and puts the table's index back,
 * which the old table takes with it. What it is undoing is a schema that
 * obliged its only writer -- the installer -- to invent a detection-accuracy
 * figure because the column would not accept the truth, which was that nobody
 * had measured one.
 */
function relaxHealthMetricColumns(handle: DatabaseType): void {
  const columns = handle
    .prepare("PRAGMA table_info(ai_health_metrics)")
    .all() as Array<{ name: string; notnull: number }>;
  const stillRequired = columns.some(
    (one) =>
      one.notnull === 1 &&
      ["success_rate", "average_response_time", "detection_accuracy", "false_positive_rate"]
        .includes(one.name),
  );
  if (!stillRequired) return;

  handle.transaction(() => {
    handle.exec(`
      CREATE TABLE ai_health_metrics_rebuilt (
        id TEXT PRIMARY KEY,
        timestamp INTEGER NOT NULL,
        cpu_usage INTEGER NOT NULL,
        memory_usage INTEGER NOT NULL,
        active_scans INTEGER NOT NULL DEFAULT 0,
        total_scans_today INTEGER NOT NULL DEFAULT 0,
        success_rate INTEGER,
        average_response_time INTEGER,
        models_loaded TEXT,
        last_training_date INTEGER,
        detection_accuracy INTEGER,
        false_positive_rate INTEGER,
        guards_checked INTEGER,
        guards_failing INTEGER,
        benchmark TEXT,
        benchmark_unmeasured TEXT
      );
      INSERT INTO ai_health_metrics_rebuilt (
        id, timestamp, cpu_usage, memory_usage, active_scans, total_scans_today,
        success_rate, average_response_time, models_loaded, last_training_date,
        detection_accuracy, false_positive_rate,
        guards_checked, guards_failing, benchmark, benchmark_unmeasured
      )
      SELECT id, timestamp, cpu_usage, memory_usage, active_scans, total_scans_today,
             success_rate, average_response_time, models_loaded, last_training_date,
             detection_accuracy, false_positive_rate,
             guards_checked, guards_failing, benchmark, benchmark_unmeasured
      FROM ai_health_metrics;
      DROP TABLE ai_health_metrics;
      ALTER TABLE ai_health_metrics_rebuilt RENAME TO ai_health_metrics;
      CREATE INDEX IF NOT EXISTS idx_ai_health_metrics_timestamp ON ai_health_metrics(timestamp);
    `);
  })();
  console.log("[db] ai_health_metrics rebuilt: the unmeasured columns accept null");
}
