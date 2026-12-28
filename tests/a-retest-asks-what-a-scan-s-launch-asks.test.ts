import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";

import { makeApp, recordLegacyScan, signInToBackend, TEST_ADMIN_PASSWORD } from "./helpers";
import { hybridBackendStandIn, type HybridBackendStandIn, type HybridEngagement } from "./helpers/hybrid-backend-stand-in";

/**
 * A retest sends real requests to a customer's system, as a scan does, and asks what a scan's
 * launch asks (server/retest-authority.ts): the client's engagement at Athena-Backend, read as
 * the signed-in person, is running, its testing window is open now, and its scope names every
 * host the retest goes to. Otherwise nothing is sent, and the refusal says which of them it was
 * and what to do.
 *
 * SAFETY: a retest waits for that read; no stop does. With Athena-Backend silent, a retest's
 * Stop, a scan's Stop, the kill switch and a pause each go at once, and a retest whose read is
 * still out when the switch is pressed is never sent.
 */

const HOST = "acme.example";
const DAY = 86_400_000;
const STOP_BOUND_MS = 1_000;
const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN"] as const;
/** The stop credential, as the backend and this server both hold it. */
const TOKEN = "f".repeat(64);
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));

let engine: http.Server;
/** What reached the engine, and when. */
let reached: Array<{ line: string; at: number }> = [];
/** The engagement each start named to the engine, by what it started. */
let named: Array<[line: string, engagement: unknown]> = [];
let hybrid: HybridBackendStandIn;
/** The backend as the console reaches it: the stand-in, with what stands in the way of one engagement's read. */
let front: http.Server;
let engagementRead: "answered" | "silent" | { status: number; type: string; body: string } = "answered";
const held = new Set<http.ServerResponse>();
let app: Express;
let admin: ReturnType<typeof request.agent>;
let storage: typeof import("../server/storage-unified").storage;
let authority: typeof import("../server/retest-authority").retestAuthority;
let engagement: HybridEngagement;
let testId = "";
let clientId = "";

const listen = async (server: http.Server) => { await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready)); return `http://127.0.0.1:${(server.address() as AddressInfo).port}`; };

beforeAll(async () => {
  engine = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (part) => { raw += part; }).on("end", () => { if (req.method === "POST" && raw !== "") named.push([req.url ?? "", (JSON.parse(raw) as { engagement_ref?: unknown }).engagement_ref]); });
    reached.push({ line: `${req.method} ${req.url}`, at: Date.now() });
    const json = (code: number, body: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.url === "/api/scans/active") return json(200, { active: [{ run_id: "run-live", target: "", kind: "scan", state: "running" }] });
    if (/\/abort$/.test(req.url ?? "")) return json(200, { state: "aborting" });
    if (req.url === "/api/remediation/retest") {
      return json(200, { answer: "verdict", run_id: "rt-1", state: "completed", verdict: "closed", detail: "not reported again", twin_id: 7, target: `https://${HOST}/`, finding_type: "sql_injection" });
    }
    return json(200, { status: "ok" });
  });
  const engineUrl = await listen(engine);
  hybrid = await hybridBackendStandIn({ engine: { url: engineUrl }, serviceToken: TOKEN });
  front = http.createServer((req, res) => {
    if (req.method === "GET" && /^\/api\/pentest\/engagements\/\d+\/$/.test(req.url ?? "") && engagementRead !== "answered") {
      req.resume();
      if (engagementRead === "silent") { held.add(res); res.on("close", () => held.delete(res)); return; }
      res.writeHead(engagementRead.status, { "Content-Type": engagementRead.type });
      return void res.end(engagementRead.body);
    }
    const { hostname, port } = new URL(hybrid.url);
    req.pipe(http.request({ hostname, port, path: req.url, method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    }).on("error", () => res.destroy()));
  });
  Object.assign(process.env, {
    ATHENA_ENGINE_URL: engineUrl, ATHENA_ENGINE_KEY: "ce_op_test", // pragma: allowlist secret
    ATHENA_FAILSAFE_URL: await listen(front), ATHENA_FAILSAFE_USER: "svc-failsafe", ATHENA_FAILSAFE_PASSWORD: "svc-password", ATHENA_FAILSAFE_SERVICE_TOKEN: TOKEN, // pragma: allowlist secret
  });
  vi.resetModules();
  app = await makeApp();
  ({ storage } = await import("../server/storage-unified"));
  authority = (await import("../server/retest-authority")).retestAuthority;
  admin = request.agent(app);
  expect((await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  await signInToBackend(admin);
  clientId = (await admin.post("/api/clients").send({ name: "Acme", company: "Acme", email: "a@acme.example" })).body.id;
  await admin.post("/api/sites").send({ clientId, name: "Main", url: `https://${HOST}/login` });
}, 60_000);
afterAll(async () => {
  for (const res of held) res.destroy();
  await hybrid.close();
  for (const server of [front, engine]) await new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); });
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});
beforeEach(async () => {
  engagementRead = "answered";
  authority.readMs = 5_000;
  engagement = hybrid.addEngagement({ name: "Acme 2026", scope_hosts: [HOST], created_by: "admin" });
  await storage.updateClient(clientId, { backendEngagementId: engagement.id } as never);
  testId = (await recordLegacyScan(storage, { clientId, target: `https://${HOST}/login`, runId: "run-old", results: [{ type: "sql_injection", severity: "high", url: `https://${HOST}/login`, message: "m" }] })).test.id;
  reached = [];
});
afterEach(async () => {
  for (const res of held) res.destroy();
  await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
});

