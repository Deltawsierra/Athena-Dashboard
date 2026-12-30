// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";

import { makeApp, signIn } from "./helpers";
import { TEST_ADMIN_PASSWORD } from "./test-admin";
import { failedSignInWords } from "@/pages/AuditLogs";
import { FailedSignIns, failedSignIns, SIGN_IN_FAILED, type FailedSignIn } from "../server/failed-sign-ins";
import { resetLoginThrottle } from "../server/routes";
import { MemStorage, type IStorage } from "../server/storage";

/**
 * A failed sign-in left a line in the server's output and nothing else: whoever looked
 * at the activity log after somebody had guessed at an account all night saw one
 * sign-in. It is on the record now: the address, when, why, how often, and the
 * account's name only when there is such an account, since what was typed otherwise
 * may be a password.
 *
 * And it is bounded: a flood of them can fill no disk, and takes the place of nothing
 * else in the log.
 */

const shipped = { ...failedSignIns };
afterEach(() => { Object.assign(failedSignIns, shipped); vi.restoreAllMocks(); vi.useRealTimers(); });

type Line = { action: string; entityId: string | null; userId: string | null; ipAddress: string | null; details: { username?: string; why: string; times: number; from: string; to: string } };
const linesOf = async (storage: IStorage) => ((await storage.getAllActivityLogs()) as unknown as Line[]).filter((one) => one.action === SIGN_IN_FAILED).reverse();
const ADMIN = { id: "u-1", username: "admin" };
const failure = (over: Partial<FailedSignIn> = {}): FailedSignIn => ({ address: "10.0.0.7", account: ADMIN, why: "wrong password", ...over });

describe("on the console", () => {
  let app: Express;
  let storage: IStorage;
  beforeAll(async () => {
    app = await makeApp();
    ({ storage } = await import("../server/storage-unified"));
    await storage.createUser({ username: "left-the-team", password: TEST_ADMIN_PASSWORD, role: "user", isActive: false });
  });
  beforeEach(() => resetLoginThrottle());
  const sign = (username: string, password: string) => request(app).post("/api/auth/login").send({ username, password });
  const settled = () => vi.waitFor(async () => { await (app.locals.failedSignIns as FailedSignIns).settled(); });

  it("each reason is recorded, and told to nobody who asks; a name no account has is not kept", async () => {
    const answers = [await sign("admin", "wrong"), await sign("left-the-team", TEST_ADMIN_PASSWORD), await sign("my-password-typed-here", "wrong")];
    for (const one of answers) expect([one.status, one.body]).toEqual([401, { message: "Invalid user name or password" }]);
    await vi.waitFor(async () => { await settled(); expect(await linesOf(storage)).toHaveLength(3); });
    const lines = await linesOf(storage);
    expect(lines.map(({ details }) => [details.why, details.username, details.times])).toEqual([
      ["wrong password", "admin", 1], ["this account may not sign in", "left-the-team", 1], ["no such account", undefined, 1],
    ]);
    for (const one of lines) {
      expect(one.ipAddress).toMatch(/127\.0\.0\.1|::1/);
      expect(one.userId, "nobody was signed in: whose account it was is not who did it").toBeNull();
    }
    expect(JSON.stringify(await storage.getAllActivityLogs())).not.toContain("my-password-typed-here");
    // And read by an admin, as the rest of the log is.
    const admin = await signIn(app);
    expect(((await admin.get("/api/logs")).body as Line[]).filter((one) => one.action === SIGN_IN_FAILED)).toHaveLength(3);
  });

  it("the answer waits for no record, and a store that takes none changes it in nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(storage, "createActivityLog").mockImplementation(() => new Promise(() => undefined));
    expect((await sign("nobody", "wrong")).status).toBe(401);
    vi.spyOn(storage, "getUserByUsername").mockRejectedValue(new Error("disk I/O error"));
    vi.spyOn(storage, "validateUser").mockResolvedValue(undefined);
    expect((await sign("nobody-else", "wrong")).status).toBe(401);
  });
});

