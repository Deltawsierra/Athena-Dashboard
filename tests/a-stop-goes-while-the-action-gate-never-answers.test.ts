import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "child_process";
import dns from "dns";
import fs from "fs";
import http from "http";
import type { AddressInfo } from "net";
import path from "path";
import request from "supertest";

import { makeApp, TEST_ADMIN_PASSWORD } from "./helpers";
import { controlPlaneStandIn, newServiceToken, type ControlPlaneStandIn } from "./helpers/control-plane-stand-in";
import { REVIEW_KEY, actionGateStandIn } from "./helpers/action-gate";

/**
 * SAFETY: the read of the approvals a stop cancelled (server/action-gate.ts) is on no
 * stop's path. While the gate takes the read and never answers, or its name is never
 * looked up, a scan's Stop, the kill switch and a pause each go at once.
 *
 * The page asks for the list once, on opening; presses share the read under way, so it
 * holds one of the browser's connections at most, for five seconds. The browser's pool is
 * stood in for by an http.Agent of six sockets (Chromium's per-origin limit over HTTP/1.1)
 * and the read goes through it first. The engine runs in a process of its own, so when a
 * stop arrives is measured by a clock this process's event loop cannot hold up, as in
 * a-stop-goes-while-a-scope-read-hangs-fails-or-answers-nonsense.test.ts.
 */

/** A stop reaches the engine, or the control plane, within this many ms of the press. */
const STOP_BOUND_MS = 300;
const LIST = "/api/action-gate/reapprovals";

interface Engine { port: number; calls: Array<{ line: string; at: number }>; kill: () => void }
async function spawnEngine(): Promise<Engine> {
  const calls: Engine["calls"] = [];
  const child: ChildProcess = spawn(process.execPath, [path.join(__dirname, "helpers", "engine-in-its-own-process.cjs")],
    { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, ENGINE_BIND_HOST: "127.0.0.1" } });
  let buffer = "";
  const port = await new Promise<number>((ready) => {
    child.stdout!.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      let at: number;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const one = JSON.parse(buffer.slice(0, at));
        buffer = buffer.slice(at + 1);
        if (one.port) ready(one.port); else calls.push(one);
      }
    });
  });
  return { port, calls, kill: () => child.kill() };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(test: () => T | undefined | false, what: string): Promise<T> {
  for (let tries = 0; tries < 1_600; tries += 1) { const got = test(); if (got) return got; await sleep(5); }
  throw new Error(`never happened: ${what}`);
}

const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN",
  "ATHENA_ACTION_GATE_URL", "ATHENA_ACTION_GATE_REVIEW_KEY"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const realLookup = dns.lookup;
/** A name whose lookup is taken and never answered, and how many lookups of it were made. */
const SILENT = "gate-with-no-answer.example.test";
let lookups = 0;
// Before the server is loaded: server/dns-cache.ts holds the resolver it finds then.
dns.lookup = ((hostname: string, ...rest: unknown[]) => {
  if (hostname === SILENT) { lookups += 1; return; }
  return (realLookup as (...args: unknown[]) => unknown)(hostname, ...rest);
}) as typeof dns.lookup;

let engine: Engine;
let gate: Awaited<ReturnType<typeof actionGateStandIn>>;
let plane: ControlPlaneStandIn;
let server: http.Server;
let port = 0;
let cookie = "";
let pool: http.Agent;

function call(method: string, at: string, body?: unknown): Promise<{ status: number | null; body: string }> {
  return new Promise((settle) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: "127.0.0.1", port, path: at, method, agent: pool, headers: { ...(data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {}), cookie } }, (res) => {
      let said = "";
      res.on("data", (part) => { said += part; });
      res.on("end", () => settle({ status: res.statusCode ?? null, body: said }));
      res.on("error", () => settle({ status: res.statusCode ?? null, body: said }));
    });
    req.on("error", () => settle({ status: null, body: "" }));
    if (data) req.write(data);
    req.end();
  });
}

