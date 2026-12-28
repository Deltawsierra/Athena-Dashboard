/**
 * A small address cache in front of getaddrinfo, for the HTTP clients that send
 * stops: server/engine.ts, server/failsafe.ts, and server/control-plane.ts for
 * the stops it sends (sendStop).
 *
 * SAFETY: no flood may EVER delay a stop. `crypto.scrypt` (password
 * verification, on every sign-in) runs on libuv's threadpool, and so does
 * `getaddrinfo` -- the DNS resolution a cold outbound connection does when the
 * target is a HOSTNAME. A flood of concurrent failed sign-ins fills the four
 * threadpool workers, so a Stop's getaddrinfo queued behind them and the Stop
 * was delayed proportionally to the flood (localhost engine, cold socket:
 * 20-flood ~0.4-0.6 s, 48-flood ~1.3 s here; a distributed flood, unbounded by
 * the per-address sign-in cap, scaled to seconds). An IP-literal target never
 * resolves, so it was never affected.
 *
 * The fix: resolve each host ONCE, off the stop path (warm-up at start-up and
 * a background refresh), and serve the stop path's `lookup` from this cache --
 * so a Stop never runs a live threadpool getaddrinfo. A cached (even stale)
 * address is returned at once and never blocks; a stale entry only kicks a
 * background refresh. This does NOT weaken address validation or TLS: the
 * cache holds exactly the addresses getaddrinfo returned, in its order, the
 * hostname is unchanged on the request (so TLS SNI and certificate validation
 * still use it), and an IP literal is passed straight through with no
 * resolution. Every address is held, not the first alone: a connection tries
 * each in turn, as it does after a live lookup, so a name whose first address
 * does not take it still carries a stop.
 *
 * The one time a name is looked up on a stop's path is when no connection could
 * be made to any address held (byHeldAddress): what it names has moved since.
 */

import dns from "node:dns";
import type { ClientRequest } from "node:http";
import net, { type LookupFunction } from "node:net";

/** How long a cached address is fresh; past it, it is still served at once while a background refresh runs. */
export const TTL_MS = 30_000;

type Family = 0 | 4 | 6;

interface Entry {
  /** Every address the name has, in the resolver's order. Never empty. */
  addresses: dns.LookupAddress[];
  storedAt: number;
}

const cache = new Map<string, Entry>();
/** Hosts a refresh/prime is already in flight for, so a burst does not fan out into many getaddrinfo calls. */
const inFlight = new Set<string>();

const realLookup = dns.lookup;

function keyOf(hostname: string, family: Family): string {
  return `${hostname}|${family}`;
}

function familyOf(options: dns.LookupOptions): Family {
  const f = options.family;
  return (f === 4 || f === 6 ? f : 0);
}

/**
 * Resolve a hostname once and cache it, OFF the stop path (start-up warm-up,
 * or a background refresh). Never rejects: a resolution that fails leaves any
 * address already in hand untouched, and the next call tries again. An IP
 * literal is a no-op (nothing to resolve).
 */
export function prime(hostname: string, family: Family = 0): Promise<void> {
  if (net.isIP(hostname) !== 0) return Promise.resolve();
  const k = keyOf(hostname, family);
  if (inFlight.has(k)) return Promise.resolve();
  inFlight.add(k);
  return ask(hostname, family).then(() => undefined, () => undefined).finally(() => { inFlight.delete(k); });
}

/** Ask the resolver for a name's addresses, and hold what it answers. Rejects, leaving what is held, when it gives none. */
function ask(hostname: string, family: Family): Promise<dns.LookupAddress[]> {
  return new Promise((resolve, reject) => {
    realLookup(hostname, { family, verbatim: true, all: true }, (err, found) => {
      const addresses = err || !Array.isArray(found) ? [] : found.filter((one) => net.isIP(one.address) !== 0);
      if (addresses.length === 0) {
        reject(err ?? new Error(`no address was found for ${hostname}`));
        return;
      }
      cache.set(keyOf(hostname, family), { addresses, storedAt: Date.now() });
      resolve(addresses);
    });
  });
}

/**
 * A `lookup` for net/http/https, served from the cache so a Stop's connection
 * never runs a live threadpool getaddrinfo for a host that has already been
 * resolved. It honours the `all` and `family` options net passes.
 *
 *   - An IP literal is returned as-is (no resolution, no threadpool) -- the
 *     fast path an IP-configured engine already had.
 *   - The cached addresses (fresh or stale) are returned at once; a stale entry also
 *     kicks a background refresh, but the stop is never made to wait on it.
 *   - A host never yet primed (a cold start-up race) falls back to a real
 *     lookup this once and primes the cache for next time. Warm-up makes this
 *     rare; UV_THREADPOOL_SIZE is raised at the process entry as a further
 *     backstop for it.
 */
export const lookup: LookupFunction = (hostname, options, callback): void => {
  const family = familyOf(options);
  const all = options.all === true;

  const ipVersion = net.isIP(hostname);
  if (ipVersion !== 0) {
    const rec = { address: hostname, family: ipVersion as 4 | 6 };
    process.nextTick(() => (all ? callback(null, [rec]) : callback(null, rec.address, rec.family)));
    return;
  }

  const entry = cache.get(keyOf(hostname, family));
  if (entry) {
    if (Date.now() - entry.storedAt >= TTL_MS) void prime(hostname, family);
    process.nextTick(() => (all
      ? callback(null, entry.addresses.map((one) => ({ ...one })))
      : callback(null, entry.addresses[0].address, entry.addresses[0].family)));
    return;
  }

  // Cold, never primed: resolve this once with the real resolver (so any
  // option shape is answered correctly) and prime the cache for next time.
  void prime(hostname, family);
  realLookup(
    hostname,
    options,
    callback as (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family: number) => void,
  );
};

