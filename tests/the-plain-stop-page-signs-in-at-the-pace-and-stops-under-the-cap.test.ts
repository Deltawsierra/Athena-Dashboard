import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";

import { makeApp } from "./helpers";
import { TEST_ADMIN_PASSWORD } from "./test-admin";
import type { IStorage } from "../server/storage";

/**
 * SAFETY: the page the server writes by itself for the kill switch (server/stop-page.ts,
 * /stop) signs a person in by the sign-in's own route and presses the switch by its own.
 * It has no script, so what the console does for a person there -- waiting out a slowed
 * sign-in, going to the sign-in page when the session has ended -- it can only say, and
 * each answer of those routes has to read as a sentence on it.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let app: Express;
let storage: IStorage;
let stops: string[] = [];
let pace: typeof import("../server/sign-in-pace").pace;
let cap: typeof import("../server/session-cap").sessionCap;
let forget: () => void;
let shipped: { pace: typeof pace; cap: typeof cap };
const engine = http.createServer((req, res) => {
  const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(req.url ?? "")?.[1];
  if (abort !== undefined) stops.push(abort);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(req.url === "/api/scans/active" ? { active: [{ run_id: "run-live", target: "", kind: "scan", state: "running" }] } : { state: "aborting" }));
});
beforeAll(async () => {
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, { ATHENA_ENGINE_URL: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "ce_op_test" }); // pragma: allowlist secret
  vi.resetModules();
  app = await makeApp();
  ({ storage } = await import("../server/storage-unified"));
  ({ pace } = await import("../server/sign-in-pace"));
  ({ sessionCap: cap } = await import("../server/session-cap"));
  ({ resetLoginThrottle: forget } = await import("../server/routes"));
  shipped = { pace: { ...pace }, cap: { ...cap } };
});
afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  engine.closeAllConnections();
  await new Promise<void>((done) => engine.close(() => done()));
});
beforeEach(() => { forget(); stops = []; });
afterEach(async () => {
  vi.restoreAllMocks();
  Object.assign(pace, shipped.pace);
  Object.assign(cap, shipped.cap);
  await storage.updateAIControlSettings({ killSwitchEnabled: false });
});

type Browser = ReturnType<typeof request.agent>;
const said = (html: string) => /<p role="status">([^<]*)<\/p>/.exec(html)?.[1] ?? "";
const signIn = (browser: Browser, password = TEST_ADMIN_PASSWORD, username = "admin") => browser.post("/stop/sign-in").type("form").send({ username, password });
const press = (browser: Browser) => browser.post("/stop").type("form").send({});

describe("a sign-in on the plain page", () => {
  it("slowed by wrong passwords, says when to try again; another account's holds it not at all", async () => {
    Object.assign(pace, { firstMs: 60_000, heldMs: 0 });
    for (let i = 0; i < pace.free; i += 1) expect(said((await signIn(request.agent(app), "wrong", "somebody")).text)).toBe("Not signed in. This server says: Invalid user name or password.");
    const slowed = await signIn(request.agent(app), "wrong", "somebody");
    expect([slowed.status, slowed.headers["retry-after"]]).toEqual([429, "60"]);
    expect(slowed.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(said(slowed.text)).toBe("Not signed in. This server says: Several wrong passwords for this account came from this address, so the next answer takes " +
      "longer: it can be tried again in 60 seconds. No other account is held by this, and nobody who is signed in.");
    const admin = request.agent(app);
    expect(said((await signIn(admin)).text)).toMatch(/^Signed in as admin\./);
    expect(said((await press(admin)).text)).toMatch(/^The kill switch is engaged\./);
    expect(stops).toEqual(["run-live"]);
  });

  it("held for its turn, is then answered with the page, and lets its person press", async () => {
    Object.assign(pace, { firstMs: 200, heldMs: 5_000 });
    for (let i = 0; i < pace.free; i += 1) await signIn(request.agent(app), "wrong");
    const admin = request.agent(app);
    expect(said((await signIn(admin)).text)).toMatch(/^Signed in as admin\./);
    await press(admin);
    expect(stops).toEqual(["run-live"]);
  });

  it("while the accounts cannot be read, says what stops without this console", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(storage, "validateUser").mockRejectedValue(Object.assign(new Error("disk I/O error"), { code: "SQLITE_IOERR" }));
    const answer = await signIn(request.agent(app));
    expect(answer.status).toBe(503);
    expect(said(answer.text)).toMatch(/^Not signed in\. This server says: This server cannot read its accounts.*mythos-failsafe CLI.*the engine&#39;s own key/);
  });

  it("that failed is on the record as any other is", async () => {
    await signIn(request.agent(app), "wrong");
    await vi.waitFor(async () => expect((await storage.getAllActivityLogs()).map((one) => one.action)).toContain("login_failed"));
  });
});

describe("a press on the plain page", () => {
  /** A browser whose session its account's next sign-in has ended. */
  async function ended(): Promise<Browser> {
    cap.perAccount = 1;
    const browser = request.agent(app);
    expect((await signIn(browser)).status).toBe(200);
    expect((await signIn(request.agent(app))).status).toBe(200);
    return browser;
  }

  it("SAFETY: from a session its account's cap has just ended, still engages the switch and stops what runs", async () => {
    const answer = await press(await ended());
    expect([answer.status, said(answer.text)]).toEqual([200, expect.stringMatching(/^The kill switch is engaged\./)]);
    expect(stops).toEqual(["run-live"]);
  });

  it("from one ended a while ago, says it was not sent and why, with the sign-in beside it", async () => {
    const browser = await ended();
    cap.stopsStillGoMs = -1;
    const answer = await press(browser);
    expect(answer.status).toBe(401);
    expect(said(answer.text)).toMatch(/^Refused: the kill switch was not engaged, and no stop was sent\. This server says: This was not sent, and nothing was stopped\. You were signed out here because/);
    expect(answer.text).toContain('action="/stop/sign-in"');
    expect(stops).toEqual([]);
    expect((await signIn(browser)).status).toBe(200);
    await press(browser);
    expect(stops).toEqual(["run-live"]);
  });
});
