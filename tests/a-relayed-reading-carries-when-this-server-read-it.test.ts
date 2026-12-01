import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import type { Express } from "express";
import type { IncomingMessage, Server, ServerResponse } from "http";
import type { AddressInfo } from "net";

import { makeApp, signIn, signInToBackend } from "./helpers";

/**
 * A reading this console's server relays from the engine or the control plane
 * carries the time the SERVER read it (`readAt`, ISO): the failsafe state, the
 * engine's list of live runs, the engine's status. The page ages the reading
 * from that time (components/ReadingAge.tsx servedReadTime), not from when its
 * own read of it came back, which is later by however long the answer took.
 *
 *   - Each answer's readAt lies between when the engine or the control plane
 *     sent its answer and when the page received this server's.
 *   - The failsafe state, walked over two pages, is as old as its first page:
 *     its readAt is before the second page was even asked for.
 *   - Nothing was read, nothing is stamped: no engine configured, no readAt.
 *   - An engine that cannot be reached is a reading too ("not reachable"): it
 *     carries when that was found.
 *   - This server keeps no copy of any of them: two reads, two times.
 *   - A stop's answer (the abort routes) carries when this server read the
 *     engine's answer to it: stamped after the stop was sent and answered,
 *     never before it. The engine's answer has no time of its own, so no
 *     `engineAcceptedAt` is served.
 *
 * Every field the answers carried before is still there, as it was; readAt is
 * one more.
 */

const json = (res: ServerResponse, code: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(code, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/** How long each stand-in holds its answer, so a read time and a receipt time differ by at least that. */
const HOLD_MS = 300;
/** A coarse clock's tick (Windows' moves about every 16 ms), and a timer that fires a millisecond early. */
const TICK_MS = 20;

/** When each stand-in sent its answers, by request line (Date.now(), the clock the server stamps with). */
const sent: Array<{ line: string; at: number }> = [];
const askedAt: Array<{ line: string; at: number }> = [];

const cursor = "eyJ2IjoxfQ-page1";
function controlPlane() {
  return http.createServer((req: IncomingMessage, res: ServerResponse) => {
    req.resume();
    req.on("end", async () => {
      const url = new URL(req.url ?? "/", "http://plane");
      const line = `${req.method} ${url.pathname}${url.searchParams.has("cursor") ? " page 2" : ""}`;
      askedAt.push({ line, at: Date.now() });
      if (url.pathname === "/api/token/" || url.pathname === "/api/token/refresh/") return json(res, 200, { access: "t", refresh: "r" });
      if (req.method === "GET" && url.pathname === "/api/failsafe/state/") {
        const second = url.searchParams.get("cursor") === cursor;
        await sleep(HOLD_MS);
        sent.push({ line, at: Date.now() });
        const body = {
          engine_id: "athena-1", engine_state: "running", engine_state_available: true,
          awaiting_signatures: [], ready: [], recent: [], more: !second, next: second ? null : cursor,
        };
        return json(res, 200, body, second ? { "X-Failsafe-More": "false" } : { "X-Failsafe-More": "true", "X-Failsafe-Next": cursor });
      }
      return json(res, 404, { detail: "no" });
    });
  });
}

function engine() {
  return http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const line = `${req.method} ${req.url}`;
    askedAt.push({ line, at: Date.now() });
    await sleep(HOLD_MS);
    sent.push({ line, at: Date.now() });
    if (req.url === "/health") return json(res, 200, { status: "ok" });
    if (req.url === "/api/scans/active") return json(res, 200, { active: [{ run_id: "run-1", target: "https://acme.example/", state: "running", kind: "retest" }] });
    // A stop's answer, as the engine gives it: no time of its own in it.
    if (req.method === "POST" && req.url === "/api/scans/run-1/abort") return json(res, 200, { state: "stopping" });
    if (req.method === "POST" && req.url === "/api/scans/run-ended/abort") return json(res, 200, { state: "completed", detail: "not running" });
    return json(res, 404, { detail: "no" });
  });
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_ENGINE_ID"];
let plane: Server;
let eng: Server;
let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  plane = controlPlane();
  eng = engine();
  process.env.ATHENA_FAILSAFE_URL = await listen(plane);
  process.env.ATHENA_ENGINE_URL = await listen(eng);
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  process.env.ATHENA_FAILSAFE_USER = "svc";
  process.env.ATHENA_FAILSAFE_PASSWORD = "svc"; // pragma: allowlist secret
  process.env.ATHENA_FAILSAFE_ENGINE_ID = "athena-1";
  vi.resetModules();
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
}, 60_000);

afterAll(async () => {
  for (const k of ENV) delete process.env[k];
  for (const server of [plane, eng]) {
    server.closeAllConnections?.();
    await new Promise<void>((r) => server.close(() => r()));
  }
});

beforeEach(() => {
  sent.length = 0;
  askedAt.length = 0;
});

/** GET `path`, with when it was sent and when its answer was received (Date.now()). */
async function read(path: string) {
  const before = Date.now();
  const res = await admin.get(path);
  return { res, before, after: Date.now() };
}
const sentAt = (line: string) => sent.filter((one) => one.line === line).map((one) => one.at);