beforeAll(async () => {
  const token = newServiceToken();
  engine = await spawnEngine();
  gate = await actionGateStandIn();
  plane = await controlPlaneStandIn({ serviceToken: token });
  Object.assign(process.env, {
    ATHENA_ENGINE_URL: `http://127.0.0.1:${engine.port}`, ATHENA_ENGINE_KEY: "ce_op_test", // pragma: allowlist secret
    ATHENA_FAILSAFE_URL: plane.url, ATHENA_FAILSAFE_USER: "svc-failsafe", ATHENA_FAILSAFE_PASSWORD: "stand-in-only", ATHENA_FAILSAFE_SERVICE_TOKEN: token, // pragma: allowlist secret
    ATHENA_ACTION_GATE_URL: gate.url, ATHENA_ACTION_GATE_REVIEW_KEY: REVIEW_KEY,
  });
  const app = await makeApp();
  const login = await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
  cookie = (login.headers["set-cookie"] as unknown as string[]).map((one) => one.split(";")[0]).join("; ");
  server = http.createServer(app);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  port = (server.address() as AddressInfo).port;
}, 120_000);
afterEach(() => { pool?.destroy(); });
afterAll(async () => {
  dns.lookup = realLookup;
  engine?.kill();
  await gate?.close();
  await plane?.close();
  server?.closeAllConnections?.();
  await new Promise<void>((done) => server.close(() => done()));
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

async function runningScan(runId: string): Promise<string> {
  const { storage } = await import("../server/storage-unified");
  const client = await storage.createClient({ name: `Client ${runId}`, company: "Gate", email: `${runId}@gate.test` });
  return (await storage.createTest({ clientId: client.id, testType: "vulnerability-scan", status: "running", findings: { runId, target: "https://victim.example.test/", results: [] } })).id;
}
/** The list asked for through the browser's pool and held by the gate, with two presses more on it. */
async function theListIsHeld(answer: "hang" | "stall"): Promise<() => boolean> {
  gate.answer = answer;
  pool = new http.Agent({ keepAlive: true, maxSockets: 6 });
  let settled = false;
  void call("GET", LIST).then(() => { settled = true; });
  await until(() => gate.holding() > 0, "the gate holding the read");
  void call("GET", LIST);
  void call("GET", LIST);
  // The records of stop exercises are read over the same one connection, after it.
  void call("GET", "/api/action-gate/stop-exercises");
  return () => settled;
}

describe("while the action gate takes the read of its list and never answers", () => {
  for (const answer of ["hang", "stall"] as const) {
    it(`a scan's Stop, a pause and the kill switch each go within ${STOP_BOUND_MS} ms (${answer === "hang" ? "never answered" : "stalled mid-answer"})`, async () => {
      const runId = `gate-${answer}`;
      const testId = await runningScan(runId);
      const answered = await theListIsHeld(answer);

      engine.calls.length = 0;
      let pressed = Date.now();
      expect((await call("POST", `/api/scans/${testId}/abort`)).status).toBe(200);
      const stop = await until(() => engine.calls.find((one) => one.line === `POST /api/scans/${runId}/abort`), "the Stop at the engine");
      expect(stop.at - pressed, "a scan's Stop").toBeLessThanOrEqual(STOP_BOUND_MS);

      const from = plane.seen.length;
      pressed = Date.now();
      const drafted = await call("POST", "/api/failsafe/commands", { action: "pause", engineId: "athena-1", reason: "going wrong" });
      expect(drafted.status, drafted.body).toBe(201);
      expect(Date.now() - pressed, "a pause, there and back").toBeLessThanOrEqual(STOP_BOUND_MS * 2);
      expect(plane.seen.slice(from).some((one) => one.method === "POST" && one.path.startsWith("/api/failsafe/commands")), "the pause at the control plane").toBe(true);

      const second = await runningScan(`${runId}-kill`);
      engine.calls.length = 0;
      pressed = Date.now();
      expect((await call("PATCH", "/api/ai-control", { killSwitchEnabled: true })).status).toBe(200);
      const killed = await until(() => engine.calls.find((one) => one.line.startsWith("POST /api/scans/") && one.line.endsWith("/abort")), "the kill switch at the engine");
      expect(killed.at - pressed, "the kill switch").toBeLessThanOrEqual(STOP_BOUND_MS);
      expect(second).toBeTruthy();

      // The read was held through all three, by one connection.
      expect(answered(), "the list was answered before the stops").toBe(false);
      expect(gate.holding()).toBe(1);
      await call("PATCH", "/api/ai-control", { killSwitchEnabled: false });
    }, 60_000);
  }

  it("a name that is never looked up holds one lookup, however often the list is asked for, and a Stop goes meanwhile", async () => {
    const gateModule = await import("../server/action-gate");
    process.env.ATHENA_ACTION_GATE_URL = `http://${SILENT}`;
    gateModule._resetForTests();
    try {
      pool = new http.Agent({ keepAlive: true, maxSockets: 6 });
      const first = call("GET", LIST);
      const testId = await runningScan("gate-name");
      engine.calls.length = 0;
      const pressed = Date.now();
      expect((await call("POST", `/api/scans/${testId}/abort`)).status).toBe(200);
      const stop = await until(() => engine.calls.find((one) => one.line === "POST /api/scans/gate-name/abort"), "the Stop at the engine");
      expect(stop.at - pressed).toBeLessThanOrEqual(STOP_BOUND_MS);
      expect((await first).status).toBe(504);
      expect((await call("GET", LIST)).status).toBe(504);
      expect(lookups).toBe(1);
    } finally {
      process.env.ATHENA_ACTION_GATE_URL = gate.url;
      gateModule._resetForTests();
    }
  }, 60_000);
});

describe("the gate's read shares nothing with a stop", () => {
  const source = (file: string) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const code = (file: string) => source(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("no file a stop goes through imports it, and it imports none of theirs", () => {
    for (const file of ["server/engine.ts", "server/failsafe.ts", "server/control-plane.ts", "server/assurance.ts", "server/backend-scans.ts"]) expect(source(file), file).not.toMatch(/action-gate/);
    expect(Array.from(code("server/action-gate.ts").matchAll(/from "([^"]+)"/g), (one) => one[1]).sort()).toEqual([
      "./answer-body", "./auth", "./dns-cache", "@shared/reapprovals", "@shared/stop-exercises", "@shared/trim", "@shared/unreadable-rows", "express", "node:http", "node:https",
    ]);
  });

  it("it holds no timer of its own, no poll, no retry, no queue and no store", () => {
    for (const one of ["setInterval", "setTimeout", "storage", "retry", "idempotency", "POST", "writeFile"]) expect(code("server/action-gate.ts").includes(one), one).toBe(false);
  });
});
