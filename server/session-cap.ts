/**
 * How many sessions one account may hold at once, and which one ends when it signs
 * in once more.
 *
 * Every session is kept in this process's memory for up to seven days, and their
 * number had no bound. An account past its cap loses the session it used least
 * recently -- not its oldest, which may be the console somebody watches all day --
 * and never one of another account's: a cap across accounts would let anybody who
 * may sign in end an administrator's session. The session that has just signed in is
 * never the one that goes.
 *
 * Any request is a use, those a page makes by itself included: a console left open
 * is one that is being used.
 *
 * SAFETY: a Stop pressed on a console as its session ends still goes. The console
 * learns of the end from its next read, up to a minute later in a tab the browser
 * holds back, and until then it looks signed in. So an ended session authorises
 * stops, and nothing else, for `stopsStillGoMs` (auth.ts sessionUser), and its
 * record is kept after that to say why: at most as many ended ones as may be live.
 *
 * From memory alone, and in one turn of the event loop: two sign-ins at once each
 * find what the other left.
 */
import type { SignedOut } from "@shared/signed-out";

/** Tests shorten these. */
export const sessionCap = { perAccount: 50, stopsStillGoMs: 2 * 60_000, unusedMs: 7 * 24 * 60 * 60_000 };

/** Each account's live sessions, the least recently used first: when each was last used. */
const live = new Map<string, Map<string, number>>();
/** The sessions the cap ended, the first ended first: whose each was, and when it ended. */
const ended = new Map<string, { userId: string; at: number }>();

/** A request of this session's: it is the account's most recently used one now. */
export function sessionUsed(userId: string, sid: string, now = Date.now()): void {
  if (ended.has(sid)) return;
  const mine = live.get(userId) ?? new Map<string, number>();
  mine.delete(sid);
  mine.set(sid, now);
  live.set(userId, mine);
}

/** The session is gone, however it went. */
export function sessionGone(sid: string): void {
  ended.delete(sid);
  for (const [userId, mine] of Array.from(live)) {
    if (mine.delete(sid) && mine.size === 0) live.delete(userId);
  }
}

/**
 * This account has just signed in as `sid`: end what is past its cap. `forget`
 * removes a session's record whole -- one unused for as long as a session lives, or
 * an ended one that has been kept long enough. Answers with those ended now, each
 * with when it was last used.
 */
export function signedInOnceMore(userId: string, sid: string, forget: (sid: string) => void, now = Date.now()): Array<{ sid: string; lastUsedAt: number }> {
  sessionUsed(userId, sid, now);
  const mine = live.get(userId)!;
  for (const [one, usedAt] of Array.from(mine)) if (now - usedAt > sessionCap.unusedMs) forget(one);
  const past = Array.from(mine).filter(([one]) => one !== sid).slice(0, Math.max(0, mine.size - sessionCap.perAccount));
  for (const [one] of past) {
    mine.delete(one);
    ended.set(one, { userId, at: now });
  }
  const over = Array.from(ended).filter(([, one]) => one.userId === userId);
  for (const [one] of over.slice(0, Math.max(0, over.length - sessionCap.perAccount))) forget(one);
  return past.map(([one, lastUsedAt]) => ({ sid: one, lastUsedAt }));
}

/** Whether the cap ended this session; and, when it did, whether a stop it sends still goes. */
export function endedByCap(sid: string | undefined, now = Date.now()): { stopsStillGo: boolean; signedOut: SignedOut } | null {
  const one = sid === undefined ? undefined : ended.get(sid);
  if (one === undefined) return null;
  return {
    stopsStillGo: now - one.at <= sessionCap.stopsStillGoMs,
    signedOut: {
      at: new Date(one.at).toISOString(),
      message: `You were signed out here because your account signed in at more than ${sessionCap.perAccount} places, and this one had been used ` +
        "least recently. Sign in again to go on: that signs out the next one.",
    },
  };
}
