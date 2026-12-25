import { afterAll, afterEach, beforeAll, expect, vi } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";

import { TEST_ADMIN_PASSWORD } from "../test-admin";

/**
 * The built server, started as `npm start` starts it, for a test of what it does
 * with an output, a disk or a process of its own; and an engine that lists one live
 * run and says what stops it was sent. A file that imports this has the server built
 * before its tests, and every server it started ended after each.
 */

const ROOT = path.resolve(__dirname, "../..");
const made: string[] = [];
let out = "";

/** The run the engine lists, and the stops it was sent (emptied by `killSwitch`). */
export const LIVE_RUN = "run-live";
export let stops: string[] = [];
const engine = http.createServer((req, res) => {
  const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(req.url ?? "")?.[1];
  if (abort !== undefined) stops.push(abort);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(req.url === "/api/scans/active" ? { active: [{ run_id: LIVE_RUN, target: "", kind: "scan", state: "running" }] } : { state: "aborting", status: "ok" }));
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

export interface Answer { status: number; cookie: string; body: string }
export interface Started { child: ChildProcess; port: number; data: string; ask: (method: string, where: string, body?: unknown, cookie?: string) => Promise<Answer> }

/** A directory for a server's database, removed when the file's tests are done. */
export function newData(): string {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "athena-built-server-"));
  made.push(data);
  return data;
}

/** The built server, its output given by `stdio`, over the database in `data`; run by `under`, when it is given, which makes a command of one. */
export async function start(
  stdio: Array<"ignore" | "pipe" | number>, { under, data = newData() }: { under?: (node: string, server: string) => string[]; data?: string } = {},
): Promise<Started> {
  const port = await freePort();
  const env = {
    PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, HOME: data, NODE_ENV: "production", PORT: String(port), HOST: "127.0.0.1",
    ATHENA_DB_PATH: path.join(data, "athena.db"), SESSION_SECRET: process.env.SESSION_SECRET, ATHENA_INITIAL_ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
    ATHENA_ENGINE_URL: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "ce_op_test",
    // Set and too short to be used: a warning an operator must see, and the first thing the server says.
    ATHENA_FAILSAFE_SERVICE_TOKEN: "too-short",
  } as unknown as NodeJS.ProcessEnv;
  const server = path.join(out, "server-electron.cjs");
  const [command, ...args] = under ? under(process.execPath, server) : [process.execPath, server];
  const child = spawn(command, args, { cwd: data, env, stdio: stdio as never, detached: process.platform !== "win32" });
  running.push(child);
  const ask: Started["ask"] = (method, where, body, cookie) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: where, agent: false, timeout: 15_000, headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) } }, (res) => {
      let text = "";
      res.setEncoding("utf8").on("data", (piece: string) => { text += piece; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, cookie: (res.headers["set-cookie"]?.[0] ?? "").split(";")[0], body: text }));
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
  return { child, port, data, ask };
}

/** The admin's password once `setPassword` has changed the one of the first run. */
export const NEXT_PASSWORD = `${TEST_ADMIN_PASSWORD}-changed`;

/** Set the admin's password, as its first sign-in asks: until then it may only send stops. */
export async function setPassword(server: Started): Promise<void> {
  const { status, body } = await server.ask("POST", "/api/auth/change-password", { currentPassword: TEST_ADMIN_PASSWORD, newPassword: NEXT_PASSWORD }, await signIn(server));
  expect(status, body).toBe(200);
}

/** Sign in as the admin; the session's cookie. */
export async function signIn({ ask }: Started, password = TEST_ADMIN_PASSWORD): Promise<string> {
  const { status, cookie, body } = await ask("POST", "/api/auth/login", { username: "admin", password });
  expect(status, body).toBe(200);
  return cookie;
}

/** Engage the kill switch, signed in now or as `cookie`: its stop reaches the engine. What the switch answered. */
export async function killSwitch(server: Started, cookie?: string): Promise<Answer> {
  const session = cookie ?? await signIn(server);
  stops = [];
  const answer = await server.ask("PATCH", "/api/ai-control", { killSwitchEnabled: true }, session);
  await vi.waitFor(() => expect(stops).toContain(LIVE_RUN), { timeout: 15_000 });
  return answer;
}
