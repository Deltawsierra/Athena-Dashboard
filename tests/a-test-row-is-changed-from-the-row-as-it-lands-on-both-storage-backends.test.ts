import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import type { IStorage } from "../server/storage";
import { noteDatabase, releaseAndRemove } from "./helpers/databases-in-use";
import { LOCK_TURN_MS } from "./helpers/hold-the-write-lock";

/**
 * `updateTestWith` -- how a scan row's findings are written by the writers
 * that run beside each other (the live poll, a Stop's mirror, the collect
 * watch; tests/two-writes-to-a-scan-row-never-drop-each-others-findings.test.ts)
 * -- behaves the same on both storage backends:
 *
 *   - the change is handed the row as it is when the write lands, so two
 *     writers that each set their own field, started together, both stand;
 *   - a change that answers null writes nothing and answers the row as it is;
 *   - a row that is not there is answered undefined, and nothing is asked;
 *   - the row held in memory for a Stop (peekTest) is the row written;
 *   - and on SQLite, a write another connection -- another dashboard on the
 *     file -- holds the lock for is waited out off the event loop, and is in
 *     the row the change is handed once it commits.
 */

/** The temporary directories this file made, each removed when the file is done -- passed or failed. Only these. */
const madeDirs: string[] = [];
afterAll(async () => {
  await releaseAndRemove(madeDirs);
});

const BACKENDS: Array<{ name: string; open: () => Promise<{ storage: IStorage; dbPath: string | null }> }> = [
  {
    name: "memory",
    open: async () => {
      const { MemStorage } = await import("../server/storage");
      return { storage: new MemStorage(), dbPath: null };
    },
  },
  {
    name: "sqlite",
    open: async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "athena-row-change-"));
      madeDirs.push(dir);
      const dbPath = path.join(dir, "athena.db");
      process.env.ATHENA_DB_PATH = dbPath;
      vi.resetModules();
      await noteDatabase();
      return { storage: (await import("../server/storage-sqlite")).storage, dbPath };
    },
  },
];

const findingsOf = (row: { findings: unknown } | undefined) => (row?.findings ?? {}) as Record<string, unknown>;

