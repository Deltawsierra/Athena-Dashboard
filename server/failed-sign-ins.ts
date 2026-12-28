/**
 * The lasting record of sign-ins that failed: one line of the activity log for the
 * first from an address for an account, and one for how many more there were in the
 * ten minutes after it.
 *
 * The account's name is kept only when there is such an account. What was typed for
 * one there is not may be anybody's word, or a password typed in the wrong field.
 *
 * Bounded, because whoever cannot sign in can fail to as often as they like. In each
 * ten minutes at most `places` pairs of account and address have lines of their own,
 * and any more are counted together in one; and of these lines the last `kept` stay in
 * the store, the oldest going first (storage.ts trimActivityLogs). Nothing else in the
 * log is touched.
 *
 * SAFETY: written in the background, one line at a time. No sign-in waits for it, and
 * no Stop waits for any write.
 */
import { heldInMemory } from "./held-in-memory";
import type { InsertActivityLog } from "@shared/schema";

/** Tests shorten these. */
export const failedSignIns = { windowMs: 10 * 60_000, places: 100, kept: 10_000, trimEvery: 100 };
export const SIGN_IN_FAILED = "login_failed";

export interface FailedSignIn {
  address: string | null;
  /** The account the name typed is that of; null when there is none, or it could not be read. */
  account: { id: string; username: string } | null;
  why: "wrong password" | "this account may not sign in" | "no such account" | "the accounts could not be read again to say why";
}

interface Store {
  createActivityLog(log: InsertActivityLog): Promise<unknown>;
  trimActivityLogs(action: string, keep: number): Promise<number>;
}

type Counted = { one: FailedSignIn | null; more: number; first: Date; last: Date };

export class FailedSignIns {
  private open = new Map<string, Counted>();
  /** Those past `places`, counted together. */
  private rest: Counted | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private written = 0;

  constructor(private readonly store: Store) {}

  note(one: FailedSignIn, at = new Date()): void {
    const key = JSON.stringify([one.address, one.account?.id ?? null, one.why]);
    const counted = this.open.get(key);
    if (counted !== undefined) {
      counted.more += 1;
      counted.last = at;
    } else if (this.open.size < failedSignIns.places) {
      this.open.set(key, { one, more: 0, first: at, last: at });
      this.write(one, 1, at, at);
    } else if (this.rest !== null) {
      this.rest.more += 1;
      this.rest.last = at;
    } else {
      this.rest = { one: null, more: 1, first: at, last: at };
    }
    if (this.timer === null) {
      this.timer = setTimeout(() => this.close(), failedSignIns.windowMs);
      this.timer.unref?.();
    }
    heldInMemory("failed sign-ins", this.unwritten() === 0 ? null
      : () => `${this.unwritten()} more failed sign-ins of the last ten minutes, counted and not yet in the activity log`);
  }

  private unwritten(): number {
    return Array.from(this.open.values()).reduce((all, { more }) => all + more, this.rest?.more ?? 0);
  }

  /** The ten minutes are over: a line for each that had more, and the next begin with the next that fails. */
  close(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const over = [...Array.from(this.open.values()), ...(this.rest === null ? [] : [this.rest])];
    this.open = new Map();
    this.rest = null;
    for (const { one, more, first, last } of over) if (more > 0) this.write(one, more, first, last);
    heldInMemory("failed sign-ins", null);
  }

  /** Until every line so far has been written, or could not be. */
  settled(): Promise<void> {
    return this.writing;
  }

  private write(one: FailedSignIn | null, times: number, first: Date, last: Date): void {
    this.writing = this.writing.then(async () => {
      try {
        await this.store.createActivityLog({
          action: SIGN_IN_FAILED, entityType: "user", entityId: one?.account?.id ?? null, userId: null, ipAddress: one?.address ?? null,
          details: {
            ...(one?.account ? { username: one.account.username } : {}),
            why: one?.why ?? `past ${failedSignIns.places} accounts and addresses in ten minutes: counted together`,
            times, from: first.toISOString(), to: last.toISOString(),
          },
        });
        this.written += 1;
        if (this.written % failedSignIns.trimEvery === 0) await this.store.trimActivityLogs(SIGN_IN_FAILED, failedSignIns.kept);
      } catch (cause) {
        console.error(`[auth] ${times} failed sign-in${times === 1 ? "" : "s"} could not be recorded: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
    });
  }
}
