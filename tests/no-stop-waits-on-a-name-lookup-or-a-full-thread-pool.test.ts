import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import dns from "node:dns";
import { spawn } from "node:child_process";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import request from "supertest";

import { makeApp, signIn } from "./helpers";
import { controlPlaneStandIn, newServiceToken, type ControlPlaneStandIn, type Seen } from "./helpers/control-plane-stand-in";

/**
 * SAFETY: no stop this server relays waits on a live name lookup, or on the
 * thread pool one runs on.
 *
 * getaddrinfo runs on libuv's thread pool, and so does scrypt, which every
 * sign-in runs: a flood of sign-ins fills the pool, and a lookup queues behind
 * it. The engine's stops and the failsafe console's take their address from a
 * cache resolved ahead of time (server/dns-cache.ts). The stops the
 * control-plane client sends -- a deployment paused, a claim revoked or
 * contradicted, a scan's stop mirrored, an engagement withdrawn, and the
 * service account's own sign-in when no service token is configured -- went
 * through fetch, which looks the name up each time it opens a connection.
 *
 * Every stop this server relays is pressed here, by a host NAME and with no
 * connection left open to it, three times over:
 *   - with every lookup held unanswered (a resolver that hangs);
 *   - with the thread pool full of long work;
 *   - behind a flood of failed sign-ins.
 * Each must reach its stop route all the same. Nothing is bounded in
 * milliseconds: the first can only pass with no lookup made, the others only
 * ahead of the work queued before the stop, whatever else the machine is doing.
 */

const TOKEN = newServiceToken();
const BACKEND_NAME = "backend.athena.test";
const ENGINE_NAME = "engine.athena.test";

// ---- A resolver this test controls, for its own names; every other name goes to the real one. ----
const realLookup = dns.lookup;
const resolver = { names: new Map<string, string[]>(), hold: false, asked: [] as string[] };
type Answer = (err: Error | null, address?: unknown, family?: number) => void;
beforeAll(() => {
  // Before any server module is loaded: the cache keeps the lookup it is loaded with, as a connection reads it at each use.
  (dns as { lookup: unknown }).lookup = (name: string, options: unknown, callback?: Answer) => {
    const answer = (typeof options === "function" ? options : callback) as Answer;
    const wanted = (typeof options === "object" && options !== null ? options : {}) as { all?: boolean };
    const addresses = resolver.names.get(name);
    // `localhost` by its IPv4 address, where the stand-ins listen: Windows gives ::1 first, and is slow to refuse it.
    if (name === "localhost") return (realLookup as (...all: unknown[]) => unknown)(name, { ...wanted, family: 4 }, answer);
    if (addresses === undefined) return (realLookup as (...all: unknown[]) => unknown)(name, options, callback);
    resolver.asked.push(name);
    if (resolver.hold) return {};
    const list = addresses.map((address) => ({ address, family: 4 }));
    process.nextTick(() => (wanted.all ? answer(null, list) : answer(null, list[0].address, 4)));
    return {};
  };
});
afterAll(() => { (dns as { lookup: unknown }).lookup = realLookup; });

/** An engine that takes every stop, and says which it was sent. */
async function engineStandIn() {
  const stops: string[] = [];
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(req.url ?? "");
      if (abort && req.method === "POST") stops.push(decodeURIComponent(abort[1]));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(abort ? { status: "aborting", run_id: abort[1] } : { active: [], status: "ok" }));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    port: (server.address() as AddressInfo).port, stops,
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  };
}

let dashboard: http.Server;
let plane: ControlPlaneStandIn;
let engine: Awaited<ReturnType<typeof engineStandIn>>;
let admin: Awaited<ReturnType<typeof signIn>>;
let storage: (typeof import("../server/storage-unified"))["storage"];
let runs = 0;
let clientId = "";

const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN", "ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"];