describe.each(BACKENDS)("a test row changed from the row as it lands, on the $name backend", ({ open }) => {
  let storage: IStorage;
  let clientId = "";

  beforeAll(async () => {
    ({ storage } = await open());
    clientId = (await storage.createClient({ name: "Rows", company: "Rows Co", email: "r@r.test" })).id;
  });

  const aRow = () => storage.createTest({ clientId, testType: "penetration_test", status: "running", findings: { runId: "run-1" } });

  it("hands the change the row as it is when it lands: two writers started together each keep their field", async () => {
    const { id } = await aRow();
    const [first, second] = await Promise.all([
      storage.updateTestWith(id, (row) => ({ findings: { ...findingsOf(row), backendMirror: { mirrored: true } } })),
      storage.updateTestWith(id, (row) => ({ findings: { ...findingsOf(row), backend: { status: "stopped" } }, status: "aborted" })),
    ]);
    expect(findingsOf(first)).toEqual({ runId: "run-1", backendMirror: { mirrored: true } });
    expect(findingsOf(second)).toEqual({ runId: "run-1", backendMirror: { mirrored: true }, backend: { status: "stopped" } });
    const row = await storage.getTest(id);
    expect(row?.status).toBe("aborted");
    expect(findingsOf(row)).toEqual({ runId: "run-1", backendMirror: { mirrored: true }, backend: { status: "stopped" } });
  });

  it("hands the change a write made after the caller's own read", async () => {
    const { id } = await aRow();
    const read = await storage.getTest(id);
    await storage.updateTest(id, { findings: { ...findingsOf(read), backend: { status: "completed" } } });
    const seen: unknown[] = [];
    await storage.updateTestWith(id, (row) => {
      seen.push(row.findings);
      return { findings: { ...findingsOf(row), backendMirror: { mirrored: false } } };
    });
    expect(seen).toEqual([{ runId: "run-1", backend: { status: "completed" } }]);
    expect(findingsOf(await storage.getTest(id))).toEqual({ runId: "run-1", backend: { status: "completed" }, backendMirror: { mirrored: false } });
  });

  it("writes nothing for a change that answers null, and answers the row as it is", async () => {
    const { id } = await aRow();
    const answered = await storage.updateTestWith(id, () => null);
    expect(answered?.id).toBe(id);
    expect(answered?.status).toBe("running");
    expect(findingsOf(answered)).toEqual({ runId: "run-1" });
    expect(findingsOf(await storage.getTest(id))).toEqual({ runId: "run-1" });
  });

  it("answers undefined for a row that is not there, and asks nothing", async () => {
    const change = vi.fn(() => ({ status: "aborted" }));
    expect(await storage.updateTestWith("no-such-test", change)).toBeUndefined();
    expect(change).not.toHaveBeenCalled();
  });

  // As on the event loop, where the read, the change and the write were one step made when it was called: a call
  // made after it -- in the same turn, before it is answered -- sees what it wrote (server/store-client.ts, the line).
  it("a read made right after the change was called, before it is answered, reads the row it wrote", async () => {
    const { id } = await aRow();
    const writing = storage.updateTestWith(id, (row) => ({ findings: { ...findingsOf(row), backendMirror: { mirrored: true } } }));
    const read = storage.getTest(id);
    await writing;
    expect(findingsOf(await read)).toEqual({ runId: "run-1", backendMirror: { mirrored: true } });
  });

  it("leaves the row a Stop finds from memory (peekTest) as written", async () => {
    const { id } = await aRow();
    await storage.updateTestWith(id, (row) => ({ status: "aborted", findings: { ...findingsOf(row), backendMirror: { mirrored: true } } }));
    expect(storage.peekTest(id)?.status).toBe("aborted");
    expect(findingsOf(storage.peekTest(id))).toEqual({ runId: "run-1", backendMirror: { mirrored: true } });
  });
});

