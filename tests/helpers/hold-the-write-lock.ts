import Database from "better-sqlite3";

/**
 * How long a test waits for its turn at a database's write lock. The dashboard under test has writers of its own that a
 * test cannot see end: the checkpointer thread, about once a second for as long as the disk takes (server/db-sqlite.ts),
 * and the records of a kill switch's press, written after it is answered (server/routes.ts). One that would not wait at
 * all was refused by one of them once in some 65 to 90 tries.
 */
export const LOCK_TURN_MS = 5_000;

/**
 * Take the write lock of the database at `dbPath`, as a backup or another dashboard would, and hold it until the function
 * this answers with is called (again does nothing). Its turn is waited for, at most LOCK_TURN_MS, on this process's event
 * loop: the writers waited for are on threads of their own.
 */
export function holdTheWriteLock(dbPath: string): () => void {
  const lock = new Database(dbPath);
  try {
    lock.pragma(`busy_timeout = ${LOCK_TURN_MS}`);
    lock.exec("BEGIN IMMEDIATE");
  } catch (cause) {
    lock.close();
    throw cause;
  }
  return () => {
    if (!lock.open) return;
    try {
      lock.exec("ROLLBACK");
    } finally {
      lock.close();
    }
  };
}
