import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Express } from "express";
import request from "supertest";

import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";
import { signInToBackend } from "./helpers";
import { newServiceToken } from "./helpers/control-plane-stand-in";
import { noteDatabase, releaseAndRemove } from "./helpers/databases-in-use";

/**
 * A deployment's pause that Athena-Backend could not save yet is owed until an
 * answer says it is in force (tests/an-owed-pause-is-sent-again-until-an-answer-
 * says-it-is-in-force.test.ts). It was kept in the memory of the console that was
 * asked for it: one that restarted sent it no more, and nothing on any page said
 * a pause had been asked for and never came into force.
 *
 * It is on the record now, and a console that starts goes on sending it, as the
 * press it was: the first press's time, its count, and one row in the activity
 * log for it and one for what became of it, however many consoles sent it. One
 * that was lifted, or ended by another console on the same store, is sent no more.
 *
 * SAFETY: the store is never waited on. A press is answered, and an owed pause
 * sent, exactly as fast with a store that answers nothing, that refuses every
 * write or that has lost the row.
 *
 * On both stores: memory (consoles on the one store in this process) and SQLite
 * (consoles on one database file, each with its own modules and connection, as two
 * processes would be).
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const madeDirs: string[] = [];
const OWED = { code: "pause_owed", paused: false, owed: true, decision: "ready", detail: "Not paused. It is still owed: send it again." };

/** A backend that owes every pause of a deployment until it is told to take it. */
async function backendStandIn() {
  const sent: string[] = [];
  const takes = new Set<string>();
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const deployment = /deployments\/([^/]+)\/recompute\/$/.exec(req.url ?? "")?.[1];
      const json = (status: number, body: unknown, headers = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
      if (deployment === undefined) return json(200, req.url === "/api/token/" ? { access: "access-1", refresh: "refresh-1" } : []);
      if ((JSON.parse(raw) as { paused?: boolean }).paused === false) return json(200, { decision: "ready", decision_label: "Ready" });
      sent.push(deployment);
      return takes.has(deployment) ? json(200, { decision: "paused", decision_label: "Deployment paused" }) : json(503, OWED, { "Retry-After": "0" });
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    takes, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, of: (deployment: string) => sent.filter((one) => one === deployment).length,
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  };
}