describe("a flood of them", () => {
  it("one account from one address is two lines in ten minutes: the first, and how many more", async () => {
    vi.useFakeTimers();
    const storage = new MemStorage();
    const record = new FailedSignIns(storage);
    const from = Date.now();
    for (let i = 0; i < 40; i += 1) { record.note(failure()); await vi.advanceTimersByTimeAsync(10_000); }
    await record.settled();
    expect((await linesOf(storage)).map((one) => one.details.times)).toEqual([1]);
    await vi.advanceTimersByTimeAsync(failedSignIns.windowMs);
    await record.settled();
    expect((await linesOf(storage)).map((one) => one.details)).toEqual([
      expect.objectContaining({ times: 1 }),
      { username: "admin", why: "wrong password", times: 39, from: new Date(from).toISOString(), to: new Date(from + 390_000).toISOString() },
    ]);
  });

  it("from ever new names and addresses is a bounded number of lines, and every one of them is counted", async () => {
    Object.assign(failedSignIns, { places: 5 });
    const storage = new MemStorage();
    const record = new FailedSignIns(storage);
    for (let i = 0; i < 1_000; i += 1) record.note(failure({ address: `10.0.${i >> 8}.${i & 255}`, account: null, why: "no such account" }));
    record.close();
    await record.settled();
    const lines = await linesOf(storage);
    expect(lines).toHaveLength(6);
    expect(lines.reduce((all, one) => all + one.details.times, 0)).toBe(1_000);
    expect(lines.at(-1)!.details.why).toBe("past 5 accounts and addresses in ten minutes: counted together");
  });

  it("keeps a bounded number of lines, the oldest going first, and takes the place of nothing else", async () => {
    Object.assign(failedSignIns, { places: 1_000, kept: 20, trimEvery: 10 });
    const storage = new MemStorage();
    const kept = await storage.createActivityLog({ action: "deleted", entityType: "client", entityId: "c-1", details: null });
    const record = new FailedSignIns(storage);
    for (let i = 0; i < 200; i += 1) record.note(failure({ address: `10.1.0.${i}` }));
    await record.settled();
    const lines = await linesOf(storage);
    expect(lines).toHaveLength(20);
    expect(lines.at(-1)!.ipAddress).toBe("10.1.0.199");
    expect((await storage.getAllActivityLogs()).map((one) => one.id)).toContain(kept.id);
  });

  it("the same on both stores: only that action's oldest lines go", async () => {
    process.env.ATHENA_DB_PATH = ":memory:";
    const sqlite = (await import("../server/storage-sqlite")).storage as IStorage;
    for (const storage of [new MemStorage() as IStorage, sqlite]) {
      for (let i = 0; i < 6; i += 1) for (const action of [SIGN_IN_FAILED, "login"]) await storage.createActivityLog({ action, entityType: "user", entityId: `${i}`, details: null });
      expect(await storage.trimActivityLogs(SIGN_IN_FAILED, 2)).toBe(4);
      const left = (await storage.getAllActivityLogs()) as unknown as Line[];
      expect(left.filter((one) => one.action === SIGN_IN_FAILED).map((one) => one.entityId).sort()).toEqual(["4", "5"]);
      expect(left.filter((one) => one.action === "login")).toHaveLength(6);
      expect(await storage.trimActivityLogs(SIGN_IN_FAILED, 0)).toBe(2);
    }
  });
});

describe("its line on the page", () => {
  it("says why, whose and how often; and of anything else, or of one it cannot read, nothing", () => {
    const line = (details: unknown, action = SIGN_IN_FAILED) => failedSignInWords({ action, details });
    expect(line({ username: "admin", why: "wrong password", times: 1 })).toBe("wrong password (admin)");
    expect(line({ why: "no such account", times: 12, from: "2026-12-25T10:00:00.000Z", to: "2026-12-25T10:09:00.000Z" })).toMatch(/^no such account, 12 times from \d\d:00:00 to \d\d:09:00$/);
    expect(line({ why: "no such account", times: 12, from: 5 })).toBe("no such account, 12 times");
    for (const odd of [null, "x", {}, { why: 5 }]) expect(line(odd)).toBeNull();
    expect(line({ why: "wrong password" }, "login")).toBeNull();
  });
});
