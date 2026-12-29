import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { controlPlaneStandIn, type ControlPlaneStandIn } from "./helpers/control-plane-stand-in";
import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";

/**
 * An emergency account (server/emergency.ts) is the way to the stops on a day nobody
 * can sign in the ordinary way. It has to work with everything else silent, and it has
 * to be good for nothing but stops: a code somebody steals must open no more.
 */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"];
const ACTIONS = ["pause", "stand_down", "terminate", "resume", "release"];

let plane: ControlPlaneStandIn;
let engine: http.Server;
let engineCalls: string[];
let app: Express;
let admin: ReturnType<typeof request.agent>;
let storage: typeof import("../server/storage-unified")["storage"];
let emergency: typeof import("../server/emergency");
let said: string[];

beforeEach(async () => {
  engineCalls = [];
  engine = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      engineCalls.push(`${req.method} ${req.url}`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(req.url === "/api/scans/active"
        ? { active: [{ run_id: "run-1", target: "https://offline.invalid/", kind: "scan", state: "running" }] }
        : req.url === "/health" ? { status: "ok" } : {}));
    });
  });
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  plane = await controlPlaneStandIn();
  process.env.ATHENA_FAILSAFE_URL = plane.url;
  process.env.ATHENA_FAILSAFE_USER = "svc-failsafe";
  process.env.ATHENA_FAILSAFE_PASSWORD = "svc-password"; // pragma: allowlist secret
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  vi.resetModules();
  said = [];
  vi.spyOn(console, "error").mockImplementation((...words: unknown[]) => void said.push(words.map(String).join(" ")));
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  ({ storage } = await import("../server/storage-unified"));
  emergency = await import("../server/emergency");
  app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  await vi.waitFor(() => expect(emergency.emergencyAccountsKnown()).toBe(true));
  admin = request.agent(app);
  expect((await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
}, 120_000);
afterEach(async () => {
  vi.restoreAllMocks();
  emergency._resetEmergencyForTests();
  await plane.close();
  engine.closeAllConnections?.();
  await new Promise<void>((done) => engine.close(() => done()));
  for (const name of ENV) delete process.env[name];
});

async function aCode(holder = "The night lead"): Promise<{ id: string; code: string }> {
  const made = await admin.post("/api/emergency-accounts").send({ holder });
  expect(made.status).toBe(201);
  expect(made.body.account).not.toHaveProperty("codeHash");
  return { id: made.body.account.id, code: made.body.code };
}

async function signInWith(code: string, more: object = {}) {
  const agent = request.agent(app);
  const answer = await agent.post("/api/auth/emergency").send({ code, ...more });
  return { agent, answer };
}

/** Every route in Express's own table, `METHOD path`. */
function routes(): string[] {
  const table = (app as unknown as { _router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } })._router.stack;
  return Array.from(new Set(table.flatMap((layer) => (layer.route
    ? Object.keys(layer.route.methods).map((method) => `${method.toUpperCase()} ${layer.route!.path}`) : []))));
}

