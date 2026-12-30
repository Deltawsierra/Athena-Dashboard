/**
 * A retest sent under a set signed for it, and sent again by itself where the engine's queue is full.
 *
 * Each ask of the engine takes a signed set of its own (server/scan-permissions.ts `setOfRetest`): a set is good for
 * one, and a full queue uses it up and starts nothing. So a full queue is waited for a few times here, each time with a
 * new set, and the person is asked nothing. With a backend that signs none the retest is sent once, as it always was.
 *
 * SAFETY: `held` is asked after the set was read and right before each ask, and every half second of a wait: a kill
 * switch pressed meanwhile ends it and nothing is sent. No stop waits for any of this.
 */
import * as engine from "./engine";
import type { RetestSet } from "./scan-permissions";

export interface NotSent { refused: { status: number; body: Record<string, unknown> } }

/** One object, so that a test can shorten it. */
export const retestQueue = { waitsMs: [1_000, 2_000, 4_000], lookMs: 500 };

const queueFull = (cause: unknown) => cause instanceof engine.EngineRefused && cause.status === 429;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function retestInTurn(
  permit: () => Promise<RetestSet | null | NotSent>, send: (set: RetestSet | null) => Promise<engine.RetestAnswer>, held: () => Promise<NotSent | null>,
): Promise<NotSent | { answered: engine.RetestAnswer }> {
  for (const waitMs of [...retestQueue.waitsMs, null]) {
    const set = await permit();
    if (set !== null && "refused" in set) return set;
    const stopped = await held();
    if (stopped !== null) return stopped;
    const again = set !== null && waitMs !== null;
    try {
      const answered = await send(set);
      if (!again || answered.answer !== "status" || answered.status.httpStatus !== 429) return { answered };
    } catch (cause) {
      if (!again || !queueFull(cause)) throw cause;
    }
    for (const until = Date.now() + waitMs; Date.now() < until;) {
      await sleep(Math.min(retestQueue.lookMs, until - Date.now()));
      const pressed = await held();
      if (pressed !== null) return pressed;
    }
  }
  throw new Error("a retest was neither sent nor refused");
}
