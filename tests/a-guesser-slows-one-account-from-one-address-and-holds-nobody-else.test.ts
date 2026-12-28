import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { makeApp } from "./helpers";
import { TEST_ADMIN_PASSWORD } from "./test-admin";
import { resetLoginThrottle } from "../server/routes";
import { _forgetTriesForTests, pace, placeOf, takeTurn } from "../server/sign-in-pace";
import { storage } from "../server/storage-unified";

/**
 * SAFETY: nobody's wrong passwords keep anybody else from signing in, which is the way
 * to every Stop.
 *
 * Fifty wrong passwords from one address, for any names at all, refused everybody
 * behind it a sign-in for fifteen minutes; ten refused one account. They are counted
 * for the account and the address together now, and slow that account's next answer
 * from there instead of refusing it: by two minutes at the most.
 *
 * And a guesser gets no more tries at an account than before.
 */

vi.setConfig({ testTimeout: 60_000 });
const shipped = { ...pace };
afterEach(() => { Object.assign(pace, shipped); vi.restoreAllMocks(); });

const HOUR = 3_600_000;
/** Tries a guesser gets at one account from one address who sends each the moment it may be; `pauses`: who stops after so many until they are forgotten. */
function guesses(hours: number, pauses = Number.POSITIVE_INFINITY): number {
  _forgetTriesForTests();
  const from = Date.UTC(2026, 11, 25);
  let [now, made, inARow] = [from, 0, 0];
  while (now < from + hours * HOUR) {
    const turn = takeTurn("guessed", now);
    if (!turn.in) { now += turn.inMs; continue; }
    now += turn.waitMs;
    if (now >= from + hours * HOUR) break;
    turn.end("wrong", now);
    made += 1;
    inARow += 1;
    if (inARow === pauses) { now += pace.quietMs + 1; inARow = 0; }
  }
  _forgetTriesForTests();
  return made;
}

describe("what a guesser gets at one account from one address", () => {
  // Before: ten in each fifteen minutes.
  it.each([[1, 40, 40], [2, 80, 70], [8, 320, 250], [24, 960, 730]])("in %i hours: %i before, %i now", (hours, before, now) => {
    expect(guesses(hours)).toBe(now);
    expect(now).toBeLessThanOrEqual(before);
  });

  it("no more by stopping until it is forgotten, whenever that is", () => {
    for (let pauses = 1; pauses <= 40; pauses += 1) expect(guesses(24, pauses), `after ${pauses}`).toBeLessThanOrEqual(730);
  });

  it("no more by sending many at once: the free ones, and then one at a time", () => {
    _forgetTriesForTests();
    const at = Date.now();
    const turns = Array.from({ length: 500 }, () => takeTurn("burst", at));
    const taken = turns.flatMap((turn) => (turn.in ? [turn] : []));
    expect(taken).toHaveLength(pace.free);
    for (const turn of taken) turn.end("wrong", at);
    const next = Array.from({ length: 500 }, () => takeTurn("burst", at));
    expect(next.filter((turn) => turn.in)).toHaveLength(1);
    expect(next[0]).toMatchObject({ in: true, waitMs: 1_000 });
    for (const turn of next.slice(1)) expect(turn.in === false && turn.inMs).toBeGreaterThanOrEqual(1_000);
  });

  it("no more by filling the memory of it with names: a count that slows is the last to go", () => {
    _forgetTriesForTests();
    Object.assign(pace, { most: 100 });
    const at = Date.now();
    const wrong = (key: string, now = at) => { const turn = takeTurn(key, now); if (turn.in) turn.end("wrong", now); };
    // Nine wrong ones, each as its turn comes: the next is not for a while.
    for (let i = 0, now = at; i < 9; i += 1, now += 60_000) wrong("slowed", now);
    for (let i = 0; i < 1_000; i += 1) wrong(`flood-${i}`);
    expect(takeTurn("slowed", at).in).toBe(false);
    expect(takeTurn("flood-1", at).in, "the flood's own go first").toBe(true);
  });

  it("no more by changing address within one's own network: IPv6 by its first 64 bits, IPv4 whole however it is written", () => {
    expect(placeOf("2001:db8:1:2:aaaa::1")).toBe(placeOf("2001:db8:1:2:ffff:1:2:3"));
    expect(placeOf("2001:0DB8:0001:0002::")).toBe(placeOf("2001:db8:1:2::9%eth0"));
    expect(placeOf("2001:db8:1:3::1")).not.toBe(placeOf("2001:db8:1:2::1"));
    expect(placeOf("::1")).toBe("0:0:0:0::/64");
    expect(placeOf("::ffff:10.0.0.7")).toBe("10.0.0.7");
    expect(placeOf("10.0.0.7")).not.toBe(placeOf("10.0.0.8"));
    expect(placeOf(undefined)).toBe("unknown");
  });
});