/** The names being looked up again now, each once however many requests ask. */
const askedNow = new Map<string, Promise<dns.LookupAddress[]>>();

/**
 * A `lookup` for a request the addresses in `refused` did not take: what is
 * held, if it has been read since; or the resolver's answer now, held for the
 * connections after it. A hundred stops to one name that moved make one lookup.
 */
function lookupSince(refused: Entry | undefined): LookupFunction {
  return (hostname, options, callback) => {
    const family = familyOf(options);
    const k = keyOf(hostname, family);
    const held = cache.get(k);
    let asked = held !== undefined && held !== refused ? Promise.resolve(held.addresses) : askedNow.get(k);
    if (asked === undefined) {
      asked = ask(hostname, family).finally(() => { askedNow.delete(k); });
      askedNow.set(k, asked);
    }
    asked.then(
      (found) => (options.all === true
        ? callback(null, found.map((one) => ({ ...one })))
        : callback(null, found[0].address, found[0].family)),
      (cause: NodeJS.ErrnoException) => callback(cause, options.all === true ? [] : ""),
    );
  };
}

/** How long a connection to the addresses held is waited for before the name is looked up again. */
const CONNECT_MS = 2_000;

/** No connection was made, so nothing of the request was sent. */
export class NeverConnected extends Error {
  constructor(readonly why: Error) {
    super(why.message);
  }
}

/**
 * Watch the connection of a request just made. Answers whether nothing of the
 * request can have been sent: no connection was made, or, for https, none that
 * proved to be the host's own (Node keeps a request back until the handshake is
 * done and the certificate is checked). `connectWithinMs`: with no connection
 * by then, the request is destroyed.
 */
export function watchConnection(req: ClientRequest, secure: boolean, connectWithinMs?: number): () => boolean {
  let reached = false;
  let sending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = () => { clearTimeout(timer); };
  req.once("socket", (socket) => {
    const connected = () => {
      reached = true;
      settled();
      if (!secure) sending = true;
    };
    if (!socket.connecting) {
      // One kept open from an earlier request.
      connected();
      sending = true;
      return;
    }
    socket.once("connect", connected);
    if (secure) socket.once("secureConnect", () => { sending = true; });
  });
  req.once("close", settled);
  if (connectWithinMs !== undefined) {
    // Judged after the loop has read what came in: a connection made while the loop was held is not given up on.
    timer = setTimeout(() => setImmediate(() => {
      if (!reached) req.destroy(new Error(`no connection was made within ${connectWithinMs / 1000} s`));
    }), connectWithinMs);
  }
  return () => !sending;
}

/**
 * Make a request by the addresses held for its host. SAFETY: no name is looked
 * up for it, so none queues behind a sign-in flood's hashes on the thread pool.
 *
 * Only when no connection could be made to any of them, or not within
 * CONNECT_MS -- the host has moved since they were read; nothing was sent -- is
 * the name looked up now, and the request made once more. Without it a stop to
 * a host that had moved failed for as long as the old address was held.
 *
 * `attempt` makes the request once, with the `lookup` and the bound it is
 * given, and rejects with NeverConnected when nothing of it was sent
 * (watchConnection).
 */
export async function byHeldAddress<T>(url: URL, attempt: (lookup: LookupFunction, connectWithinMs?: number) => Promise<T>): Promise<T> {
  // An address given as one is not a name that can have moved.
  const named = net.isIP(url.hostname.replace(/^\[|\]$/g, "")) === 0;
  const held = cache.get(keyOf(url.hostname, 0));
  try {
    try {
      return await attempt(lookup, named ? CONNECT_MS : undefined);
    } catch (cause) {
      if (!named || !(cause instanceof NeverConnected)) throw cause;
    }
    return await attempt(lookupSince(held));
  } catch (cause) {
    throw cause instanceof NeverConnected ? cause.why : cause;
  }
}

/** The codes of a connection that nobody took: to a person each is one thing. */
const NOBODY_ANSWERS = new Set(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT"]);
export const NO_ANSWER = "it does not answer";
const saidInLog = new Map<string, number>();

/** The technical word of a failure, for the log alone: each at most once a minute, for a stop is sent again every few seconds. */
export function technicalWord(word: string): void {
  const now = Date.now();
  if (now - (saidInLog.get(word) ?? -Infinity) < 60_000) return;
  if (saidInLog.size > 200) saidInLog.clear();
  saidInLog.set(word, now);
  console.warn(`[connection] ${word}`);
}

/** Whether every address was tried and nobody took the connection. */
export function nobodyAnswers(cause: unknown): boolean {
  const one = cause as { code?: unknown; errors?: unknown } | null;
  if (typeof one?.code === "string") return NOBODY_ANSWERS.has(one.code);
  return Array.isArray(one?.errors) && one.errors.length > 0 && one.errors.every((each) => NOBODY_ANSWERS.has((each as { code?: string } | null)?.code ?? ""));
}

/**
 * Why a connection failed, in words. One that nobody took reads "it does not answer", and
 * its technical word goes to the log. When a name has several addresses and none
 * took the connection, the error is one of several with no message of its own:
 * each address's own is said.
 */
export function whyNotConnected(cause: unknown): string {
  if (!(cause instanceof Error)) return String(cause);
  const errors = (cause as { errors?: unknown }).errors;
  const technical = cause.message !== "" || !Array.isArray(errors) ? cause.message
    : errors.map((one) => (one instanceof Error ? one.message : String(one))).join("; ");
  if (!nobodyAnswers(cause)) return technical;
  technicalWord(technical);
  return NO_ANSWER;
}

/** Test seam: forget every cached address. */
export function _resetForTests(): void {
  cache.clear();
  inFlight.clear();
  askedNow.clear();
}
