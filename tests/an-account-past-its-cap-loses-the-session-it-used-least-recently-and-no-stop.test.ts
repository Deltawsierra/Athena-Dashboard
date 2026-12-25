import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";

import { makeApp } from "./helpers";
import { TEST_ADMIN_PASSWORD } from "./test-admin";

/**
 * An account may be signed in at 50 places at once. Sessions are kept in this
 * server's memory for up to seven days, and their number had no bound.
 *
 * Signed in once more, the account loses the session it USED least recently, not its
 * oldest: the console somebody watches all day is the oldest. Never another account's,
 * and never the one that has just signed in. The console that is ended is told why.
 *
 * SAFETY: a Stop pressed on a console in the moment its session ends still goes. It
 * looks signed in until its next read, and nothing on it says a Stop would be refused.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let app: Express;
let stops: string[] = [];
const engine = http.createServer((req, res) => {
  const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(req.url ?? "")?.[1];
  if (abort !== undefined) stops.push(abort);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(req.url === "/api/scans/active" ? { active: [{ run_id: "run-live", target: "", kind: "scan", state: "running" }] } : { state: "aborting", status: "ok" }));
});
let cap: typeof import("../server/session-cap").sessionCap;
let shipped: typeof cap;
let testId = "";

beforeAll(async () => {
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  vi.resetModules();
  app = await makeApp();
  ({ sessionCap: cap } = await import("../server/session-cap"));
  shipped = { ...cap };
  const { storage } = await import("../server/storage-unified");
  await storage.createUser({ username: "other", password: TEST_ADMIN_PASSWORD, role: "admin", isActive: true });
  const client = await storage.createClient({ name: "C", company: "C", email: "c@c.test" });
  testId = (await storage.createTest({ clientId: client.id, testType: "vulnerability-scan", status: "running", findings: { runId: "run-mine", target: "https://offline.invalid/", results: [] } })).id;
});
afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  engine.closeAllConnections();
  await new Promise<void>((done) => engine.close(() => done()));
});

type Console = ReturnType<typeof request.agent>;
const open: Console[] = [];
async function signIn(username = "admin"): Promise<Console> {
  const one = request.agent(app);
  expect((await one.post("/api/auth/login").send({ username, password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  open.push(one);
  return one;
}
const reads = async (one: Console) => (await one.get("/api/clients")).status;
beforeEach(() => { stops = []; });
afterEach(async () => {
  for (const one of open.splice(0)) await one.post("/api/auth/logout");
  Object.assign(cap, shipped);
});

describe("an account signed in at as many places as it may be", () => {
  it("is 50, and the 51st ends one", async () => {
    expect(shipped.perAccount).toBe(50);
    const consoles: Console[] = [];
    for (let i = 0; i < 50; i += 1) consoles.push(await signIn());
    for (const one of consoles) expect(await reads(one)).toBe(200);
    await signIn();
    const statuses = await Promise.all(consoles.map(reads));
    expect(statuses.filter((status) => status === 401)).toHaveLength(1);
    expect(statuses.indexOf(401), "the one read the longest ago").toBe(0);
  });

  it("loses the session it used least recently, which need not be its oldest; and the new one stays", async () => {
    cap.perAccount = 3;
    const [watched, forgotten, third] = [await signIn(), await signIn(), await signIn()];
    expect(await reads(watched)).toBe(200);
    const fourth = await signIn();
    expect(await Promise.all([watched, forgotten, third, fourth].map(reads))).toEqual([200, 401, 200, 200]);
  });

  it("never loses it to another account, however long that one has been unused", async () => {
    cap.perAccount = 2;
    const others = await signIn("other");
    for (let i = 0; i < 5; i += 1) await signIn();
    expect(await reads(others)).toBe(200);
  });

  it("loses none when a place was given up by signing out", async () => {
    cap.perAccount = 2;
    const [first, second] = [await signIn(), await signIn()];
    await second.post("/api/auth/logout");
    await signIn();
    expect(await reads(first)).toBe(200);
  });

  it("two sign-ins at once end one each, and neither ends the other", async () => {
    cap.perAccount = 3;
    const before = [await signIn(), await signIn(), await signIn()];
    const both = await Promise.all([signIn(), signIn()]);
    expect(await Promise.all(both.map(reads))).toEqual([200, 200]);
    expect((await Promise.all(before.map(reads))).sort()).toEqual([200, 401, 401]);
  });
});

describe("the console whose session was ended", () => {
  /** A console that was signed in, and ended by the account's next sign-in. */
  async function ended(): Promise<Console> {
    cap.perAccount = 1;
    const one = await signIn();
    await signIn();
    return one;
  }

  it("is told why, by its next read, by the check a page makes as it loads, and no longer once it has signed in again", async () => {
    const one = await ended();
    const refused = await one.get("/api/clients");
    expect(refused.status).toBe(401);
    expect(refused.body.message).toMatch(/signed out here because your account signed in at more than 1 places?.*least\s+recently/);
    expect(refused.body.signedOut).toEqual({ message: refused.body.message, at: expect.stringMatching(/^\d{4}-/) });
    const check = await one.get("/api/auth/check");
    expect(check.body).toEqual({ authenticated: false, signedOut: refused.body.signedOut });
    expect((await one.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
    expect((await one.get("/api/auth/check")).body).toMatchObject({ authenticated: true });
    // A console that was never signed in is told nothing of it.
    expect((await request(app).get("/api/clients")).body).toEqual({ message: "Authentication required" });
  });

  it("SAFETY: its Stop still goes, and its kill switch; and nothing else of it does", async () => {
    const one = await ended();
    const stop = await one.post(`/api/scans/${testId}/abort`);
    expect(stop.status, JSON.stringify(stop.body)).toBe(200);
    expect(stops).toContain("run-mine");
    expect((await one.get("/api/tests")).status).toBe(401);
    expect((await one.post("/api/clients").send({ name: "N", company: "N", email: "n@n.test" })).status).toBe(401);
    expect((await one.patch("/api/ai-control").send({ killSwitchEnabled: false })).status, "a release is no stop").toBe(401);
    const kill = await one.patch("/api/ai-control").send({ killSwitchEnabled: true });
    expect(kill.status, JSON.stringify(kill.body)).toBe(200);
    expect(stops).toContain("run-live");
    await open.at(-1)!.patch("/api/ai-control").send({ killSwitchEnabled: false });
  });

  it("SAFETY: a Stop sent in the same moment as the sign-in that ends it goes, whichever is first", async () => {
    cap.perAccount = 1;
    for (let i = 0; i < 5; i += 1) {
      const one = await signIn();
      stops = [];
      const [stop] = await Promise.all([one.post(`/api/scans/${testId}/abort`), signIn()]);
      expect(stop.status).toBe(200);
      expect(stops).toContain("run-mine");
    }
  });

  it("a Stop it sends long after is refused, and says that it was not sent", async () => {
    const one = await ended();
    cap.stopsStillGoMs = -1;
    const late = await one.post(`/api/scans/${testId}/abort`);
    expect(late.status).toBe(401);
    expect(late.body.message).toMatch(/^This was not sent, and nothing was stopped\. You were signed out here/);
    expect(stops).toEqual([]);
  });

  it("is on the record: whose it was, and when it was last used", async () => {
    await ended();
    const log = (await open.at(-1)!.get("/api/logs")).body as Array<{ action: string; details: Record<string, unknown> | null }>;
    expect(log.find((one) => one.action === "session_ended")?.details).toEqual({ why: "the account's cap on sessions", cap: 1, lastUsedAt: expect.stringMatching(/^\d{4}-/) });
  });
});
