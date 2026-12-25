import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { Express } from "express";
import request from "supertest";

import { serveBuiltClient } from "../server/built-client";
import { makeApp, TEST_ADMIN_PASSWORD } from "./helpers";

/**
 * SAFETY: a console whose own files do not load -- a bundle broken by an update, a file that is
 * gone -- draws nothing, and drew no stop. The server still takes every stop, so it writes a
 * page of its own for the kill switch (server/stop-page.ts), at /stop: a form, no script, and
 * none of the console's files. A press on it is the switch's own route, with its guards and in
 * its order: an administrator's is taken, anybody else's is refused and said as refused. An
 * update restarts the server and signs everybody out, so the page signs a person in too.
 */

const ENGINE = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"] as const;
const saved = Object.fromEntries(ENGINE.map((key) => [key, process.env[key]]));
let engine: http.Server;
let stops: string[] = [];
let app: Express;
let built = "";

beforeAll(async () => {
  engine = http.createServer((req, res) => {
    const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(req.url ?? "")?.[1];
    if (abort !== undefined) stops.push(abort);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/scans/active" ? { active: [{ run_id: "run-live", target: "", kind: "scan", state: "running" }] } : { state: "aborting" }));
  });
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, { ATHENA_ENGINE_URL: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "ce_op_test" }); // pragma: allowlist secret
  app = await makeApp();
  // The console as an update may leave it: its page, and none of the files the page names.
  built = fs.mkdtempSync(path.join(os.tmpdir(), "athena-broken-client-"));
  fs.copyFileSync(path.resolve(__dirname, "../client/index.html"), path.join(built, "index.html"));
  serveBuiltClient(app, built);
}, 60_000);
afterAll(async () => {
  fs.rmSync(built, { recursive: true, force: true });
  await new Promise<void>((done) => { engine.closeAllConnections(); engine.close(() => done()); });
  for (const key of ENGINE) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});
const said = (html: string) => /<p role="status">([^<]*)<\/p>/.exec(html)?.[1];
const signIn = (browser: ReturnType<typeof request.agent>, username = "admin", password = TEST_ADMIN_PASSWORD) =>
  browser.post("/stop/sign-in").type("form").send({ username, password });

describe("the server's own page for the kill switch", () => {
  it("needs none of the console's files and no script, may send its form to this server alone, and is never kept", async () => {
    const res = await request(app).get("/stop");
    expect([res.status, res.headers["content-type"], res.headers["cache-control"]]).toEqual([200, "text/html; charset=utf-8", "no-store"]);
    expect(res.headers["content-security-policy"]).toBe("default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    expect(res.text).not.toMatch(/<script|src=|<link|stylesheet|style=/i);
    expect(Array.from(res.text.matchAll(/<form method="post" action="([^"]+)"/g), (one) => one[1])).toEqual(["/stop", "/stop/sign-in"]);
    expect(said(res.text), "nothing is said before a press").toBeUndefined();
    // The console's own page leads there, on its own, when none of its files start it.
    const page = await request(app).get("/dashboard");
    expect(page.text).toMatch(/<div id="root">[\s\S]*href="\/stop"[\s\S]*<\/div>/);
  });

  it("refuses a press nobody signed in made, and sends no stop", async () => {
    stops = [];
    const res = await request(app).post("/stop").type("form").send({});
    expect([res.status, said(res.text)]).toEqual([401,
      "Refused: the kill switch was not engaged, and no stop was sent. This server says: Authentication required. Nobody is signed in on this browser: sign in as an administrator, then press it again."]);
    expect(stops).toEqual([]);
  });

  it("signs a person in, says a wrong password as one, and takes only an administrator's press", async () => {
    const { storage } = await import("../server/storage-unified");
    const word = `${TEST_ADMIN_PASSWORD}-other`;
    await storage.createUser({ username: "reader<b>", password: word, role: "user", email: null } as never);
    const wrong = await signIn(request.agent(app), "admin", "not the password");
    expect([wrong.status, said(wrong.text)]).toEqual([401, "Not signed in. This server says: Invalid username or password."]);
    const reader = request.agent(app);
    const signed = await signIn(reader, "reader<b>", word);
    // What was typed is drawn as text.
    expect([signed.status, said(signed.text)]).toEqual([200, "Signed in as reader&lt;b&gt;. Nothing has been stopped yet: press the kill switch."]);
    stops = [];
    const refused = await reader.post("/stop").type("form").send({});
    expect([refused.status, said(refused.text)]).toEqual([403,
      "Refused: the kill switch was not engaged, and no stop was sent. This server says: Admin role required. It takes this press from an administrator only."]);
    expect(stops).toEqual([]);
  });

  it("an administrator's press engages the switch and stops what the engine is running, whatever else the form carries", async () => {
    const admin = request.agent(app);
    expect((await signIn(admin)).status).toBe(200);
    stops = [];
    const log = vi.spyOn(console, "log");
    const res = await admin.post("/stop").type("form").send({ killSwitchEnabled: "false", systemStatus: "active" });
    const logged = log.mock.calls.map((one) => String(one[0]));
    log.mockRestore();
    expect(logged.filter((line) => line.startsWith("PATCH /api/ai-control 200")), "the request log names the press").toHaveLength(1);
    expect(res.status, res.text).toBe(200);
    expect(said(res.text)).toMatch(/^The kill switch is engaged\./);
    expect(stops).toEqual(["run-live"]);
    expect((await admin.get("/api/ai-control")).body.killSwitchEnabled).toBe(true);
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
  });

  it("goes when the database does not answer, as the switch does everywhere", async () => {
    const admin = request.agent(app);
    await signIn(admin);
    const { storage } = await import("../server/storage-unified");
    const read = vi.spyOn(storage, "getUser").mockRejectedValue(new Error("the database is locked"));
    stops = [];
    const res = await admin.post("/stop").type("form").send({});
    read.mockRestore();
    expect(stops).toEqual(["run-live"]);
    expect(said(res.text)).toMatch(/^The kill switch is engaged\./);
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
  });

  it("is what the server answers when the console's page itself cannot be read; and no other path is taken for it", async () => {
    fs.renameSync(path.join(built, "index.html"), path.join(built, "gone.html"));
    const res = await request(app).get("/dashboard");
    fs.renameSync(path.join(built, "gone.html"), path.join(built, "index.html"));
    expect(res.status).toBe(500);
    expect(res.text).toContain('action="/stop"');
    expect(said(res.text)).toBe("The console&#39;s own page could not be read on this server. This one needs none of its files.");
    for (const at of ["/stopped", "/stop/else"]) expect((await request(app).get(at)).text, at).not.toContain('action="/stop"');
  });
});
