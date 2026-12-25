import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";

import { TEST_ADMIN_PASSWORD } from "./test-admin";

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

const ROOT = path.resolve(__dirname, "..");
const made: string[] = [];
let out = "";

/** An engine that lists one live run, and says what stops it was sent. */
let stops: string[] = [];
const engine = http.createServer((req, res) => {
  const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(req.url ?? "")?.[1];
  if (abort !== undefined) stops.push(abort);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(req.url === "/api/scans/active" ? { active: [{ run_id: "run-live", target: "", kind: "scan", state: "running" }] } : { state: "aborting", status: "ok" }));
});

beforeAll(async () => {
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  const { options } = createRequire(__filename)(path.join(ROOT, "build-electron-server.cjs")) as { options: Record<string, unknown> };
  // Under node_modules, so the bundles find better-sqlite3 there, as dist/ does.
  out = fs.mkdtempSync(path.join(ROOT, "node_modules", ".athena-output-"));
  made.push(out);
  await build({ ...options, absWorkingDir: ROOT, logLevel: "silent", entryPoints: ["server/index-electron.ts"], outfile: path.join(out, "server-electron.cjs") });
  await build({ ...options, absWorkingDir: ROOT, logLevel: "silent", entryPoints: ["server/store-worker-main.ts"], outfile: path.join(out, "store-worker.cjs") });
  fs.mkdirSync(path.join(out, "public"));
  fs.writeFileSync(path.join(out, "public", "index.html"), "<!doctype html><title>the page</title>");
});
afterAll(() => {
  engine.closeAllConnections();
  engine.close();
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

/** A port nothing listens on now. */
function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = http.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

const running: ChildProcess[] = [];
afterEach(async () => {
  for (const child of running.splice(0)) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const gone = new Promise((done) => child.once("exit", done));
    // Its whole group: the server is `script`'s child in the terminal's case.
    try { if (process.platform === "win32") child.kill("SIGKILL"); else process.kill(-child.pid!, "SIGKILL"); } catch { /* gone already */ }
    child.stdout?.destroy();
    child.stderr?.destroy();
    await gone;
  }
});

interface Started { child: ChildProcess; port: number; ask: (method: string, where: string, body?: unknown, cookie?: string) => Promise<{ status: number; cookie: string }> }

/** The built server, its output given by `stdio`, or run by `under` in a terminal of its own. */
async function start(stdio: Array<"ignore" | "pipe" | number>, under?: (command: string) => string[]): Promise<Started> {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "athena-output-"));
  made.push(data);
  const port = await freePort();
  const env = {
    PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, HOME: data, NODE_ENV: "production", PORT: String(port), HOST: "127.0.0.1",
    ATHENA_DB_PATH: path.join(data, "athena.db"), SESSION_SECRET: process.env.SESSION_SECRET, ATHENA_INITIAL_ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
    ATHENA_ENGINE_URL: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "ce_op_test",
    // Set and too short to be used: a warning an operator must see, and the first thing the server says.
    ATHENA_FAILSAFE_SERVICE_TOKEN: "too-short",
  } as unknown as NodeJS.ProcessEnv;
  const server = path.join(out, "server-electron.cjs");
  const [command, ...args] = under ? under(`"${process.execPath}" "${server}"`) : [process.execPath, server];
  const child = spawn(command, args, { cwd: data, env, stdio: stdio as never, detached: process.platform !== "win32" });
  running.push(child);
  const ask: Started["ask"] = (method, where, body, cookie) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: where, agent: false, timeout: 15_000, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) } }, (res) => {
      res.resume();
      res.on("end", () => resolve({ status: res.statusCode ?? 0, cookie: (res.headers["set-cookie"]?.[0] ?? "").split(";")[0] }));
    });
    req.on("timeout", () => req.destroy(new Error(`${method} ${where} was not answered in 15 s`)));
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
  await vi.waitFor(async () => {
    if (child.exitCode !== null) throw new Error(`the server ended (${child.exitCode})`);
    expect((await ask("GET", "/health")).status).toBe(200);
  }, { timeout: 60_000, interval: 100 });
  return { child, port, ask };
}

/** Ordinary requests, with no session and no key: each is refused, and is a line of the server's output. */
async function flood({ ask }: Started, many: number, length = 40): Promise<void> {
  const where = `/api/${"x".repeat(length)}`;
  for (let sent = 0; sent < many; sent += 20) {
    for (const { status } of await Promise.all(Array.from({ length: 20 }, () => ask("GET", where)))) expect(status).toBe(401);
  }
}

/** Sign in, and engage the kill switch: its stop reaches the engine. */
async function killSwitch({ ask }: Started): Promise<void> {
  stops = [];
  const { status, cookie } = await ask("POST", "/api/auth/login", { username: "admin", password: TEST_ADMIN_PASSWORD });
  expect(status).toBe(200);
  expect((await ask("PATCH", "/api/ai-control", { killSwitchEnabled: true }, cookie)).status).toBe(200);
  await vi.waitFor(() => expect(stops).toContain("run-live"), { timeout: 15_000 });
}

const linux = process.platform === "linux";
const hasScript = linux && spawnSync("script", ["--version"]).status === 0;

describe("an output nobody reads", () => {
  it("a pipe: every request is answered, and the stop goes; what is kept is bounded, and what was dropped is said once it is read", async () => {
    const server = await start(["ignore", "pipe", "pipe"]);
    // 6 MB of lines: many times what is kept.
    await flood(server, 1_500, 4_000);
    await killSwitch(server);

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
    await killSwitch(server);
    expect(server.child.exitCode).toBeNull();
  });

  it.runIf(linux)("a log file on a full disk: the server starts and goes on, and so does the stop", async () => {
    const full = fs.openSync("/dev/full", "w");
    try {
      const server = await start(["ignore", full, full]);
      await flood(server, 100);
      await killSwitch(server);
      expect(server.child.exitCode).toBeNull();
    } finally {
      fs.closeSync(full);
    }
  });

  it.runIf(hasScript)("a terminal that is held: every request is answered, and the stop goes", async () => {
    // `script` gives the server a terminal of its own; stopped, it reads it no more, as a held one.
    const server = await start(["ignore", "ignore", "ignore"], (command) => ["script", "-qfc", command, "/dev/null"]);
    server.child.kill("SIGSTOP");
    try {
      await flood(server, 3_000);
      await killSwitch(server);
    } finally {
      server.child.kill("SIGCONT");
    }
  });
});
