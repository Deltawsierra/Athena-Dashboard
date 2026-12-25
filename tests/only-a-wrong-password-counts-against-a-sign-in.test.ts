import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import request from "supertest";

import { makeApp } from "./helpers";
import { TEST_ADMIN_PASSWORD } from "./test-admin";
import { resetLoginThrottle } from "../server/routes";
import { storage } from "../server/storage-unified";

/**
 * The sign-in throttle counts wrong passwords, and nothing else.
 *
 * Every attempt was counted as a failure before its password was checked, and
 * only a sign-in that went through took the count back: ten sign-ins the store
 * could not answer locked an administrator with the right password out for
 * fifteen minutes. And changing one's own password counted into the same ten,
 * so somebody failing to sign in as a person kept that person, signed in and
 * told to change their password, from changing it.
 *
 * Now an attempt whose password is being checked holds one of the same places
 * as a failure does, and becomes a failure only when the password is wrong. So
 * the bound on guessing is what it was: however many wrong passwords arrive at
 * once, no more than ten for one name, or fifty from one address, are checked.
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
beforeEach(() => resetLoginThrottle());
afterEach(() => vi.restoreAllMocks());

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
  it("for one name: ten are checked, the rest are refused unchecked, and the ten then block the name", async () => {
    const { checks, letGo } = heldChecks(async () => undefined);
    let refused = 0;
    const sent = Array.from({ length: 30 }, () => wrong().then((res) => { if (res.status === 429) refused += 1; return res; }));
    // Nothing has been answered as wrong yet: the twenty are refused while the ten are still being checked.
    await vi.waitFor(() => expect(refused).toBe(20), { timeout: 20_000 });
    expect(checks).toHaveBeenCalledTimes(10);
    letGo();
    expect(statuses(await Promise.all(sent))).toEqual([...times(10, 401), ...times(20, 429)]);

    expect((await wrong()).status).toBe(429);
    expect((await right()).status, "the right password too, while the block stands").toBe(429);
    expect(checks, "nothing more was checked").toHaveBeenCalledTimes(10);
  });

  it("spread over sixty names from one address: fifty are checked, and the address is then blocked", async () => {
    const { checks, letGo } = heldChecks(async () => undefined);
    let refused = 0;
    const sent = Array.from({ length: 60 }, (_, i) => wrong(`sprayed-${i}`).then((res) => { if (res.status === 429) refused += 1; return res; }));
    await vi.waitFor(() => expect(refused).toBe(10), { timeout: 20_000 });
    expect(checks).toHaveBeenCalledTimes(50);
    letGo();
    expect(statuses(await Promise.all(sent))).toEqual([...times(50, 401), ...times(10, 429)]);
    expect((await wrong("sprayed-later")).status).toBe(429);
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

  it("is told it is one of too many at once, not that it failed, when only checks in flight refuse it", async () => {
    const { letGo } = heldChecks(async () => undefined);
    let refusal: { message?: string } | null = null;
    const sent = Array.from({ length: 11 }, () => right().then((res) => { if (res.status === 429) refusal = res.body; return res; }));
    await vi.waitFor(() => expect(refusal).not.toBeNull(), { timeout: 20_000 });
    expect(refusal!.message).toMatch(/at once/);
    expect(refusal!.message).not.toMatch(/failed/i);
    letGo();
    await Promise.all(sent);
  });

  it("an account that may not sign in still counts, whatever its password: the count must not say which was right", async () => {
    const password = "a-deactivated-account"; // pragma: allowlist secret
    const account = await storage.createUser({ username: "left-the-team", password, role: "user", isActive: false });
    try {
      for (let attempt = 0; attempt < 10; attempt += 1) expect((await signIn("left-the-team", password)).status).toBe(401);
      expect((await signIn("left-the-team", password)).status).toBe(429);
    } finally {
      await storage.deleteUser(account.id);
    }
  });
});

describe("a sign-in that goes through", () => {
  it("clears its own name's failures, and none of the address's: one good account buys no more guesses at others", async () => {
    const checks = vi.spyOn(storage, "validateUser");
    // Forty-nine wrong passwords, each for a name of its own, then the one account whose password is known.
    for (let i = 0; i < 49; i += 1) expect((await wrong(`guessed-${i}`)).status).toBe(401);
    expect((await right()).status).toBe(200);
    expect((await wrong("guessed-49")).status).toBe(401);
    // Fifty wrong ones from this address, the good one between them counted as nothing.
    checks.mockClear();
    expect((await wrong("guessed-50")).status).toBe(429);
    expect((await right()).status, "the address is blocked, whatever is sent from it").toBe(429);
    expect(checks).not.toHaveBeenCalled();
  });

  it("starts its own name's count again", async () => {
    for (let i = 0; i < 9; i += 1) expect((await wrong()).status).toBe(401);
    expect((await right()).status).toBe(200);
    for (let i = 0; i < 9; i += 1) expect((await wrong()).status).toBe(401);
    expect((await right()).status).toBe(200);
  });
});

describe("changing one's own password has a count of its own", () => {
  const change = (agent: ReturnType<typeof request.agent>, currentPassword: string, newPassword: string) =>
    agent.post("/api/auth/change-password").send({ currentPassword, newPassword });

  it("failed sign-ins as the person do not keep them from changing it", async () => {
    const agent = await signedIn();
    for (let attempt = 0; attempt < 11; attempt += 1) await wrong();
    expect((await wrong()).status).toBe(429);
    // Refused for the new password's sake, so the current one was checked: the change was not throttled.
    const answered = await change(agent, TEST_ADMIN_PASSWORD, "short");
    expect(answered.status).toBe(400);
    expect(answered.body.message).toMatch(/at least 12 characters/);
  });

  it("ten wrong current passwords block the change, and not the sign-in", async () => {
    const agent = await signedIn();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await change(agent, "not-the-password", "a-perfectly-good-new-password")).status).toBe(400);
    }
    expect((await change(agent, TEST_ADMIN_PASSWORD, "a-perfectly-good-new-password")).status).toBe(429);
    expect((await right()).status).toBe(200);
    // The sign-in that went through did not clear the change's own count.
    expect((await change(agent, TEST_ADMIN_PASSWORD, "a-perfectly-good-new-password")).status).toBe(429);
  });

  it("a burst of wrong current passwords sent at once has ten checked and the rest refused", async () => {
    const agent = await signedIn();
    const answers = await Promise.all(Array.from({ length: 25 }, () => change(agent, "not-the-password", "a-perfectly-good-new-password")));
    expect(statuses(answers)).toEqual([...times(10, 400), ...times(15, 429)]);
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