describe("a test row changed from the row as it lands, with another dashboard on the SQLite file", () => {
  let storage: IStorage;
  let dbPath = "";
  let clientId = "";

  beforeAll(async () => {
    const opened = await BACKENDS[1].open();
    storage = opened.storage;
    dbPath = opened.dbPath!;
    clientId = (await storage.createClient({ name: "Shared", company: "Shared Co", email: "s@s.test" })).id;
  });

  const aRow = () => storage.createTest({ clientId, testType: "penetration_test", status: "running", findings: { runId: "run-1" } });

  it("waits out another connection's write lock off the event loop, and hands the change the row that connection committed", async () => {
    const { id } = await aRow();
    const other = new Database(dbPath);
    try {
      other.pragma(`busy_timeout = ${LOCK_TURN_MS}`);
      // Another dashboard on the file writes the row's record and holds the lock.
      other.exec("BEGIN IMMEDIATE");
      other.prepare("UPDATE tests SET findings = ? WHERE id = ?").run(JSON.stringify({ runId: "run-1", backend: { status: "stopped" } }), id);
      let settled = false;
      const pending = storage.updateTestWith(id, (row) => ({ findings: { ...findingsOf(row), backendMirror: { mirrored: true } } }))
        .finally(() => { settled = true; });
      // The loop turns while the lock is held -- a timer fires -- and the write waits: nothing here waits on the lock on the loop.
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(settled, "the write landed while another connection held the lock").toBe(false);
      other.exec("COMMIT");
      const written = await pending;
      expect(findingsOf(written)).toEqual({ runId: "run-1", backend: { status: "stopped" }, backendMirror: { mirrored: true } });
      expect(findingsOf(await storage.getTest(id))).toEqual({ runId: "run-1", backend: { status: "stopped" }, backendMirror: { mirrored: true } });
    } finally {
      if (other.inTransaction) other.exec("ROLLBACK");
      other.close();
    }
  });

  // The change runs on the event loop and the store's thread writes it only if the row is still the one the change
  // was worked out from (server/store-client.ts updateTestWith: compare and swap). A write that skipped the compare
  // would write the change over another dashboard's, made between the read and the write.
  it("another connection changes the row between the read and the write: the change is worked out again, from the row that connection wrote, and both stand", async () => {
    const { id } = await aRow();
    const other = new Database(dbPath);
    try {
      // The checkpointer thread takes the write lock for a moment once a second: this connection waits that out.
      other.pragma("busy_timeout = 5000");
      const seen: unknown[] = [];
      const written = await storage.updateTestWith(id, (row) => {
        seen.push(row.findings);
        // Between this read and its write, another dashboard writes the row's record.
        if (seen.length === 1) {
          other.prepare("UPDATE tests SET findings = ? WHERE id = ?").run(JSON.stringify({ runId: "run-1", backend: { status: "stopped" } }), id);
        }
        return { findings: { ...findingsOf(row), backendMirror: { mirrored: true } } };
      });
      expect(seen).toEqual([{ runId: "run-1" }, { runId: "run-1", backend: { status: "stopped" } }]);
      expect(findingsOf(written)).toEqual({ runId: "run-1", backend: { status: "stopped" }, backendMirror: { mirrored: true } });
      expect(findingsOf(await storage.getTest(id))).toEqual({ runId: "run-1", backend: { status: "stopped" }, backendMirror: { mirrored: true } });
      expect(findingsOf(storage.peekTest(id))).toEqual({ runId: "run-1", backend: { status: "stopped" }, backendMirror: { mirrored: true } });
    } finally {
      other.close();
    }
  });

  it("another connection changes the row every time it is read: after a bounded number of tries nothing is written, and the write is refused", async () => {
    const { STORE_CHANGE_TRIES } = await import("../server/store-client");
    const { id } = await aRow();
    const other = new Database(dbPath);
    try {
      other.pragma("busy_timeout = 5000");
      let tries = 0;
      await expect(storage.updateTestWith(id, (row) => {
        tries += 1;
        other.prepare("UPDATE tests SET findings = ? WHERE id = ?").run(JSON.stringify({ runId: "run-1", elsewhere: tries }), id);
        return { findings: { ...findingsOf(row), backendMirror: { mirrored: true } } };
      })).rejects.toThrow(/changed by another writer/);
      expect(tries).toBe(STORE_CHANGE_TRIES);
      expect(findingsOf(await storage.getTest(id))).toEqual({ runId: "run-1", elsewhere: STORE_CHANGE_TRIES });
    } finally {
      other.close();
    }
  });
});

describe("a full disk refuses every write of a test row", () => {
  it("the stop tests' full-disk helper refuses every storage call that writes a test row, updateTestWith included", async () => {
    // tests/a-failed-write-never-holds-back-or-hides-a-stop.test.ts diskFull(): a write method it leaves out
    // still lands on a "full" disk, and its stops are then proven against a disk that is not full.
    const source = fs.readFileSync(path.join(__dirname, "a-failed-write-never-holds-back-or-hides-a-stop.test.ts"), "utf8");
    const helper = /async function diskFull\(\)[\s\S]*?for \(const write of \[([^\]]*)\] as const\)/.exec(source);
    expect(helper, "the full-disk helper was not found").not.toBeNull();
    const refused = Array.from(helper![1].matchAll(/"([A-Za-z]+)"/g), (one) => one[1]);
    const { MemStorage } = await import("../server/storage");
    const writesATestRow = Object.getOwnPropertyNames(MemStorage.prototype).filter((name) => /^(create|update|delete)Test(With)?$/.test(name));
    expect(writesATestRow.sort()).toEqual(["createTest", "deleteTest", "updateTest", "updateTestWith"]);
    for (const name of writesATestRow) expect(refused, `diskFull() does not refuse ${name}`).toContain(name);
  });
});
