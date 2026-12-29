/**
 * A deployment's pause that Athena-Backend could not save yet, sent again until
 * an answer says it is in force.
 *
 * The backend waits two seconds at most for a deployment's row. Where another
 * transaction holds it, it saves nothing and answers 503 with `Retry-After`:
 * `code: "pause_owed"`, `paused: false`, `owed: true` (athena-backend
 * assurance/views.py `_pause_owed`), and says to send the pause again. That is
 * not left to the person who pressed it. This sends it, at once and then at the
 * interval the backend gave, for as long as this process lives, and says where it
 * stands to every page of the console (GET /api/assurance/owed-pauses,
 * client/src/components/OwedPauses.tsx).
 *
 * Owed until one of four things:
 *   - an answer says the deployment is paused: the pause was saved;
 *   - an answer says something else is in force, though the pause was taken: said
 *     as that, never as paused;
 *   - the backend refuses it (no such deployment, not this credential's to pause):
 *     sending it again would be refused again;
 *   - a person lifts the pause.
 * An answer that did not come, or that says none of these, ends nothing: a pause
 * sent twice is one pause.
 *
 * On the record: each is a row in the store (`owed_pauses`) while it is owed, and
 * a console that starts goes on sending every one there (resume), as the press it
 * was. Two consoles on one store both send it, which is one pause; ending the row
 * is a claim, so what became of it is recorded once, and a console that finds the
 * row ended -- lifted on the other, or in force -- sends it no more. Only an end
 * that was read ends it: a row that is gone is written again.
 *
 * SAFETY: a pause sent again waits behind nothing. Each goes on a connection of
 * its own, as every stop does (server/control-plane.ts sendStop), each deployment
 * has its own keeper, and one not answered within `answerMs` holds back no other
 * and not the next send of its own. Nothing here is awaited by a request: the
 * press is answered as soon as the backend has answered it, and a press made
 * while one is owed is sent at once like any other. The store is written in the
 * background, one write at a time for each deployment and tried until it lands
 * (`store`); no press and no send waits for it, so a store that is locked, slow or
 * gone costs only what a restart would have remembered. A row that could not be
 * written is tried again as soon as the store saves anything (store-health.ts); until
 * then the page says the pause is in this server's memory only, and so does the log
 * when the server ends first (held-in-memory.ts). An end that could not be written is
 * tried again too, or a restart would send a pause that was lifted; but that late, it
 * ends nothing that was sent since (`late`): a pause pressed after a lift stands.
 *
 * HELD. A stop that goes to one address alone (`about`) is not sent while the console is set to
 * another (`held`). It stays owed and on the record, it says so, and it is sent once the address is
 * back: nothing but an answer from there ends it.
 *
 * The stops of the two other products that got no answer are kept by a second one of these, on rows
 * of their own (server/product-stops.ts): there `paused` reads as taken, and nothing lifts one.
 */

import { heldInMemory } from "./held-in-memory";
import type { OwedPauseNote } from "./storage";
import { untilItSaves } from "./store-health";
import type { OwedPauseRow } from "@shared/schema";

/** The backend's answer to a pause it did not save. */
export interface PauseOwed {
  ok: false;
  owed: true;
  status: 503;
  detail: string;
  /** The decision in force meanwhile, as the backend said it. */
  decision: string | null;
  /** How long it asked to wait before the pause is sent again; null when it named no time. */
  retryAfterMs: number | null;
}

/** What one send of the pause came to (server/assurance.ts recomputeDecision). It rejects when no answer came. */
export type PauseAnswer =
  | { ok: true; decision: string | null; decisionLabel: string }
  | { ok: false; status: number; detail: string }
  | PauseOwed;

export interface OwedPauseView {
  deploymentUuid: string;
  /** `owed`: not paused, being sent. Each other is an end, by the answer that made it one. */
  state: "owed" | "paused" | "not_in_force" | "refused" | "lifted";
  /** When it was first pressed, and how often since. */
  firstPressedAt: string;
  presses: number;
  /** How often it was sent, the first press's own send included. */
  timesSent: number;
  lastSentAt: string;
  /** What the last answer said, or why none came. */
  lastAnswer: string | null;
  /** The decision the last answer named, when it named one. */
  decision: string | null;
  endedAt: string | null;
  /** Why it is in this server's memory only, once it could not be stored; and when it was stored after that. */
  notStored: string | null;
  storedAt: string | null;
  /** What is kept with it to send it by, as its keeper wrote it (OwedPauseRow.about); absent for a deployment's pause. */
  about?: string;
  /** Why it is not being sent now, though it is owed. */
  held?: string;
}

export interface Presser {
  userId: string | null;
  ipAddress: string | null;
  /** Their name, where what is sent carries one (server/product-stops.ts). */
  name?: string | null;
}