/** The dashboard, its backend and its engine, both reached by name and both resolved at start-up as an entry point resolves them. */
/** Ends the sending again of a pause nobody answered, where the press alone is counted. */
let haltOwedPauses = () => {};
async function boot({ serviceToken = true, backend = BACKEND_NAME, engineAt = ENGINE_NAME } = {}) {
  plane = await controlPlaneStandIn({ serviceToken: TOKEN });
  engine = await engineStandIn();
  const planePort = new URL(plane.url).port;
  process.env.ATHENA_FAILSAFE_URL = `http://${backend}:${planePort}`;
  process.env.ATHENA_FAILSAFE_USER = "svc-failsafe";
  process.env.ATHENA_FAILSAFE_PASSWORD = "svc-password"; // pragma: allowlist secret
  if (serviceToken) process.env.ATHENA_FAILSAFE_SERVICE_TOKEN = TOKEN;
  process.env.ATHENA_ENGINE_URL = `http://${engineAt}:${engine.port}`;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  vi.resetModules();
  // One listening server for every request: a server opened for each would be the delay a flood is measured by.
  const app = await makeApp();
  haltOwedPauses = () => app.locals.owedPauses.halt();
  dashboard = http.createServer(app);
  await new Promise<void>((ready) => dashboard.listen(0, "127.0.0.1", ready));
  admin = await signIn(dashboard as never);
  storage = (await import("../server/storage-unified")).storage;
  clientId = (await storage.createClient({ name: "Named", company: "Named", email: "n@n.test" })).id;
  await (await import("../server/failsafe")).primeNow();
  await (await import("../server/engine")).primeNow();
}

/**
 * The timers the consoles of a case start. Every console here lives in this one
 * process, and each looks its engine's name up again in the background every
 * 30 s: without this, one started for an earlier case did so in the middle of a
 * later one, and was counted as a lookup of the stop that case presses.
 */
const timers: ReturnType<typeof setInterval>[] = [];

beforeEach(() => {
  const start = globalThis.setInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation(((...of: Parameters<typeof setInterval>) => {
    const timer = start(...of);
    timers.push(timer);
    return timer;
  }) as typeof setInterval);
  resolver.names.clear();
  resolver.names.set(BACKEND_NAME, ["127.0.0.1"]);
  resolver.names.set(ENGINE_NAME, ["127.0.0.1"]);
  resolver.hold = false;
  resolver.asked.length = 0;
});
afterEach(async () => {
  vi.mocked(globalThis.setInterval).mockRestore();
  for (const timer of timers.splice(0)) clearInterval(timer);
  dashboard?.closeAllConnections();
  await new Promise<void>((done) => dashboard.close(() => done()));
  await plane?.close();
  await engine?.close();
  for (const name of ENV) delete process.env[name];
});

/** No connection to the backend is left open: the next request to it opens one, and needs its address. */
async function cold(): Promise<void> {
  await vi.waitFor(async () => {
    plane.closeIdle();
    expect(await plane.connections()).toBe(0);
  }, { timeout: 20_000 });
  await new Promise((r) => setTimeout(r, 20));
}

const posted = (path: RegExp, holding = "") => () =>
  plane.seen.some((one: Seen) => one.method === "POST" && path.test(one.path) && one.body.includes(holding));

interface Stop {
  name: string;
  /** Press it; what it answers is awaited later. */
  press: () => Promise<unknown>;
  arrived: () => boolean;
}

/** The stops the control-plane client sends (server/control-plane.ts call, `stop: true`). */
function controlPlaneStops(): Stop[] {
  const claims = [randomUUID(), randomUUID()];
  const deployment = randomUUID();
  const scan = randomUUID();
  return [
    {
      name: "a deployment paused",
      press: async () => admin.post(`/api/assurance/deployments/${deployment}/recompute`).send({ paused: true }),
      arrived: posted(new RegExp(`${deployment}/recompute/$`), '"paused":true'),
    },
    {
      name: "a claim revoked",
      press: async () => admin.post(`/api/assurance/claims/${claims[0]}/transition`).send({ toStatus: "revoked" }),
      arrived: posted(new RegExp(`${claims[0]}/transition/$`), "revoked"),
    },
    {
      name: "a claim contradicted",
      press: async () => admin.post(`/api/assurance/claims/${claims[1]}/transition`).send({ toStatus: "contradicted" }),
      arrived: posted(new RegExp(`${claims[1]}/transition/$`), "contradicted"),
    },
    {
      name: "a scan's stop mirrored to the backend's record",
      press: async () => (await import("../server/backend-scans")).mirrorStop(scan, "stopped here"),
      arrived: posted(new RegExp(`${scan}/stop/$`)),
    },
    {
      name: "an engagement's authority withdrawn",
      press: async () => (await import("../server/backend-scans")).withdrawEngagement(77),
      arrived: () => plane.seen.some((one) => one.method === "PATCH" && one.path === "/api/pentest/engagements/77/"),
    },
  ];
}

