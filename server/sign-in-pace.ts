/**
 * How fast one account's password may be tried from one address.
 *
 * SAFETY: a sign-in is the way to every Stop, and fifty wrong passwords from an
 * address refused everybody behind it a sign-in for fifteen minutes: anybody in an
 * office, or anything on its network, could keep the whole office from pressing
 * Stop, and ten kept one account from it. Nothing is refused for a quarter of an hour
 * now, and no account's wrong passwords are counted against another:
 *
 *   - they are counted for the account's name and the address together. A name that
 *     no account has is counted the same way, so the pace tells nobody which exist;
 *   - after FREE of them each next try waits longer, 1 second doubling to 120, and is
 *     then checked like any other. One is checked at a time, so that many sent at once
 *     get no more answers;
 *   - a try whose turn is near is held until it is and then answered. One whose turn is
 *     further off is told when it may be sent again, and the sign-in page does that by
 *     itself: a connection held for two minutes would be cut by many a proxy;
 *   - the right password ends the count, and so does half an hour without a wrong one.
 *
 * On one account from one address a guesser gets 40 tries in the first hour, as
 * before, and 30 in each after it, where it was 40. On many accounts from one address
 * it is that many for each, where it was 200 an hour for all of them: what an address
 * may try has no bound of its own, because any there could be held against others.
 *
 * An IPv6 address counts by its first 64 bits: whoever has one has all of those.
 */
import { isIP } from "node:net";

/** Tests shorten these. */
export const pace = {
  /** Wrong passwords before the first wait. */
  free: 5,
  /** The first wait and the longest; each wrong password doubles it. */
  firstMs: 1_000, mostMs: 120_000,
  /** The longest a try is held for its turn; one further off is told when to come back. */
  heldMs: 20_000,
  /** Without a wrong password for this long, those before are forgotten. */
  quietMs: 30 * 60_000,
  /** Names and addresses kept at once. */
  most: 10_000,
};

interface Tries {
  wrong: number;
  last: number;
  /** When the next may be checked. */
  turnAt: number;
  /** Being checked, or held for their turn. */
  out: number;
}
const tries = new Map<string, Tries>();

/** "wrong" is counted; "right" ends the count; "not_checked" -- the store or the hash failed first, or whoever asked has gone -- is neither. */
export type HowItEnded = "right" | "wrong" | "not_checked";
/** `in`: hold it for `waitMs`, check it, and say how it ended, once. `later`: not now; its turn is in `inMs`. */
export type Turn = { in: true; waitMs: number; end: (how: HowItEnded, now?: number) => void } | { in: false; inMs: number };

const waitAfter = (wrong: number): number => (wrong < pace.free ? 0 : Math.min(pace.mostMs, pace.firstMs * 2 ** Math.min(wrong - pace.free, 30)));

/** The address as it is counted: an IPv4 one whole, whichever way it is written; an IPv6 one by its first 64 bits. */
export function placeOf(address: string | undefined): string {
  const plain = (address ?? "unknown").replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, "").split("%")[0];
  if (isIP(plain) !== 6) return plain;
  const [head, tail] = plain.split("::");
  const groups = head === "" ? [] : head.split(":");
  const after = tail ? tail.split(":").length : 0;
  while (tail !== undefined && groups.length < 8 - after) groups.push("0");
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
}

/** Take a turn at checking the password `key` stands for. Synchronous, before anything is awaited: no two tries take one turn. */
export function takeTurn(key: string, now = Date.now()): Turn {
  let one = tries.get(key);
  if (one !== undefined && one.out === 0 && now - one.last > pace.quietMs) one = undefined;
  if (one === undefined) {
    if (tries.size >= pace.most) forgetSome(now);
    one = { wrong: 0, last: now, turnAt: 0, out: 0 };
    tries.set(key, one);
  }
  const mine = one;
  const waitMs = Math.max(0, mine.turnAt - now);
  if (mine.wrong + mine.out >= pace.free && mine.out > 0) return { in: false, inMs: Math.max(waitMs, 0) + waitAfter(mine.wrong + mine.out) };
  if (waitMs > pace.heldMs) return { in: false, inMs: waitMs };
  mine.out += 1;
  let ended = false;
  return {
    in: true, waitMs,
    end: (how, at = Date.now()) => {
      if (ended) return;
      ended = true;
      mine.out -= 1;
      if (how === "wrong") Object.assign(mine, { wrong: mine.wrong + 1, last: at, turnAt: at + waitAfter(mine.wrong + 1) });
      else if (how === "right") Object.assign(mine, { wrong: 0, turnAt: 0 });
      if (mine.wrong === 0 && mine.out === 0 && tries.get(key) === mine) tries.delete(key);
    },
  };
}

/** Room for more: those that are over, then the ones with the fewest wrong passwords. A flood of new names is what goes, not a count it would wipe out. */
function forgetSome(now: number): void {
  const idle = Array.from(tries).filter(([, one]) => one.out === 0);
  for (const [key, one] of idle) if (now - one.last > pace.quietMs) tries.delete(key);
  if (tries.size < pace.most) return;
  idle.sort(([, a], [, b]) => a.wrong - b.wrong || a.last - b.last).slice(0, Math.ceil(pace.most / 4)).forEach(([key]) => tries.delete(key));
}

/** Test seam: nothing has been tried. */
export function _forgetTriesForTests(): void {
  tries.clear();
}