/** Tests shorten these. */
export const owedPauseTiming = {
  /** When the backend names no interval; and the least and the most one is taken for. */
  retryMs: 1_000, leastMs: 100, mostMs: 30_000,
  /** How long an answer is waited for before the pause is sent again beside it. */
  answerMs: 5_000,
  /** How long an end is still shown. */
  shownMs: 10 * 60_000,
  /** The first wait before a failed read or write of the store is tried again; each failure doubles it, up to the most. */
  storeRetryMs: 1_000, storeRetryMostMs: 60_000,
};

/** What this keeps on the record (server/storage.ts IStorage). */
export interface OwedPauseStore {
  saveOwedPause(row: OwedPauseRow): Promise<OwedPauseRow>;
  getOwedPauses(): Promise<OwedPauseRow[]>;
  noteOwedPause(deploymentUuid: string, note: OwedPauseNote): Promise<OwedPauseRow | undefined>;
  endOwedPause(deploymentUuid: string, state: string, at: Date, late?: boolean): Promise<boolean>;
}

interface Hooks {
  store: OwedPauseStore;
  /** What is owed by this key, in the words of the log; a deployment's pause without it. */
  what?(key: string): string;
  /** Send the pause: as a stop, with the stop's own credential. */
  send(deploymentUuid: string, who: Presser, about?: string): Promise<PauseAnswer>;
  /** Why it must not be sent now; null when it can be. Asked before every send. */
  held?(key: string, about?: string): string | null;
  /** It ended, by an answer: called once for a press, whichever console saw it end. Never awaited. */
  ended(view: OwedPauseView, who: Presser): void;
}

interface Kept {
  view: OwedPauseView;
  who: Presser;
  retryMs: number;
  /** Whether its row has been written; false again when the store has lost it. */
  onRecord: boolean;
  /** A note of its last send is being written: the next is not queued behind it. */
  noting: boolean;
}

const wordsOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

/** Its row, as it stands. */
function rowOf({ view, who }: Kept): OwedPauseRow {
  return {
    deploymentUuid: view.deploymentUuid, state: "owed", firstPressedAt: new Date(view.firstPressedAt), presses: view.presses, timesSent: view.timesSent,
    lastSentAt: new Date(view.lastSentAt), lastAnswer: view.lastAnswer, decision: view.decision, userId: who.userId, ipAddress: who.ipAddress, endedAt: null, pressedBy: who.name ?? null,
    about: view.about ?? null,
  };
}

export class OwedPauses {
  private readonly kept = new Map<string, Kept>();
  /** The last write of each deployment's row: the next goes after it (write). */
  private readonly writing = new Map<string, Promise<void>>();
  private halted = false;

  constructor(private readonly hooks: Hooks) {}

  private what(key: string): string {
    return this.hooks.what?.(key) ?? `the pause of deployment ${key}`;
  }

  /** A press the backend answered as owed: sent again from here on. A press while one is owed joins it. */
  owe(deploymentUuid: string, pressedAt: Date, who: Presser, answer: PauseOwed, about?: string): OwedPauseView {
    const already = this.kept.get(deploymentUuid);
    if (already?.view.state === "owed") {
      if (about !== undefined) already.view.about = about;
      already.view.presses += 1;
      this.sent(already, pressedAt);
      this.said(already, answer);
      this.save(already);
      return { ...already.view };
    }
    const at = pressedAt.toISOString();
    const one: Kept = {
      who, retryMs: owedPauseTiming.retryMs, onRecord: false, noting: false,
      view: {
        deploymentUuid, state: "owed", firstPressedAt: at, presses: 1, timesSent: 1, lastSentAt: at, lastAnswer: null, decision: null, endedAt: null,
        notStored: null, storedAt: null, ...(about === undefined ? {} : { about }),
      },
    };
    this.kept.set(deploymentUuid, one);
    this.said(one, answer);
    void this.keep(one);
    this.save(one);
    return { ...one.view };
  }

  /**
   * Go on sending every pause that is owed on the record: a console that stopped
   * was asked for it, or another on this store was. In the background; a read that
   * fails is tried again until it succeeds, and holds up no start-up and no press.
   */
  resume(): void {
    void this.untilItLands("what is still owed could not be read, so nothing kept from before is being sent", async () => {
      const rows = await this.hooks.store.getOwedPauses();
      for (const row of rows) {
        // One pressed here since this console started is being sent, and has joined its row (save).
        if (this.halted || this.kept.get(row.deploymentUuid)?.view.state === "owed") continue;
        const one: Kept = {
          who: { userId: row.userId, ipAddress: row.ipAddress, name: row.pressedBy }, retryMs: owedPauseTiming.retryMs, onRecord: true, noting: false,
          view: {
            deploymentUuid: row.deploymentUuid, state: "owed", firstPressedAt: row.firstPressedAt.toISOString(), presses: row.presses, timesSent: row.timesSent,
            lastSentAt: row.lastSentAt.toISOString(), lastAnswer: row.lastAnswer, decision: row.decision, endedAt: null,
            notStored: null, storedAt: null, ...(row.about == null ? {} : { about: row.about }),
          },
        };
        this.kept.set(row.deploymentUuid, one);
        console.log(`[pause] ${this.what(row.deploymentUuid)}, pressed at ${one.view.firstPressedAt}, is still owed: it goes on being sent`);
        void this.keep(one);
      }
    });
  }

