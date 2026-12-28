/**
 * What this server writes to its output -- its log -- written off the event loop,
 * bounded, and never able to end the server.
 *
 * SAFETY: every Stop is answered on the event loop, and a line is written there
 * for every API request, whoever sends it. Node writes a line to a terminal, and
 * on Windows to a pipe, on the loop until it is taken: a terminal held with Ctrl-S,
 * or left behind by its session, stopped the loop after a few hundred requests
 * with no session and no key, and no stop left this server after them. A log file
 * on a full disk, or a pipe whose reader had ended, ended the server at its next
 * line. And an unread pipe on Linux was kept in memory, every line, with no limit.
 *
 * So process.stdout and process.stderr are replaced, before anything is written
 * (boot-output.ts), and everything that writes -- console, a worker thread's
 * console, a library -- writes to a queue instead:
 *
 *   - the queue is written by the thread pool, one write at a time for each
 *     stream, so an output that takes nothing holds one of its threads and
 *     nothing else (the pool is 16 threads: boot-uv.ts);
 *   - it holds MOST_KEPT bytes. What does not fit is dropped and counted, and the
 *     count is said, in its place, once there is room. What was written first is
 *     kept, so the warnings of a start-up are there for whoever reads it later;
 *   - a write that fails loses nothing and ends nothing: it is tried again, less
 *     and less often, as a disk with room again or a terminal that is back takes it.
 *
 * tests/no-output-nobody-reads-ever-holds-a-stop-or-ends-the-server.test.ts
 */
import fs from "node:fs";
import { Writable } from "node:stream";
import tty from "node:tty";

/** The most of one stream that is kept unwritten. */
export const MOST_KEPT = 256 * 1024;
/** The most of one line that is kept; and the most given to one write. */
const MOST_OF_A_LINE = 16 * 1024;
const MOST_AT_ONCE = 64 * 1024;
/** What a line costs beside its bytes, so that many empty ones are bounded too. */
const COST_OF_A_LINE = 64;
/** The first wait before a failed write is tried again; each failure doubles it, up to the most. */
const RETRY_MS = 50;
const RETRY_MOST_MS = 30_000;
/** The most for one refused because it is full just now (EAGAIN). */
const RETRY_FULL_MOST_MS = 1_000;
/** A write that takes longer than this is one that nobody is reading (last). */
const STUCK_MS = 250;

type Write = (fd: number, piece: Buffer, done: (cause: Error | null, written: number) => void) => void;

/** One output: its queue, and the one write of it in flight. */
export class Output {
  private kept: Buffer[] = [];
  private cost = 0;
  private dropped = 0;
  private droppedSince: Date | null = null;
  /** The write in flight: when it was given to the pool, and how many of the kept lines it holds. */
  private writing: { since: number; lines: number } | null = null;
  /** A write failed, and is waited with before it is tried again. */
  private waiting = false;
  private retryMs = RETRY_MS;

  constructor(
    private readonly fd: number,
    private readonly write: Write = (to, piece, done) => fs.write(to, piece, 0, piece.byteLength, null, done),
    private readonly now: () => number = Date.now,
  ) {}

  /** Keep a line to be written; or count it, when there is no room. Never waits, never throws. */
  line(text: Buffer): void {
    const line = text.byteLength <= MOST_OF_A_LINE ? text
      : Buffer.concat([text.subarray(0, MOST_OF_A_LINE), Buffer.from(`... (${text.byteLength - MOST_OF_A_LINE} more bytes were not written)\n`)]);
    if (this.cost + line.byteLength + COST_OF_A_LINE > MOST_KEPT) {
      this.dropped += 1;
      this.droppedSince ??= new Date(this.now());
      return;
    }
    this.sayDropped();
    this.keep(line);
    this.next();
  }

  /** The count of what was dropped, in its place among what was not. */
  private sayDropped(): void {
    if (this.dropped === 0) return;
    const many = this.dropped === 1 ? "1 line was" : `${this.dropped} lines were`;
    this.keep(Buffer.from(
      `[output] ${many} not written here, from ${this.droppedSince?.toISOString()} to ${new Date(this.now()).toISOString()}: nothing was taking this output\n`,
    ));
    this.dropped = 0;
    this.droppedSince = null;
  }

  private keep(line: Buffer): void {
    this.kept.push(line);
    this.cost += line.byteLength + COST_OF_A_LINE;
  }

