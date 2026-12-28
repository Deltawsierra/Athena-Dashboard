import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import request from "supertest";

import { makeApp } from "./helpers";
import { TEST_ADMIN_PASSWORD } from "./test-admin";
import { resetLoginThrottle } from "../server/routes";
import { pace } from "../server/sign-in-pace";
import { storage } from "../server/storage-unified";

/**
 * What slows a sign-in is wrong passwords for that account from that address, and
 * nothing else (server/sign-in-pace.ts; how fast is
 * tests/a-guesser-slows-one-account-from-one-address-and-holds-nobody-else.test.ts).
 *
 * Every attempt was counted as a failure before its password was checked, and
 * only a sign-in that went through took the count back: ten sign-ins the store
 * could not answer locked an administrator with the right password out for
 * fifteen minutes. And changing one's own password counted into the same ten,
 * so somebody failing to sign in as a person kept that person, signed in and
 * told to change their password, from changing it.
 *
 * Now an attempt whose password is being checked holds one of the same places
 * as a wrong one does, and is counted only when the password is wrong: however many
 * arrive at once for one name, no more than the free ones are checked.
 */

// Every password check is a real key derivation, ten and more of them in most cases here.
vi.setConfig({ testTimeout: 60_000 });

let server: Server;

beforeAll(async () => {
  const app = await makeApp();
  server = await new Promise<Server>((resolve) => { const one = app.listen(0, "127.0.0.1", () => resolve(one)); });
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
});
const shipped = { ...pace };
beforeEach(() => resetLoginThrottle());
afterEach(() => { vi.restoreAllMocks(); Object.assign(pace, shipped); });
/** Every try past the free ones is told to come back: none is held, and none comes round while a case runs. */
const slowAtOnce = () => Object.assign(pace, { firstMs: 60_000, mostMs: 60_000, heldMs: 0 });

const signIn = (username: string, password: string) => request(server).post("/api/auth/login").send({ username, password });
const wrong = (username = "admin") => signIn(username, "not-the-password");
const right = () => signIn("admin", TEST_ADMIN_PASSWORD);
const statuses = (answers: Array<{ status: number }>) => answers.map((one) => one.status).sort();
const times = (n: number, status: number) => Array.from({ length: n }, () => status);