  /** Stop sending and writing, as a console that stops does. What is owed stays on the record. */
  halt(): void {
    this.halted = true;
  }

  /** A press the backend answered itself while the pause was owed: when it says paused, it is owed no longer. */
  answered(deploymentUuid: string, pressedAt: Date, answer: PauseAnswer): void {
    const one = this.kept.get(deploymentUuid);
    if (one?.view.state !== "owed" || !answer.ok) return;
    one.view.presses += 1;
    this.sent(one, pressedAt);
    this.said(one, answer);
  }

  /** An answer to a press that was counted when it was owed: it came later than it was waited for. */
  cameIn(deploymentUuid: string, answer: PauseAnswer): void {
    const one = this.kept.get(deploymentUuid);
    if (one !== undefined) this.said(one, answer);
  }

  /** The backend took a lift: what was owed is not sent again, and what was said to be in force is not said any more. */
  lifted(deploymentUuid: string): void {
    const one = this.kept.get(deploymentUuid);
    if (one?.view.state === "owed") {
      this.end(one, "lifted");
      return;
    }
    this.kept.delete(deploymentUuid);
    // Another console on this store may be sending it.
    const at = new Date();
    let late = false;
    this.write(deploymentUuid, async () => {
      try {
        await this.hooks.store.endOwedPause(deploymentUuid, "lifted", at, late);
      } catch (cause) {
        late = true;
        throw cause;
      }
    });
  }

  /** Every pause owed now, and each that ended a short while ago. From memory. */
  list(now = Date.now()): OwedPauseView[] {
    for (const [uuid, one] of Array.from(this.kept)) {
      if (one.view.endedAt !== null && now - Date.parse(one.view.endedAt) > owedPauseTiming.shownMs) this.kept.delete(uuid);
    }
    return Array.from(this.kept.values(), (one) => ({ ...one.view }));
  }

  /** Send it now, and again at the interval given, while it is owed. */
  private async keep(one: Kept): Promise<void> {
    while (one.view.state === "owed" && !this.halted) {
      const held = this.hooks.held?.(one.view.deploymentUuid, one.view.about) ?? null;
      if (held !== null) {
        one.view.held = held;
        // Another console on this store may be able to send it, and have ended it.
        this.note(one);
        await later(one.retryMs);
        continue;
      }
      delete one.view.held;
      this.sent(one, new Date());
      const answer = this.hooks.send(one.view.deploymentUuid, one.who, one.view.about).then(
        (said) => this.said(one, said),
        (cause) => { if (one.view.state === "owed") one.view.lastAnswer = wordsOf(cause); },
      );
      // An answer later than this still counts when it comes; the next send does not wait for it.
      await Promise.race([answer, later(owedPauseTiming.answerMs)]);
      if (one.view.state !== "owed" || this.halted) return;
      this.note(one);
      await later(one.retryMs);
    }
  }

  /** Keep its row, and take up what the store already knew of it: an earlier press, made to a console before this one. */
  private save(one: Kept): void {
    const { view } = one;
    if (!one.onRecord) {
      heldInMemory(`pause ${view.deploymentUuid}`, () => `${this.what(view.deploymentUuid)}, pressed at ${view.firstPressedAt} and ` +
        "still owed: no server sends it from now on; press it again on the server that starts next");
    }
    this.write(view.deploymentUuid, async () => {
      if (view.state !== "owed") return;
      let row: OwedPauseRow;
      try {
        row = await this.hooks.store.saveOwedPause(rowOf(one));
      } catch (cause) {
        if (!one.onRecord) view.notStored = wordsOf(cause);
        throw cause;
      }
      one.onRecord = true;
      heldInMemory(`pause ${view.deploymentUuid}`, null);
      if (view.notStored !== null) view.storedAt = new Date().toISOString();
      view.notStored = null;
      view.firstPressedAt = row.firstPressedAt.toISOString();
      view.presses = Math.max(view.presses, row.presses);
      view.timesSent = Math.max(view.timesSent, row.timesSent);
      if (row.about != null) view.about = row.about;
      one.who = { userId: row.userId, ipAddress: row.ipAddress, name: row.pressedBy };
    });
  }