  /** Write what is kept, off the loop, unless a write is in flight or one that failed is waited with. */
  private next(): void {
    if (this.writing !== null || this.waiting) return;
    if (this.kept.length === 0) {
      if (this.dropped === 0) return;
      this.sayDropped();
    }
    let size = 0;
    let lines = 0;
    while (lines < this.kept.length && (lines === 0 || size + this.kept[lines].byteLength <= MOST_AT_ONCE)) size += this.kept[lines++].byteLength;
    const piece = lines === 1 ? this.kept[0] : Buffer.concat(this.kept.slice(0, lines), size);
    this.writing = { since: this.now(), lines };
    this.write(this.fd, piece, (cause, written) => {
      this.writing = null;
      if (cause !== null) {
        // Nothing of it was taken: it stays the first to be written.
        const wait = this.retryMs;
        this.retryMs = Math.min(wait * 2, (cause as NodeJS.ErrnoException).code === "EAGAIN" ? RETRY_FULL_MOST_MS : RETRY_MOST_MS);
        this.waiting = true;
        setTimeout(() => { this.waiting = false; this.next(); }, wait).unref();
        return;
      }
      this.retryMs = RETRY_MS;
      this.taken(written);
      this.next();
    });
  }

  /** The first `bytes` of what is kept were written. */
  private taken(bytes: number): void {
    let left = bytes;
    let lines = 0;
    while (lines < this.kept.length && left >= this.kept[lines].byteLength) {
      left -= this.kept[lines].byteLength;
      this.cost -= this.kept[lines].byteLength + COST_OF_A_LINE;
      lines += 1;
    }
    this.kept.splice(0, lines);
    if (left > 0) {
      this.kept[0] = this.kept[0].subarray(left);
      this.cost -= left;
    }
  }

  /** Whether nothing is kept and no write is in flight. */
  isOut(): boolean {
    return this.writing === null && this.kept.length === 0;
  }

  /**
   * The process is ending: write what is kept, now. Answers false when a write has
   * been taking too long to come back: nobody is reading, and one more would never
   * come back either.
   */
  last(): boolean {
    if (this.writing !== null && this.now() - this.writing.since > STUCK_MS) return false;
    this.sayDropped();
    // The write in flight is made by a thread of the pool, and comes before the rest: it is given
    // a moment, for nothing can be heard of it here.
    if (this.writing !== null && this.kept.length > this.writing.lines) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    try {
      // It is finished as the process ends; the rest goes here.
      for (const line of this.kept.splice(this.writing?.lines ?? 0)) fs.writeSync(this.fd, line);
    } catch {
      // An output that takes nothing is no reason to stay.
    }
    return true;
  }
}

/** process.stdout or process.stderr as the rest of the process has it: whatever is written is kept to be written, at once. */
function streamOf(output: Output, fd: number): Writable {
  const stream = new Writable({
    write(piece: Buffer, _encoding, done) {
      output.line(piece);
      done();
    },
    // Nothing that is done to it closes the output, as nothing closes Node's own.
    destroy(_cause, done) { done(null); },
  });
  return Object.assign(stream, { fd, isTTY: tty.isatty(fd) });
}

let taken: Output[] = [];

/** Write what is kept of both outputs now, as a process that ends does: false when nothing is taking one of them. */
export function writeWhatIsLeft(): boolean {
  return taken.map((output) => output.last()).every(Boolean);
}

/**
 * Do `then` once every line kept so far is out, or after `mostMs`. For an end by a signal: it
 * takes the process at once, and with it a write that a thread of the pool has not made yet.
 */
export function onceWritten(then: () => void, mostMs = 250): void {
  const ends = Date.now() + mostMs;
  const look = () => {
    if (!taken.every((output) => output.isOut()) && Date.now() < ends) return void setTimeout(look, 5);
    writeWhatIsLeft();
    then();
  };
  look();
}

/**
 * From here on, everything this process and its worker threads write to stdout and
 * stderr is kept and written off the event loop. Called once, by the entry points,
 * before anything is written.
 */
export function takeTheOutput(): void {
  const outputs = [["stdout", 1], ["stderr", 2]] as const;
  taken = outputs.map(([name, fd]) => {
    const output = new Output(fd);
    const stream = streamOf(output, fd);
    Object.defineProperty(process, name, { configurable: true, enumerable: true, get: () => stream });
    // A console that has written already keeps the stream it wrote to (the desktop app's main process).
    (console as unknown as Record<string, unknown>)[`_${name}`] = stream;
    return output;
  });
  process.once("exit", () => {
    // SAFETY: Node waits for the pool as it ends, and one of its threads is in a write that never comes back: the
    // process would stay, answering nothing, and whatever starts it again would wait for it.
    if (!writeWhatIsLeft()) process.kill(process.pid, "SIGKILL");
  });
}