let backend: Awaited<ReturnType<typeof backendStandIn>>;
beforeAll(async () => {
  backend = await backendStandIn();
  process.env.ATHENA_FAILSAFE_URL = backend.url;
  process.env.ATHENA_FAILSAFE_SERVICE_TOKEN = newServiceToken();
});
afterAll(async () => {
  for (const name of ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_SERVICE_TOKEN", "ATHENA_DB_PATH"]) delete process.env[name];
  process.env.ATHENA_STORAGE = "memory";
  await backend.close();
  await releaseAndRemove(madeDirs);
});

type Standing = { deploymentUuid: string; state: string; firstPressedAt: string; timesSent: number; presses: number };
interface Console {
  app: Express;
  agent: ReturnType<typeof request.agent>;
  keeper: import("../server/owed-pauses").OwedPauses;
  storage: import("../server/storage").IStorage;
}
const running: Console[] = [];

/** A console. `anew`: its modules loaded anew, as a new process on the same file; else another on this process's store. */
async function start(anew: boolean): Promise<Console> {
  if (anew) vi.resetModules();
  await noteDatabase();
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  const { owedPauseTiming } = await import("../server/owed-pauses");
  Object.assign(owedPauseTiming, { retryMs: 120, leastMs: 120, storeRetryMs: 40, storeRetryMostMs: 80 });
  const app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  const agent = request.agent(app);
  expect((await agent.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  await signInToBackend(agent);
  const one = { app, agent, keeper: app.locals.owedPauses, storage: (await import("../server/storage-unified")).storage };
  running.push(one);
  return one;
}

const BACKENDS = [
  { name: "memory", setUp: () => { process.env.ATHENA_STORAGE = "memory"; delete process.env.ATHENA_DB_PATH; }, anew: false },
  {
    name: "SQLite", anew: true,
    setUp: () => {
      process.env.ATHENA_STORAGE = "sqlite";
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "athena-owed-pause-"));
      madeDirs.push(dir);
      process.env.ATHENA_DB_PATH = path.join(dir, "athena.db");
    },
  },
];

describe.each(BACKENDS)("on the $name store", ({ setUp, anew }) => {
  let first: Console;
  beforeAll(async () => { setUp(); first = await start(true); }, 120_000);
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => { for (const one of running.splice(0)) one.keeper.halt(); });

  const press = (on: Console, deployment: string, paused = true) => on.agent.post(`/api/assurance/deployments/${deployment}/recompute`).send({ paused });
  const standing = async (on: Console, deployment: string) =>
    ((await on.agent.get("/api/assurance/owed-pauses")).body.pauses as Standing[]).find((one) => one.deploymentUuid === deployment);
  const kept = async (deployment: string) => (await first.storage.getOwedPauses()).find((one) => one.deploymentUuid === deployment);
  const logged = async (deployment: string) => (await first.storage.getActivityLogsByEntity("assurance_deployment", deployment)).map((one) => one.action).sort();
  /** A pause owed on `on`, and kept. */
  async function owed(on: Console): Promise<{ deployment: string; firstPressedAt: string }> {
    const deployment = randomUUID();
    const answer = await press(on, deployment);
    expect(answer.body).toMatchObject({ reason: "pause_owed", owed: true });
    await vi.waitFor(async () => expect(await kept(deployment)).toBeDefined(), { timeout: 20_000 });
    return { deployment, firstPressedAt: answer.body.firstPressedAt };
  }

  it("a console that restarts goes on sending it, as the press it was, until it is in force; and it is one press in the record", async () => {
    const { deployment, firstPressedAt } = await owed(first);
    await vi.waitFor(() => expect(backend.of(deployment)).toBeGreaterThan(3), { timeout: 20_000 });
    first.keeper.halt();
    await new Promise((r) => setTimeout(r, 400));
    const before = backend.of(deployment);
    await new Promise((r) => setTimeout(r, 400));
    expect(backend.of(deployment), "the console that stopped sends no more").toBe(before);

    const second = await start(anew);
    await vi.waitFor(() => expect(backend.of(deployment)).toBeGreaterThan(before), { timeout: 20_000 });
    const now = (await standing(second, deployment))!;
    expect(now).toMatchObject({ state: "owed", firstPressedAt, presses: 1 });
    expect(now.timesSent, "it goes on counting").toBeGreaterThan(2);

    backend.takes.add(deployment);
    await vi.waitFor(async () => expect((await standing(second, deployment))?.state).toBe("paused"), { timeout: 20_000 });
    await vi.waitFor(async () => expect(await logged(deployment)).toEqual(["pause_in_force", "pause_owed"]), { timeout: 20_000 });
    expect(await kept(deployment)).toBeUndefined();

    const ended = backend.of(deployment);
    const third = await start(anew);
    await new Promise((r) => setTimeout(r, 600));
    expect(await standing(third, deployment)).toBeUndefined();
    expect(backend.of(deployment), "a console that starts after that sends nothing").toBe(ended);
    first = third;
  });

  it("one that was lifted is sent by no console that starts after", async () => {
    const { deployment } = await owed(first);
    expect((await press(first, deployment, false)).status).toBe(200);
    await vi.waitFor(async () => expect(await kept(deployment)).toBeUndefined(), { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 300));
    const after = backend.of(deployment);
    await start(anew);
    await new Promise((r) => setTimeout(r, 600));
    expect(backend.of(deployment)).toBe(after);
  });

  it("two consoles on one store: what either sees end is ended for both, and recorded once; a lift on one is a lift on both", async () => {
    const landing = await owed(first);
    const lifting = await owed(first);
    const other = await start(anew);
    await vi.waitFor(async () => expect(await standing(other, lifting.deployment)).toMatchObject({ state: "owed", firstPressedAt: lifting.firstPressedAt }), { timeout: 20_000 });

    expect((await press(other, lifting.deployment, false)).status).toBe(200);
    await vi.waitFor(async () => expect((await standing(first, lifting.deployment))?.state).toBe("lifted"), { timeout: 20_000 });
    const lifted = backend.of(lifting.deployment);
    await new Promise((r) => setTimeout(r, 500));
    expect(backend.of(lifting.deployment)).toBe(lifted);

    backend.takes.add(landing.deployment);
    for (const on of [first, other]) await vi.waitFor(async () => expect((await standing(on, landing.deployment))?.state).toBe("paused"), { timeout: 20_000 });
    // The record follows the state, in its own time: waited for, and then nothing comes after it.
    const recorded = ["pause_in_force", "pause_owed"];
    await vi.waitFor(async () => expect(await logged(landing.deployment)).toEqual(recorded), { timeout: 20_000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(await logged(landing.deployment)).toEqual(recorded);
  });

  describe("SAFETY: the store is never waited on", () => {
    const never = () => new Promise<never>(() => undefined);
    const refused = () => Promise.reject(new Error("the store is not answering"));

    it.each([["answers nothing", never], ["refuses every write", refused]])("a store that %s holds back neither the press nor a send, and keeps the pause once it can", async (_how, broken) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const stuck = [
        vi.spyOn(first.storage, "saveOwedPause").mockImplementation(broken), vi.spyOn(first.storage, "noteOwedPause").mockImplementation(broken),
        vi.spyOn(first.storage, "endOwedPause").mockImplementation(broken), vi.spyOn(first.storage, "createActivityLog").mockImplementation(broken),
      ];
      const deployment = randomUUID();
      // The store would never have answered: an answer at all says it was not waited for.
      expect((await press(first, deployment)).body.reason).toBe("pause_owed");
      await vi.waitFor(() => expect(backend.of(deployment)).toBeGreaterThan(4), { timeout: 20_000 });
      expect((await standing(first, deployment))?.state).toBe("owed");

      if (broken === refused) {
        for (const one of stuck) one.mockRestore();
        await vi.waitFor(async () => expect(await kept(deployment)).toMatchObject({ presses: 1, state: "owed" }), { timeout: 20_000 });
      }
      backend.takes.add(deployment);
      await vi.waitFor(async () => expect((await standing(first, deployment))?.state).toBe("paused"), { timeout: 20_000 });
      const sent = backend.of(deployment);
      await new Promise((r) => setTimeout(r, 400));
      expect(backend.of(deployment)).toBe(sent);
    });

    it("a pause the backend takes at once is answered though the log is never written", async () => {
      vi.spyOn(first.storage, "createActivityLog").mockImplementation(never);
      const deployment = randomUUID();
      backend.takes.add(deployment);
      expect((await press(first, deployment)).body).toEqual({ decision: "paused", decisionLabel: "Deployment paused" });
    });

    it("a console whose first reads of what is owed fail reads it again, and sends it", async () => {
      const { deployment } = await owed(first);
      first.keeper.halt();
      await new Promise((r) => setTimeout(r, 300));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { OwedPauses } = await import("../server/owed-pauses");
      const sends: string[] = [];
      const store = {
        saveOwedPause: refused, noteOwedPause: refused, endOwedPause: async () => true,
        getOwedPauses: vi.fn().mockRejectedValueOnce(new Error("locked")).mockRejectedValueOnce(new Error("locked")).mockImplementation(() => first.storage.getOwedPauses()),
      };
      const keeper = new OwedPauses({ store, ended: () => undefined, send: async (uuid) => { sends.push(uuid); return { ok: true, decision: "paused", decisionLabel: "Deployment paused" }; } });
      keeper.resume();
      await vi.waitFor(() => expect(sends).toContain(deployment), { timeout: 20_000 });
      expect(store.getOwedPauses).toHaveBeenCalledTimes(3);
      await first.storage.endOwedPause(deployment, "paused", new Date());
      first = await start(anew);
    });

    it("a row the store has lost ends nothing: the pause goes on being sent, and is kept again", async () => {
      const { deployment } = await owed(first);
      vi.spyOn(first.storage, "noteOwedPause").mockResolvedValue(undefined);
      const saves = vi.spyOn(first.storage, "saveOwedPause");
      await vi.waitFor(() => expect(saves.mock.calls.some(([row]) => row.deploymentUuid === deployment)).toBe(true), { timeout: 20_000 });
      const before = backend.of(deployment);
      await vi.waitFor(() => expect(backend.of(deployment)).toBeGreaterThan(before + 1), { timeout: 20_000 });
      vi.restoreAllMocks();
      expect((await press(first, deployment, false)).status).toBe(200);
    });
  });
});
