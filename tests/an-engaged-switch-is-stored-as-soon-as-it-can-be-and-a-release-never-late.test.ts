import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";

import { makeApp, signIn as signInTo } from "./helpers";
import { killSwitch, NEXT_PASSWORD, setPassword, signIn, start, type Started } from "./helpers/the-built-server";
import type { IStorage } from "../server/storage";

/**
 * SAFETY: a kill switch engaged while its flag could not be stored is stored by
 * itself as soon as the store takes a write.
 *
 * It was held in this process's memory until somebody pressed again: another
 * dashboard on the database never saw it, and a restart -- which is what follows a
 * full disk -- forgot it, with nothing to say it had been engaged. It is written
 * again now until it lands, and the page says which of the two it is.
 *
 * Never the reverse. A release that could not be stored is not stored later, by
 * itself or by a slow disk: whoever pressed it was told the switch is still
 * engaged, and it is. And what is only in memory when the process ends is named in
 * its log, for as much as a process can say.
 */

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

const has = process.platform === "linux" && spawnSync("prlimit", ["--version"]).status === 0;
/** From now on the disk takes nothing the server writes; or all of it again (as tests/a-store-that-cannot-write-... does). */
function disk(server: Started, room: boolean): void {
  expect(spawnSync("prlimit", ["--pid", String(server.child.pid), `--fsize=${room ? "unlimited" : "0"}:`]).status).toBe(0);
}
type Switch = { killSwitchEnabled?: boolean; killSwitchNotStored?: string; killSwitchPressedAt?: string; killSwitchStoredAt?: string };
const theSwitch = async (server: Started, cookie: string) => JSON.parse((await server.ask("GET", "/api/ai-control", undefined, cookie)).body) as Switch;
const ISO = /^\d{4}-\d{2}-\d{2}T/;

describe.runIf(has)("a kill switch engaged on a full disk, on the built server", () => {
  /** A server whose disk has filled, and the switch engaged since. */
  async function engaged() {
    const server = await start(["ignore", "pipe", "pipe"]);
    let text = "";
    for (const stream of [server.child.stdout!, server.child.stderr!]) stream.setEncoding("utf8").on("data", (piece: string) => { text += piece; });
    await setPassword(server);
    const cookie = await signIn(server, NEXT_PASSWORD);
    disk(server, false);
    const answer = JSON.parse((await killSwitch(server, cookie)).body) as { message: string };
    expect(answer.message).toMatch(/stored by itself as soon as the database takes writes/);
    return { server, cookie, text: () => text };
  }

  it("is stored by itself once there is room, and outlives the server; the page is told which of the two it is", async () => {
    const { server, cookie, text } = await engaged();
    const held = await theSwitch(server, cookie);
    expect(held).toMatchObject({ killSwitchEnabled: true, killSwitchNotStored: expect.any(String), killSwitchPressedAt: expect.stringMatching(ISO) });
    expect(held.killSwitchStoredAt).toBeUndefined();

    disk(server, true);
    await vi.waitFor(async () => {
      const stored = await theSwitch(server, cookie);
      expect(stored.killSwitchNotStored).toBeUndefined();
      expect(stored).toMatchObject({ killSwitchEnabled: true, killSwitchPressedAt: held.killSwitchPressedAt, killSwitchStoredAt: expect.stringMatching(ISO) });
    }, { timeout: 20_000, interval: 200 });
    await vi.waitFor(() => expect(text()).toMatch(/\[kill switch\] engaged at \S+ and held in memory since: its flag is stored now/));

    // Its record too, which the press could not write; and it outlives the process, as one stored at once does.
    const log = JSON.parse((await server.ask("GET", "/api/logs", undefined, cookie)).body) as Array<{ entityType: string; details: Record<string, unknown> | null }>;
    expect(log.filter((one) => one.entityType === "ai_control").map((one) => one.details)).toContainEqual(
      expect.objectContaining({ killSwitchEnabled: true, pressedAt: held.killSwitchPressedAt, storedAt: expect.stringMatching(ISO) }));
    server.child.kill("SIGKILL");
    await vi.waitFor(() => expect(server.child.signalCode).toBe("SIGKILL"));
    const next = await start(["ignore", "ignore", "ignore"], { data: server.data });
    expect((await theSwitch(next, await signIn(next, NEXT_PASSWORD))).killSwitchEnabled).toBe(true);
  });

  it.each(["SIGTERM", "SIGINT"] as const)("is named in the log when the server is ended (%s) before it could be, and the server ends as it would have", async (signal) => {
    const { server, text } = await engaged();
    server.child.kill(signal);
    await vi.waitFor(() => expect(server.child.signalCode).toBe(signal), { timeout: 10_000 });
    await vi.waitFor(() => expect(text()).toMatch(new RegExp(`\\[memory\\] this server ends \\(${signal}\\), and with it what was in its memory only: the kill switch, engaged at \\S+`)));
    expect(text()).toMatch(/engage it again on the server that starts next/);
  });
});