/** Every other stop this server sends anywhere: the engine's, and the failsafe console's. */
async function otherStops(): Promise<Stop[]> {
  const run = async () => {
    const runId = `run-${(runs += 1)}`;
    const test = await storage.createTest({
      clientId, testType: "vulnerability-scan", status: "running", findings: { runId, target: "https://k.example/", results: [] },
    });
    return { runId, testId: test.id };
  };
  const stopped = await run();
  const switched = await run();
  const toSign = plane.command("pause");
  return [
    {
      name: "a scan's Stop",
      press: async () => admin.post(`/api/scans/${stopped.testId}/abort`),
      arrived: () => engine.stops.includes(stopped.runId),
    },
    {
      name: "a failsafe pause drafted",
      press: async () => admin.post("/api/failsafe/commands").send({ action: "pause", engineId: "engine-1", reason: "now" }),
      arrived: posted(/^\/api\/failsafe\/commands\/$/, '"pause"'),
    },
    {
      name: "a pause's signature",
      press: async () => admin.post(`/api/failsafe/commands/${toSign}/signatures`).send({ keyId: "k1", sig: "abcd" }),
      arrived: posted(new RegExp(`${toSign}/signatures/$`)),
    },
    {
      name: "the kill switch",
      press: async () => admin.patch("/api/ai-control").send({ killSwitchEnabled: true }),
      arrived: () => engine.stops.includes(switched.runId),
    },
  ];
}

describe("with every name lookup held unanswered", () => {
  it.each([[true, "with the service token"], [false, "on the service account's own sign-in"]] as const)(
    "each stop the control-plane client sends goes at once (%s: %s)", async (serviceToken) => {
      await boot({ serviceToken });
      resolver.hold = true;
      resolver.asked.length = 0;
      for (const stop of controlPlaneStops()) {
        await cold();
        const answered = stop.press();
        await vi.waitFor(() => expect(stop.arrived(), `${stop.name} reached its stop route`).toBe(true), { timeout: 10_000 });
        await answered;
      }
      expect(resolver.asked.filter((name) => name === BACKEND_NAME), "no lookup was made for any of them").toEqual([]);
    }, 60_000,
  );

  it("each of the engine's stops and the failsafe console's goes at once", async () => {
    await boot();
    const stops = await otherStops();
    resolver.hold = true;
    resolver.asked.length = 0;
    for (const stop of stops) {
      await cold();
      const answered = stop.press();
      await vi.waitFor(() => expect(stop.arrived(), `${stop.name} was sent`).toBe(true), { timeout: 10_000 });
      await answered;
    }
    expect(resolver.asked).toEqual([]);
  }, 60_000);
});

describe("with the thread pool full", () => {
  /** Twice as many long jobs as the pool has threads: a lookup asked for now waits for more than a pool's worth of them. */
  function fillThePool() {
    const jobs = 2 * Number(process.env.UV_THREADPOOL_SIZE ?? 4);
    let finished = 0;
    const all = Promise.all(Array.from({ length: jobs }, () => new Promise<void>((done) => {
      crypto.pbkdf2("a flood's work", "salt", 600_000, 64, "sha512", () => { finished += 1; done(); });
    })));
    return { finished: () => finished, all };
  }

  it("each stop the control-plane client sends reaches its route before any of the pool's work is done", async () => {
    // `localhost`: a name the real getaddrinfo answers, on the real pool.
    await boot({ backend: "localhost" });
    const taken: string[] = [];
    for (const stop of controlPlaneStops()) {
      await cold();
      const pool = fillThePool();
      const pressed = performance.now();
      const answered = stop.press();
      await vi.waitFor(() => expect(stop.arrived(), `${stop.name} reached its stop route`).toBe(true), { timeout: 60_000, interval: 5 });
      const done = pool.finished();
      taken.push(`${stop.name}: ${Math.round(performance.now() - pressed)} ms, ${done} of the pool's jobs done`);
      await answered;
      await pool.all;
      expect(done, `${stop.name} waited for the pool`).toBe(0);
    }
    console.log(`[full thread pool] press to arrival\n  ${taken.join("\n  ")}`);
  }, 300_000);
});

