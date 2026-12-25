import { afterAll, describe, expect, it, vi } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import Database from "better-sqlite3";
import { noteDatabase, releaseAndRemove } from "./helpers/databases-in-use";

/** The temporary directories this file made, each removed when the file is done -- passed or failed. Only these. */
const madeDirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(prefix);
  madeDirs.push(dir);
  return dir;
}
afterAll(async () => {
  // Every database this file loaded is closed first (the server's connection and the checkpointer thread's connection hold
  // the files open, and Windows will not remove an open file), then the directories are removed.
  await releaseAndRemove(madeDirs);
});

/**
 * A database that already holds two checks for one engine run still opens.
 *
 * One check per engine run is held by a unique index on
 * finding_checks(engine_run_id). Creating that index over rows that break it
 * throws, and a dashboard whose database will not open stops nothing. So the
 * duplicates are found first and reported, the index is left off, and the
 * dashboard opens. The rule still holds there: a trigger refuses a second check
 * for a run that has one, and the checks already filed twice stay as they are.
 */
afterAll(() => {
  process.env.ATHENA_STORAGE = "memory";
  delete process.env.ATHENA_DB_PATH;
});

describe("opening a database with duplicate engine run ids on its checks", () => {
  it("opens, reports the duplicates, and leaves the unique index off", async () => {
    const dbPath = path.join(tempDir(path.join(os.tmpdir(), "athena-dup-checks-")), "athena.db");
    const seed = new Database(dbPath);
    try {
      seed.exec(`CREATE TABLE finding_checks (
        id TEXT PRIMARY KEY, finding_id TEXT NOT NULL, verdict TEXT NOT NULL, detail TEXT, run_id TEXT,
        inventory_digest TEXT, checked_by TEXT, checked_at INTEGER NOT NULL,
        engine_run_id TEXT, filed_via TEXT, requested_at INTEGER)`);
      const insert = seed.prepare("INSERT INTO finding_checks (id, finding_id, verdict, checked_at, engine_run_id) VALUES (?, 'f', 'closed', 1, ?)");
      insert.run("c1", "run-twice");
      insert.run("c2", "run-twice");
      insert.run("c3", "run-once");
    } finally {
      seed.close();
    }

    process.env.ATHENA_STORAGE = "sqlite";
    process.env.ATHENA_DB_PATH = dbPath;
    vi.resetModules();
    await noteDatabase();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const db = await import("../server/db-sqlite");
    db.openDatabase();
    const storage = (await import("../server/storage-sqlite")).storage;
    expect(await storage.getChecks("f")).toHaveLength(3);
    expect(db.openReport.duplicateEngineRunIds).toEqual(["run-twice"]);
    expect(logged.mock.calls.flat().join(" ")).toMatch(/more than one check for engine run\(s\) run-twice/);
    const index = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_checks_engine_run'").get();
    expect(index).toBeUndefined();

    // Without the index a second check was filed for any run, every time.
    const check = (engineRunId: string) => ({
      findingId: "f", verdict: "closed", detail: null, runId: null, inventoryDigest: null, checkedBy: null,
      engineRunId, filedVia: null, requestedAt: null,
    });
    await expect(storage.recordCheck(check("run-once"))).rejects.toThrow(/UNIQUE/);
    await expect(storage.recordCheck(check("run-twice"))).rejects.toThrow(/UNIQUE/);
    await storage.recordCheck(check("run-new"));
    await expect(storage.recordCheck(check("run-new"))).rejects.toThrow(/UNIQUE/);
    // A check that names no engine run is not a second one of anything.
    await storage.recordCheck({ ...check("x"), engineRunId: null });
    await storage.recordCheck({ ...check("x"), engineRunId: null });
    expect((await storage.getChecks("f")).map((one) => one.engineRunId)).toEqual(["run-twice", "run-twice", "run-once", "run-new", null, null]);

    // A retest's verdict for a run that already has a check is refused as a duplicate, as the index refuses it.
    const { DuplicateRetestCheck } = await import("../server/storage");
    await storage.createFinding({ fingerprint: "fp", clientId: "c", engagementRef: "k.example", type: "xss", status: "open" });
    const finding = (await storage.getFindingsByClient("c"))[0];
    await storage.createRetestWatch({
      engineRunId: "run-once", testId: "t", clientId: "c", twinId: 1, findingId: finding.id, engagementRef: null,
      requestedBy: null, requestedFrom: null, startedAt: new Date(), deadlineAt: new Date(), state: "running",
      engineState: null, reason: null, error: null, lastReadAt: null, lastReadError: null, stopAcceptedAt: null,
      stopUnreadAt: null, endedAt: null, result: null,
    });
    await expect(storage.endRetestWatch("run-once",
      { state: "verdict", engineState: "completed", reason: null, error: null, endedAt: new Date(), result: null },
      { findingId: finding.id, findingPatch: { status: "fixed" }, check: { ...check("run-once"), findingId: finding.id } },
    )).rejects.toBeInstanceOf(DuplicateRetestCheck);
    expect((await storage.getFinding(finding.id))?.status, "the refused filing changed nothing").toBe("open");
    logged.mockRestore();
  });

  it("once the extra check is removed, the next open creates the index in the trigger's place", async () => {
    const dbPath = path.join(tempDir(path.join(os.tmpdir(), "athena-dup-checks-")), "athena.db");
    process.env.ATHENA_STORAGE = "sqlite";
    process.env.ATHENA_DB_PATH = dbPath;
    vi.resetModules();
    await noteDatabase();
    const first = await import("../server/db-sqlite");
    first.openDatabase();
    // As a database that broke the rule before it was kept: no index, and two checks for one run.
    first.sqlite.exec("DROP INDEX idx_checks_engine_run");
    const insert = first.sqlite.prepare("INSERT INTO finding_checks (id, finding_id, verdict, checked_at, engine_run_id) VALUES (?, 'f', 'closed', 1, 'run-twice')");
    insert.run("c1");
    insert.run("c2");
    await first.closeDatabase();

    const guards = (db: typeof first) =>
      (db.sqlite.prepare("SELECT name FROM sqlite_master WHERE tbl_name = 'finding_checks' AND name LIKE '%engine_run%' ORDER BY name").all() as Array<{ name: string }>)
        .map((one) => one.name);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.resetModules();
    await noteDatabase();
    const second = await import("../server/db-sqlite");
    second.openDatabase();
    expect(guards(second)).toEqual(["trg_checks_engine_run"]);
    second.sqlite.prepare("DELETE FROM finding_checks WHERE id = 'c2'").run();
    await second.closeDatabase();

    vi.resetModules();
    await noteDatabase();
    const third = await import("../server/db-sqlite");
    third.openDatabase();
    expect(third.openReport.duplicateEngineRunIds).toEqual([]);
    expect(guards(third)).toEqual(["idx_checks_engine_run"]);
    logged.mockRestore();
  });

  it("without duplicates, the unique index is created", async () => {
    const dbPath = path.join(tempDir(path.join(os.tmpdir(), "athena-dup-checks-")), "athena.db");
    process.env.ATHENA_STORAGE = "sqlite";
    process.env.ATHENA_DB_PATH = dbPath;
    vi.resetModules();
    await noteDatabase();
    const db = await import("../server/db-sqlite");
    db.openDatabase();
    expect(db.openReport.duplicateEngineRunIds).toEqual([]);
    const index = db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_checks_engine_run'").get();
    expect(index).toEqual({ name: "idx_checks_engine_run" });
  });
});
