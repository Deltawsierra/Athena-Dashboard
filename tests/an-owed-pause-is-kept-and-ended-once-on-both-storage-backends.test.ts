import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import type { IStorage } from "../server/storage";
import type { OwedPauseRow } from "../shared/schema";

/**
 * A deployment's pause that Athena-Backend could not save yet, as each store
 * keeps it while it is sent again (server/owed-pauses.ts), so that a console that
 * restarts goes on sending it:
 *
 *   - one row a deployment: a press while one is owed joins it, and the first
 *     press's time and person stand, however the presses reach the store;
 *   - what became of the last send is noted on it, and the note answers with the
 *     row as it stands, so a console finds that another has ended it;
 *   - ending it is a claim: the first end answers true, any other false, so what
 *     became of one press is recorded once. An end is of what was pressed before
 *     it, never of a press made after;
 *   - an ended one is not among those a console that starts takes up, and the next
 *     press of that deployment is a new one.
 */

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 25, 10, 0, seconds));
const pressed = (over: Partial<OwedPauseRow> = {}): OwedPauseRow => ({
  deploymentUuid: randomUUID(), state: "owed", firstPressedAt: at(0), presses: 1, timesSent: 2, lastSentAt: at(1),
  lastAnswer: "Not paused. Send it again.", decision: "ready", userId: "user-1", ipAddress: "127.0.0.1", endedAt: null, pressedBy: "ana", about: null, ...over,
});

const BACKENDS: Array<{ name: string; open: () => Promise<IStorage> }> = [
  { name: "memory", open: async () => new (await import("../server/storage")).MemStorage() },
  { name: "sqlite", open: async () => { process.env.ATHENA_DB_PATH = ":memory:"; return (await import("../server/storage-sqlite")).storage; } },
];

describe.each(BACKENDS)("an owed pause on the $name store", ({ open }) => {
  let storage: IStorage;
  beforeAll(async () => { storage = await open(); });
  const owed = async (uuid: string) => (await storage.getOwedPauses()).find((one) => one.deploymentUuid === uuid);

  it("is kept whole, and is among those still owed", async () => {
    const row = pressed();
    expect(await storage.saveOwedPause(row)).toEqual(row);
    expect(await owed(row.deploymentUuid)).toEqual(row);
  });

  it("saved again, is the same press: its counts go up and never down", async () => {
    const row = pressed();
    await storage.saveOwedPause(row);
    expect(await storage.saveOwedPause({ ...row, presses: 2, timesSent: 5, lastSentAt: at(5) })).toMatchObject({ presses: 2, timesSent: 5, lastSentAt: at(5) });
    expect(await storage.saveOwedPause({ ...row, presses: 1, timesSent: 3 })).toMatchObject({ presses: 2, timesSent: 5 });
  });

  it("joined by a press this store had not heard of -- another console's, or one made before this one had read it -- keeps the first press", async () => {
    const row = pressed();
    await storage.saveOwedPause(row);
    const later = { ...row, firstPressedAt: at(30), presses: 1, timesSent: 1, lastSentAt: at(31), userId: "user-2", ipAddress: null, lastAnswer: "Still not." };
    expect(await storage.saveOwedPause(later)).toEqual({
      ...row, presses: 2, timesSent: 3, lastSentAt: at(31), lastAnswer: "Still not.",
    });
    // And the other way about: the earlier press heard of last.
    const other = pressed({ firstPressedAt: at(30), userId: "user-2" });
    await storage.saveOwedPause(other);
    expect(await storage.saveOwedPause({ ...other, firstPressedAt: at(0), userId: "user-1" })).toMatchObject({ firstPressedAt: at(0), userId: "user-1", presses: 2 });
  });

  it("notes what became of a send, and answers with the row as it stands; one never kept answers nothing", async () => {
    const row = pressed();
    await storage.saveOwedPause(row);
    const note = { timesSent: 7, lastSentAt: at(9), lastAnswer: "read ECONNRESET", decision: null };
    expect(await storage.noteOwedPause(row.deploymentUuid, note)).toEqual({ ...row, ...note });
    expect(await storage.noteOwedPause(row.deploymentUuid, { ...note, timesSent: 4 }), "never fewer").toMatchObject({ timesSent: 7 });
    expect(await storage.noteOwedPause(randomUUID(), note)).toBeUndefined();
  });

  it("is ended once, and a note after that changes nothing and says so", async () => {
    const row = pressed();
    await storage.saveOwedPause(row);
    expect(await storage.endOwedPause(row.deploymentUuid, "paused", at(40))).toBe(true);
    expect(await storage.endOwedPause(row.deploymentUuid, "lifted", at(41))).toBe(false);
    expect(await owed(row.deploymentUuid)).toBeUndefined();
    expect(await storage.noteOwedPause(row.deploymentUuid, { timesSent: 9, lastSentAt: at(42), lastAnswer: "x", decision: null }))
      .toEqual({ ...row, state: "paused", endedAt: at(40) });
    expect(await storage.endOwedPause(randomUUID(), "paused", at(40)), "one never kept").toBe(false);
  });

  it("is not ended by what came before it was pressed", async () => {
    const row = pressed({ firstPressedAt: at(50) });
    await storage.saveOwedPause(row);
    expect(await storage.endOwedPause(row.deploymentUuid, "lifted", at(49))).toBe(false);
    expect(await owed(row.deploymentUuid)).toEqual(row);
  });

  it("pressed after an end, is a new one", async () => {
    const row = pressed({ presses: 4, timesSent: 9 });
    await storage.saveOwedPause(row);
    await storage.endOwedPause(row.deploymentUuid, "lifted", at(40));
    const again = { ...row, firstPressedAt: at(50), presses: 1, timesSent: 1, lastSentAt: at(50) };
    expect(await storage.saveOwedPause(again)).toEqual(again);
    expect(await owed(row.deploymentUuid)).toEqual(again);
  });

  it("an end written late ends what was not sent since, and nothing that was: a press after a lift stands", async () => {
    const quiet = pressed({ lastSentAt: at(20) });
    await storage.saveOwedPause(quiet);
    expect(await storage.endOwedPause(quiet.deploymentUuid, "lifted", at(20), true)).toBe(true);
    expect(await owed(quiet.deploymentUuid)).toBeUndefined();

    const again = pressed({ lastSentAt: at(20) });
    await storage.saveOwedPause(again);
    // Lifted at 25, which the store did not take; pressed on another console at 30, which joined the row.
    await storage.saveOwedPause({ ...again, firstPressedAt: at(30), presses: 1, timesSent: 1, lastSentAt: at(31), userId: "user-2" });
    expect(await storage.endOwedPause(again.deploymentUuid, "lifted", at(25), true)).toBe(false);
    expect(await owed(again.deploymentUuid)).toMatchObject({ state: "owed", presses: 2, endedAt: null });
    // One written when it came is an end for every console, one that sent it a moment later too.
    expect(await storage.endOwedPause(again.deploymentUuid, "lifted", at(25))).toBe(true);
  });
});
