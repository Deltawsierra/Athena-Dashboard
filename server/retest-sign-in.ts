/**
 * The test account a retest signs in with, typed for it as for a scan's start: it goes to the engine with this one retest
 * and is stored, logged and answered nowhere here. Athena-Backend says whether the retest may sign in and signs that
 * (server/scan-permissions.ts `setOfRetest`); the account does not go there.
 *
 * It is refused for any address but the tested system's own. A text that comes back is shown without what was typed.
 * No stop comes here.
 */
import type { EngineAuthConfig } from "./engine";

const place = (url: string): string | null => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

/** Why this account cannot go with a retest of `target`, or null. It never says what was typed. */
export function notForThisTarget(auth: EngineAuthConfig, target: string): string | null {
  const at = place(target), page = place(auth.login_url ?? "");
  if (at === null) return "the address of the finding is not on record, so where the account would go is not known";
  if (auth.login_url && page !== at) return "the sign-in page is not on the tested system";
  if (auth.identities.length === 0) return "it has no test account";
  return null;
}

/** Every value of the account that was typed, the longest first. */
const typedIn = (auth: EngineAuthConfig): string[] =>
  auth.identities.flatMap((one) => [one.login_fields, one.cookies, one.headers].flatMap((held) => Object.values(held ?? {})))
    .filter((value) => value !== "").sort((a, b) => b.length - a.length);

/** What an answer says in words, by the names of its fields. Never an id: a run is stopped by it. */
const WORDS = new Set(["detail", "error", "reason", "message"]);

/** `value` with nothing in what it says that was typed for the sign-in. */
export function withoutTheAccount<T>(value: T, auth: EngineAuthConfig | undefined): T {
  if (auth === undefined) return value;
  const typed = typedIn(auth).flatMap((one) => Array.from(new Set([one, JSON.stringify(one).slice(1, -1), encodeURIComponent(one)])));
  const clean = (each: unknown, words: boolean): unknown => {
    if (typeof each === "string") return words ? typed.reduce((said, one) => said.split(one).join("[not shown]"), each) : each;
    if (Array.isArray(each)) return each.map((inner) => clean(inner, words));
    if (each !== null && typeof each === "object" && Object.getPrototypeOf(each) === Object.prototype) return Object.fromEntries(Object.entries(each).map(([key, inner]) => [key, clean(inner, WORDS.has(key))]));
    return each;
  };
  return clean(value, true) as T;
}