describe("an emergency code", () => {
  it("sends every stop, and is refused every other route there is, with no 401 that would take its page away", async () => {
    const { code } = await aCode();
    const { agent, answer } = await signInWith(code);
    expect(answer.body).toEqual({ emergency: { holder: "The night lead" } });
    const client = await storage.createClient({ name: "Running", company: "R", email: "r@r.test" });
    const running = await storage.createTest({
      clientId: client.id, testType: "vulnerability-scan", status: "running", findings: { runId: "run-7", target: "https://offline.invalid/", results: [] },
    });
    const commandOf = Object.fromEntries(ACTIONS.map((action) => [action, plane.command(action)]));

    // The stops, each answered as taken.
    const sign = { keyId: "k1", sig: "abcd" };
    const stops: Array<[string, string, object?]> = [
      ["post", `/api/scans/${running.id}/abort`, {}],
      ["post", "/api/scans/stop-all", {}],
      ["get", "/api/failsafe/state"],
      ["get", "/api/failsafe/commands"],
      ["get", "/api/stop-list"],
      ["get", "/api/assurance/owed-pauses"],
      ["get", `/api/failsafe/commands/${commandOf.pause}`],
      ...["pause", "stand_down", "terminate"].flatMap((action): Array<[string, string, object?]> => [
        ["post", "/api/failsafe/commands", { action, engineId: "engine-1", reason: "tonight" }],
        ["post", `/api/failsafe/commands/${commandOf[action]}/signatures`, sign],
      ]),
      ["post", `/api/failsafe/commands/${commandOf.resume}/cancel`, {}],
      ["post", `/api/assurance/deployments/${randomUUID()}/recompute`, { paused: true }],
      ["post", "/api/assurance/gateway/watch", {}],
      ["patch", "/api/ai-control", { killSwitchEnabled: true }],
    ];
    for (const [method, url, body] of stops) {
      let sent = (agent as unknown as Record<string, (u: string) => request.Test>)[method](url);
      if (body) sent = sent.send(body);
      const got = await sent;
      expect(got.status, `${method} ${url} ${JSON.stringify(body)} ${JSON.stringify(got.body)}`).toBeLessThan(300);
    }
    expect(engineCalls.filter((one) => /run-7.*abort|abort.*run-7/.test(one)).length).toBeGreaterThan(0);

    // The stop of all replicas too, and a customer's at Achilles. No service is set here, and that is the answer: they were not refused.
    for (const url of ["/api/replicas/stop-all", "/api/achilles/stop-all", "/api/achilles/customers/acme/stop"]) {
      const got = await agent.post(url).send({});
      expect([got.status, got.body.code], url).toEqual([503, "not_configured"]);
    }

    // Everything else, walked from the server's own table: refused, and nothing sent on.
    const before = plane.seen.length;
    const others = routes().filter((one) => /^(GET|POST|PATCH|PUT|DELETE) \/api\//.test(one)
      && !one.includes("/api/auth/") && !/\/(abort|signatures)$/.test(one) && !/^DELETE \/api\/api-keys/.test(one)
      && !/^GET \/api\/(stop-list|assurance\/owed-pauses|failsafe\/(status|state|commands|commands\/:uuid))$/.test(one) && one !== "POST /api/assurance/gateway/watch" && !/^POST \/api\/(scans\/stop-all|replicas\/(stop-all|:\w+\/stop)|achilles\/(stop-all|customers\/:\w+\/stop))$/.test(one));
    expect(others.length).toBeGreaterThan(80);
    for (const route of others) {
      const [method, path] = route.split(" ");
      const got = await (agent as unknown as Record<string, (u: string) => request.Test>)[method.toLowerCase()](
        path.replace(":uuid", commandOf.pause).replace(/:[A-Za-z]+/g, "999999").replace("*", "none")).send(method === "GET" ? undefined : {});
      expect([403, 404], `${route}: ${got.status} ${JSON.stringify(got.body)}`).toContain(got.status);
      if (got.status === 403) expect(got.body.code, route).toBe("emergency_stops_only");
    }
    // What would lift a stop, by name.
    for (const [method, url, body] of [
      ["patch", "/api/ai-control", { killSwitchEnabled: false }],
      ["post", "/api/failsafe/commands", { action: "resume", engineId: "engine-1", reason: "no" }],
      ["post", `/api/failsafe/commands/${commandOf.release}/signatures`, sign],
      ["post", `/api/failsafe/commands/${commandOf.pause}/cancel`, {}],
      ["post", `/api/assurance/deployments/${randomUUID()}/recompute`, { paused: false }],
    ] as Array<[string, string, object]>) {
      const got = await (agent as unknown as Record<string, (u: string) => request.Test>)[method](url).send(body);
      expect(got.status, `${method} ${url} ${JSON.stringify(got.body)}`).toBeGreaterThanOrEqual(400);
    }
    expect(plane.seen.slice(before).filter((one) => one.method !== "GET" && !one.path.startsWith("/api/token/"))).toEqual([]);
    expect((await storage.getAIControlSettings())?.killSwitchEnabled).toBe(true);
    // The record names whose session it was.
    const logged = await storage.getAllActivityLogs();
    expect(logged.some((one) => one.action === "emergency_login" && one.userId === "emergency:The night lead")).toBe(true);
  }, 60_000);

  it("opens the kill switch with the store and the backend both silent", async () => {
    const { code } = await aCode();
    await plane.close();
    const never = () => new Promise<never>(() => undefined);
    for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(storage))) {
      if (name === "constructor" || name.startsWith("peek") || typeof (storage as unknown as Record<string, unknown>)[name] !== "function") continue;
      vi.spyOn(storage as unknown as Record<string, () => unknown>, name).mockImplementation(never);
    }
    const { agent, answer } = await signInWith(code);
    expect(answer.status).toBe(200);
    expect((await agent.get("/api/auth/check")).body).toEqual({ authenticated: true, emergency: { holder: "The night lead" } });
    void agent.patch("/api/ai-control").send({ killSwitchEnabled: true }).then(() => undefined, () => undefined);
    await vi.waitFor(() => expect(engineCalls.some((one) => one.includes("run-1") && one.includes("abort"))).toBe(true), { timeout: 20_000 });
    plane = await controlPlaneStandIn();
  }, 60_000);

  it("is taken through a flood of wrong ones, which writes a line and not a flood", async () => {
    const { code } = await aCode();
    const lines = said.length;
    await Promise.all(Array.from({ length: 300 }, (_, i) => request(app).post("/api/auth/emergency").send({ code: `emergency-wrong-${i}` })));
    expect((await signInWith(code)).answer.status).toBe(200);
    expect(said.slice(lines).filter((one) => one.includes("was refused")).length).toBe(1);
    expect((await storage.getAllActivityLogs()).filter((one) => one.action === "emergency_refused").length).toBe(1);
  });

  it("is said to everybody signed in until an administrator acknowledges it, and its address to administrators only", async () => {
    const { id, code } = await aCode();
    await admin.post("/api/users").send({ username: "reader", password: "a-reader-password", role: "user" }); // pragma: allowlist secret
    const reader = request.agent(app);
    await reader.post("/api/auth/login").send({ username: "reader", password: "a-reader-password" }); // pragma: allowlist secret
    expect((await admin.get("/api/emergency-notices")).body).toEqual([]);
    await signInWith(code, { drill: true });
    expect(said.some((one) => one.includes("SIGNED IN WITH AN EMERGENCY CODE") && one.includes("a drill"))).toBe(true);
    const seen = (await admin.get("/api/emergency-notices")).body;
    expect(seen).toMatchObject([{ id, holder: "The night lead", drill: true }]);
    expect(seen[0].from).toEqual(expect.any(String));
    expect((await reader.get("/api/emergency-notices")).body).toMatchObject([{ id, from: null }]);
    expect((await reader.post(`/api/emergency-accounts/${id}/acknowledge`)).status).toBe(403);
    await vi.waitFor(async () => expect((await storage.getAllEmergencyAccounts())[0].lastDrillAt).not.toBeNull());
    expect((await admin.post(`/api/emergency-accounts/${id}/acknowledge`)).status).toBe(200);
    expect((await admin.get("/api/emergency-notices")).body).toEqual([]);
    // Read again from the store, it stays acknowledged; used again, it is said again.
    await emergency.learnEmergencyAccounts();
    expect((await admin.get("/api/emergency-notices")).body).toEqual([]);
    await signInWith(code);
    expect((await admin.get("/api/emergency-notices")).body).toMatchObject([{ id, drill: false }]);
  });

  it("holds nothing once withdrawn, its open session included, and the last one is withdrawn while the kill switch is engaged", async () => {
    const { id, code } = await aCode();
    const { agent } = await signInWith(code);
    expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    // Another emergency session cannot take it away.
    expect((await agent.delete(`/api/emergency-accounts/${id}`)).status).toBe(403);
    const gone = await admin.delete(`/api/emergency-accounts/${id}`);
    expect(gone.status).toBe(200);
    expect(gone.body.left).toBe(0);
    expect((await signInWith(code)).answer.status).toBe(401);
    expect((await agent.get("/api/auth/check")).body).toEqual({ authenticated: false });
    expect((await agent.get("/api/failsafe/state")).status).toBe(401);
  });

  it("is recorded once the store takes it, and is refused by no record that fails", async () => {
    const { code } = await aCode();
    emergency.EMERGENCY_TIMING.recordAgainMs = 20;
    const failing = vi.spyOn(storage, "createActivityLog").mockRejectedValue(new Error("SQLITE_FULL: database or disk is full"));
    expect((await signInWith(code)).answer.status).toBe(200);
    await vi.waitFor(() => expect(said.some((one) => one.includes("is written again shortly"))).toBe(true));
    failing.mockRestore();
    await vi.waitFor(async () => expect((await storage.getAllActivityLogs()).filter((one) => one.action === "emergency_login").length).toBe(1));
    emergency.EMERGENCY_TIMING.recordAgainMs = 5_000;
  });

  it("is shown once, and is in no log, no record and no later answer; and an API key makes none", async () => {
    const { code } = await aCode();
    const { agent } = await signInWith(code);
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
    await vi.waitFor(async () => expect((await storage.getAllActivityLogs()).some((one) => one.action === "emergency_login")).toBe(true));
    const everything = JSON.stringify([
      said, await storage.getAllActivityLogs(), await storage.getAllEmergencyAccounts(),
      (await admin.get("/api/emergency-accounts")).body, (await admin.get("/api/emergency-notices")).body, (await agent.get("/api/auth/check")).body,
    ]);
    expect(everything).not.toContain(code);
    expect((await admin.get("/api/emergency-accounts")).text).not.toContain("codeHash");
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false });
    const { secret } = (await admin.post("/api/api-keys").send({ name: "automation" })).body;
    expect((await request(app).post("/api/emergency-accounts").set("X-API-Key", secret).send({ holder: "x" })).status).toBe(403);
  });

  it("is said to be not known yet, never wrong, while the accounts have not been read", async () => {
    const { code } = await aCode();
    emergency._resetEmergencyForTests();
    expect((await signInWith(code)).answer.status).toBe(503);
    await emergency.learnEmergencyAccounts();
    expect((await signInWith(code)).answer.status).toBe(200);
  });
});