describe("on the console", () => {
  let server: Server;
  beforeAll(async () => {
    const app = await makeApp();
    server = await new Promise<Server>((resolve) => { const one = app.listen(0, "0.0.0.0", () => resolve(one)); });
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  });
  beforeEach(() => resetLoginThrottle());

  type Answer = { status: number; body: { message?: string; tryAgainInSeconds?: number }; retryAfter: string | undefined; cookie: string };
  function send(method: string, where: string, body: unknown, { from = "127.0.0.1", cookie = "", gone }: { from?: string; cookie?: string; gone?: Promise<void> } = {}): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, method, path: where, agent: false, localAddress: from,
        headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) } }, (res) => {
        let text = "";
        res.on("data", (piece) => { text += piece; });
        res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(text || "{}"), retryAfter: res.headers["retry-after"], cookie: (res.headers["set-cookie"]?.[0] ?? "").split(";")[0] }));
      });
      req.on("error", reject);
      void gone?.then(() => req.destroy(new Error("gone")));
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
  const signIn = (username: string, password: string, how = {}) => send("POST", "/api/auth/login", { username, password }, how);
  const wrong = (username = "admin", how = {}) => signIn(username, "not-the-password", how);
  const right = (how = {}) => signIn("admin", TEST_ADMIN_PASSWORD, how);

  it("SAFETY: sixty wrong passwords for other names, and any number for one's own from elsewhere, hold nobody", async () => {
    Object.assign(pace, { firstMs: 60_000, mostMs: 60_000, heldMs: 0 });
    const { cookie } = await right();
    vi.spyOn(storage, "validateUser").mockResolvedValue(undefined);
    for (let i = 0; i < 60; i += 1) await wrong(`guessed-${i % 12}`);
    // One's own name, guessed from the next desk: another address, on Linux, where every 127.x.x.x is this machine.
    if (process.platform === "linux") for (let i = 0; i < 10; i += 1) await wrong("admin", { from: "127.0.0.2" });
    vi.restoreAllMocks();
    expect((await wrong("guessed-1")).status, "that name is slowed from here").toBe(429);
    expect((await right()).status, "and this one is not").toBe(200);
    expect((await send("GET", "/api/clients", undefined, { cookie })).status, "nor whoever was signed in").toBe(200);
  });

  it("the right password after several wrong ones is held for its turn, and then lets its person in", async () => {
    Object.assign(pace, { firstMs: 300, heldMs: 5_000 });
    for (let i = 0; i < pace.free; i += 1) expect((await wrong()).status).toBe(401);
    const checks = vi.spyOn(storage, "validateUser");
    const pressed = right();
    await new Promise((later) => setTimeout(later, 60));
    expect(checks, "not checked before its turn").not.toHaveBeenCalled();
    expect((await pressed).status).toBe(200);
    expect((await wrong()).status, "and the count began again").toBe(401);
  });

  it("one whose turn is far off is told when, in words and in Retry-After; and is let in then", async () => {
    Object.assign(pace, { firstMs: 1_500, heldMs: 0 });
    for (let i = 0; i < pace.free; i += 1) await wrong();
    const answer = await right();
    expect(answer.status).toBe(429);
    expect(answer.retryAfter).toBe("2");
    expect(answer.body.tryAgainInSeconds).toBe(2);
    expect(answer.body.message).toBe("Several wrong passwords for this account came from this address, so the next answer takes longer: it can be tried " +
      "again in 2 seconds. No other account is held by this, and nobody who is signed in.");
    await new Promise((later) => setTimeout(later, 1_600));
    expect((await right()).status).toBe(200);
  });

  it("one whose sender has gone while it was held is not checked, and keeps no place", async () => {
    Object.assign(pace, { firstMs: 400, heldMs: 5_000 });
    for (let i = 0; i < pace.free; i += 1) await wrong();
    const checks = vi.spyOn(storage, "validateUser");
    let leave!: () => void;
    const left = right({ gone: new Promise<void>((go) => { leave = go; }) }).catch((cause: Error) => cause.message);
    await new Promise((later) => setTimeout(later, 100));
    leave();
    expect(await left).toBe("gone");
    await new Promise((later) => setTimeout(later, 600));
    expect(checks).not.toHaveBeenCalled();
    expect((await right()).status).toBe(200);
  });
});
