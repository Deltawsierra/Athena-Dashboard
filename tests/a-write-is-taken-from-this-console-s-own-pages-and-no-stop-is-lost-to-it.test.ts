import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { Express, Request } from "express";
import request from "supertest";

import { OWN_PAGE } from "@shared/own-page";
import { apiFetch } from "../client/src/lib/queryClient";
import { changePassword, login, logout } from "../client/src/utils/auth";
import { isStopFromTheRequest } from "../server/auth";
import { makeApp, TEST_ADMIN_PASSWORD } from "./helpers";
import { controlPlaneStandIn, type ControlPlaneStandIn } from "./helpers/control-plane-stand-in";

/**
 * A page on another port of this host is the same site to a browser, which sends this
 * console's session cookie with whatever form that page posts. So a write the cookie carries is
 * taken only from this console's own pages (server/own-page.ts), and a body is read as JSON or
 * not at all: another page's form can carry no JSON.
 *
 * SAFETY: no stop is lost to it. What a browser says outright of the sender (Sec-Fetch-Site)
 * refuses a stop too. An Origin that only does not match does not: it may be this console
 * behind a server that hides the address, and a stop nobody needed can be lifted.
 */

const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const ELSEWHERE = "http://127.0.0.1:3999";
const ID = "11111111-2222-4333-8444-555555555555";
const FROM_ELSEWHERE = "sent_from_elsewhere";
let engine: http.Server;
let plane: ControlPlaneStandIn;
let stops: string[] = [];
let app: Express;
let cookie = "";
let commands: Record<string, string> = {};

const signIn = async () => ((await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).headers["set-cookie"] as unknown as string[])[0].split(";")[0];