describe("behind a flood of failed sign-ins", () => {
  it("a deployment's pause and a claim's revocation each reach their route ahead of most of the flood", async () => {
    await boot({ backend: "localhost" });
    const { resetLoginThrottle } = await import("../server/routes");
    const taken: string[] = [];
    for (let round = 0; round < 3; round += 1) {
      for (const stop of controlPlaneStops().slice(0, 2)) {
        resetLoginThrottle();
        await cold();
        // Under the bound for one address, each a name of its own: every one of them is hashed.
        let answered = 0;
        const nobody = (i: number) => `flood-${round}-${i}`;
        const flood = Array.from({ length: 48 }, (_, i) => request(dashboard).post("/api/auth/login")
          .send({ username: nobody(i), password: nobody(i) }).then(() => { answered += 1; }));
        const pressed = performance.now();
        const pressing = stop.press();
        await vi.waitFor(() => expect(stop.arrived(), `${stop.name} reached its stop route`).toBe(true), { timeout: 60_000, interval: 5 });
        taken.push(`${stop.name}: ${Math.round(performance.now() - pressed)} ms, ${answered} of 48 sign-ins answered`);
        const ahead = 48 - answered;
        await Promise.all([pressing, ...flood]);
        expect(ahead, taken[taken.length - 1]).toBeGreaterThan(24);
      }
    }
    console.log(`[sign-in flood] press to arrival\n  ${taken.join("\n  ")}`);
  }, 300_000);
});

