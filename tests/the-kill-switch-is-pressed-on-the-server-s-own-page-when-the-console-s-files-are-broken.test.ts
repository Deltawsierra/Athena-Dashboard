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
    // What became of the stops is said, from the answer the switch's route gives.
    expect(said(res.text)).toBe("The kill switch is engaged. No engine scan was recorded as running, so none was sent a stop. " +
      "The engine also listed 1 live run that no running scan here recorded (1 with no record here at all); it was sent a stop, and the engine accepted it.");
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
    expect(said(res.text)).toMatch(/it was sent a stop, and the engine accepted it/);
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
  });

  it("only ever stops: no field, value, query, body or repeated press lifts an engaged switch or writes anything else", async () => {
    const admin = request.agent(app);
    await signIn(admin);
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active", maxConcurrentTests: 7 });
    expect((await admin.post("/stop").type("form").send({})).status).toBe(200);
    const engaged = (await admin.get("/api/ai-control")).body;
    expect([engaged.killSwitchEnabled, engaged.systemStatus, engaged.maxConcurrentTests]).toEqual([true, "active", 7]);
    const tries: Array<() => PromiseLike<{ status: number }>> = [
      () => admin.post("/stop").type("form").send({}),
      () => admin.post("/stop").type("form").send("killSwitchEnabled=false&killSwitchEnabled=true&systemStatus=shutdown&maxConcurrentTests=1"),
      () => admin.post("/stop?killSwitchEnabled=false&_method=DELETE").type("form").send({ _method: "GET", engaged: "false" }),
      () => admin.post("/stop/").set("X-HTTP-Method-Override", "DELETE").send({ killSwitchEnabled: false, maxConcurrentTests: 1 }),
      () => admin.post("/stop").set("Content-Type", "text/plain").send("killSwitchEnabled=false"),
      () => admin.post("/stop/sign-in").type("form").send({ username: "admin", password: TEST_ADMIN_PASSWORD, killSwitchEnabled: "false", role: "user" }),
      () => admin.get("/stop?killSwitchEnabled=false"),
    ];
    for (const [index, one] of Array.from(tries.entries())) {
      expect((await one()).status, `try ${index}`).toBe(200);
      const now = (await admin.get("/api/ai-control")).body;
      expect([now.killSwitchEnabled, now.systemStatus, now.maxConcurrentTests], `try ${index}`).toEqual([true, "active", 7]);
    }
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
  });

  describe("a form another site sends", () => {
    const REFUSED = (from: string) => `Refused: the kill switch was not engaged, and no stop was sent. The form was sent from ${from}, not from this page. Open /stop at this server's own address and press it there.`.replace(/'/g, "&#39;");
    const foreign: Array<[string, Record<string, string>, string]> = [
      ["the browser says it came from another site", { "Sec-Fetch-Site": "cross-site", Origin: "https://elsewhere.example" }, "https://elsewhere.example"],
      ["the browser says it came from another port or name of this site", { "Sec-Fetch-Site": "same-site", Origin: "http://127.0.0.1:3999" }, "http://127.0.0.1:3999"],
      ["the browser names no origin and says it is another site", { "Sec-Fetch-Site": "cross-site" }, "another site"],
      ["an older browser sends the origin alone", { Origin: "https://elsewhere.example" }, "https://elsewhere.example"],
      ["the origin is withheld", { Origin: "null" }, "another site"],
    ];
    it.each(foreign)("is refused, press and sign-in, with the session's cookie on it: %s", async (_when, headers, from) => {
      const admin = request.agent(app);
      await signIn(admin);
      stops = [];
      const pressed = await admin.post("/stop").set(headers).type("form").send({});
      expect([pressed.status, said(pressed.text)]).toEqual([403, REFUSED(from)]);
      expect(stops).toEqual([]);
      expect((await admin.get("/api/ai-control")).body.killSwitchEnabled).toBe(false);
      const other = request.agent(app);
      const signed = await other.post("/stop/sign-in").set(headers).type("form").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
      expect([signed.status, signed.headers["set-cookie"]]).toEqual([403, undefined]);
      expect(said(signed.text)).toMatch(/^Refused: nobody was signed in\. The form was sent from /);
      expect((await other.get("/api/auth/check")).body).toEqual({ authenticated: false });
    });

    it.each<[string, Record<string, string>]>([
      ["this page, by a browser that says so", { "Sec-Fetch-Site": "same-origin", Origin: "https://console.example" }],
      ["the person, with no page behind it", { "Sec-Fetch-Site": "none" }],
      ["this page, by an older browser, behind a server that names the address it was asked at", { Origin: "http://console.example", "X-Forwarded-Host": "console.example" }],
      // It cannot be told from this page's own: a stop nobody needed is lifted, and one that was needed and refused is not made up for.
      ["a browser that sends none of these headers", {}],
    ])("is not what this is, and the press goes: %s", async (_when, headers) => {
      const admin = request.agent(app);
      await signIn(admin);
      stops = [];
      expect((await admin.post("/stop").set(headers).type("form").send({})).status).toBe(200);
      expect(stops).toEqual(["run-live"]);
      await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
    });

    it("a press from this page goes though the origin does not match, as behind a server that hides the address: the page carries a word only its own session is shown", async () => {
      const admin = request.agent(app);
      const word = (html: string) => /<input type="hidden" name="page" value="([^"]+)">/.exec(html)?.[1];
      const mine = word((await signIn(admin)).text);
      expect(mine).toBeTruthy();
      expect(word((await admin.get("/stop")).text)).toBe(mine);
      const other = request.agent(app);
      expect(word((await other.get("/stop")).text), "nobody signed in is shown none").toBeUndefined();
      const theirs = word((await signIn(other)).text);
      expect(theirs).not.toBe(mine);
      stops = [];
      const hidden = { Origin: "http://console.example" };
      for (const page of [theirs, "", undefined, `${mine}x`]) {
        expect((await admin.post("/stop").set(hidden).type("form").send(page === undefined ? {} : { page })).status, String(page)).toBe(403);
      }
      expect(stops).toEqual([]);
      expect((await admin.post("/stop").set(hidden).type("form").send({ page: mine })).status).toBe(200);
      expect(stops).toEqual(["run-live"]);
      await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
    });
  });

  it("is framed by no page and kept by no cache, whatever it answers", async () => {
    const admin = request.agent(app);
    const answers = [
      await request(app).get("/stop"), await request(app).post("/stop").type("form").send({}), await signIn(request.agent(app), "admin", "not the password"),
      await signIn(admin), await admin.post("/stop").type("form").send({}), await admin.post("/stop").set("Origin", "https://elsewhere.example").type("form").send({}),
    ];
    expect(answers.map((one) => one.status)).toEqual([200, 401, 401, 200, 200, 403]);
    for (const one of answers) {
      expect(one.headers["cache-control"]).toBe("no-store");
      expect(one.headers["x-frame-options"]).toBe("DENY");
      expect(one.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
      expect(one.headers.etag, "nothing to ask again by").toBeUndefined();
    }
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "active" });
  });

  it("a failed sign-in counts as any other, and says nothing of whether the account exists", async () => {
    const { storage } = await import("../server/storage-unified");
    const word = `${TEST_ADMIN_PASSWORD}-counted`;
    await storage.createUser({ username: "counted", password: word, role: "admin", email: null } as never);
    const gone = await storage.createUser({ username: "left", password: word, role: "admin", email: null } as never);
    await storage.updateUser(gone.id, { isActive: false });
    const known = await signIn(request.agent(app), "counted", "wrong"), unknown = await signIn(request.agent(app), "nobody-here", "wrong"), left = await signIn(request.agent(app), "left", word);
    expect([known.status, unknown.status, left.status]).toEqual([401, 401, 401]);
    expect(unknown.text).toBe(known.text);
    expect(left.text).toBe(known.text);
    // Counted with the ordinary sign-in's, for one account from one address (server/sign-in-pace.ts): as many here as are
    // free, and the right password waits its turn there too. A name no account has, and one that may not sign in, wait the same.
    const { pace } = await import("../server/sign-in-pace");
    const shipped = { ...pace };
    Object.assign(pace, { firstMs: 60_000, heldMs: 0 });
    try {
      const held: string[] = [];
      for (const [name, right] of [["counted", word], ["nobody-here", word], ["left", word]]) {
        for (let one = 1; one < pace.free; one += 1) expect((await signIn(request.agent(app), name, "wrong")).status).toBe(401);
        const there = await request(app).post("/api/auth/login").send({ username: name, password: right });
        expect([there.status, there.headers["retry-after"]]).toEqual([429, "60"]);
        const here = await signIn(request.agent(app), name, right);
        expect([here.status, here.headers["retry-after"]]).toEqual([429, "60"]);
        held.push(here.text);
      }
      expect(said(held[0])).toMatch(/^Not signed in\. This server says: Several wrong passwords for this account came from this address.*again in 60 seconds\./);
      expect(new Set(held).size, "the same page for each").toBe(1);
    } finally {
      Object.assign(pace, shipped);
    }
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
