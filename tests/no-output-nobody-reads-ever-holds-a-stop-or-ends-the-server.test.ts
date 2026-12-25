import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";

import { killSwitch, start, type Started } from "./helpers/the-built-server";

/**
 * SAFETY: what this server writes is never waited for, and never ends it.
 *
 * It writes a line for every API request, whoever sends it. Node writes a line to
 * a terminal, and on Windows to a pipe, on the event loop, until it is taken: with
 * the terminal held (Ctrl-S, or a session left behind) 852 requests with no
 * session and no key stopped the loop, and no Stop, no pause and no kill switch
 * left this server after them. A line to a full disk, or to a pipe whose reader
 * had ended, ended the server; and an unread pipe on Linux kept every line in
 * memory, without a limit.
 *
 * The built server is started here as `npm start` starts it, with each of those as
 * its output. Ordinary requests are sent to it, and then the kill switch pressed,
 * whose stop must reach the engine.
 */

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

/** Ordinary requests, with no session and no key: each is refused, and is a line of the server's output. */
async function flood({ ask }: Started, many: number, length = 40): Promise<void> {
  const where = `/api/${"x".repeat(length)}`;
  for (let sent = 0; sent < many; sent += 20) {
    for (const { status } of await Promise.all(Array.from({ length: 20 }, () => ask("GET", where)))) expect(status).toBe(401);
  }
}

const linux = process.platform === "linux";
const hasScript = linux && spawnSync("script", ["--version"]).status === 0;

describe("an output nobody reads", () => {
  it("a pipe: every request is answered, and the stop goes; what is kept is bounded, and what was dropped is said once it is read", async () => {
    const server = await start(["ignore", "pipe", "pipe"]);
    // 6 MB of lines: many times what is kept.
    await flood(server, 1_500, 4_000);
    expect((await killSwitch(server)).status).toBe(200);

    let said = "";
    let warned = "";
    server.child.stdout!.setEncoding("utf8").on("data", (piece: string) => { said += piece; });
    server.child.stderr!.setEncoding("utf8").on("data", (piece: string) => { warned += piece; });
    await vi.waitFor(() => expect(said).toMatch(/\[output\] \d+ lines were not written/), { timeout: 30_000 });
    // What started first is still there: the server's first words, and the warning an operator must see.
    expect(said).toContain("[init] First run: created the admin account");
    expect(warned).toContain("ATHENA_FAILSAFE_SERVICE_TOKEN is set but is not used");
    expect(said.length, "nothing like what was written").toBeLessThan(1_000_000);
    // And it writes on: the next line comes as ever.
    await server.ask("GET", "/api/after-it-was-read");
    await vi.waitFor(() => expect(said).toMatch(/GET \S*\/after-it-was-read 401 \d+ms/), { timeout: 15_000 });
  });

  it("a pipe whose reader has ended: the server goes on, and so does the stop", async () => {
    const server = await start(["ignore", "pipe", "pipe"]);
    server.child.stdout!.destroy();
    server.child.stderr!.destroy();
    await flood(server, 100);
    expect((await killSwitch(server)).status).toBe(200);
    expect(server.child.exitCode).toBeNull();
  });

  it.runIf(linux)("a log file on a full disk: the server starts and goes on, and so does the stop", async () => {
    const full = fs.openSync("/dev/full", "w");
    try {
      const server = await start(["ignore", full, full]);
      await flood(server, 100);
      expect((await killSwitch(server)).status).toBe(200);
      expect(server.child.exitCode).toBeNull();
    } finally {
      fs.closeSync(full);
    }
  });

  it.runIf(hasScript)("a terminal that is held: every request is answered, and the stop goes", async () => {
    // `script` gives the server a terminal of its own; stopped, it reads it no more, as a held one.
    const server = await start(["ignore", "ignore", "ignore"], { under: (node, file) => ["script", "-qfc", `"${node}" "${file}"`, "/dev/null"] });
    server.child.kill("SIGSTOP");
    try {
      await flood(server, 3_000);
      expect((await killSwitch(server)).status).toBe(200);
    } finally {
      server.child.kill("SIGCONT");
    }
  });
});