const press = () => admin.post(`/api/tests/${testId}/retest`).send({ twinId: 7 });
const sent = () => reached.filter((one) => one.line === "POST /api/remediation/retest").length;
const until = async (test: () => boolean, what: string) => { for (let tries = 0; !test(); tries += 1) { if (tries > 1_600) throw new Error(`never happened: ${what}`); await new Promise((r) => setTimeout(r, 5)); } };
/** The refusal, that nothing was sent, and that its place is free: the same retest goes once it is authorised. */
async function refused(status: number, reason: string, words: RegExp) {
  const res = await press();
  expect([res.status, res.body.reason], JSON.stringify(res.body)).toEqual([status, reason]);
  expect(res.body.error).toMatch(words);
  expect(res.body.error).toMatch(/Nothing was sent\./);
  expect(res.body.mayStillBeRunning).toBeUndefined();
  expect(sent()).toBe(0);
  engagementRead = "answered";
  const right = hybrid.addEngagement({ name: "Acme again", scope_hosts: [HOST], created_by: "admin" });
  await storage.updateClient(clientId, { backendEngagementId: right.id } as never);
  const again = await press();
  expect(again.status, JSON.stringify(again.body)).toBe(200);
  expect(sent()).toBe(1);
  return res.body as Record<string, unknown>;
}

