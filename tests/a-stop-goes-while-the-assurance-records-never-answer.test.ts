import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import request from "supertest";

import { makeApp, signInToBackendWithCookie, TEST_ADMIN_PASSWORD } from "./helpers";
import { controlPlaneStandIn, newServiceToken, type ControlPlaneStandIn } from "./helpers/control-plane-stand-in";

/**
 * SAFETY: the assurance records (server/assurance-records.ts) are on no stop's path. The
 * backend that keeps them is the one a pause is sent to. While it takes everything a page of
 * theirs can have open at once and answers none of it, a scan's Stop, a pause and the kill
 * switch each go at once.
 *
 * The browser's pool is stood in for by an http.Agent of six sockets (Chromium's per-origin
 * limit over HTTP/1.1), and what the page holds goes through it first. The engine runs in a
 * process of its own, so when a stop arrives is read from a clock this process cannot hold up.
 */

/** A stop reaches the engine, or the control plane, within this many ms of the press. */
const STOP_BOUND_MS = 300;
const DEPLOYMENT = "0a0a0a0a-0000-4000-8000-00000000000a";
const OF = `/api/assurance/deployments/${DEPLOYMENT}`;
const LIST = "0b0b0b0b-0000-4000-8000-00000000000b";
/** Everything any page of these records can have under way at once, and more: the reads of all of them. */
const HELD: Array<[method: string, path: string, body?: unknown]> = [
  ["GET", `${OF}/measured-runs`], ["GET", `${OF}/outcome-measures`],
  // The criteria's page: its lists, the one version read against the runs, and the one write there can be in the whole console.
  ["GET", `${OF}/fixed-lists?purpose=acceptance_criteria`], ["GET", `${OF}/fixed-lists/${LIST}/answers`],
  ["POST", `${OF}/fixed-lists/${LIST}/agreement`, { criteria: `sha256:${"0".repeat(64)}` }],
];
/** The same for the records people act on: one page read, one thing open on it, the first page's one read, and the one write. */
const ACTED_ON: typeof HELD = [
  ["GET", `${OF}/fix-promises`], ["GET", `${OF}/fix-promises/${LIST}/looks`], ["GET", `${OF}/copy-tables`], ["GET", `${OF}/devices/cooling-1/reports`],
  ["POST", `${OF}/fix-promises/${LIST}/looks`, { looked_on: "2026-12-28", found: "could_not_look", saw: "The portal was down", look_again_on: "2026-12-29" }],
];
/** What other tools said (its list, and the lines of the one report that can be open), what still arrives, and a first answer: its round and its run. */
const ASKED: typeof HELD = [
  ["GET", `${OF}/outside-reports`], ["GET", `${OF}/outside-reports/${LIST}`], ["GET", `${OF}/watched`],
  ["GET", `${OF}/economics/guided/${LIST}`], ["POST", `${OF}/economics/scenarios/${LIST}/simulate`, { seed: 7, policy: "quick_10k" }],
];
/** The plan of a repair (with every run handed in, which can be open beside it), what was looked at, the page to print and a yes. */
const PLANNED: typeof HELD = [
  ["GET", `${OF}/repair-plans`], ["GET", `${OF}/repair-tries`], ["GET", `${OF}/stage-coverage`], ["GET", `${OF}/repair-plans/${LIST}/text`],
  ["POST", `${OF}/repair-plans/${LIST}/acts`, { act: "approve", plan: `sha256:${"a".repeat(64)}`, said: null }],
];

/** The way back to service with the retests that are owed under it, one incident as a page to print, and a gate accepted. */
const WAY_BACK: typeof HELD = [
  ["GET", `${OF}/recoveries`], ["GET", `${OF}/result-parts`], ["GET", `${OF}/recoveries/${LIST}/text`],
  ["POST", `${OF}/recoveries/${LIST}/acts`, { act: "step_done", subject: "Change every key it held", said: null }],
];

/** What is asked after an incident: what is on record of it, what hangs on a key and a word about one, and what a repair touched. A page has one connection more than these: the stop goes on it. */
const AFTER: typeof HELD = [
  ["GET", `${OF}/incident-records`], ["GET", `${OF}/dependents`], ["GET", `${OF}/dependents/${LIST}/text`], ["GET", `${OF}/repair-objects`],
  ["POST", `${OF}/dependents`, { subject: LIST, part: "both_work", says: "not_known", why: "Nobody tried." }],
];
/** The ways to a bank and one of them recorded, the keys of an incident beside the ones on record, and the contract a signed result names. */
const WAYS_AND_KEYS: typeof HELD = [
  ["GET", `${OF}/money-ways`], ["GET", `${OF}/incident-keys`], ["GET", `${OF}/dependents`], ["GET", `${OF}/achilles-scan-results`],
  ["POST", `${OF}/money-ways`, { way: LIST, says: "gone", supersedes: `sha256:${"a".repeat(64)}`, why: "The line was closed." }],
];
/** An incident in our own products with who was behind it, as a page to print, and a stage said; and what a route does without an answer. */
const OWN: typeof HELD = [
  ["GET", `${OF}/own-incidents`], ["GET", `${OF}/own-incidents/${LIST}/text`], ["GET", `${OF}/attributions`], ["GET", "/api/assurance/gateway/routes"],
  ["POST", `${OF}/own-incidents`, { incident: LIST, part: "seen", says: "not_known", why: "Nobody looked.", supersedes: null }],
];
/** What Athena and Achilles hand each other. The page asks one thing after another; here all of it is out at once, and a yes. */
const HANDED: typeof HELD = [
  ["GET", `${OF}/handovers`], ["GET", `${OF}/handovers/${LIST}`], ["GET", `${OF}/handovers/${LIST}/words`], ["GET", `${OF}/handovers/offers`],
  ["POST", `${OF}/handovers/${LIST}/hand-over`, { draft: 7 }],
];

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

