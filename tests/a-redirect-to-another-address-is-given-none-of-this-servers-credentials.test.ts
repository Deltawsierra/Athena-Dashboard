import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { makeApp, signIn } from "./helpers";
import { controlPlaneStandIn, newServiceToken, type ControlPlaneStandIn } from "./helpers/control-plane-stand-in";

/**
 * What a stop answered with a redirect takes along (server/control-plane.ts
 * sendStop). To the same origin, all of it: the method, the body and the
 * credentials. To another origin, none of this server's credentials: not the
 * service account's token, not the failsafe service token, and not the
 * password or the refresh token a sign-in or a refresh carries in its body. The
 * configured address was given them; whatever it points at was not.
 *
 * fetch, which sent these before, held back the first of the four and sent the
 * other three on.
 *
 * One other origin is the same address: a host that sends http callers to its
 * own https. A deployment configured with the http address of a backend that
 * answers 308 to https has its stops taken there with the service token, and
 * keeps them.
 */

vi.setConfig({ testTimeout: 60_000 });

const TOKEN = newServiceToken();
const PASSWORD = "svc-password"; // pragma: allowlist secret
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN"];

/** The address this server is configured with: it answers every request `status`, sending it to `to`. */
async function pointingTo(status: number, to: (url: string) => string) {
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    req.resume();
    res.writeHead(status, { Location: to(req.url ?? "/") });
    res.end();
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    asked, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  };
}

let elsewhere: ControlPlaneStandIn;
let front: Awaited<ReturnType<typeof pointingTo>> | undefined;
let warned: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  elsewhere = await controlPlaneStandIn({ serviceToken: TOKEN });
  warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(async () => {
  warned.mockRestore();
  await front?.close();
  front = undefined;
  await elsewhere.close();
  for (const name of ENV) delete process.env[name];
});

async function boot(url: string, { serviceToken = true } = {}) {
  process.env.ATHENA_FAILSAFE_URL = url;
  process.env.ATHENA_FAILSAFE_USER = "svc-failsafe";
  process.env.ATHENA_FAILSAFE_PASSWORD = PASSWORD;
  if (serviceToken) process.env.ATHENA_FAILSAFE_SERVICE_TOKEN = TOKEN;
  vi.resetModules();
  const app = await makeApp();
  consoles.push(() => app.locals.owedPauses.halt());
  return signIn(app);
}
/** Ends what a console of an earlier test goes on sending: a pause nobody answered is owed. */
const consoles: Array<() => void> = [];
afterEach(() => { for (const halt of consoles.splice(0)) halt(); });

const pause = (admin: Awaited<ReturnType<typeof signIn>>, deployment = randomUUID()) =>
  admin.post(`/api/assurance/deployments/${deployment}/recompute`).send({ paused: true });