describe("the switch's flag, whatever becomes of a write of it", () => {
  let admin: Awaited<ReturnType<typeof signInTo>>;
  let storage: IStorage;
  let real: IStorage["updateAIControlSettings"];
  const FULL = Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL" });
  const LATE = Object.assign(new Error("the store did not answer within 10 s"), { code: "STORE_NOT_ANSWERED", said: "the store did not answer in time; it is not known whether this was written" });

  beforeAll(async () => {
    vi.resetModules();
    const app = await makeApp();
    admin = await signInTo(app);
    ({ storage } = await import("../server/storage-unified"));
    const { killSwitchStoreTiming } = await import("../server/routes");
    Object.assign(killSwitchStoreTiming, { retryMs: 40, retryMostMs: 80 });
    real = storage.updateAIControlSettings.bind(storage);
  });
  beforeEach(async () => { await admin.patch("/api/ai-control").send({ killSwitchEnabled: false }); });
  afterEach(async () => { vi.restoreAllMocks(); await admin.patch("/api/ai-control").send({ killSwitchEnabled: false }); });

  /** What each write of the flag is to come to, in turn; then the store's own answer. What was asked of it. */
  function writes(...outcomes: Array<(value: boolean) => Promise<never>>): boolean[] {
    const asked: boolean[] = [];
    vi.spyOn(storage, "updateAIControlSettings").mockImplementation(async (fields) => {
      if (fields.killSwitchEnabled === undefined || fields.killSwitchEnabled === null) return real(fields);
      asked.push(fields.killSwitchEnabled);
      const outcome = outcomes.shift();
      return outcome ? outcome(fields.killSwitchEnabled) : real(fields);
    });
    return asked;
  }
  const refused = async () => { throw FULL; };
  /** Not answered in time, and written all the same: a disk that was only slow. */
  const landsLate = async (value: boolean) => { await real({ killSwitchEnabled: value }); throw LATE; };
  const engage = () => admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
  const release = () => admin.patch("/api/ai-control").send({ killSwitchEnabled: false });
  const read = async () => (await admin.get("/api/ai-control")).body as Switch;
  const onRecord = async () => (await storage.getKillSwitchState())?.killSwitchEnabled;
  const aWhile = () => new Promise((later) => setTimeout(later, 400));

  it("an engage that could not be stored is written again until it is; in memory it wins over the stored off", async () => {
    const asked = writes(refused, refused, refused);
    expect((await engage()).body).toMatchObject({ engaged: true, stored: false });
    expect(await onRecord()).toBe(false);
    expect(await read()).toMatchObject({ killSwitchEnabled: true, killSwitchNotStored: expect.stringContaining("full") });
    await vi.waitFor(async () => expect(await onRecord()).toBe(true));
    expect(asked).toEqual([true, true, true, true]);
    await vi.waitFor(async () => expect((await read()).killSwitchStoredAt).toMatch(ISO));
    await aWhile();
    expect(asked, "stored once, and not again").toHaveLength(4);
  });

  it("a release that could not be stored is not stored later: the switch stays engaged, and says so", async () => {
    expect((await engage()).status).toBe(200);
    const asked = writes(refused);
    const answer = await release();
    expect(answer.status).toBeGreaterThanOrEqual(500);
    await aWhile();
    expect(asked, "tried once").toEqual([false]);
    expect(await onRecord()).toBe(true);
    expect(await read()).toMatchObject({ killSwitchEnabled: true });
  });

  it("a release whose write was not answered, and landed all the same, does not stand: engaged here at once, and stored as that again", async () => {
    expect((await engage()).status).toBe(200);
    const asked = writes(landsLate);
    const answer = await release();
    expect(answer.status).toBe(503);
    expect(answer.body.message).toMatch(/still engaged/);
    expect(await read(), "in the meantime").toMatchObject({ killSwitchEnabled: true });
    await vi.waitFor(async () => expect(await onRecord()).toBe(true));
    await aWhile();
    expect(asked).toEqual([false, true]);
    expect(await read()).toMatchObject({ killSwitchEnabled: true });
  });

  it("a switch that was off is not engaged by a release that failed", async () => {
    writes(landsLate);
    await release();
    await aWhile();
    expect(await onRecord()).toBe(false);
    expect(await read()).toMatchObject({ killSwitchEnabled: false });
  });

  it("a release that is stored while an engage is only in memory ends it: the engage is written no more", async () => {
    const asked = writes(refused);
    await engage();
    expect((await release()).status).toBe(200);
    await aWhile();
    expect(asked.lastIndexOf(true)).toBeLessThan(asked.lastIndexOf(false));
    expect(await onRecord()).toBe(false);
    expect(await read()).toMatchObject({ killSwitchEnabled: false });
    expect((await read()).killSwitchStoredAt).toBeUndefined();
  });
});