/** Athena-Backend: it takes a request for a record and never answers it, or stops after its first bytes; the control plane's stand-in answers the rest. */
async function inFrontOf(plane: ControlPlaneStandIn) {
  const held = new Set<http.ServerResponse>();
  const front = { url: "", stall: false, holding: () => held.size,
    /** How many it has taken in this case: a write whose answer began is let go within milliseconds, and was there. */
    taken: 0, close: async () => undefined as void,
    /** Ends what is still held of one case, so that the next one counts only its own. */
    letGo: async () => { for (const res of held) res.destroy(); await until(() => held.size === 0, "the backend holding none"); front.taken = 0; } };
  const server = http.createServer((req, res) => {
    if (/\/(measured-runs|fixed-lists|outcome-measures|watched|outside-reports|simulate|guided\/[0-9a-f-]+|fix-promises|copy-tables|devices|repair-plans|repair-tries|stage-coverage|recoveries|result-parts|own-incidents|attributions|connections|incident-records|incident-keys|money-ways|achilles-scan-results|dependents|repair-objects|advisory-updates|outages|gateway\/routes|handovers)\//.test(req.url ?? "")) {
      req.resume();
      held.add(res);
      front.taken += 1;
      res.on("close", () => held.delete(res));
      if (front.stall) { res.writeHead(200, { "Content-Type": "application/json" }); res.write('{"measured_runs": ['); }
      return;
    }
    const { hostname, port } = new URL(plane.url);
    req.pipe(http.request({ hostname, port, path: req.url, method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    }).on("error", () => res.destroy()));
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  front.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  front.close = async () => {
    for (const res of held) res.destroy();
    server.closeAllConnections?.();
    await new Promise<void>((done) => server.close(() => done()));
  };
  return front;
}

const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
let engine: Engine;
let plane: ControlPlaneStandIn;
let front: Awaited<ReturnType<typeof inFrontOf>>;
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
  plane = await controlPlaneStandIn({ serviceToken: token });
  front = await inFrontOf(plane);
  Object.assign(process.env, {
    ATHENA_ENGINE_URL: `http://127.0.0.1:${engine.port}`, ATHENA_ENGINE_KEY: "ce_op_test", // pragma: allowlist secret
    ATHENA_FAILSAFE_URL: front.url, ATHENA_FAILSAFE_USER: "svc-failsafe", ATHENA_FAILSAFE_PASSWORD: "stand-in-only", ATHENA_FAILSAFE_SERVICE_TOKEN: token, // pragma: allowlist secret
  });
  const app = await makeApp();
  const login = await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
  cookie = (login.headers["set-cookie"] as unknown as string[]).map((one) => one.split(";")[0]).join("; ");
  await signInToBackendWithCookie(app, cookie);
  server = http.createServer(app);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  port = (server.address() as AddressInfo).port;
}, 120_000);
afterEach(async () => { pool?.destroy(); await front.letGo(); });
afterAll(async () => {
  engine?.kill();
  await front?.close();
  await plane?.close();
  server?.closeAllConnections?.();
  await new Promise<void>((done) => server.close(() => done()));
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

async function runningScan(runId: string): Promise<string> {
  const { storage } = await import("../server/storage-unified");
  const client = await storage.createClient({ name: `Client ${runId}`, company: "Records", email: `${runId}@records.test` });
  return (await storage.createTest({ clientId: client.id, testType: "vulnerability-scan", status: "running", findings: { runId, target: "https://victim.example.test/", results: [] } })).id;
}

describe("while the backend takes every request a page of the records can make and answers none", () => {
  for (const [records, stall, holds] of [["measured", false, HELD], ["measured", true, HELD], ["acted-on", false, ACTED_ON], ["asked", false, ASKED], ["planned", false, PLANNED], ["way-back", false, WAY_BACK], ["own", false, OWN], ["after", false, AFTER], ["handed", false, HANDED], ["ways-and-keys", false, WAYS_AND_KEYS]] as const) {
    it(`a scan's Stop, a pause and the kill switch each go within ${STOP_BOUND_MS} ms (the ${records} records, ${stall ? "stalled mid-answer" : "never answered"})`, async () => {
      front.stall = stall;
      const runId = `records-${records}-${stall ? "stall" : "hang"}`;
      const testId = await runningScan(runId);
      pool = new http.Agent({ keepAlive: true, maxSockets: 6 });
      let settled = 0;
      for (const [method, at, body] of holds) void call(method, at, body).then(() => { settled += 1; });
      await until(() => front.taken === holds.length, "the backend taking them all");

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

      pressed = Date.now();
      expect((await call("POST", `${OF}/recompute`, { paused: true })).status).toBe(200);
      expect(Date.now() - pressed, "the deployment's own pause, there and back").toBeLessThanOrEqual(STOP_BOUND_MS * 2);

      await runningScan(`${runId}-kill`);
      engine.calls.length = 0;
      pressed = Date.now();
      expect((await call("PATCH", "/api/ai-control", { killSwitchEnabled: true })).status).toBe(200);
      const killed = await until(() => engine.calls.find((one) => one.line.startsWith("POST /api/scans/") && one.line.endsWith("/abort")), "the kill switch at the engine");
      expect(killed.at - pressed, "the kill switch").toBeLessThanOrEqual(STOP_BOUND_MS);

      // Every read was held through all four; and the write, but where the answer to it had begun: this server
      // has its status then, which is no recording, and says so at once (outcome_unknown), holding nothing.
      expect(settled).toBe(stall ? holds.filter(([method]) => method !== "GET").length : 0);
      if (!stall) expect(front.holding()).toBe(holds.length);
      await call("PATCH", "/api/ai-control", { killSwitchEnabled: false });
    }, 60_000);
  }
});

describe("the assurance records share nothing with a stop", () => {
  const code = (file: string) => fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("no file a stop goes through imports them, and they hold no timer, no poll and no retry", () => {
    for (const file of ["server/engine.ts", "server/failsafe.ts", "server/control-plane.ts", "server/assurance.ts", "server/backend-scans.ts"]) expect(code(file), file).not.toMatch(/assurance-records|deployment-records|economics-stated|economics-answers|economics-first|\.\/repairs"|\.\/recoveries"|\.\/own-incidents"|\.\/engine-lists"|\.\/acting-alone"|\.\/asked"|\.\/incident-questions"|\.\/handovers"|\.\/workflow-packages"|\.\/money-ways"/);
    for (const file of ["server/assurance-records.ts", "server/deployment-records.ts", "server/economics-stated.ts", "server/economics-answers.ts", "server/economics-first.ts", "server/repairs.ts", "server/recoveries.ts", "server/own-incidents.ts", "server/engine-lists.ts", "server/acting-alone.ts", "server/asked.ts", "server/incident-questions.ts", "server/handovers.ts", "server/workflow-packages.ts", "server/money-ways.ts"]) for (const one of ["setInterval", "setTimeout", "retry"]) expect(code(file).includes(one), `${file} ${one}`).toBe(false);
    const screens = ["components/authority/MeasuredRuns.tsx", "components/authority/Outcomes.tsx", "components/authority/Watched.tsx", "components/authority/OutsideReports.tsx", "components/authority/recordWrite.tsx",
      "components/authority/RepairPlans.tsx", "components/authority/RepairPlanForm.tsx", "components/authority/StageCoverage.tsx", "components/authority/ComesFrom.tsx",
      "components/authority/BackToService.tsx", "components/authority/RecoveryForms.tsx", "components/authority/RetestsOwed.tsx", "pages/Kept.tsx",
      ...fs.readdirSync(path.join(__dirname, "..", "client/src/components/handovers")).map((file) => `components/handovers/${file}`),
      ...fs.readdirSync(path.join(__dirname, "..", "client/src/components/kept")).map((file) => `components/kept/${file}`),
      ...fs.readdirSync(path.join(__dirname, "..", "client/src/components/asked")).map((file) => `components/asked/${file}`), "pages/Ask.tsx",
      ...fs.readdirSync(path.join(__dirname, "..", "client/src/components/records")).map((file) => `components/records/${file}`),
      ...fs.readdirSync(path.join(__dirname, "..", "client/src/components/economics/exposure")).map((file) => `components/economics/exposure/${file}`)];
    for (const file of screens) for (const one of ["refetchInterval", "setInterval", "setTimeout", "useEffect"]) expect(code(`client/src/${file}`).includes(one), `${file} ${one}`).toBe(false);
    for (const file of ["pages/Failsafe.tsx", "pages/AIControlPanel.tsx", "pages/Tests.tsx", "pages/AthenaScan.tsx", "pages/PentestScan.tsx", "components/RunningScans.tsx", "components/AppShell.tsx"]) {
      expect(code(`client/src/${file}`), file).not.toMatch(/measured-runs|fixed-lists|outcome-measures|outside-reports|repair-plans|repair-tries|stage-coverage|authority\/(?:MeasuredRuns|Outcomes|Watched|OutsideReports|RepairPlans|StageCoverage|BackToService|RetestsOwed)|recoveries|result-parts|own-incidents|attributions|gateway\/routes|alert-policy|components\/(?:records|kept|own|alerts|asked|handovers)|incident-records|incident-keys|money-ways|achilles-scan-results|dependents/);
    }
  });
});