describe("a relayed reading carries when this server read it", () => {
  it("the engine's list of live runs: read after the engine sent it, before the page received it", async () => {
    const { res, before, after } = await read("/api/engine/runs");
    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(true);
    expect(res.body.runs).toEqual([{ runId: "run-1", stopId: "run-1", target: "https://acme.example/", state: "running", kind: "retest" }]);
    expect(res.body.readAt).toMatch(ISO);
    const readAt = Date.parse(res.body.readAt);
    const [engineSent] = sentAt("GET /api/scans/active");
    expect(readAt).toBeGreaterThanOrEqual(engineSent);
    expect(readAt).toBeLessThanOrEqual(after);
    expect(readAt - before, "the read is the engine's answer, held HOLD_MS").toBeGreaterThanOrEqual(HOLD_MS - TICK_MS);
  });

  it("the engine's status: when its /health answered, not when the key check after it did", async () => {
    const { res, after } = await read("/api/engine/status");
    expect(res.status).toBe(200);
    expect(res.body.reachable).toBe(true);
    expect(res.body.readAt).toMatch(ISO);
    const readAt = Date.parse(res.body.readAt);
    const [healthSent] = sentAt("GET /health");
    const [probeAsked] = askedAt.filter((one) => one.line === "GET /api/scans/active").map((one) => one.at);
    expect(readAt).toBeGreaterThanOrEqual(healthSent);
    expect(readAt, "stamped as /health answered, before the key check was asked").toBeLessThanOrEqual(probeAsked);
    expect(readAt).toBeLessThanOrEqual(after);
  });

  it("the failsafe state over two pages is as old as its first: read before the second page was asked for", async () => {
    const { res, after } = await read("/api/failsafe/state");
    expect(res.status).toBe(200);
    expect(res.body.engineState).toBe("running");
    expect(res.body.pages).toEqual({ read: 2 });
    expect(res.body.readAt).toMatch(ISO);
    const readAt = Date.parse(res.body.readAt);
    const [firstSent] = sentAt("GET /api/failsafe/state/");
    const [secondAsked] = askedAt.filter((one) => one.line === "GET /api/failsafe/state/ page 2").map((one) => one.at);
    expect(readAt).toBeGreaterThanOrEqual(firstSent);
    expect(readAt).toBeLessThanOrEqual(secondAsked);
    expect(after - readAt, "the page received it a whole page later").toBeGreaterThanOrEqual(HOLD_MS - TICK_MS);
  });

  it("keeps no copy: each read is its own, with its own time", async () => {
    const first = await read("/api/engine/runs");
    const second = await read("/api/engine/runs");
    expect(sentAt("GET /api/scans/active")).toHaveLength(2);
    expect(Date.parse(second.res.body.readAt)).toBeGreaterThan(Date.parse(first.res.body.readAt));
    expect(Date.parse(second.res.body.readAt)).toBeGreaterThanOrEqual(second.before);
  });
});

describe("a stop's answer carries when this server read the engine's answer to it", () => {
  it("taken, or the run already over: readAt after the engine answered, before the page received it; the stop itself went first", async () => {
    for (const [runId, expected] of [["run-1", { stopped: true, runId: "run-1" }],
      ["run-ended", { stopped: false, alreadyFinished: true, runId: "run-ended", state: "completed" }]] as const) {
      sent.length = 0;
      askedAt.length = 0;
      const before = Date.now();
      const res = await admin.post(`/api/retests/${runId}/abort`).send({});
      const after = Date.now();
      expect(res.status, runId).toBe(200);
      expect(res.body, runId).toMatchObject(expected);
      expect(res.body.readAt, runId).toMatch(ISO);
      const readAt = Date.parse(res.body.readAt);
      const line = `POST /api/scans/${runId}/abort`;
      const [stopArrived] = askedAt.filter((one) => one.line === line).map((one) => one.at);
      const [engineSent] = sentAt(line);
      // The stop reached the engine as soon as it was pressed: the stamp is taken after its answer, never before it.
      expect(stopArrived - before, `${runId}: the stop waited on nothing`).toBeLessThan(HOLD_MS);
      expect(readAt, runId).toBeGreaterThanOrEqual(engineSent);
      expect(readAt, runId).toBeLessThanOrEqual(after);
      // The engine's answer carries no time of its own: none is invented.
      expect(res.body, runId).not.toHaveProperty("engineAcceptedAt");
    }
  });
});

describe("nothing read, nothing stamped; a failed read is a reading", () => {
  it("no engine configured: the runs and the status carry no readAt", async () => {
    const url = process.env.ATHENA_ENGINE_URL;
    delete process.env.ATHENA_ENGINE_URL;
    try {
      vi.resetModules();
      const bare = await signIn(await makeApp());
      const runs = await bare.get("/api/engine/runs");
      expect(runs.body).toEqual({ runs: [], configured: false });
      const status = await bare.get("/api/engine/status");
      expect(status.body.configured).toBe(false);
      expect(status.body).not.toHaveProperty("readAt");
    } finally {
      process.env.ATHENA_ENGINE_URL = url;
    }
  });

  it("an engine that cannot be reached: the status says so, with when it was found", async () => {
    const closed = http.createServer();
    const url = await listen(closed);
    await new Promise<void>((r) => closed.close(() => r()));
    const was = process.env.ATHENA_ENGINE_URL;
    process.env.ATHENA_ENGINE_URL = url;
    try {
      vi.resetModules();
      const other = await signIn(await makeApp());
      const before = Date.now();
      const status = await other.get("/api/engine/status");
      const after = Date.now();
      expect(status.body.reachable).toBe(false);
      expect(status.body.readAt).toMatch(ISO);
      expect(Date.parse(status.body.readAt)).toBeGreaterThanOrEqual(before);
      expect(Date.parse(status.body.readAt)).toBeLessThanOrEqual(after);
    } finally {
      process.env.ATHENA_ENGINE_URL = was;
    }
  });
});