  /** Note its last send on its row, and read there whether another console has ended it. A note that fails is only not noted. */
  private note(one: Kept): void {
    const { view } = one;
    if (!one.onRecord || one.noting) return;
    one.noting = true;
    this.hooks.store.noteOwedPause(view.deploymentUuid, {
      timesSent: view.timesSent, lastSentAt: new Date(view.lastSentAt), lastAnswer: view.lastAnswer, decision: view.decision,
    }).then((row) => {
      if (view.state !== "owed" || this.halted) return;
      if (row === undefined) {
        // The store has lost it. That is no end: it is kept again.
        one.onRecord = false;
        this.save(one);
      } else if (row.state !== "owed" && row.endedAt !== null && row.endedAt.toISOString() >= view.firstPressedAt) {
        view.state = ENDS.find((state) => state === row.state) ?? "not_in_force";
        view.endedAt = row.endedAt.toISOString();
        view.lastAnswer = row.lastAnswer;
      }
    }, () => undefined).finally(() => { one.noting = false; });
  }

  /** Write to the store in the background, after every earlier write of this deployment's row, and until it lands. */
  private write(deploymentUuid: string, what: () => Promise<void>): void {
    const mine = (this.writing.get(deploymentUuid) ?? Promise.resolve())
      .then(() => this.untilItLands(`${this.what(deploymentUuid)} could not be kept on the record (it is sent all the same)`, what))
      .finally(() => { if (this.writing.get(deploymentUuid) === mine) this.writing.delete(deploymentUuid); });
    this.writing.set(deploymentUuid, mine);
  }

  private async untilItLands(otherwise: string, what: () => Promise<void>): Promise<void> {
    for (let wait = owedPauseTiming.storeRetryMs; !this.halted; wait = Math.min(wait * 2, owedPauseTiming.storeRetryMostMs)) {
      try {
        await what();
        return;
      } catch (cause) {
        console.error(`[pause] ${otherwise}: ${wordsOf(cause)}; trying again in ${wait / 1_000} s`);
        await untilItSaves(wait);
      }
    }
  }

  private sent(one: Kept, at: Date): void {
    one.view.timesSent += 1;
    one.view.lastSentAt = at.toISOString();
  }

  /** Read an answer. One that says paused is believed whenever it comes; no other changes an end. */
  private said(one: Kept, answer: PauseAnswer): void {
    const { view } = one;
    if (view.state !== "owed" && !(answer.ok && answer.decision === "paused" && view.state !== "paused")) return;
    if (answer.ok) {
      view.decision = answer.decision;
      view.lastAnswer = answer.decisionLabel || answer.decision;
      this.end(one, answer.decision === "paused" ? "paused" : "not_in_force");
    } else if ("owed" in answer) {
      view.decision = answer.decision;
      view.lastAnswer = answer.detail;
      one.retryMs = Math.min(owedPauseTiming.mostMs, Math.max(owedPauseTiming.leastMs, answer.retryAfterMs ?? owedPauseTiming.retryMs));
    } else {
      view.lastAnswer = answer.detail;
      this.end(one, "refused");
    }
  }

  private end(one: Kept, state: Exclude<OwedPauseView["state"], "owed">): void {
    const late = one.view.state !== "owed";
    const at = new Date();
    one.view.state = state;
    one.view.endedAt = at.toISOString();
    one.view.notStored = null;
    delete one.view.held;
    // What a server that ends now takes along is no longer the pause, but its end: the row says it is owed.
    heldInMemory(`pause ${one.view.deploymentUuid}`, one.onRecord && !late
      ? () => `the end (${state}) of what was owed, ${this.what(one.view.deploymentUuid)}: the server that starts next sends it again`
      : null);
    const ended = () => this.hooks.ended({ ...one.view, state, endedAt: at.toISOString() }, one.who);
    if (late) {
      // In force after an end was said and claimed: nothing on the record is owed any more, and this is news.
      ended();
      return;
    }
    let failed = false;
    this.write(one.view.deploymentUuid, async () => {
      // The claim. One never written, or not known to be written, is this console's own to record.
      const mine = !one.onRecord || failed;
      try {
        if ((await this.hooks.store.endOwedPause(one.view.deploymentUuid, state, at, failed)) || mine) ended();
        heldInMemory(`pause ${one.view.deploymentUuid}`, null);
      } catch (cause) {
        failed = true;
        throw cause;
      }
    });
  }
}

/** Every state but `owed`. */
const ENDS = ["paused", "not_in_force", "refused", "lifted"] as const;

/** A wait that keeps no process alive on its own. */
function later(ms: number): Promise<void> {
  return new Promise((done) => { setTimeout(done, ms).unref?.(); });
}