beforeAll(async () => {
  engine = http.createServer((req, res) => {
    const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(req.url ?? "")?.[1];
    if (abort !== undefined) stops.push(abort);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/scans/active" ? { active: [{ run_id: "run-live", target: "", kind: "scan", state: "running" }] } : { state: "aborting" }));
  });
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  plane = await controlPlaneStandIn();
  Object.assign(process.env, {
    ATHENA_ENGINE_URL: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "ce_op_test", // pragma: allowlist secret
    ATHENA_FAILSAFE_URL: plane.url, ATHENA_FAILSAFE_USER: "svc-failsafe", ATHENA_FAILSAFE_PASSWORD: "svc-password", // pragma: allowlist secret
  });
  vi.resetModules();
  app = await makeApp();
  cookie = await signIn();
  commands = Object.fromEntries(["pause", "stand_down", "terminate", "resume", "release"].map((action) => [action, plane.command(action)]));
  // The console lists the commands before anybody signs or withdraws one, and the server remembers their actions.
  expect((await request(app).get("/api/failsafe/commands").set("Cookie", cookie)).status).toBe(200);
}, 60_000);
afterAll(async () => {
  await plane.close();
  await new Promise<void>((done) => { engine.closeAllConnections(); engine.close(() => done()); });
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});
beforeEach(() => { stops = []; vi.spyOn(console, "warn").mockImplementation(() => undefined); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

type Sent = { method: string; at: string; body?: unknown };
/** Every stop there is, as its page sends it: a write that is one and is not here fails the test of the list below. */
const STOPS = (): Sent[] => [
  { method: "PATCH", at: "/api/ai-control", body: { killSwitchEnabled: true } },
  { method: "POST", at: `/api/scans/${ID}/abort` }, { method: "POST", at: `/api/scans/${ID}/backend-stop` }, { method: "POST", at: "/api/retests/run-live/abort" },
  { method: "POST", at: "/api/scans/stop-all" }, { method: "POST", at: "/api/replicas/stop-all" }, { method: "POST", at: "/api/achilles/stop-all" }, { method: "POST", at: `/api/achilles/customers/${ID}/stop` },
  ...["pause", "stand_down", "terminate"].map((action) => ({ method: "POST", at: "/api/failsafe/commands", body: { action, engineId: "engine-1", reason: "a stop" } })),
  { method: "DELETE", at: `/api/api-keys/${ID}` },
  { method: "POST", at: `/api/clients/${ID}/testing-window/close` }, { method: "DELETE", at: `/api/sites/${ID}` },
  { method: "POST", at: `/api/clients/${ID}/backend-engagement/withdraw-hosts`, body: { hosts: ["shop.example"] } },
  { method: "POST", at: `/api/assurance/deployments/${ID}/recompute`, body: { paused: true } },
  { method: "POST", at: "/api/assurance/gateway/watch" },
  ...["revoked", "contradicted"].map((toStatus) => ({ method: "POST", at: `/api/assurance/claims/${ID}/transition`, body: { toStatus, note: "x" } })),
  // A signature may be a stop's; one with nothing in it is no signature, and its route refuses it.
  { method: "POST", at: `/api/failsafe/commands/${commands.pause}/signatures`, body: { keyId: "k1", sig: "abcd" } },
  // Withdrawing a start keeps an engine stopped.
  ...["resume", "release"].map((action) => ({ method: "POST", at: `/api/failsafe/commands/${commands[action]}/cancel` })),
];
const routeOf = (one: Sent) => `${one.method} ${one.at.replace(/run-live|[0-9a-f]{8}-[0-9a-f-]{27}/g, ID)}`;

/**
 * The one write that takes a form from another site: where a SAML provider sends the browser back
 * (server/saml.ts). What stands for it in place of the page is held in tests/a-saml-provider-s-form-
 * signs-in-only-the-browser-that-began-it.test.ts. No second one is added here without its own.
 */
const A_PROVIDER_S_FORM = "POST /api/auth/saml/callback";

/** Every write the server routes, from Express's own table, with nothing in it. */
function writes(): Sent[] {
  const table = (app as unknown as { _router: { stack: Array<{ route?: { path: string | string[]; methods: Record<string, boolean> } }> } })._router.stack;
  return table.flatMap(({ route }) => (route === undefined ? [] : [route.path].flat().flatMap((at) =>
    ["post", "put", "patch", "delete"].filter((method) => route.methods[method] && at.startsWith("/api")).map((method) => ({
      method: method.toUpperCase(), at: at.replace(/:[A-Za-z]+/g, ID),
    })))));
}

const send = (one: Sent, headers: Record<string, string>, as: string | null = cookie) => {
  const req = (request(app) as unknown as Record<string, (at: string) => request.Test>)[one.method.toLowerCase()](one.at).set(headers);
  if (as !== null) req.set("Cookie", as);
  return one.body === undefined ? req : req.send(one.body as object);
};
const written = (from: number) => plane.seen.slice(from).filter((one) => one.method !== "GET" && !one.path.startsWith("/api/token/"));

const SAID_OUTRIGHT: Array<Record<string, string>> = [
  { "Sec-Fetch-Site": "same-site", Origin: ELSEWHERE }, { "Sec-Fetch-Site": "cross-site", Origin: "https://elsewhere.example" }, { "Sec-Fetch-Site": "cross-site" },
];
const ONLY_NOT_MATCHING: Array<Record<string, string>> = [{ Origin: ELSEWHERE }, { Origin: "null" }];

describe("a write the session's cookie carries", () => {
  it("is refused, on every route there is, when it was sent from another page; and nothing is done", async () => {
    const all = writes().filter((one) => routeOf(one) !== A_PROVIDER_S_FORM);
    expect(all.length).toBe(writes().length - 1);
    expect(all.length).toBeGreaterThan(50);
    const from = plane.seen.length;
    // One that is a stop whatever is in it is held to the rule for stops, below.
    const always = new Set(STOPS().filter((stop) => stop.body === undefined || /\/(signatures|withdraw-hosts)$/.test(stop.at)).filter((stop) => !stop.at.endsWith("/cancel")).map(routeOf));
    for (const one of all) {
      for (const headers of [...SAID_OUTRIGHT, ...(always.has(routeOf(one)) ? [] : ONLY_NOT_MATCHING)]) {
        const res = await send(one, headers);
        expect([res.status, res.body.reason], `${one.method} ${one.at} ${JSON.stringify(headers)}`).toEqual([403, FROM_ELSEWHERE]);
        expect(res.body.message).toMatch(/^Refused: this was sent from .+, not from this console's own page, so nothing was done\. Open the console at its own address and do it there\.$/);
      }
    }
    expect(written(from)).toEqual([]);
    expect(stops).toEqual([]);
    expect((await request(app).get("/api/auth/check").set("Cookie", cookie)).body.authenticated, "the sign-out among them was refused too").toBe(true);
  }, 120_000);

  it.each<[string, Record<string, string>]>([
    ["a browser says it came from this page, whatever a server in front makes of the address", { "Sec-Fetch-Site": "same-origin", Origin: "https://console.example" }],
    ["the person sent it themselves", { "Sec-Fetch-Site": "none" }],
    ["the desktop window, whose page is this server's own", { "Sec-Fetch-Site": "same-origin", Origin: "http://127.0.0.1:5000", Host: "127.0.0.1:5000" }],
    ["an older browser, at this server's own address", { Origin: "http://console.example:5000", Host: "console.example:5000" }],
    ["an older browser, behind a server that names the address it was asked at", { Origin: "http://console.example", Host: "127.0.0.1:5000", "X-Forwarded-Host": "console.example" }],
    ["an older browser, behind a server that hides it: this console's page says it is itself", { Origin: "http://console.example", Host: "127.0.0.1:5000", [OWN_PAGE]: "1" }],
    ["nothing says where it came from, as from a script", {}],
  ])("is taken from: %s", async (_when, headers) => {
    const res = await send({ method: "POST", at: "/api/clients", body: { name: "one", company: "one", email: "one@example.invalid" } }, headers);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  });

  it("the desktop window opens this server's own address, and nothing else", () => {
    const main = fs.readFileSync(path.resolve(__dirname, "../electron-main.cjs"), "utf8");
    expect(main).toContain("mainWindow.loadURL(`${SERVER_ORIGIN}/`)");
    expect(main.match(/\.load(URL|File)\(/g)).toHaveLength(1);
  });

  it("the page's own word cannot be sent by another page: the server lets no other origin send it", async () => {
    const asked = await request(app).options("/api/users").set({ Origin: ELSEWHERE, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": OWN_PAGE.toLowerCase() });
    expect(Object.keys(asked.headers).filter((name) => name.startsWith("access-control-"))).toEqual([]);
    // Where the browser says outright that it is another page's, the word changes nothing.
    expect((await send({ method: "POST", at: "/api/clients", body: {} }, { ...SAID_OUTRIGHT[0], [OWN_PAGE]: "1" })).body.reason).toBe(FROM_ELSEWHERE);
  });

  it("carries that word from every place the page writes: the app's one writer, the sign-in, the sign-out and the password change", async () => {
    const sent: Array<[string, string | null]> = [];
    vi.stubGlobal("fetch", vi.fn(async (at: string, init?: RequestInit) => {
      sent.push([`${init?.method} ${at}`, new Headers(init?.headers).get(OWN_PAGE)]);
      return new Response(JSON.stringify({ user: { username: "x" } }), { status: 200, headers: { "Content-Type": "application/json" } });
    }));
    await apiFetch("POST", "/api/x", {});
    await apiFetch("DELETE", "/api/y");
    await apiFetch("PATCH", "/api/z", {}, { "Idempotency-Key": "k" });
    await login("x", "y");
    await changePassword("x", "y");
    await logout();
    expect(sent).toEqual([
      ["POST /api/x", "1"], ["DELETE /api/y", "1"], ["PATCH /api/z", "1"], ["POST /api/auth/login", "1"], ["POST /api/auth/change-password", "1"], ["POST /api/auth/logout", "1"],
    ]);
  });

  it("a caller with no cookie is not asked where it is: a key's write goes, and one with nothing is told to sign in", async () => {
    const made = (await send({ method: "POST", at: "/api/api-keys", body: { name: "a script" } }, {})).body;
    for (const headers of [...SAID_OUTRIGHT, ...ONLY_NOT_MATCHING]) {
      expect((await send({ method: "POST", at: "/api/clients", body: { name: "k", company: "k", email: "k@example.invalid" } }, { ...headers, "X-API-Key": made.secret }, null)).status).toBe(201);
      expect((await send({ method: "POST", at: "/api/clients", body: {} }, headers, null)).status).toBe(401);
    }
  });
});

describe("a stop", () => {
  it("is refused only where the browser says outright that another page sent it, and goes where an origin merely does not match: every one there is", async () => {
    for (const one of STOPS()) {
      const at = `${one.method} ${one.at} ${JSON.stringify(one.body ?? {})}`;
      for (const headers of SAID_OUTRIGHT) {
        const from = plane.seen.length;
        const res = await send(one, headers);
        expect([res.status, res.body.reason], at).toEqual([403, FROM_ELSEWHERE]);
        expect([stops, written(from)], at).toEqual([[], []]);
      }
      for (const headers of [...ONLY_NOT_MATCHING, { ...ONLY_NOT_MATCHING[0], Host: "127.0.0.1:5000" }, {}]) {
        const res = await send(one, headers);
        // Handled by its own route: done, or (a scan or a key that is none) said to be none.
        expect([401, 403, 415], `${at}: ${res.status} ${JSON.stringify(res.body)}`).not.toContain(res.status);
      }
      stops = [];
    }
    await send({ method: "PATCH", at: "/api/ai-control", body: { killSwitchEnabled: false, systemStatus: "active" } }, {});
  }, 60_000);

  it("the list of them is whole: each write the server knows for a stop is on it", () => {
    const bodies = [{}, { killSwitchEnabled: true }, { action: "pause" }, { action: "stand_down" }, { action: "terminate" }, { paused: true }, { toStatus: "revoked" }, { toStatus: "contradicted" }];
    const known = new Set(writes().flatMap((one) => bodies.filter((body) => isStopFromTheRequest({ method: one.method, baseUrl: "", path: one.at, body } as Request)).map(() => routeOf(one))));
    const listed = new Set(STOPS().map(routeOf));
    expect(Array.from(known).filter((one) => !listed.has(one))).toEqual([]);
    expect(known.size).toBeGreaterThan(6);
  });

  it("a withdrawal that would take a stop away, or whose command is not known here, is no stop: an origin that does not match refuses it", async () => {
    for (const command of [commands.pause, commands.stand_down, commands.terminate, ID]) {
      expect((await send({ method: "POST", at: `/api/failsafe/commands/${command}/cancel` }, ONLY_NOT_MATCHING[0])).body.reason, command).toBe(FROM_ELSEWHERE);
    }
  });
});

describe("a body", () => {
  const FORM = { "Content-Type": "application/x-www-form-urlencoded" }, TEXT = { "Content-Type": "text/plain" };

  it("is read as JSON or not at all: a form or a text on any write is refused as one, and does nothing", async () => {
    const from = plane.seen.length;
    const always = new Set(STOPS().filter((stop) => stop.body === undefined || /\/(signatures|withdraw-hosts)$/.test(stop.at)).map(routeOf));
    for (const one of writes()) {
      if (routeOf(one) === A_PROVIDER_S_FORM) continue;
      if (always.has(routeOf(one)) && !one.at.endsWith("/cancel")) continue;
      for (const kind of [FORM, TEXT]) {
        const res = await send({ ...one, body: "name=x&username=x&password=y&action=resume&paused=false" }, kind);
        expect([res.status, res.body.reason], `${one.method} ${one.at} ${kind["Content-Type"]}`).toEqual([415, "body_not_json"]);
      }
    }
    expect(written(from)).toEqual([]);
  }, 120_000);

  it("the one form another site may send signs nobody in and out of nothing, without a sign-in this browser began", async () => {
    const from = plane.seen.length;
    for (const headers of SAID_OUTRIGHT) {
      const res = await send({ method: "POST", at: "/api/auth/saml/callback", body: "SAMLResponse=x" }, { ...FORM, ...headers });
      expect([res.status, res.headers.location]).toEqual([303, "/?signin=expired"]);
      expect(String(res.headers["set-cookie"])).not.toContain("athena.sid");
    }
    expect(written(from)).toEqual([]);
    expect((await request(app).get("/api/auth/check").set("Cookie", cookie)).body.authenticated).toBe(true);
  });

  it("a sign-in by another page's form gives no session, with a cookie or without one", async () => {
    for (const as of [null, cookie]) {
      const res = await request(app).post("/api/auth/login").set(as === null ? {} : { Cookie: as }).type("form").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
      expect([res.status, res.headers["set-cookie"]]).toEqual([415, undefined]);
    }
  });

  it("a stop that needs no body goes whatever is sent with it", async () => {
    expect((await send({ method: "POST", at: "/api/retests/run-live/abort", body: "x=1" }, FORM)).status).toBe(200);
    expect(stops).toEqual(["run-live"]);
  });

  it("a key's form is read, as before: no page's form can carry a key, and a script may pause with one", async () => {
    const made = (await send({ method: "POST", at: "/api/api-keys", body: { name: "a script" } }, {})).body;
    const from = plane.seen.length;
    const res = await request(app).post("/api/failsafe/commands").set("X-API-Key", made.secret).type("form").send({ action: "pause", engineId: "engine-1", reason: "a stop" });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect(written(from).map((one) => one.path)).toEqual(["/api/failsafe/commands/"]);
  });
});