describe("a retest", () => {
  it("goes under a running engagement whose window is open and whose scope names its host, read as the signed-in person", async () => {
    const from = hybrid.seen.length;
    const res = await press();
    expect([res.status, res.body.verdict]).toEqual([200, "closed"]);
    expect(sent()).toBe(1);
    const asked = hybrid.seen.slice(from).filter((one) => one.path === `/api/pentest/engagements/${engagement.id}/`);
    expect(asked.map((one) => [one.method, one.by, one.account, one.serviceToken])).toEqual([["GET", "bearer", "admin", undefined]]);
  });

  it("goes under the engagement's own number, the very text a scan's launch puts to the engine, so one stop there reaches both", async () => {
    named = [];
    await press();
    await admin.post("/api/scans").send({ clientId, target: `https://${HOST}/login`, consent: true });
    await until(() => named.length === 2, "both starts at the engine");
    expect(named).toEqual([["/api/remediation/retest", String(engagement.id)], ["/api/scan", String(engagement.id)]]);
  });

  it("is refused where the client is linked to no engagement", async () => {
    await storage.updateClient(clientId, { backendEngagementId: null } as never);
    await refused(409, "engagement_not_linked", /Acme is linked to no engagement at Athena-Backend.*Start a scan of this client first/);
  });

  it.each(["planned", "paused", "completed", "cancelled"])("is refused under an engagement that is %s", async (status) => {
    Object.assign(engagement, { status });
    await refused(409, "engagement_not_running", new RegExp(`Engagement #${engagement.id} is ${status} at Athena-Backend.*Set it to running there first`));
  });

  it.each<[string, () => Partial<HybridEngagement>, RegExp]>([
    ["has closed", () => ({ testing_window_end: new Date(Date.now() - 1_000).toISOString() }), /testing window of engagement #\d+ is not open now/],
    ["has not opened", () => ({ testing_window_start: new Date(Date.now() + DAY).toISOString() }), /testing window of engagement #\d+ is not open now/],
    ["has no end", () => ({ testing_window_end: null }), /Engagement #\d+ has no testing window/],
    ["has no start", () => ({ testing_window_start: null }), /Engagement #\d+ has no testing window/],
  ])("is refused where the testing window %s", async (_when, change, words) => {
    Object.assign(engagement, change());
    const body = await refused(409, "outside_testing_window", words);
    expect(body.error).toMatch(/Renew the testing window in the client's settings\./);
    expect(body.renewTestingWindow).toBe(true);
  });

  it.each<[string, string[]]>([
    ["names another", ["other.example"]], ["names nothing", []], ["names one that only ends alike", ["notacme.example", "e.example"]], ["names a part of it", ["example"]],
  ])("is refused where the scope %s", async (_which, scope_hosts) => {
    engagement.scope_hosts = scope_hosts;
    await refused(409, "host_not_in_scope", /acme\.example is not named in the scope of engagement #\d+ at Athena-Backend.*Start a scan of it first, or add it to the scope there/);
  });

  it("is refused where one of the hosts it goes to is not in the scope", async () => {
    // On record here alone: a site added through the console is put into the scope there too.
    const other = (await storage.createSite({ clientId, name: "Second", url: "https://second.example/" } as never)).id;
    const res = await press();
    expect([res.status, res.body.reason]).toEqual([409, "host_not_in_scope"]);
    expect(res.body.error).toMatch(/^Not started: second\.example is not named/);
    expect(sent()).toBe(0);
    await admin.delete(`/api/sites/${other}`);
  });

  it.each<[string, typeof engagementRead]>([
    ["is a failure", { status: 500, type: "application/json", body: '{"detail":"Server Error"}' }],
    ["is not JSON", { status: 200, type: "text/html", body: "<html>gateway</html>" }],
    ["is no engagement", { status: 200, type: "application/json", body: "[]" }],
    ["is another engagement", { status: 200, type: "application/json", body: '{"id":999999,"status":"running","scope_hosts":["acme.example"],"testing_window_start":"2020-01-01T00:00:00Z","testing_window_end":"2099-01-01T00:00:00Z"}' }],
    ["says no status", { status: 200, type: "application/json", body: '{"id":@,"scope_hosts":["acme.example"],"testing_window_start":"2020-01-01T00:00:00Z","testing_window_end":"2099-01-01T00:00:00Z"}' }],
    ["says a window that is no time", { status: 200, type: "application/json", body: '{"id":@,"status":"running","scope_hosts":["acme.example"],"testing_window_start":"soon","testing_window_end":"2099-01-01T00:00:00Z"}' }],
  ])("is refused where the answer %s", async (_what, answer) => {
    engagementRead = typeof answer === "string" ? answer : { ...answer, body: answer.body.replace("@", String(engagement.id)) };
    await refused(503, "backend_unavailable", /could not be read from Athena-Backend.*Retest it again once it answers/);
  });

  it("is refused where no answer comes, within the read's own limit, and the read is given up", async () => {
    engagementRead = "silent";
    authority.readMs = 300;
    const from = Date.now();
    await refused(503, "backend_unavailable", /could not be read from Athena-Backend \(no answer came in 0\.3 s\)/);
    expect(Date.now() - from).toBeLessThan(5_000);
    await until(() => held.size === 0, "the read given up at the backend");
  });

  it("is refused where the engagement is not the person's to see, or is gone", async () => {
    await storage.updateClient(clientId, { backendEngagementId: 424242 } as never);
    const body = await refused(404, "backend_refused", /Athena-Backend does not show you engagement #424242/);
    expect(body.backendStatus).toBe(404);
  });

  it("with no Athena-Backend it is refused as a scan's launch is there", async () => {
    const url = process.env.ATHENA_FAILSAFE_URL;
    delete process.env.ATHENA_FAILSAFE_URL;
    const launch = await admin.post("/api/scans").send({ clientId, target: `https://${HOST}/login`, consent: true });
    const res = await press();
    process.env.ATHENA_FAILSAFE_URL = url;
    expect([launch.status, launch.body.reason]).toEqual([503, "backend_unavailable"]);
    expect([res.status, res.body.reason]).toEqual([503, "backend_unavailable"]);
    expect(sent()).toBe(0);
  });

  it.each([["vulnerability-scan", "vulnerability-scanner", "Vulnerability Scanner"], ["penetration_test", "penetration-testing", "Penetration Testing"]])(
    "of a %s is refused, before anything is asked, while that kind of testing is switched off on the AI Control page, in a scan's words", async (testType, system, label) => {
      await storage.updateTest(testId, { testType } as never);
      const others = ["vulnerability-scanner", "penetration-testing"].filter((one) => one !== system);
      expect((await admin.patch("/api/ai-control").send({ activeSystems: others })).status).toBe(200);
      const from = hybrid.seen.length;
      const [res, scan] = [await press(), await admin.post("/api/scans").send({ clientId, target: `https://${HOST}/login`, testType, consent: true })];
      expect([res.status, res.body.reason, res.body.system]).toEqual([409, "system_off", system]);
      expect(res.body.error).toBe(`${label} is switched off on the AI Control page, so this retest was not started. Switch it on there to start it.`);
      expect(res.body.error).toBe(scan.body.error.replace("this scan", "this retest"));
      expect(sent()).toBe(0);
      expect(hybrid.seen.slice(from).filter((one) => one.path.includes("engagements"))).toEqual([]);
      // Its Stop is asked nothing of the kind.
      expect((await admin.post("/api/retests/rt-live/abort")).status).toBe(200);
      // The other kind's switch is not this one's.
      await admin.patch("/api/ai-control").send({ activeSystems: [system] });
      expect((await press()).status).toBe(200);
      await admin.patch("/api/ai-control").send({ activeSystems: ["vulnerability-scanner", "penetration-testing"] });
    });

  it("gives its place back whatever goes wrong while it asks", async () => {
    const asks = authority.ask;
    authority.ask = async () => { throw new TypeError("a fault here"); };
    expect((await press()).status).toBe(500);
    authority.ask = asks;
    expect(sent()).toBe(0);
    expect((await press()).status).toBe(200);
  });
});

describe("while Athena-Backend is silent", () => {
  /** A retest pressed, its read out and unanswered. */
  async function waiting() {
    engagementRead = "silent";
    let done: request.Response | null = null;
    const answered = press().then((res) => { done = res; return res; });
    await until(() => held.size === 1, "the engagement's read held");
    reached = [];
    return { answered, isOut: () => done === null };
  }

  it.each<[string, () => PromiseLike<request.Response>, string]>([
    ["a retest's Stop", () => admin.post("/api/retests/rt-live/abort"), "POST /api/scans/rt-live/abort"],
    ["a scan's Stop", async () => {
      const scan = await storage.createTest({ clientId, siteId: null, testType: "vulnerability-scan", status: "running", findings: { runId: "run-now", target: `https://${HOST}/` } } as never);
      reached = [];
      return admin.post(`/api/scans/${scan.id}/abort`);
    }, "POST /api/scans/run-now/abort"],
    ["the kill switch, for everything", () => admin.patch("/api/ai-control").send({ killSwitchEnabled: true }), "POST /api/scans/run-live/abort"],
  ])("%s goes at once, and waits for none of it", async (_which, stop, line) => {
    const retest = await waiting();
    const pressed = Date.now();
    const res = await stop();
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const arrived = reached.find((one) => one.line === line);
    expect(arrived, JSON.stringify(reached)).toBeDefined();
    expect(arrived!.at - pressed).toBeLessThan(STOP_BOUND_MS);
    expect([retest.isOut(), held.size], "the retest was still asking").toEqual([true, 1]);
    for (const one of held) one.destroy();
    await retest.answered;
  });

  it("a deployment's pause and a failsafe pause go at once", async () => {
    const retest = await waiting();
    for (const [at, body] of [
      ["/api/assurance/deployments/11111111-2222-4333-8444-555555555555/recompute", { paused: true }],
      ["/api/failsafe/commands", { action: "pause", engineId: "engine-1", reason: "a stop" }],
    ] as const) {
      const from = hybrid.seen.length, pressed = Date.now();
      await admin.post(at).send(body);
      expect(Date.now() - pressed, at).toBeLessThan(STOP_BOUND_MS);
      expect(hybrid.seen.slice(from).filter((one) => one.method === "POST" && /recompute|failsafe\/commands/.test(one.path)).map((one) => one.by), at).toContain("service token");
    }
    expect(retest.isOut()).toBe(true);
    for (const one of held) one.destroy();
    await retest.answered;
  });

  it("a retest whose read is out when the kill switch is pressed is never sent, though the engagement then allows it", async () => {
    const retest = await waiting();
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
    engagementRead = "answered";
    const [out] = Array.from(held);
    held.delete(out);
    out.writeHead(200, { "Content-Type": "application/json" });
    out.end(JSON.stringify(engagement));
    const res = await retest.answered;
    expect([res.status, res.body.reason]).toEqual([503, "kill_switch"]);
    expect(sent()).toBe(0);
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
    expect((await press()).status, "its place is free").toBe(200);
  });
});
