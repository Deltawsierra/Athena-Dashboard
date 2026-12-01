// A stalled disk, in the store's worker thread (tests/helpers/held-store.ts):
// every statement this thread runs (a statement's run, get, all or iterate, a
// database's exec) waits, before it runs, until the time in the shared cell
// has passed. As each starts to wait it says so, and once it has run, how long
// it was held, on the held store's channel. A flag in the cell ends the thread
// while a statement is held, as a crash would; a time beside it makes that
// thread take at least so long to end once it has said it is exiting, as one
// does whose ending closes its database and waits for its checkpointer thread
// to stop mid-checkpoint (held-store.ts endTheStoreThread).
import { workerData, BroadcastChannel, Worker } from "worker_threads";
import { createRequire } from "module";
import fs from "fs";
import os from "os";
import path from "path";

const require = createRequire(import.meta.url);
const Database = require("better-sqlite3");

const { shared, channel: name } = workerData.held;
const until = new Float64Array(shared, 0, 1);
const flags = new Int32Array(shared, 8, 3);
const channel = new BroadcastChannel(name);
channel.unref();

/**
 * Make this thread's ending take at least `ms`: a thread of its own, in a
 * native call that does not return for `ms` (a child process it waits on,
 * synchronously, as a checkpoint waits on the disk), which a thread's ending
 * waits for, as it waits for its checkpointer thread to stop. A thread's
 * ending can stop JavaScript, not a native call, so it waits. This answers
 * once the child has started: the thread is then in the call, certainly.
 */
const holdTheEnding = (ms) => {
  const marker = path.join(os.tmpdir(), `athena-ending-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const child = `require("fs").writeFileSync(${JSON.stringify(marker)}, ""); setTimeout(() => {}, ${ms});`;
  new Worker(`require("child_process").spawnSync(process.execPath, ["-e", ${JSON.stringify(child)}], { stdio: "ignore" });`, { eval: true });
  const deadline = Date.now() + 20_000;
  while (!fs.existsSync(marker)) {
    if (Date.now() > deadline) throw new Error("the thread that holds the ending did not start within 20 s");
    Atomics.wait(flags, 2, ms, 5);
  }
  fs.rmSync(marker, { force: true });
};

const hold = (sql) => {
  const startedAt = Date.now();
  if (startedAt >= until[0]) return;
  channel.postMessage({ holding: true });
  while (Date.now() < until[0]) {
    if (Atomics.load(flags, 1) === 1) {
      Atomics.store(flags, 1, 0);
      const endingTakesMs = Atomics.load(flags, 2);
      if (endingTakesMs > 0) holdTheEnding(endingTakesMs);
      channel.postMessage({ exiting: Date.now() });
      process.exit(1);
    }
    Atomics.wait(flags, 0, 0, Math.max(1, until[0] - Date.now()));
  }
  channel.postMessage({ held: { startedAt, heldMs: Date.now() - startedAt, sql: String(sql).slice(0, 80), thread: "store" } });
};

const probe = new Database(":memory:");
const statement = Object.getPrototypeOf(probe.prepare("select 1"));
probe.close();
for (const name of ["run", "get", "all", "iterate"]) {
  const original = statement[name];
  statement[name] = function (...args) {
    hold(this.source);
    return original.apply(this, args);
  };
}
const exec = Database.prototype.exec;
Database.prototype.exec = function (source) {
  hold(source);
  return exec.call(this, source);
};
