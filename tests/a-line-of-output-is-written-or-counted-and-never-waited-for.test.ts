import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";

import { MOST_KEPT, Output } from "../server/output";

/**
 * How a line of this server's output is kept (server/output.ts): in the order it
 * was written, given to one write at a time, never waited for; past what is kept,
 * dropped and counted, with the count said in its place; and lost to no write that
 * failed. And how a process that writes that way ends: with its last words written,
 * or, where nobody takes them, all the same.
 */

/** An output whose writes this test answers: each `take` lets the write in flight have so many bytes, or fail. */
function held() {
  const got: Buffer[] = [];
  let inFlight: { piece: Buffer; done: (cause: Error | null, written: number) => void } | null = null;
  let most = 0;
  let now = Date.parse("2026-12-25T10:00:00Z");
  const output = new Output(9, (_fd, piece, done) => {
    expect(inFlight, "one write at a time").toBeNull();
    inFlight = { piece, done };
    most = Math.max(most, piece.byteLength);
  }, () => now);
  const take = (bytes = Number.POSITIVE_INFINITY) => {
    const one = inFlight;
    if (one === null) return false;
    inFlight = null;
    const written = Math.min(bytes, one.piece.byteLength);
    got.push(one.piece.subarray(0, written));
    one.done(null, written);
    return true;
  };
  return {
    output, take, most: () => most, tick: (ms: number) => { now += ms; },
    line: (text: string) => output.line(Buffer.from(`${text}\n`)),
    fail: (code: string) => { const one = inFlight!; inFlight = null; one.done(Object.assign(new Error(code), { code }), 0); },
    waits: () => inFlight === null,
    all: () => { while (take()) { /* the next is given at once */ } return Buffer.concat(got).toString().split("\n").slice(0, -1); },
  };
}

describe("a line of output", () => {
  it("is written in its order, whatever part of each write is taken", () => {
    const one = held();
    const lines = Array.from({ length: 50 }, (_, i) => `line ${i} ${"é".repeat(i)}`);
    for (const line of lines) one.line(line);
    for (let i = 0; i < 40; i += 1) one.take(7);
    expect(one.all()).toEqual(lines);
  });

  it("is kept up to a bound; past it, counted, with the count in its place and what came first still there", () => {
    const one = held();
    const text = "x".repeat(100);
    for (let i = 0; i < 20_000; i += 1) one.line(`${i} ${text}`);
    one.tick(60_000);
    one.take();
    one.line("after there was room");
    const lines = one.all();
    expect(lines.slice(0, 3).map((line) => Number(line.split(" ")[0]))).toEqual([0, 1, 2]);
    const kept = lines.length - 2;
    expect(kept * 170, "within the bound").toBeLessThanOrEqual(MOST_KEPT * 1.05);
    expect(lines.at(-2)).toBe(`[output] ${20_000 - kept} lines were not written here, from 2026-12-25T10:00:00.000Z to 2026-12-25T10:01:00.000Z: nothing was taking this output`);
    expect(lines.at(-1)).toBe("after there was room");
    expect(one.most(), "never one great write").toBeLessThanOrEqual(64 * 1024);
  });

  it("the count is said when there is room though nothing more is written", () => {
    const one = held();
    for (let i = 0; i < 5_000; i += 1) one.line("y".repeat(100));
    expect(one.all().at(-1)).toMatch(/^\[output\] \d+ lines were not written here/);
  });

  it("many empty lines are bounded too, and one very long one is cut and says so", () => {
    const many = held();
    for (let i = 0; i < 100_000; i += 1) many.line("");
    expect(many.all().length).toBeLessThan(MOST_KEPT / 60);
    const long = held();
    long.line("z".repeat(1_000_000));
    const [line] = long.all();
    expect(line.length).toBeLessThan(17_000);
    expect(line).toMatch(/\.\.\. \(\d+ more bytes were not written\)$/);
  });

  it.each(["ENOSPC", "EPIPE", "EIO", "EBADF", "EAGAIN"])("a write that fails (%s) loses nothing, throws nothing and is tried again, less and less often", (code) => {
    vi.useFakeTimers();
    try {
      const one = held();
      one.line("first");
      const waits: number[] = [];
      for (let i = 0; i < 8; i += 1) {
        one.fail(code);
        one.line(`while it fails ${i}`);
        let waited = 0;
        while (one.waits()) { vi.advanceTimersByTime(10); waited += 10; }
        waits.push(waited);
      }
      expect(waits[0]).toBeLessThanOrEqual(60);
      expect(waits.at(-1)!).toBeGreaterThanOrEqual(1_000);
      expect(one.all()).toEqual(["first", ...Array.from({ length: 8 }, (_, i) => `while it fails ${i}`)]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a process that writes so, as it ends", () => {
  let dir = "";
  beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "athena-last-words-")); });
  afterAll(() => { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

  async function run(body: string, read: boolean): Promise<{ code: number | null; signal: string | null; out: string; err: string }> {
    const file = path.join(dir, `ends-${read}.cjs`);
    await build({
      stdin: { contents: `import { takeTheOutput } from "./server/output";\ntakeTheOutput();\n${body}`, resolveDir: path.resolve(__dirname, ".."), loader: "ts" },
      bundle: true, platform: "node", format: "cjs", outfile: file, logLevel: "silent",
    });
    const child = spawn(process.execPath, [file], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    if (read) {
      child.stdout.on("data", (piece) => { out += String(piece); });
      child.stderr.on("data", (piece) => { err += String(piece); });
    }
    const ended = await new Promise<{ code: number | null; signal: string | null }>((done) => child.once(read ? "close" : "exit", (code, signal) => done({ code, signal })));
    child.stdout.destroy();
    child.stderr.destroy();
    return { ...ended, out, err };
  }

  it("says all of its last words, and keeps its exit code", async () => {
    const { code, out, err } = await run('for (let i = 0; i < 300; i += 1) console.log("line", i);\nconsole.error("why it ends"); console.error("and what to do");\nprocess.exit(3);', true);
    expect(code).toBe(3);
    expect(out.split("\n").filter(Boolean).length).toBe(300);
    expect(err).toBe("why it ends\nand what to do\n");
  });

  it("ends though nobody takes them: it does not stay behind, answering nothing", async () => {
    const { code, signal } = await run('for (let i = 0; i < 40; i += 1) console.log("x".repeat(15_000));\nsetTimeout(() => process.exit(3), 1_000);', false);
    expect(code === 3 || signal === "SIGKILL" || code === 1, `${code} ${signal}`).toBe(true);
  }, 30_000);
});