describe("a stop redirected to another address", () => {
  it.each([307, 308])("is sent on there (%s) without the service token, and nothing signs in there", async (status) => {
    front = await pointingTo(status, (url) => `${elsewhere.url}${url}`);
    const admin = await boot(front.url);
    const answer = await pause(admin);

    const sent = elsewhere.seen.filter((one) => /\/recompute\/$/.test(one.path));
    expect(sent.length, "the stop itself is sent on, as it always was").toBeGreaterThan(0);
    for (const one of sent) {
      expect(one).toMatchObject({ method: "POST", body: '{"paused":true}' });
      expect(one.serviceToken, "the failsafe service token").toBeUndefined();
      expect(one.bearer, "the service account's token").toBeUndefined();
    }
    expect(elsewhere.seen.filter((one) => one.body.includes(PASSWORD)), "the service account's password").toEqual([]);

    // Refused there: the person who pressed it is told which address, and what to set.
    expect(answer.status).toBe(503);
    expect(JSON.stringify(answer.body)).toContain(elsewhere.url);
    expect(JSON.stringify(answer.body)).toContain("ATHENA_FAILSAFE_URL");
    const said = warned.mock.calls.map((call) => String(call[0])).filter((line) => line.includes(elsewhere.url));
    expect(said.length).toBeGreaterThan(0);
    expect([...said, JSON.stringify(answer.body)].join("\n")).not.toContain(TOKEN);
  });

  it("carries neither a token in hand nor, for the next one, the refresh token", async () => {
    // A backend that answered here, and then moved.
    let moved = false;
    const own = await controlPlaneStandIn({ serviceToken: TOKEN });
    const server = http.createServer((req, res) => {
      const to = moved ? elsewhere.url : own.url;
      if (moved) { req.resume(); res.writeHead(307, { Location: `${to}${req.url}` }); res.end(); return; }
      req.pipe(http.request(`${to}${req.url}`, { method: req.method, headers: req.headers }, (back) => {
        res.writeHead(back.statusCode ?? 500, back.headers);
        back.pipe(res);
      }));
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    try {
      const admin = await boot(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { serviceToken: false });
      expect((await pause(admin)).status, "signed in, and paused").toBe(200);
      const [refresh] = own.refreshIssuedTo("svc-failsafe");
      expect(refresh).toBeTruthy();
      moved = true;
      expect((await pause(admin)).status).toBe(503);
      expect(elsewhere.seen.map((one) => one.path)).toEqual([expect.stringMatching(/\/recompute\/$/)]);
      expect(elsewhere.seen[0].bearer).toBeUndefined();
      expect(elsewhere.seen.filter((one) => one.body.includes(refresh) || one.body.includes(PASSWORD))).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
      await own.close();
    }
  });

  it("is followed nowhere by the failsafe console's client", async () => {
    front = await pointingTo(307, (url) => `${elsewhere.url}${url}`);
    const admin = await boot(front.url);
    const answer = await admin.post("/api/failsafe/commands").send({ action: "pause", engineId: "engine-1", reason: "now" });
    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(front.asked).toContain("POST /api/failsafe/commands/");
    expect(elsewhere.seen.filter((one) => one.path.startsWith("/api/failsafe/") || one.serviceToken !== undefined)).toEqual([]);
  });
});

describe("a stop redirected from a host's http to its own https", () => {
  const NAME = "backend.athena.test";
  const real = { http: http.request, https: https.request };
  afterEach(() => { http.request = real.http; https.request = real.https; });

  /** http://NAME sends every caller to `to`; every https address is `elsewhere`. (Neither standard port is one a test may listen on.) */
  function served(to: (path: string) => string) {
    const reached: string[] = [];
    type Call = (url: URL, options: http.RequestOptions, answered: (res: http.IncomingMessage) => void) => http.ClientRequest;
    const via = (base: string): Call => (url, options, answered) => {
      reached.push(`${options.method} ${url.origin}`);
      return real.http(new URL(url.pathname + url.search, base), { ...options, lookup: undefined }, answered);
    };
    http.request = ((url: unknown, ...rest: unknown[]) => (url instanceof URL && url.hostname === NAME
      ? via(front!.url)(url, ...(rest as [http.RequestOptions, never]))
      : (real.http as unknown as (...all: unknown[]) => unknown)(url, ...rest))) as typeof http.request;
    https.request = via(elsewhere.url) as unknown as typeof https.request;
    return pointingTo(308, to).then((made) => { front = made; return reached; });
  }

  it.each([[true, "service token"], [false, "bearer"]] as const)("is taken there, with its credentials (service token configured: %s)", async (serviceToken, by) => {
    const reached = await served((path) => `https://${NAME}${path}`);
    const admin = await boot(`http://${NAME}`, { serviceToken });
    expect((await pause(admin)).status).toBe(200);
    expect(elsewhere.seen.filter((one) => /\/recompute\/$/.test(one.path))).toEqual([expect.objectContaining({ method: "POST", by })]);
    expect(reached.slice(-2)).toEqual([`POST http://${NAME}`, `POST https://${NAME}`]);
    expect(warned.mock.calls.map((call) => String(call[0])).filter((line) => line.includes("sent a stop on"))).toEqual([]);
  });

  it.each([
    ["another host", "https://other.athena.test"],
    ["a name under it", `https://api.${NAME}`],
    ["another port of it", `https://${NAME}:8443`],
  ])("and to %s, https or not, without them", async (_what, origin) => {
    await served((path) => `${origin}${path}`);
    const admin = await boot(`http://${NAME}`);
    expect((await pause(admin)).status).toBe(503);
    const stops = elsewhere.seen.filter((one) => /\/recompute\/$/.test(one.path));
    expect(stops.length).toBeGreaterThan(0);
    for (const one of stops) expect([one.serviceToken, one.bearer, one.by]).toEqual([undefined, undefined, null]);
  });
});

describe("a stop redirected within its own address", () => {
  it("is sent on whole: the same method, body and credentials", async () => {
    const seen: Array<{ url?: string; method?: string; token: unknown; bearer: unknown; body: string }> = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        if (req.url === "/api/token/") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ access: "access-1", refresh: "refresh-1" }));
          return;
        }
        seen.push({ url: req.url, method: req.method, token: req.headers["x-failsafe-service-token"], bearer: req.headers.authorization, body });
        const moved = req.url?.startsWith("/moved");
        // The first answer refuses the service token, so that the account's own is in hand and rides along.
        res.writeHead(seen.length === 1 ? 401 : moved ? 200 : 307, { "Content-Type": "application/json", ...(moved ? {} : { Location: `/moved${req.url}` }) });
        res.end("{}");
      });
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    try {
      const admin = await boot(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
      const deployment = randomUUID();
      expect((await pause(admin, deployment)).status).toBe(200);
      const path = `/api/assurance/deployments/${deployment}/recompute/`;
      const whole = { method: "POST", token: TOKEN, bearer: "Bearer access-1", body: '{"paused":true}' };
      expect(seen.slice(1)).toEqual([{ url: path, ...whole }, { url: `/moved${path}`, ...whole }]);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
});