async function signedIn() {
  const agent = request.agent(server);
  expect((await agent.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  return agent;
}

/** Every password check held until the test lets go, and how many were begun. */
function heldChecks(answer: () => Promise<undefined>) {
  let letGo!: () => void;
  const gate = new Promise<void>((resolve) => { letGo = resolve; });
  const checks = vi.spyOn(storage, "validateUser").mockImplementation(async () => { await gate; return answer(); });
  return { checks, letGo };
}

describe("a burst of wrong passwords sent at once", () => {
  it("for one name: the free ones are checked, the rest are told to come back unchecked, and the name is slowed", async () => {
    slowAtOnce();
    const { checks, letGo } = heldChecks(async () => undefined);
    let refused = 0;
    const sent = Array.from({ length: 30 }, () => wrong().then((res) => { if (res.status === 429) refused += 1; return res; }));
    // Nothing has been answered as wrong yet: the others are told so while the free ones are still being checked.
    await vi.waitFor(() => expect(refused).toBe(30 - pace.free), { timeout: 20_000 });
    expect(checks).toHaveBeenCalledTimes(pace.free);
    letGo();
    expect(statuses(await Promise.all(sent))).toEqual([...times(pace.free, 401), ...times(30 - pace.free, 429)]);
    expect((await right()).status, "slowed whatever is sent: which password is right is not told by it").toBe(429);
    expect(checks, "nothing more was checked").toHaveBeenCalledTimes(pace.free);
  });

  it("spread over sixty names from one address: fifty are checked at once, and as soon as they are answered nobody is held", async () => {
    const { checks, letGo } = heldChecks(async () => undefined);
    const refused: Array<{ message: string }> = [];
    const sent = Array.from({ length: 60 }, (_, i) => wrong(`sprayed-${i}`).then((res) => { if (res.status === 429) refused.push(res.body); return res; }));
    await vi.waitFor(() => expect(refused).toHaveLength(10), { timeout: 20_000 });
    expect(refused[0].message).toBe("Many passwords are being checked for this address at once. Try again in 1 second.");
    expect(checks).toHaveBeenCalledTimes(50);
    letGo();
    expect(statuses(await Promise.all(sent))).toEqual([...times(50, 401), ...times(10, 429)]);
    checks.mockRestore();
    expect((await right()).status, "fifty wrong passwords for others keep nobody out").toBe(200);
  });
});

describe("an attempt that is not a wrong password", () => {
  it("is not counted when the store could not check it: the right password works once the store answers", async () => {
    const failing = vi.spyOn(storage, "validateUser").mockRejectedValue(new Error("SQLITE_BUSY: database is locked"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (let attempt = 0; attempt < 12; attempt += 1) expect((await right()).status).toBe(500);
    failing.mockRestore();
    expect((await right()).status).toBe(200);
  });

  it("an account that may not sign in still counts, whatever its password: the count must not say which was right", async () => {
    const password = "a-deactivated-account"; // pragma: allowlist secret
    const account = await storage.createUser({ username: "left-the-team", password, role: "user", isActive: false });
    try {
      slowAtOnce();
      for (let attempt = 0; attempt < pace.free; attempt += 1) expect((await signIn("left-the-team", password)).status).toBe(401);
      expect((await signIn("left-the-team", password)).status).toBe(429);
    } finally {
      await storage.deleteUser(account.id);
    }
  });
});

describe("a sign-in that goes through", () => {
  it("says nothing of any other name's: one good account buys no more guesses at others", async () => {
    slowAtOnce();
    for (let i = 0; i < pace.free; i += 1) expect((await wrong("guessed")).status).toBe(401);
    expect((await right()).status).toBe(200);
    expect((await wrong("guessed")).status).toBe(429);
  });

  it("starts its own name's count again", async () => {
    slowAtOnce();
    for (let i = 0; i < pace.free - 1; i += 1) expect((await wrong()).status).toBe(401);
    expect((await right()).status).toBe(200);
    for (let i = 0; i < pace.free - 1; i += 1) expect((await wrong()).status).toBe(401);
    expect((await right()).status).toBe(200);
  });
});

describe("changing one's own password has a count of its own", () => {
  const change = (agent: ReturnType<typeof request.agent>, currentPassword: string, newPassword: string) =>
    agent.post("/api/auth/change-password").send({ currentPassword, newPassword });

  it("failed sign-ins as the person do not keep them from changing it", async () => {
    const agent = await signedIn();
    slowAtOnce();
    for (let attempt = 0; attempt < pace.free; attempt += 1) await wrong();
    expect((await wrong()).status).toBe(429);
    // Refused for the new password's sake, so the current one was checked: the change was not throttled.
    const answered = await change(agent, TEST_ADMIN_PASSWORD, "short");
    expect(answered.status).toBe(400);
    expect(answered.body.message).toMatch(/at least 12 characters/);
  });

  it("wrong current passwords slow the change, and not the sign-in", async () => {
    const agent = await signedIn();
    slowAtOnce();
    for (let attempt = 0; attempt < pace.free; attempt += 1) {
      expect((await change(agent, "not-the-password", "a-perfectly-good-new-password")).status).toBe(400);
    }
    expect((await change(agent, TEST_ADMIN_PASSWORD, "a-perfectly-good-new-password")).status).toBe(429);
    expect((await right()).status).toBe(200);
    // The sign-in that went through did not clear the change's own count.
    expect((await change(agent, TEST_ADMIN_PASSWORD, "a-perfectly-good-new-password")).status).toBe(429);
  });

  it("a burst of wrong current passwords sent at once has the free ones checked and the rest told to come back", async () => {
    const agent = await signedIn();
    slowAtOnce();
    const answers = await Promise.all(Array.from({ length: 25 }, () => change(agent, "not-the-password", "a-perfectly-good-new-password")));
    expect(statuses(answers)).toEqual([...times(pace.free, 400), ...times(25 - pace.free, 429)]);
    expect((await change(agent, TEST_ADMIN_PASSWORD, "a-perfectly-good-new-password")).status).toBe(429);
  });

  it("a change the store could not check is not counted", async () => {
    const agent = await signedIn();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const real = storage.getUser.bind(storage);
    // The session's own account read goes through; the change's read of the account fails.
    let reads = 0;
    const failing = vi.spyOn(storage, "getUser").mockImplementation(async (id) => {
      reads += 1;
      if (reads % 2 === 0) throw new Error("SQLITE_BUSY: database is locked");
      return real(id);
    });
    for (let attempt = 0; attempt < 11; attempt += 1) expect((await change(agent, TEST_ADMIN_PASSWORD, "short")).status).toBe(500);
    failing.mockRestore();
    expect((await change(agent, TEST_ADMIN_PASSWORD, "short")).status).toBe(400);
  });
});