describe("the address a stop is sent to", () => {
  it("is each one the name has, in turn, when the first does not take the connection", async () => {
    // Nothing listens on the first. (An address fetch would have passed over, too.)
    resolver.names.set(BACKEND_NAME, ["127.0.0.2", "127.0.0.1"]);
    resolver.names.set(ENGINE_NAME, ["127.0.0.2", "127.0.0.1"]);
    await boot();
    const stops = [controlPlaneStops()[0], ...(await otherStops()).slice(0, 2)];
    resolver.hold = true;
    for (const stop of stops) {
      const answered = stop.press();
      await vi.waitFor(() => expect(stop.arrived(), `${stop.name} was sent`).toBe(true), { timeout: 10_000 });
      await answered;
    }
  }, 60_000);

  /** Every stop by a client of its own: the control-plane client's, and each of the engine's and the failsafe console's. */
  const byEachClient = async (): Promise<Stop[]> => [controlPlaneStops()[0], ...(await otherStops())];

  const EACH = ["a deployment paused", "a scan's Stop", "a failsafe pause drafted", "a pause's signature", "the kill switch"];
  // 192.0.2.1 is set aside for documentation: no host answers there, where a packet to it is not refused outright.
  const GONE = [["refuses the connection", "127.0.0.2"], ["says nothing", "192.0.2.1"]];
  it.each(GONE.flatMap(([how, gone]) => EACH.map((name, which) => [how, name, which, gone] as const)))(
    "is looked up again, once, when the one held %s: what moved is still reached by %s, sent once", async (how, name, which, gone) => {
      const names = [BACKEND_NAME, ENGINE_NAME];
      for (const one of names) resolver.names.set(one, [gone]);
      await boot();
      const stop = (await byEachClient())[which];
      expect(stop.name).toBe(name);
      const named = /Stop|kill switch/.test(name) ? ENGINE_NAME : BACKEND_NAME;
      for (const one of names) resolver.names.set(one, ["127.0.0.1"]);
      resolver.asked.length = 0;

      const pressed = performance.now();
      const answer = (await stop.press()) as { status: number };
      console.log(`[moved: the address held ${how}] ${name}: ${Math.round(performance.now() - pressed)} ms to its answer`);
      expect(stop.arrived(), "it arrived").toBe(true);
      expect(answer.status).toBeLessThan(300);
      expect(resolver.asked.filter((one) => one === named), "lookups").toEqual([named]);
      const sent = named === ENGINE_NAME ? engine.stops : plane.seen.filter((one) => one.stop && one.method === "POST").map((one) => one.path);
      expect(new Set(sent).size, "times each was sent").toBe(sent.length);

      // What that lookup found is held: the next one waits for no other.
      resolver.hold = true;
      resolver.asked.length = 0;
      await cold();
      const next = (await byEachClient())[which];
      const answered = next.press();
      await vi.waitFor(() => expect(next.arrived(), "the next one arrived").toBe(true), { timeout: 10_000 });
      await answered;
      // Its own name, as above: a read in the background may still find the other one moved.
      expect(resolver.asked.filter((one) => one === named), "lookups for the next one").toEqual([]);
    }, 60_000,
  );

  /**
   * `address`:`port` says nothing to a connection from now on: a process there
   * listens with room for one, takes none, and that room is filled. (Linux drops
   * what comes after; elsewhere it is refused, which the cases above have.)
   */
  async function silenced(address: string, port: number): Promise<() => void> {
    const holds = 'const server = require("net").createServer(); server.listen({ host: process.argv[1], port: Number(process.argv[2]), backlog: 1 }, ' +
      '() => { require("fs").writeSync(1, "up"); for (;;); });';
    const child = spawn(process.execPath, ["-e", holds, address, String(port)], { stdio: ["ignore", "pipe", "inherit"] });
    await new Promise<void>((up, failed) => { child.stdout.once("data", () => up()); child.once("exit", () => failed(new Error("it did not listen"))); });
    const filling = Array.from({ length: 4 }, () => net.connect({ host: address, port }).on("error", () => undefined));
    await vi.waitFor(() => expect(filling.some((one) => one.connecting) && filling.some((one) => !one.connecting)).toBe(true), { timeout: 10_000 });
    return () => { for (const one of filling) one.destroy(); child.kill("SIGKILL"); };
  }

  it.runIf(process.platform === "linux").each([["a deployment paused", 0], ["a scan's Stop", 1], ["a failsafe pause drafted", 2]] as const)(
    "is not waited on for long when the one held is silent: %s is sent to where it is now", async (name, which) => {
      const names = [BACKEND_NAME, ENGINE_NAME];
      for (const one of names) resolver.names.set(one, ["127.0.0.2"]);
      await boot();
      const stop = (await byEachClient())[which];
      expect(stop.name).toBe(name);
      const released = await silenced("127.0.0.2", which === 1 ? engine.port : Number(new URL(plane.url).port));
      try {
        for (const one of names) resolver.names.set(one, ["127.0.0.1"]);
        const pressed = performance.now();
        const answer = (await stop.press()) as { status: number };
        console.log(`[moved: the address held is silent] ${name}: ${Math.round(performance.now() - pressed)} ms to its answer`);
        expect(stop.arrived(), "it arrived").toBe(true);
        expect(answer.status).toBeLessThan(300);
      } finally {
        released();
      }
    }, 60_000,
  );

  it("is looked up again when what answers at the one held is not the backend's https: nothing of the stop was said to it", async () => {
    await boot();
    // Counted here is what the press itself sends: what the server sends again after it is another file's (every-stop-nobody-answered).
    (await import("../server/product-stops"))._haltForTests();
    haltOwedPauses();
    // Something else has the old address: it takes the connection and hangs up on the handshake.
    const heard: Buffer[] = [];
    const stranger = net.createServer((socket) => { socket.on("error", () => undefined); socket.once("data", (some) => { heard.push(some); socket.destroy(); }); });
    await new Promise<void>((ready) => stranger.listen(0, "127.0.0.1", ready));
    try {
      const { port } = stranger.address() as AddressInfo;
      process.env.ATHENA_FAILSAFE_URL = `https://${BACKEND_NAME}:${port}`;
      process.env.ATHENA_ENGINE_URL = `https://${ENGINE_NAME}:${port}`;
      for (const stop of (await byEachClient()).filter((one) => !/signature|kill/.test(one.name))) {
        resolver.asked.length = 0;
        heard.length = 0;
        await stop.press();
        expect(resolver.asked.length, `${stop.name}: looked up again`).toBe(1);
        expect(heard.length, `${stop.name}: tried once more`).toBe(2);
        for (const one of heard) expect(one[0], "a TLS handshake record, and no request").toBe(0x16);
      }
    } finally {
      await new Promise<void>((done) => stranger.close(() => done()));
    }
  }, 60_000);

  it("is not looked up again once a connection was made: a stop that may have been read is not sent twice", async () => {
    await boot();
    // Counted here is what the press itself sends: what the server sends again after it is another file's (every-stop-nobody-answered).
    (await import("../server/product-stops"))._haltForTests();
    haltOwedPauses();
    let read = 0;
    const cut = http.createServer((req) => { read += 1; req.socket.destroy(); });
    await new Promise<void>((ready) => cut.listen(0, "127.0.0.1", ready));
    try {
      const { port } = cut.address() as AddressInfo;
      process.env.ATHENA_FAILSAFE_URL = `http://${BACKEND_NAME}:${port}`;
      process.env.ATHENA_ENGINE_URL = `http://${ENGINE_NAME}:${port}`;
      for (const stop of (await byEachClient()).filter((one) => !/signature|kill/.test(one.name))) {
        resolver.asked.length = 0;
        read = 0;
        await stop.press();
        expect(read, `${stop.name}: times sent`).toBe(1);
        expect(resolver.asked, stop.name).toEqual([]);
      }
    } finally {
      cut.closeAllConnections();
      await new Promise<void>((done) => cut.close(() => done()));
    }
  }, 60_000);
});
