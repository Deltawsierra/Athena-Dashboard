/**
 * The client for the failsafe control plane (Athena-Backend).
 *
 * The three failsafes -- pause, stand-down, terminate -- are the end-all to the
 * engine, so the console that drives them earns the same honesty the engine
 * client (server/engine.ts) is built on: when no control plane is configured,
 * every call says so in words, and nothing here pretends an engine was paused
 * that was not.
 *
 * The trust model this file lives inside (docs/adr/0001-failsafe-controls.md):
 *
 *   - This server NEVER holds a signing key. It drafts commands and relays
 *     operator signatures; the private ed25519 keys stay on operators' own
 *     machines and sign OUT OF BAND via the `mythos-failsafe` CLI. So a
 *     compromise of this server, or the browser, cannot mint a command the
 *     engine will obey. Guard (a).
 *
 *   - The engine is the sole authoritative verifier. This plane's job is to
 *     collect enough distinct operator signatures (two, for stand-down and
 *     terminate -- the two-person rule, guard (b)) and let the engine poll for
 *     the finished, signed command. Nothing this file does can shortcut that.
 *
 * Because the real gate is the signatures, the credential this uses to reach
 * the control plane is not the root of trust: it decides who may DRAFT and
 * SUBMIT, which is inert without out-of-band operator signatures. A STOP -- a
 * pause, stand-down or terminate drafted or signed, a resume or release
 * withdrawn, the stop lane's reads -- goes as the service account (and the
 * failsafe service token), exactly as it always has. Everything else -- a resume
 * or release drafted or signed, a stop withdrawn, the audit trail -- goes as the
 * signed-in person, with their own token (server/person-credential.ts), so the
 * control plane's role checks apply to them and it records them as the actor;
 * never as the service account (T6).
 *
 * Configured from the environment (ATHENA_FAILSAFE_*), not the in-app settings
 * row: the control-plane address and its service credential are a property of
 * the deployment, set once by whoever stands the backend up, not a field an
 * operator retunes from a screen.
 */

import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { MAX_ANSWER_BYTES, MAX_ERROR_ANSWER_BYTES, bodyOfMessage, stopSentAgain, tooLargeWords, type AnswerBody } from "./answer-body";
import * as dnsCache from "./dns-cache";
import { SERVICE_TOKEN_HEADER, serviceToken, withoutServiceToken } from "./failsafe-service-token";
import { PersonCredentialUnavailable, PersonSignInRequired, personAccessToken, renewPersonToken } from "./person-credential";
import { NOT_A_LIST, rowsOf, textsOf, withUnreadable, type UnreadableRows } from "@shared/unreadable-rows";
import { trailPageOf, type TrailPage } from "@shared/trail-page";
import { withoutTrailingSlashes } from "@shared/trim";

const FAILSAFE_URL_ENV = "ATHENA_FAILSAFE_URL";
const FAILSAFE_USER_ENV = "ATHENA_FAILSAFE_USER";
const FAILSAFE_PASSWORD_ENV = "ATHENA_FAILSAFE_PASSWORD";
const FAILSAFE_ENGINE_ID_ENV = "ATHENA_FAILSAFE_ENGINE_ID";

/**
 * The control plane is reached over node:http (https for an https address),
 * not global fetch (undici), for one reason: SAFETY.
 *
 * A stop's own call here -- drafting a pause/stand-down/terminate, relaying an
 * operator signature -- must never depend on a live libuv-threadpool
 * getaddrinfo. undici resolves DNS on a cold connection with no seam to pin
 * the address, so a sign-in flood's scrypt jobs (also on the threadpool) could
 * delay a failsafe stop exactly as they delayed the engine's when the failsafe
 * URL is a HOSTNAME and the socket is cold. node:http takes a `lookup`, which
 * reads the DNS cache (server/dns-cache.ts): the host is resolved once, off
 * the stop path, and every call connects to the cached address. The hostname
 * on the request is unchanged, so TLS SNI and certificate validation are
 * untouched, and the address the cache holds is exactly the one getaddrinfo
 * returned -- no host or allowlist check is weakened.
 *
 * Only the small surface the rest of this file uses is provided: `status`,
 * `ok`, `read()` (read once, within a deadline and a limit) and `body.cancel()` (let the
 * answer go -- its request is destroyed, so nothing holds a socket).
 */
interface ControlPlaneResponse {
  readonly status: number;
  readonly ok: boolean;
  /** A response header's value (several values joined by commas), or undefined when it was not sent. */
  header(name: string): string | undefined;
  /** The body, `limit` bytes of it at most: past them the answer is let go, and `cut` says so. */
  read(limit?: number): Promise<AnswerBody>;
  readonly body: { cancel(): Promise<void> };
}

/**
 * What an authenticated call sends: its method, an optional JSON body, and any
 * extra headers. `stop`: the request is a stop, or may be one, by the control
 * plane's own judgement (athena-backend safety/stops.py STOP_ROUTES, less the
 * routes safety/service_token.py leaves out of SERVICE_ROUTES) -- so it
 * presents the failsafe service token, when one is configured, and waits on no
 * sign-in (call). Never set on anything the control plane does not stop on.
 * `account`: a READ of the stop lane made as the service account alone,
 * without the service token (asOwnAccount). Never set on a draft, a signature
 * or a withdrawal.
 */
type CallInit = { method?: string; headers?: Record<string, string>; body?: string; stop?: boolean; account?: boolean };

type Outgoing = {
  method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal;
  /**
   * SAFETY: on a connection of its own, never one kept open from a read. The
   * control plane closes a kept one when it has been quiet for a while, and what
   * is written on it meanwhile is reset unread: a pause drafted then was lost.
   * For a stop, and for the sign-in or refresh one may wait on.
   */
  ownConnection?: true;
};

/**
 * One request to the control plane, answered with its headers. Rejects the way
 * fetch did (a network error), and aborts on `signal`. SAFETY: it goes by the
 * addresses held, and by one new lookup only when none of them took the
 * connection (dnsCache.byHeldAddress): nothing had been sent.
 */
async function send(target: string, init: Outgoing): Promise<ControlPlaneResponse> {
  const url = new URL(target);
  return dnsCache.byHeldAddress(url, (lookup, connectWithinMs) => sendOnce(url, init, lookup, connectWithinMs));
}

function sendOnce(url: URL, init: Outgoing, lookup: LookupFunction, connectWithinMs?: number): Promise<ControlPlaneResponse> {
  const secure = url.protocol === "https:";
  return new Promise<ControlPlaneResponse>((resolve, reject) => {
    const req = (secure ? https : http).request(url, {
      method: init.method ?? "GET",
      headers: {
        ...(init.headers ?? {}),
        ...(init.body !== undefined ? { "Content-Length": Buffer.byteLength(init.body) } : {}),
      },
      signal: init.signal,
      lookup,
      ...(init.ownConnection ? { agent: false } : {}),
    }, (res) => {
      res.on("error", () => undefined);
      let reading: Promise<AnswerBody> | null = null;
      const status = res.statusCode ?? 0;
      resolve({
        status,
        ok: status >= 200 && status < 300,
        header(name: string): string | undefined {
          const value = res.headers[name.toLowerCase()];
          return Array.isArray(value) ? value.join(",") : value;
        },
        read(limit = MAX_ANSWER_BYTES): Promise<AnswerBody> {
          if (reading === null) reading = bodyOfMessage(res, () => { req.destroy(); }, limit);
          return reading;
        },
        body: { cancel: async () => { req.destroy(); } },
      });
    });
    const nothingSent = dnsCache.watchConnection(req, secure, connectWithinMs);
    req.on("error", (cause) => reject(nothingSent() && !init.signal?.aborted ? new dnsCache.NeverConnected(cause) : cause));
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}

/**
 * How long the control plane is waited for. `callMs`: for an answer's
 * headers (and for a token). `bodyMs`: for the rest of an answer once its
 * headers are in -- a body that stalls is given up on then, and its request
 * aborted, so it holds no request and no socket. `stopBodyMs`: the same for
 * the answer to a stop's own call (drafting a pause, stand-down or terminate;
 * relaying a signature), which has already been sent by then. `commandReadMs`:
 * the whole of the read a signature relay makes to learn its command's action
 * (connect, headers and body together) when the action is not already known
 * here -- a relay never waits on that read longer (readActionWithin).
 * `accountReadMs`: the whole of a read made as the console's own account, its
 * sign-in included (asOwnAccount). Tests shorten these.
 */
export const failsafeTimeouts = { callMs: 15_000, bodyMs: 15_000, stopBodyMs: 2_000, commandReadMs: 250, accountReadMs: 5_000 };

/** The most of the control plane's error body we will quote back. */
const MAX_ERROR_BODY = 500;

export class FailsafeUnavailable extends Error {}

/** The control plane's answer to `what` was larger than this dashboard reads (server/answer-body.ts): none of it was used. */
export class FailsafeAnswerTooLarge extends FailsafeUnavailable {
  constructor(what: string) {
    super(tooLargeWords("the control plane", what));
  }
}

/** A stop answered 2xx, twice, in answers that could not be read: whether it was taken is not known (readStop). */
export class FailsafeStopUnknown extends FailsafeUnavailable {}

/**
 * The control plane answered, and not with success: the sentence is the one
 * this client always raised (FailsafeUnavailable's), unchanged. `said` is the
 * control plane's own `detail`, only from one that serves stops in force
 * (refusalOf): a start it held back (503 "Held, not done ... Sign it again")
 * is then shown in its own words.
 */
export class FailsafeAnswered extends FailsafeUnavailable {
  constructor(message: string, readonly status: number, readonly said?: string) {
    super(message);
  }
}

/**
 * A call that goes as the signed-in person (not a stop), who has no credential
 * the control plane takes. Raised before anything is sent; never on a stop.
 */
export class FailsafeSignInRequired extends FailsafeUnavailable {
  readonly code = "backend_sign_in_required";
}

/** The person's access token, or why there is none, in this client's terms. */
async function personAccess(): Promise<string> {
  try {
    return await personAccessToken();
  } catch (cause) {
    throw personFailure(cause);
  }
}

/** A new access token for the person after the control plane refused `rejected` (401). */
async function personRenewed(rejected: string | null): Promise<string> {
  try {
    return await renewPersonToken(rejected);
  } catch (cause) {
    throw personFailure(cause);
  }
}

function personFailure(cause: unknown): unknown {
  if (cause instanceof PersonSignInRequired) return new FailsafeSignInRequired(cause.message);
  if (cause instanceof PersonCredentialUnavailable) return new FailsafeUnavailable(cause.message);
  return cause;
}

function baseUrl(): string | null {
  const raw = (process.env[FAILSAFE_URL_ENV] ?? "").trim();
  return raw ? withoutTrailingSlashes(raw) : null;
}

export function isConfigured(): boolean {
  return baseUrl() !== null;
}

/** The engine id a fresh draft defaults to, when the deployment names one. */
export function defaultEngineId(): string {
  return (process.env[FAILSAFE_ENGINE_ID_ENV] ?? "").trim();
}

// ==== Service-account auth ====
//
// The control plane authenticates operators with SimpleJWT. This server holds a
// service account -- analyst-role to draft pause/stand-down, admin-role if it
// is to draft terminate -- and exchanges its credential for a short-lived
// access token, cached and renewed on expiry: by the refresh token its
// sign-in issued, and by the password again only when that fails. It is NOT
// an operator key: every consequential command still needs out-of-band
// ed25519 signatures the engine verifies. The credential decides who may
// draft, nothing more. A stop waits on none of this when the failsafe service
// token is configured (server/failsafe-service-token.ts; call).
//
// Since T6 this account is the STOP credential and nothing else: only a call
// marked `stop` uses it. Every other call goes as the signed-in person
// (server/person-credential.ts), and never falls back to this account.

let cachedAccess: string | null = null;
/**
 * The refresh token the last sign-in or refresh answered with, or null. The
 * control plane rotates it on every refresh and blacklists the one spent, so
 * the one each refresh answers with is the one kept and used next. A refresh
 * that fails is not tried again: the password is.
 */
let cachedRefresh: string | null = null;

/**
 * The service token is kept warm, so that a signature relay does not have to
 * obtain one first. Obtaining one is slow on the real control plane (Django's
 * PBKDF2 hasher, 1,000,000 iterations: 275 ms measured), and a relay's read of
 * its command is given 250 ms in all (readActionWithin): a read that had to
 * obtain a token first could not finish in time, so the first relay after
 * start-up, and after every expiry, was a "possible stop".
 *
 *   - One token is obtained at a time, whoever asks (tokenInFlight), and it is
 *     obtained for the cache, not for the caller: a caller that stops waiting
 *     (a read cut off at its deadline) leaves it running, and it is cached
 *     when it arrives -- the relay that follows uses it rather than asking
 *     again.
 *   - It is obtained again ahead of its expiry (the `exp` its JWT carries),
 *     by the refresh token rather than the password when one is held
 *     (renewTokens): a fifth of its lifetime early, at most a minute (tokenRefresh). A token
 *     that names no expiry is obtained again every tokenRefresh.unknownMs.
 *     A refresh that fails is tried again tokenRefresh.retryMs later; the
 *     token in hand is kept meanwhile. A token that already reads as expired
 *     (this clock ahead of the control plane's) is obtained again only
 *     tokenRefresh.retryMs later, never in a loop.
 *   - warmUp() obtains one at start-up.
 */
export const tokenRefresh = { maxEarlyMs: 60_000, unknownMs: 4 * 60_000, retryMs: 30_000, minMs: 1_000 };
let tokenInFlight: Promise<string> | null = null;
/** The last failed attempt to obtain a token, until one is obtained: when, and why. Read by asOwnAccount alone, never by a stop. */
let tokenFailed: { at: number; why: string } | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
/** Bumped by _resetForTests: a token obtained for an earlier generation is not cached. */
let generation = 0;

/** A token for the cache: the one being obtained now, or a new request for one. */
function freshToken(base: string): Promise<string> {
  if (tokenInFlight === null) {
    const mine = generation;
    const refresh = cachedRefresh;
    const obtained = renewTokens(base, refresh).then(
      (tokens) => {
        if (mine === generation) {
          cachedAccess = tokens.access;
          cachedRefresh = tokens.refresh;
          tokenFailed = null;
          scheduleRefresh(tokens.access);
        }
        return tokens.access;
      },
      (cause: unknown) => {
        // The refresh token was refused (and the password after it): it is not tried again.
        if (mine === generation && refresh !== null && cachedRefresh === refresh) cachedRefresh = null;
        if (mine === generation) tokenFailed = { at: Date.now(), why: cause instanceof Error ? cause.message : String(cause) };
        throw cause;
      },
    );
    tokenInFlight = obtained;
    const clear = () => { if (tokenInFlight === obtained) tokenInFlight = null; };
    obtained.then(clear, clear);
  }
  return tokenInFlight;
}

/** The cached token, or one being obtained; a caller's `signal` stops only its own wait, never the request. */
function accessToken(base: string, signal?: AbortSignal): Promise<string> {
  if (cachedAccess !== null) return Promise.resolve(cachedAccess);
  const token = freshToken(base);
  if (!signal) return token;
  if (signal.aborted) return Promise.reject(new FailsafeUnavailable("the wait for a service token was cut off"));
  return new Promise<string>((resolve, reject) => {
    const stop = () => reject(new FailsafeUnavailable("the wait for a service token was cut off"));
    signal.addEventListener("abort", stop, { once: true });
    token.then(
      (access) => { signal.removeEventListener("abort", stop); resolve(access); },
      (cause) => { signal.removeEventListener("abort", stop); reject(cause); },
    );
  });
}

/** When a JWT expires, from its `exp` claim, in ms since the epoch; null when it names none. */
function expiryOf(token: string): number | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as { exp?: unknown };
    return typeof claims.exp === "number" && Number.isFinite(claims.exp) ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
}

function scheduleRefresh(access: string): void {
  if (refreshTimer !== null) clearTimeout(refreshTimer);
  const expires = expiryOf(access);
  const now = Date.now();
  const early = expires === null
    ? tokenRefresh.unknownMs
    : (expires - now) - Math.min(tokenRefresh.maxEarlyMs, (expires - now) / 5);
  // A token that reads as expired, or all but, when it arrives (this clock ahead of the control
  // plane's) is not asked for again at once, over and over: tokenRefresh.retryMs later instead.
  const inMs = early < tokenRefresh.minMs ? tokenRefresh.retryMs : early;
  refreshTimer = setTimeout(() => refreshNow(), inMs);
  refreshTimer.unref?.();
}

function refreshNow(): void {
  refreshTimer = null;
  const base = baseUrl();
  if (!base) return;
  // The token in hand stays in use until a new one arrives.
  freshToken(base).catch((cause) => {
    console.warn(`[failsafe] the service token could not be obtained again ahead of its expiry ` +
      `(${cause instanceof Error ? cause.message : String(cause)}); trying again in ${Math.round(tokenRefresh.retryMs / 1000)} s`);
    if (refreshTimer === null) {
      refreshTimer = setTimeout(() => refreshNow(), tokenRefresh.retryMs);
      refreshTimer.unref?.();
    }
  });
}

/**
 * Obtain the service token now, and the actions of the commands the control
 * plane lists (remember): called at start-up, so that neither the first
 * relay's read nor its token waits on the control plane. Never throws; a
 * failure is logged, and the next call tries again.
 */
export function warmUp(): void {
  const base = baseUrl();
  if (!base) return;
  // SAFETY: resolve the control plane's address now and keep it warm in the
  // DNS cache, off the stop path, so a failsafe stop's cold connection never
  // runs a live threadpool getaddrinfo behind a sign-in flood. The URL is a
  // deployment property (the environment, not a live-editable settings row),
  // but it is re-read each tick anyway, and the timer is a single unref'd one.
  primeFailsafeHost();
  if (warmTimer === null) {
    warmTimer = setInterval(primeFailsafeHost, dnsCache.TTL_MS);
    warmTimer.unref?.();
  }
  freshToken(base)
    .then(() => Promise.all([listCommands(), startsInFlight()]))
    .catch((cause) => {
      console.warn(`[failsafe] the control plane could not be reached at start-up (${cause instanceof Error ? cause.message : String(cause)}); ` +
        "the first call will try again");
    });
}

let warmTimer: ReturnType<typeof setInterval> | null = null;

function primeFailsafeHost(): void {
  void primeNow();
}

/**
 * Prime the control plane's address now, AWAITABLY -- for the boot race. An
 * entry point awaits this before the server accepts requests, so the very
 * first failsafe Stop reads a cached address and never runs a live threadpool
 * getaddrinfo behind a sign-in flood. Resolves when the prime settles; never
 * rejects. An unparseable URL is surfaced when a call is actually made.
 */
export function primeNow(): Promise<void> {
  const base = baseUrl();
  if (!base) return Promise.resolve();
  try {
    const host = new URL(base).hostname;
    return host ? dnsCache.prime(host) : Promise.resolve();
  } catch {
    return Promise.resolve();
  }
}

/** An access token, and the refresh token that renews it (null when the answer carried none). */
interface Tokens {
  access: string;
  refresh: string | null;
}

/**
 * A new access token: by the refresh token when one is held, and by the
 * password only when there is none or the refresh fails. Hourly, this was a
 * password sign-in every time -- the one call the control plane throttles and
 * locks.
 */
async function renewTokens(base: string, refresh: string | null): Promise<Tokens> {
  if (refresh !== null) {
    try {
      return await refreshTokens(base, refresh);
    } catch (cause) {
      console.warn(`[failsafe] the service account's token could not be refreshed (${cause instanceof Error ? cause.message : String(cause)}); ` +
        "signing in with its password instead");
    }
  }
  return signIn(base);
}

/**
 * Renew by the refresh token (SimpleJWT /api/token/refresh/). The control
 * plane rotates the refresh token and blacklists the one spent, so the
 * rotated one in the answer is the one returned; an answer without one leaves
 * the one sent in use.
 */
async function refreshTokens(base: string, refresh: string): Promise<Tokens> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), failsafeTimeouts.callMs);
  let response: ControlPlaneResponse;
  try {
    response = await send(`${base}/api/token/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh }),
      ownConnection: true,
      signal: controller.signal,
    });
  } catch (cause) {
    const why = dnsCache.whyNotConnected(cause);
    throw new FailsafeUnavailable(`could not reach the failsafe control plane at ${base}: ${why}`);
  } finally {
    clearTimeout(timer);
  }
  requestOf.set(response, controller);
  if (!response.ok) {
    throw new FailsafeUnavailable(`the failsafe control plane answered ${response.status} to the refresh: ${await body(response)}`);
  }
  const payload = asRecord(await jsonWithin(response, failsafeTimeouts.bodyMs, "a refresh").catch(nullUnlessTooLarge));
  if (typeof payload.access !== "string" || !payload.access) {
    throw new FailsafeUnavailable("the failsafe control plane's refresh returned no access token");
  }
  return { access: payload.access, refresh: typeof payload.refresh === "string" && payload.refresh ? payload.refresh : refresh };
}

/** Sign in with the service account's password (SimpleJWT /api/token/). */
async function signIn(base: string): Promise<Tokens> {
  const username = (process.env[FAILSAFE_USER_ENV] ?? "").trim();
  const password = process.env[FAILSAFE_PASSWORD_ENV] ?? "";
  if (!username || !password) {
    throw new FailsafeUnavailable(
      `the failsafe control plane is configured at ${base}, but no service ` +
        `credential is set; set ${FAILSAFE_USER_ENV} and ${FAILSAFE_PASSWORD_ENV} ` +
        `to an operator account the backend knows`,
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), failsafeTimeouts.callMs);
  let response: ControlPlaneResponse;
  try {
    response = await send(`${base}/api/token/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
      ownConnection: true,
      signal: controller.signal,
    });
  } catch (cause) {
    const why = dnsCache.whyNotConnected(cause);
    throw new FailsafeUnavailable(`could not reach the failsafe control plane at ${base}: ${why}`);
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 401) {
    throw new FailsafeUnavailable(
      `the failsafe control plane rejected the service credential; check ` +
        `${FAILSAFE_USER_ENV} and ${FAILSAFE_PASSWORD_ENV}`,
    );
  }
  if (!response.ok) {
    throw new FailsafeUnavailable(
      `the failsafe control plane answered ${response.status} when obtaining a token: ${await body(response)}`,
    );
  }
  requestOf.set(response, controller);
  const payload = (await jsonWithin(response, failsafeTimeouts.bodyMs, "a token").catch(nullUnlessTooLarge)) as Record<string, unknown> | null;
  const access = payload && typeof payload.access === "string" ? payload.access : null;
  if (!access) {
    throw new FailsafeUnavailable("the failsafe control plane returned no access token");
  }
  return { access, refresh: typeof payload?.refresh === "string" && payload.refresh ? payload.refresh : null };
}

/** A controller that is aborted when `outer` is: a call's own, tied to its caller's deadline. */
function linked(outer?: AbortSignal): AbortController {
  const controller = new AbortController();
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return controller;
}

/**
 * The request behind each answer: aborting it after the headers are in ends
 * the body's stream and closes its connection, so a stalled answer holds no
 * socket and no read.
 */
const requestOf = new WeakMap<ControlPlaneResponse, AbortController>();

/** The rest of an answer whose headers are in, or null when it did not arrive within `ms` (its request is then aborted). */
async function textWithin(response: ControlPlaneResponse, ms: number, limit = MAX_ANSWER_BYTES): Promise<AnswerBody | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    const read = response.read(limit).catch(() => null);
    const got = await Promise.race([read, late]);
    if (got === null) requestOf.get(response)?.abort();
    return got;
  } finally {
    clearTimeout(timer);
  }
}

/** An answer's JSON, read within `ms`: FailsafeUnavailable when it did not arrive, was too large to read (FailsafeAnswerTooLarge), or did not parse. */
async function jsonWithin(response: ControlPlaneResponse, ms: number, what: string): Promise<unknown> {
  const raw = await textWithin(response, ms);
  if (raw === null) {
    throw new FailsafeUnavailable(
      `the control plane sent the headers of its answer to ${what} (${response.status}) but not the rest within ` +
      `${ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} s`}, so it could not be read`,
    );
  }
  if (raw.cut) throw new FailsafeAnswerTooLarge(what);
  try {
    return JSON.parse(raw.text) as unknown;
  } catch {
    throw new FailsafeUnavailable(`the control plane's answer to ${what} (${response.status}) could not be read`);
  }
}

/** For a read that says itself why it has no answer: null -- but an answer too large to read is said as that. */
function nullUnlessTooLarge(cause: unknown): null {
  if (cause instanceof FailsafeAnswerTooLarge) throw cause;
  return null;
}

/**
 * SAFETY: what a stop's 2xx says, read by `read` -- or, when it was too large to
 * read, what the same stop sent once more says (server/answer-body.ts
 * stopSentAgain): the same draft, which the control plane answers with the draft
 * it already holds; the same signature, which it counts once; the same
 * withdrawal. When neither tells, what came of it is unknown and said as that
 * (FailsafeStopUnknown): never a stop taken, and never one refused.
 */
function readStop(
  first: ControlPlaneResponse, what: string, again: () => Promise<ControlPlaneResponse>,
  read: (answer: ControlPlaneResponse) => Promise<Record<string, unknown>>,
): Promise<{ answer: ControlPlaneResponse; said: Record<string, unknown> }> {
  return stopSentAgain(first, {
    read, again,
    tooLarge: (cause) => cause instanceof FailsafeAnswerTooLarge,
    unknown: (why) => new FailsafeStopUnknown(`${tooLargeWords("the control plane", what)}: ${why}. ` +
      "Whether it was taken is not known: read the commands again to see where it stands, or send it again"),
  });
}

async function body(response: ControlPlaneResponse): Promise<string> {
  return withoutServiceToken((await textWithin(response, failsafeTimeouts.bodyMs, MAX_ERROR_ANSWER_BYTES))?.text ?? "").slice(0, MAX_ERROR_BODY);
}

// ==== What a control plane that keeps a stop in force says (athena-backend #242) ====
//
// Reads and words only: nothing here is sent, and nothing a stop does waits on
// it. Every key and header below is read when it is there, and a control plane
// that sends none of them is read exactly as it always was.

/** How many command rows a stop-lane read came across that the control plane could not read ("0" when none). */
export const FAILSAFE_UNREADABLE_HEADER = "X-Failsafe-Unreadable";
/** How many audit rows of stops the control plane could not write: on a stop's answer, and on the state read. */
export const FAILSAFE_AUDIT_MISSED_HEADER = "X-Failsafe-Audit-Missed";
/** On the answer to the cancel of a start that had been made ready: how many stops are back in force, or "unknown". */
export const FAILSAFE_BACK_IN_FORCE_HEADER = "X-Failsafe-Back-In-Force";

/**
 * Whether this control plane has shown that it keeps stops in force: a read of
 * its carried X-Failsafe-Unreadable, which every state and list page of such a
 * control plane does ("0" when none). Until then its refusals are passed on
 * exactly as they always were, and no more (refusalOf).
 *
 * SAFETY: set only by the reads (status, state, listCommands, and their later
 * pages), which no stop waits on; read only by refusalOf, once a refusal is in
 * hand. Nothing that drafts, signs or withdraws a stop reads or writes it
 * before or while it is sent, and nothing waits on it: a boolean, no lock.
 */
let stopsInForceServed = false;

/** A read's answer in hand: whether its control plane keeps stops in force (stopsInForceServed). No wait. */
function heardFrom(response: ControlPlaneResponse): void {
  if (!stopsInForceServed && response.header(FAILSAFE_UNREADABLE_HEADER) !== undefined) stopsInForceServed = true;
}

/** The most of the control plane's own sentence that is passed on. */
const MAX_SAID = 4_000;

/**
 * A refusal's body as it was always quoted (`raw`: body()), and -- only from a
 * control plane that keeps stops in force -- its own sentence (`said`, the
 * `detail` of its JSON), so a cancel it refused (409) and a start it held back
 * (503) are shown in its words, never as a generic error.
 */
async function refusalOf(response: ControlPlaneResponse): Promise<{ raw: string; said?: string }> {
  const text = withoutServiceToken((await textWithin(response, failsafeTimeouts.bodyMs, MAX_ERROR_ANSWER_BYTES))?.text ?? "");
  const raw = text.slice(0, MAX_ERROR_BODY);
  if (!stopsInForceServed) return { raw };
  try {
    const detail = asRecord(JSON.parse(text)).detail;
    if (typeof detail === "string" && detail !== "") return { raw, said: detail.slice(0, MAX_SAID) };
  } catch {
    // Not JSON: quoted as it came, as before.
  }
  return { raw };
}

/**
 * A count a header carried: undefined when it was not sent; a whole number of
 * at least 0; null when it was sent but is not one -- unknown, never read as 0.
 * Sent twice, the larger is kept.
 */
function countHeader(value: string | undefined): number | null | undefined {
  if (value === undefined) return undefined;
  let most = 0;
  for (const one of value.split(",").map((part) => part.trim())) {
    if (!/^\d{1,9}$/.test(one)) return null;
    most = Math.max(most, Number(one));
  }
  return most;
}

/** Two pages' counts as one: unknown when either is; `sum` for rows each page counts, the larger otherwise. */
function countsTogether(a: number | null | undefined, b: number | null | undefined, sum: boolean): number | null | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (a === null || b === null) return null;
  return sum ? a + b : Math.max(a, b);
}

/** Whether a count is said at all: one that is unknown, or more than 0. Never a 0, and never one not sent. */
function worthSaying(count: number | null | undefined): count is number | null {
  return count === null || (typeof count === "number" && count > 0);
}

/** `auditMissed` as an answer carries it: only when the control plane said audit rows are missing, or said it unreadably. */
function auditMissedOf(header: string | undefined): { auditMissed?: number | null } {
  const missed = countHeader(header);
  return worthSaying(missed) ? { auditMissed: missed } : {};
}

/**
 * What the control plane says of a stop in force, and of one a start lifted
 * (athena-backend failsafe/views.py `_console_row`), each only when it is said:
 *
 *   - `in_force: true`: in force. `in_force` there but neither true nor false
 *     (a string, a number, null): `inForce: null` -- it may be in force and
 *     could not be read, never read as not in force.
 *   - `ready_at`: since when; null when it is not a time that was said.
 *   - `lifted_only_by`: the start that alone lifts it; null when the control
 *     plane said null (nothing lifts a terminate); absent when it did not say.
 *   - `in_force_note`: its own sentence, passed on as it is.
 *   - `lifted_at` / `lifted_by`: of a stop a start lifted. Never beside
 *     `in_force`: a row saying both is in force.
 */
function inForceOf(raw: Record<string, unknown>): Partial<FailsafeCommand> {
  if ("in_force" in raw && raw.in_force !== false) {
    return {
      inForce: raw.in_force === true ? true : null,
      readyAt: typeof raw.ready_at === "string" && raw.ready_at !== "" ? raw.ready_at : null,
      ...(typeof raw.lifted_only_by === "string" && raw.lifted_only_by !== "" ? { liftedOnlyBy: raw.lifted_only_by }
        : "lifted_only_by" in raw && raw.lifted_only_by === null ? { liftedOnlyBy: null } : {}),
      ...(typeof raw.in_force_note === "string" && raw.in_force_note !== "" ? { inForceNote: raw.in_force_note } : {}),
    };
  }
  if (typeof raw.lifted_at === "string" && raw.lifted_at !== "") {
    return { liftedAt: raw.lifted_at, liftedBy: typeof raw.lifted_by === "string" && raw.lifted_by !== "" ? raw.lifted_by : null };
  }
  return {};
}

/**
 * What the answer to the cancel of a start that had been made ready says of
 * the stops that start had lifted (`back_in_force`, `back_in_force_note`, and
 * the X-Failsafe-Back-In-Force header), only when it says any of it:
 *
 *   - a number: how many are back in force (`backInForceStops`: which);
 *   - null: they could NOT be put back in force -- never read as none;
 *   - "unreadable": it was said, but not readably, or the body and the header
 *     disagree: how many are back in force is not known.
 */
function backInForceOf(payload: Record<string, unknown>, header: string | undefined): Partial<FailsafeCommand> {
  const note = typeof payload.back_in_force_note === "string" && payload.back_in_force_note !== ""
    ? { backInForceNote: payload.back_in_force_note } : {};
  const inBody = "back_in_force" in payload;
  if (!inBody && header === undefined) return "backInForceNote" in note ? { backInForce: "unreadable", ...note } : {};
  const listed = payload.back_in_force;
  // The stops' uuids, read through textsOf (rowsOf's sibling for a list of text): an element that is not one is
  // counted, never dropped, and then how many are back in force is not known.
  const unread: UnreadableRows = {};
  const uuids = textsOf(listed, unread, "backInForce");
  const stops = Array.isArray(listed) && unread.backInForce === undefined ? uuids : null;
  const fromBody: number | null | "unreadable" | undefined = !inBody ? undefined : stops !== null ? stops.length : listed === null ? null : "unreadable";
  const counted = countHeader(header);
  const fromHeader: number | null | "unreadable" | undefined = header === undefined ? undefined
    : header.trim().toLowerCase() === "unknown" ? null : counted === null || counted === undefined ? "unreadable" : counted;
  const backInForce = fromBody === undefined ? fromHeader! : fromHeader === undefined || fromHeader === fromBody ? fromBody : "unreadable";
  return { backInForce, ...(typeof backInForce === "number" && stops !== null ? { backInForceStops: stops } : {}), ...note };
}

/**
 * Call an operator route, authenticated by the cached service token.
 *
 * A stop (`init.stop`) presents the failsafe service token as well, when one is
 * configured, and is sent AT ONCE: it waits for no token. A token already in
 * hand rides along, so a service token the control plane does not take still
 * leaves the stop the path every other call has.
 *
 * A 401 means no credential sent was taken -- the token expired (SimpleJWT
 * access tokens are short-lived), or a stop's service token was refused with
 * no token in hand -- so this obtains a fresh one and retries exactly once.
 * Any other non-ok answer is the caller's to interpret -- a 403 from the
 * backend is a real "you may not do this", not something to retry.
 */
async function call(path: string, init: CallInit = {}, retryAuth = true, signal?: AbortSignal): Promise<ControlPlaneResponse> {
  const base = baseUrl();
  if (!base) {
    throw new FailsafeUnavailable(
      `no failsafe control plane is configured; set ${FAILSAFE_URL_ENV} to the backend's address`,
    );
  }
  // SAFETY: a stop with the service token waits on no sign-in and no refresh --
  // failing, throttled, locked or hung -- so none of them holds it back or drops it.
  const presented = init.stop && !init.account ? serviceToken() : null;
  // A stop: exactly as before, and never the person's credential. Anything else
  // (a resume or release drafted, a signature on one, a stop withdrawn, the audit
  // trail): the signed-in person's own, and never the service account's (T6).
  const access = init.stop
    ? (presented !== null ? cachedAccess : await accessToken(base, signal))
    : await personAccess();
  const controller = linked(signal);
  const timer = setTimeout(() => controller.abort(), failsafeTimeouts.callMs);
  let response: ControlPlaneResponse;
  try {
    response = await send(`${base}${path}`, {
      method: init.method,
      body: init.body,
      headers: {
        "Content-Type": "application/json",
        ...(access !== null ? { Authorization: `Bearer ${access}` } : {}),
        ...(init.headers ?? {}),
        ...(presented !== null ? { [SERVICE_TOKEN_HEADER]: presented } : {}),
      },
      // The stop lane's reads are polled, and one that fails is read again: they keep the kept connection.
      ...(init.stop && init.method !== undefined && init.method !== "GET" ? { ownConnection: true as const } : {}),
      signal: controller.signal,
    });
  } catch (cause) {
    const why = dnsCache.whyNotConnected(cause);
    throw new FailsafeUnavailable(`could not reach the failsafe control plane at ${base}: ${why}`);
  } finally {
    clearTimeout(timer);
  }
  requestOf.set(response, controller);
  if (response.status === 401 && retryAuth) {
    // No credential taken; get a new token and try once more.
    void response.body?.cancel().catch(() => undefined);
    if (!init.stop) {
      // The person's token, renewed by their refresh token; never the service account.
      await personRenewed(access);
      return call(path, init, false, signal);
    }
    if (access !== null && cachedAccess === access) cachedAccess = null;
    await accessToken(base, signal);
    return call(path, init, false, signal);
  }
  return response;
}

// ==== What the service token may not read ====
//
// The service token is stop-only on the control plane, and rightly so: it reads
// the pauses, stand-downs and terminates in flight, and nothing else (athena-
// backend failsafe/views.py command_detail, _Read). A resume, a release, or a
// command that is over is answered 404, or left out of the list. Those are read
// as the console's own account (ATHENA_FAILSAFE_USER), which read all of them
// before there was a service token, and only once the token has been asked and
// had nothing to show. The account's rights are the control plane's to judge.
//
// SAFETY: only reads are made this way, and no stop waits on one. The draft and
// the signature of a stop, and the read of one in flight, are answered to the
// service token, and end there. An account that cannot sign in, or whose
// sign-in hangs, holds back the resumes and releases alone.

/**
 * Make `read` as the console's own account, within accountReadMs, sign-in
 * included. A failure says that both ways were tried, which failed how, and
 * what to do. The pages ask every few seconds, and the control plane throttles
 * and locks a sign-in that keeps failing: one that failed is not tried again
 * for these reads until tokenRefresh.retryMs later.
 */
async function asOwnAccount<T>(what: string, read: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), failsafeTimeouts.accountReadMs);
  try {
    if (cachedAccess === null && tokenInFlight === null && tokenFailed !== null && Date.now() - tokenFailed.at < tokenRefresh.retryMs) {
      throw new FailsafeUnavailable(`${tokenFailed.why} (its sign-in is tried again every ${Math.ceil(tokenRefresh.retryMs / 1000)} seconds at most)`);
    }
    return await read(controller.signal);
  } catch (cause) {
    const why = controller.signal.aborted
      ? `it was not signed in and answered within ${failsafeTimeouts.accountReadMs / 1000} seconds`
      : cause instanceof Error ? cause.message : String(cause);
    throw new FailsafeUnavailable(
      `the failsafe service token shows this console the stops in flight only, and ${what} is not among them. ` +
        `This console's own account, which reads the rest, could not read it: ${why}. ` +
        `Check ${FAILSAFE_USER_ENV} and ${FAILSAFE_PASSWORD_ENV} on this console and that the control plane takes ` +
        "that account's sign-in, then read it again. Stops do not need that account",
    );
  } finally {
    clearTimeout(timer);
  }
}

// ==== The actions of the commands this dashboard has proxied ====
//
// A command's action is fixed when it is drafted: it is part of the bytes its
// signers sign. So every command a draft, a list or a detail answer carries
// through here is remembered by its uuid with its action, and a signature relay for a command known here is
// decided from memory, with no read (routes.ts, POST .../signatures).

/** The failsafe actions that stop an engine. */
const STOP_ACTIONS = new Set(["pause", "stand_down", "terminate"]);
/** The failsafe actions that put an engine back to work. */
const START_ACTIONS = new Set(["resume", "release"]);

/**
 * Whether a signature, or a withdrawal, of this command is a stop, as the
 * control plane judges it (athena-backend safety/stops.py `_signature`,
 * `_cancel`): a signature on a pause, stand-down or terminate; the withdrawal
 * of a resume or a release, which keeps an engine stopped. Its action comes
 * from memory. When it is not known here, the request may be a stop: it
 * presents the service token, and the control plane -- which reads the
 * command's action itself, and ignores the token on anything that is not a
 * stop -- decides. A stop is never held back on what this server has not read.
 */
function signatureStops(uuid: string): boolean {
  const known = knownActions.get(uuid);
  return known === undefined || STOP_ACTIONS.has(known);
}
function withdrawalStops(uuid: string): boolean {
  const known = knownActions.get(uuid);
  return known === undefined || START_ACTIONS.has(known);
}
/** At most this many commands are remembered; the oldest is forgotten first. */
const KNOWN_ACTIONS_MAX = 10_000;
const knownActions = new Map<string, string>();

function remember(one: FailsafeCommand): FailsafeCommand {
  if (one.uuid && one.action) {
    knownActions.delete(one.uuid);
    knownActions.set(one.uuid, one.action);
    if (knownActions.size > KNOWN_ACTIONS_MAX) {
      const oldest = knownActions.keys().next().value;
      if (oldest !== undefined) knownActions.delete(oldest);
    }
  }
  return one;
}

/** The action of a command this dashboard has proxied, by its exact uuid; undefined when none has. */
export function knownActionOf(uuid: string): string | undefined {
  return knownActions.get(uuid);
}

/** A command's action as a signature relay learnt it (readActionWithin). */
export interface ActionRead {
  /** The action; null when it could not be learnt in time (`unread` says why). */
  action: string | null;
  from: "memory" | "read";
  unread?: string;
  /**
   * When the read ran past its deadline: the read itself, which is not cut
   * off but goes on to its own limits (failsafeTimeouts.callMs, bodyMs) and
   * settles with the action it learnt, or null with why not. The relay acts
   * on it once it settles (routes.ts, a possible stop that turns out to be a
   * resume or a release is withdrawn).
   */
  later?: Promise<{ action: string | null; unread?: string }>;
}

/**
 * A command's action as a signature relay needs it: from memory when this
 * dashboard has proxied the command (no read), otherwise read from the
 * control plane, waited for at most `ms` in all -- connect, token, headers
 * and body. `action` is null when it could not be learnt in time (`unread`
 * says why); the relay is never held longer. A read still going at `ms` is
 * not cut off: it goes on in the background (`later`), and whatever it
 * learns is remembered -- and its token, if it was obtaining one, cached.
 *
 * SAFETY: a command the service token does not show is read as the console's own
 * account (getCommand), and a signature does not wait for that: it may still be
 * a stop's (one superseded can be signed), so it goes as soon as the token's
 * answer is in, and what the account's read learns comes `later`. Only a
 * withdrawal (`kind` "cancel") waits for the account, within the same `ms`:
 * without its action known, the withdrawal of a resume or a release would be
 * taken for a stop's and could be refused.
 */
export async function readActionWithin(
  uuid: string, ms: number = failsafeTimeouts.commandReadMs, kind: "relay" | "cancel" = "relay",
): Promise<ActionRead> {
  const known = knownActions.get(uuid);
  if (known !== undefined) return { action: known, from: "memory" };
  const shown = commandDetail(uuid);
  const read = getCommand(uuid, shown).then(
    (drafted) => drafted
      ? { action: drafted.command.action || null, ...(drafted.command.action ? {} : { unread: "the control plane's answer named no action" }) }
      : { action: null, unread: `the control plane has no command ${uuid}` },
    (cause) => ({ action: null, unread: cause instanceof Error ? cause.message : String(cause) }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  const notShown: Promise<ActionRead> | null = kind === "relay" && serviceToken() !== null
    ? shown.then(async (one): Promise<ActionRead> => one !== null ? { ...(await read), from: "read" } : {
        action: null, from: "read", later: read,
        unread: `the failsafe service token shows no stop in flight with the id ${uuid}`,
      }, async (): Promise<ActionRead> => ({ ...(await read), from: "read" }))
    : null;
  try {
    const got = await Promise.race([notShown ?? read.then((one): ActionRead => ({ ...one, from: "read" })), late]);
    if (got !== null) return got;
    return {
      action: null, from: "read", later: read,
      unread: `the control plane did not answer the read of command ${uuid} within ${ms} ms`,
    };
  } finally {
    clearTimeout(timer);
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

// ==== Typed views of the control plane ====

/** A failsafe command as the console shows it. snake_case from the backend is
 *  mapped to camelCase here so the client never has to know two spellings. */
export interface FailsafeCommand {
  uuid: string;
  engineId: string;
  action: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  reason: string;
  signers: string[];
  /**
   * How many signatures the command needs, as the control plane said: a whole
   * number of at least one. Null when the control plane did not say (missing,
   * or not such a number): the count is unknown, never read as fewer -- a
   * stand-down needing two is never shown "1/1 signed" (DASH-FAILSAFE-2).
   * Nothing here acts on it: a command is ready when the control plane says
   * so (its status), and a stop is signable while it awaits signatures,
   * whatever this count.
   */
  requiredSignatures: number | null;
  status: string;
  createdAt: string | null;
  updatedAt: string | null;
  /**
   * The keys below are there only when the control plane said them (one that
   * keeps a stop in force, athena-backend #242; inForceOf, backInForceOf,
   * auditMissedOf). A command from a control plane that says none of them is
   * exactly the twelve fields above.
   */
  /** `true`: a stop in force. `null`: `in_force` was said but could not be read -- it may be in force. */
  inForce?: true | null;
  /** Since when it is in force (made ready); null when not said. Only beside `inForce`. */
  readyAt?: string | null;
  /** The start that alone lifts it; null when the control plane said nothing does (a terminate). Absent when not said. */
  liftedOnlyBy?: string | null;
  /** The control plane's own sentence about a stop in force. */
  inForceNote?: string;
  /** When a start lifted this stop; and that start's id (null when the row does not name it). */
  liftedAt?: string;
  liftedBy?: string | null;
  /** On the answer to a draft, a signature or a cancel: how many of its audit rows the control plane could not write (null: said unreadably). */
  auditMissed?: number | null;
  /** On the answer to the cancel of a start that had been made ready: how many stops are back in force; null: they could NOT be put back; "unreadable": not known. */
  backInForce?: number | null | "unreadable";
  /** Which stops are back in force, when the control plane named them. */
  backInForceStops?: string[];
  /** The control plane's own sentence about that cancel, in full. */
  backInForceNote?: string;
}

/**
 * A command row the control plane itself could not read (athena-backend #242
 * `_named`: `unreadable: true`), with what it could still read of it. It is
 * listed as unreadable with its `why` -- never dropped, and never drawn as an
 * ordinary command -- and counted with its list's unreadable rows, and as a
 * possible stop unless its action is a resume's or a release's.
 */
export interface UnreadableCommand {
  uuid: string | null;
  engineId: string | null;
  action: string | null;
  status: string | null;
  /** The control plane's own reason; null when it gave none. */
  why: string | null;
  /** The list it was in, by its name here ("awaitingSignatures", "ready", "recent", "commands"). */
  list: string;
}

/** The exact fields an operator feeds to `mythos-failsafe sign --draft`. These
 *  are snake_case ON PURPOSE: the CLI reconstructs the signed bytes from this
 *  document, so a renamed key would silently produce a signature the engine
 *  rejects. */
export interface CommandDraft {
  action: string;
  engine_id: string;
  nonce: string;
  issued_at: string;
  expires_at: string;
  reason: string;
}

export interface DraftedCommand {
  command: FailsafeCommand;
  /** Hex the operator's CLI will reproduce; shown for cross-checking. */
  signingBytes: string;
  /** The document to sign, ready to paste into `mythos-failsafe sign --draft -`. */
  draft: CommandDraft;
  /**
   * Only when the control plane's answer to a draft named no command id (a
   * non-empty string uuid): why the command cannot be opened here by its id
   * (DASH-FAILSAFE-3). The command was drafted all the same, and is never
   * hidden: the console shows it with this reason, finds it among the commands
   * in flight by its nonce when it can, and says how to act on it otherwise.
   */
  unopenable?: string;
}

export interface FailsafeAuditEvent {
  uuid: string;
  timestamp: string;
  event: string;
  commandUuid: string | null;
  actor: string | null;
  detail: Record<string, unknown>;
}

/**
 * Whether the engine says it holds itself, as the control plane passes it on
 * beside the state (athena-backend failsafe/views.py `_engine_hold`). A held
 * engine takes no work while its state can read "running". `not_held` only where
 * the control plane says so in full; anything not said, or not readable, is
 * `not_said`, never taken for not held. Shown, and nothing else: nothing here
 * decides anything from it.
 */
export interface EngineHold {
  said: "held" | "not_held" | "not_said";
  /** What it waits for, and why in the engine's words; `why` null when it gave none that can be read. */
  waiting: Array<{ condition: string; why: string | null }>;
  /** How many conditions past the ones here were sent. */
  more?: number;
}

/** The control plane shows 20 conditions and one line of how many more; and 500 characters of each reason. */
const HOLD_CONDITIONS = 21;
const HOLD_WHY = 540;

/** `engine_hold` as it was sent; undefined when it was not (a control plane from before the field). Never throws. */
function engineHoldOf(payload: Record<string, unknown>): { engineHold?: EngineHold } {
  if (!("engine_hold" in payload)) return {};
  const raw = payload.engine_hold;
  const hold = raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const conditions = hold.waiting;
  const readable = conditions !== null && typeof conditions === "object" && !Array.isArray(conditions);
  const named = readable ? Object.entries(conditions as Record<string, unknown>) : [];
  if (hold.said !== "held" && named.length === 0) {
    return { engineHold: { said: hold.said === "not_held" && readable ? "not_held" : "not_said", waiting: [] } };
  }
  const waiting = named.slice(0, HOLD_CONDITIONS).map(([condition, why]) => ({
    condition: condition.slice(0, 100),
    why: typeof why !== "string" || why.trim() === "" ? null
      : why.length <= HOLD_WHY ? why : `${why.slice(0, HOLD_WHY - 40)}… (${why.length} characters)`,
  }));
  return { engineHold: { said: "held", waiting, ...(named.length > HOLD_CONDITIONS ? { more: named.length - HOLD_CONDITIONS } : {}) } };
}

export interface FailsafeStateView {
  /**
   * When this server read the control plane for this answer (ISO): when its
   * first page answered, so a state walked over several pages is as old as
   * its oldest part. This server keeps no copy of it: every answer is a read
   * made for it.
   */
  readAt?: string;
  engineId: string | null;
  /** The engine's live governor state, once the engine exposes it and the
   *  backend proxies it. Null means "the engine has not reported", which is a
   *  fact, not "running". */
  engineState: string | null;
  engineStateAvailable: boolean;
  /** Whether the engine holds itself. Absent from a control plane that sends nothing of it: then it is not said. */
  engineHold?: EngineHold;
  awaitingSignatures: FailsafeCommand[];
  ready: FailsafeCommand[];
  recent: FailsafeCommand[];
  /** Only when this was read with the service token, which shows stops alone: the resumes and releases in flight are a read of their own (startsInFlight). */
  startsApart?: true;
  /**
   * Rows of `awaitingSignatures`, `ready` or `recent` the control plane served
   * that could not be read (rowsOf), by list; or "not a list". Only when one
   * could not be: the console then never reads that list as none -- a stop
   * awaiting its second signature may be the row it could not read.
   */
  unreadable?: UnreadableRows;
  /**
   * Of the rows of `awaitingSignatures` and `ready` that could not be read, how
   * many may be a stop, by list: a row with no uuid whose action is a stop, or
   * names none a start could be told from; or a row that is not a command at
   * all, whose action cannot be read. Only when one may be. Such a row cannot
   * be opened here (it has no uuid to sign it by), so the console says a stop
   * may be awaiting a signature on the control plane -- never nothing.
   */
  possibleStops?: Record<string, number>;
  /**
   * Whether the lists in flight (`awaitingSignatures`, `ready`) are all there
   * is (DASH-FAILSAFE-3; morePastThePage). `true`: the control plane said it
   * left commands out, past its row or byte limit -- a stop awaiting a
   * signature may be among them. `null`: it did not say whether it left any
   * out. Absent only when it said, in so many words, that it left none out.
   * A list that may not be whole is never shown as whole.
   */
  more?: true | null;
  /**
   * The commands the control plane passed over as too large for any page
   * (X-Failsafe-Too-Large), by id: each is "a command too large to read". Each
   * is counted in `unreadable.tooLarge`, and in `possibleStops.tooLarge` unless
   * it is known here to be a resume or a release. Only when there was one.
   */
  tooLarge?: string[];
  /**
   * Only when a next page was given (X-Failsafe-Next, the state's `next`): how
   * many pages were read, and, when the walk stopped before the last page
   * (FAILSAFE_PAGES: its page or time bound, a page that failed, or a cursor
   * that could not be followed), why. Such a walk leaves `more` true.
   */
  pages?: PagesRead;
  /** The rows the control plane itself could not read, each by what it could still read of it. Only when there was one. */
  unreadableCommands?: UnreadableCommand[];
  /**
   * X-Failsafe-Unreadable on this read: how many command rows the control
   * plane could not read (over the pages read). Only when it is more than 0,
   * or null: sent, but not a count -- unknown, never read as none.
   */
  planeUnreadable?: number | null;
  /**
   * X-Failsafe-Audit-Missed on this read: how many audit rows of stops the
   * control plane could not write (its process's count). Only when it is more
   * than 0, or null: sent, but not a count.
   */
  auditMissed?: number | null;
}

/** How a read followed the control plane's pages (followPages). */
export interface PagesRead {
  /** The pages read, the first included. */
  read: number;
  /** Why the walk stopped before the control plane's last page; absent when it read them all. */
  unfinished?: string;
}

/**
 * The control plane's command list, every row of it that could be read; and,
 * only when one could not, how many (`unreadable.commands`, or "not a list").
 * A command whose row could not be read is not known here, so a signature for
 * it is relayed as a possible stop (signatureStops): never as no command.
 */
export interface FailsafeCommandList {
  commands: FailsafeCommand[];
  unreadable?: UnreadableRows;
  /** Of the rows that could not be read, how many may be a stop (as FailsafeStateView.possibleStops). */
  possibleStops?: Record<string, number>;
  /** Whether the list is all there is, as FailsafeStateView.more: `true` cut, `null` not said, absent whole. */
  more?: true | null;
  /** The commands too large for any page, by id (as FailsafeStateView.tooLarge). */
  tooLarge?: string[];
  /** How the pages were followed (as FailsafeStateView.pages). */
  pages?: PagesRead;
  /** The rows the control plane itself could not read (as FailsafeStateView.unreadableCommands): never among `commands`. */
  unreadableCommands?: UnreadableCommand[];
}

/** The header the control plane's two stop-lane reads carry: "true" when a read left a command out (athena-backend failsafe/views.py MORE_HEADER). */
export const FAILSAFE_MORE_HEADER = "X-Failsafe-More";

/**
 * Whether the control plane left commands out of a stop-lane read, past its
 * page (athena-backend failsafe/views.py `_Page`: its row and byte limits),
 * from the state's `more` field (`body`; undefined for the list, whose body is
 * a bare array) and the X-Failsafe-More header, page by page. A control plane
 * that gives a next page (X-Failsafe-Next) is followed to its end
 * (followPages); one that gives none -- an older one -- is not, and what it
 * says is said on, never dropped (DASH-FAILSAFE-3):
 *
 *   - true when either says true: a command was left out;
 *   - false only when one says exactly false and neither says true, and
 *     neither is odd;
 *   - null otherwise -- missing from both, or an odd value ("yes", 1, a
 *     header that is neither "true" nor "false"): whether any was left out is
 *     not known, so the list is never read as whole (as DASH-FAILSAFE-2 reads
 *     every missing or odd field: never as the less strict answer).
 */
function morePastThePage(body: unknown, header: string | undefined): boolean | null {
  const values = header === undefined ? [] : header.split(",").map((one) => one.trim().toLowerCase());
  if (body === true || values.includes("true")) return true;
  const bodyOdd = body !== undefined && typeof body !== "boolean";
  const headerOdd = values.some((one) => one !== "false");
  if (bodyOdd || headerOdd) return null;
  return body === false || values.length > 0 ? false : null;
}

/** `more` as a read carries it: absent when the list is whole. */
function moreField(more: boolean | null): { more?: true | null } {
  return more === false ? {} : { more: more === true ? true : null };
}

// ==== Following the control plane's pages (DASH-FAILSAFE-PAGES) ====
//
// The two stop-lane reads give the next page when they cut one (athena-backend
// failsafe/views.py, #218): its cursor in X-Failsafe-Next (and the state's
// `next`), sent back as `?cursor=` with the same engine_id and status. In-flight
// rows come first, stops first. Past 500 awaiting stops a later page relists
// every awaiting stop, so rows are deduped by uuid. A row too large for any page
// is passed over and named in X-Failsafe-Too-Large.
//
// SAFETY: following the pages is a READ, and nothing that stops waits on it. The
// stop paths -- a stop's draft, a signature relay, a withdrawal, the kill
// switch's sweep -- never call state() or listCommands(): the console's own
// reads and the kill switch's background read (setImmediate, after its stops,
// never awaited) do. A page holds no lock, no token and no queue a stop takes:
// each is its own request, and node:http's agent has no socket limit. So a
// pressed stop goes first, never after or behind any page.

/**
 * The bounds on one walk of the pages. Constants, on purpose: not settings, not
 * read from the environment, and never retuned at run time.
 *
 *   - `maxPages` (10, the first page included). The control plane's largest
 *     page is about 1,000 rows: the 500 awaiting stops it lists first
 *     (AWAITING_STOP_LIMIT) and the 500 ready stops of a service token's page.
 *     So a walk learns at most about 10,000 commands -- KNOWN_ACTIONS_MAX, the
 *     most this server remembers -- and never makes memory forget a command it
 *     learnt itself: the stops of page 1 are still known when page 10 is read.
 *     It also bounds a walk's transfer to 10 of the control plane's byte caps
 *     (stop_lane_read_bytes(), 1 MB by default). Under a session's 50-row pages
 *     it reaches 450 rows past the first page, in flight first.
 *   - `totalMs` (4 s, for the pages after the first; the first keeps its own
 *     bounds, exactly as before). The console re-reads the state every 5 s
 *     (client Failsafe.tsx), so a walk that cannot finish is cut, and said to
 *     be cut, before the next read starts: reads never pile up behind a slow
 *     control plane. The kill switch's background read holds a connection no
 *     longer either. Each page is bounded work on the control plane (a few
 *     index range reads), so a healthy one's ten pages finish well inside it.
 *
 * A walk that hits either bound, meets a page that fails, or is given a cursor
 * it cannot follow, keeps what it read and says more exist (`more: true`):
 * never a partial list shown as complete.
 */
export const FAILSAFE_PAGES = Object.freeze({ maxPages: 10, totalMs: 4_000 });

/** The header the control plane gives its next page's cursor in (athena-backend failsafe/views.py). */
export const FAILSAFE_NEXT_HEADER = "X-Failsafe-Next";
/** The header naming a command the control plane passed over as too large for any page. */
export const FAILSAFE_TOO_LARGE_HEADER = "X-Failsafe-Too-Large";

/** A cursor as the control plane makes one: URL-safe base64 of at most 1,024 characters (views.py `_cursor`). */
const CURSOR_SHAPE = /^[A-Za-z0-9_=-]{1,1024}$/;

/** A page's next cursor: one to follow, one that cannot be followed (and why), or none (the last page, or an older control plane). */
type NextPage = { cursor: string } | { odd: string } | null;

/**
 * The next page's cursor, from the X-Failsafe-Next header and (for the state)
 * the body's `next`. None when neither gives one. One that is not a cursor's
 * shape, or two that differ, cannot be followed: the walk stops there, and
 * says more exist.
 */
function nextPageOf(header: string | undefined, body: unknown): NextPage {
  const fromBody = body === undefined || body === null ? undefined : body;
  if (header === undefined && fromBody === undefined) return null;
  if (fromBody !== undefined && typeof fromBody !== "string") return { odd: "the state's next cursor was not a string" };
  if (header !== undefined && fromBody !== undefined && header !== fromBody) {
    return { odd: `the ${FAILSAFE_NEXT_HEADER} header and the state's next cursor differed` };
  }
  const cursor = (header ?? fromBody) as string;
  if (!CURSOR_SHAPE.test(cursor)) return { odd: "the next cursor was not one the control plane makes" };
  return { cursor };
}

/** The ids X-Failsafe-Too-Large names; [""] when it is there but names none (a row was passed over all the same). */
function tooLargeIds(header: string | undefined): string[] {
  if (header === undefined) return [];
  const ids = header.split(",").map((one) => one.trim()).filter((one) => one !== "");
  return ids.length > 0 ? ids : [""];
}

/**
 * What a read has gathered over its pages: the rows (deduped by uuid after the
 * first page), the unreadable counts and possible stops, and the commands too
 * large for any page.
 */
class Gathered {
  readonly seen = new Set<string>();
  readonly unreadable: UnreadableRows = {};
  readonly possibleStops: Record<string, number> = {};
  readonly tooLarge: string[] = [];
  /** The rows the control plane itself could not read, each once (by its uuid when it has one). */
  readonly named: UnreadableCommand[] = [];
  readonly namedSeen = new Set<string>();

  /**
   * A page's rows of `list`, every one learnt (remember) and counted as
   * commandRows does; on a page after the first, a uuid already read is
   * dropped (the control plane relists awaiting stops: readers dedupe by
   * uuid). The first page is kept exactly as it came.
   */
  rows(raw: unknown, list: string, into: FailsafeCommand[], dedupe: boolean, stops = true): void {
    const pageStops: Record<string, number> = {};
    for (const one of commandRows(raw, this.unreadable, list, stops ? pageStops : undefined, { named: this.named, namedSeen: this.namedSeen, dedupe })) {
      if (dedupe && this.seen.has(one.uuid)) continue;
      this.seen.add(one.uuid);
      into.push(one);
    }
    for (const [name, count] of Object.entries(pageStops)) this.possibleStops[name] = (this.possibleStops[name] ?? 0) + count;
  }

  /**
   * The commands a page passed over as too large for any page: each said by
   * its id, counted as unreadable, and -- unless it is known here to be a
   * resume or a release -- as a possible stop. It is not read here (it is too
   * large for a page); a signature for it is relayed as a possible stop.
   */
  passedOver(header: string | undefined): void {
    for (const id of tooLargeIds(header)) {
      if (id !== "" && this.seen.has(id)) continue;
      if (id !== "") this.seen.add(id);
      this.tooLarge.push(id);
      this.unreadable.tooLarge = unreadCount(this.unreadable, "tooLarge") + 1;
      const known = id === "" ? undefined : knownActions.get(id);
      if (!(known !== undefined && START_ACTIONS.has(known))) this.possibleStops.tooLarge = (this.possibleStops.tooLarge ?? 0) + 1;
    }
  }

  fields(): { unreadable?: UnreadableRows; possibleStops?: Record<string, number>; tooLarge?: string[]; unreadableCommands?: UnreadableCommand[] } {
    return {
      ...withUnreadable(this.unreadable),
      ...(Object.keys(this.possibleStops).length > 0 ? { possibleStops: this.possibleStops } : {}),
      ...(this.tooLarge.length > 0 ? { tooLarge: this.tooLarge } : {}),
      ...(this.named.length > 0 ? { unreadableCommands: this.named } : {}),
    };
  }
}

/** One page after the first, as a read takes it: whether it says more, and its next page. */
type PageTaken = { more: boolean | null; next: NextPage };

/**
 * Follow the control plane's pages from the first page's `next`, within
 * FAILSAFE_PAGES, handing each to `take`. The result: whether the list is all
 * there is (the last page's `more` when the walk reached it; `true` when it
 * stopped short, since a next page was given and not read), and the pages read.
 * Never throws: a page that fails ends the walk, and is said.
 */
async function followPages(
  path: string, params: URLSearchParams, what: string, firstMore: boolean | null, first: NextPage,
  take: (payload: unknown, response: ControlPlaneResponse) => PageTaken, account = false,
): Promise<{ more: boolean | null; pages?: PagesRead }> {
  if (first === null) return { more: firstMore }; // No next page given: exactly as before.
  const deadline = Date.now() + FAILSAFE_PAGES.totalMs;
  const followed = new Set<string>();
  let next: NextPage = first;
  let more = firstMore;
  let read = 1;
  const cut = (why: string) => ({ more: true as const, pages: { read, unfinished: why } });
  while (next !== null) {
    if ("odd" in next) return cut(next.odd);
    if (read >= FAILSAFE_PAGES.maxPages) return cut(`the page bound (${FAILSAFE_PAGES.maxPages} pages) was reached`);
    if (followed.has(next.cursor)) return cut("the control plane gave a next cursor it had given before");
    followed.add(next.cursor);
    const left = deadline - Date.now();
    const late = `the time bound (${FAILSAFE_PAGES.totalMs} ms for the pages after the first) was reached`;
    if (left <= 0) return cut(late);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), left);
    let payload: unknown;
    let response: ControlPlaneResponse;
    try {
      params.set("cursor", next.cursor);
      // The stop lane's read, as the first page is: a page is never a stop's own call.
      response = await call(`${path}?${params.toString()}`, { stop: true, account }, true, controller.signal);
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        return cut(`page ${read + 1} was answered ${response.status}`);
      }
      payload = await jsonWithin(response, Math.max(1, deadline - Date.now()), what);
    } catch (cause) {
      return cut(controller.signal.aborted || Date.now() >= deadline ? late : `page ${read + 1} could not be read (${cause instanceof Error ? cause.message : String(cause)})`);
    } finally {
      clearTimeout(timer);
    }
    read += 1;
    ({ more, next } = take(payload, response));
  }
  return { more, pages: { read } };
}

/** A page of the audit trail: every row that could be read, how much of the trail it is, and, only when a row could not be read, how many (`unreadable.events`). */
export interface FailsafeAuditTrail {
  events: FailsafeAuditEvent[];
  page: TrailPage;
  unreadable?: UnreadableRows;
}

export interface FailsafeStatus {
  configured: boolean;
  reachable: boolean;
  /** Whether the backend accepted the service credential. null = could not tell. */
  authorized: boolean | null;
  url: string | null;
  detail: string;
}

/**
 * A command's required-signature count as the control plane served it: a whole
 * number of at least one; null when it is missing or not one (a string, 0, a
 * fraction). Never a default: a missing count read as 1 showed a stand-down
 * needing two as fully signed by one (DASH-FAILSAFE-2).
 */
function requiredSignaturesOf(raw: unknown): number | null {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 ? raw : null;
}

function command(raw: Record<string, unknown>): FailsafeCommand {
  return {
    // A uuid is a string or none: a number (7) is no id the control plane finds a command by.
    uuid: typeof raw.uuid === "string" ? raw.uuid : "",
    engineId: String(raw.engine_id ?? ""),
    action: String(raw.action ?? ""),
    nonce: String(raw.nonce ?? ""),
    issuedAt: String(raw.issued_at ?? ""),
    expiresAt: String(raw.expires_at ?? ""),
    reason: typeof raw.reason === "string" ? raw.reason : "",
    signers: Array.isArray(raw.signers) ? raw.signers.map((s) => String(s)) : [],
    requiredSignatures: requiredSignaturesOf(raw.required_signatures),
    status: String(raw.status ?? "unknown"),
    createdAt: typeof raw.created_at === "string" ? raw.created_at : null,
    updatedAt: typeof raw.updated_at === "string" ? raw.updated_at : null,
    // A stop in force, or one a start lifted, says so: only when the control plane did.
    ...inForceOf(raw),
  };
}

function draftFrom(raw: Record<string, unknown>): CommandDraft {
  return {
    action: String(raw.action ?? ""),
    engine_id: String(raw.engine_id ?? ""),
    nonce: String(raw.nonce ?? ""),
    issued_at: String(raw.issued_at ?? ""),
    expires_at: String(raw.expires_at ?? ""),
    reason: typeof raw.reason === "string" ? raw.reason : "",
  };
}

function auditEvent(raw: Record<string, unknown>): FailsafeAuditEvent {
  return {
    uuid: String(raw.uuid ?? ""),
    timestamp: String(raw.timestamp ?? ""),
    event: String(raw.event ?? ""),
    commandUuid: typeof raw.command_uuid === "string" ? raw.command_uuid : null,
    actor: typeof raw.actor_username === "string" ? raw.actor_username : null,
    detail: raw.detail && typeof raw.detail === "object" ? (raw.detail as Record<string, unknown>) : {},
  };
}

/** Is the control plane there, and does it accept our service credential? */
export async function status(): Promise<FailsafeStatus> {
  const url = baseUrl();
  if (!url) {
    return {
      configured: false,
      reachable: false,
      authorized: false,
      url: null,
      detail:
        `no failsafe control plane is configured, so this console cannot draft ` +
        `or relay a failsafe command. Set ${FAILSAFE_URL_ENV} (and a service ` +
        `credential, ${FAILSAFE_USER_ENV}/${FAILSAFE_PASSWORD_ENV}) on the backend.`,
    };
  }
  try {
    // /state authenticates and is cheap; reaching it 200 proves both reachable
    // and authorized in one call. It is the stop lane's read (failsafe:state),
    // so it presents the service token: the console reads the commands a second
    // operator signs only after this answers authorized.
    const response = await call("/api/failsafe/state/", { stop: true });
    heardFrom(response);
    if (response.status === 401 || response.status === 403) {
      return {
        configured: true,
        reachable: true,
        authorized: false,
        url,
        detail: `the control plane rejected the service credential (${response.status})`,
      };
    }
    if (!response.ok) {
      return {
        configured: true,
        reachable: true,
        authorized: null,
        url,
        detail: `the control plane answered ${response.status}: ${await body(response)}`,
      };
    }
    return {
      configured: true,
      reachable: true,
      authorized: true,
      url,
      detail: "the control plane answered and accepted the service credential",
    };
  } catch (cause) {
    if (cause instanceof FailsafeUnavailable) {
      return { configured: true, reachable: false, authorized: false, url, detail: cause.message };
    }
    throw cause;
  }
}

/** A list's count of unreadable rows as a number: 0 when none, or when the list was not a list. */
function unreadCount(unreadable: UnreadableRows, list: string): number {
  const count = unreadable[list];
  return typeof count === "number" ? count : 0;
}

/**
 * The commands of a list the control plane served, every one that can be read:
 * an object (rowsOf) with a uuid it can be signed and found by, a non-empty
 * string. A row with none is counted with the list's unreadable rows, never
 * drawn as a command nobody can open, and never dropped unsaid
 * (DASH-FAILSAFE-2). When `stops` is given, every unreadable row that may be a
 * stop is counted there too: one whose action is not a start (a stop's, or
 * none that can be read), and one that is not a command at all.
 */
function commandRows(
  raw: unknown, unreadable: UnreadableRows, list: string, stops?: Record<string, number>,
  named?: { named: UnreadableCommand[]; namedSeen: Set<string>; dedupe: boolean },
): FailsafeCommand[] {
  const before = unreadCount(unreadable, list);
  let possibleStops = 0;
  let noUuid = 0;
  const commands: FailsafeCommand[] = [];
  for (const row of rowsOf(raw, unreadable, list)) {
    if ("unreadable" in row && row.unreadable !== false) {
      // A row the control plane itself could not read (#242): listed as unreadable with its why, counted with
      // the list's unreadable rows, and never drawn as a command. What this server remembers of it is exactly
      // what it remembered before (its action by its uuid, when both were read), so no relay is decided anew.
      const uuid = typeof row.uuid === "string" && row.uuid !== "" ? row.uuid : null;
      if (uuid !== null) remember(command(row));
      // Listed again on a later page (the control plane relists awaiting stops): one row, counted once. The first
      // page is kept exactly as it came, as its readable rows are.
      if (uuid !== null && named?.dedupe === true && named.namedSeen.has(uuid)) continue;
      if (uuid !== null) named?.namedSeen.add(uuid);
      named?.named.push({
        uuid,
        engineId: typeof row.engine_id === "string" && row.engine_id !== "" ? row.engine_id : null,
        action: typeof row.action === "string" && row.action !== "" ? row.action : null,
        status: typeof row.status === "string" && row.status !== "" ? row.status : null,
        why: typeof row.why === "string" && row.why !== "" ? row.why : null,
        list,
      });
      noUuid += 1;
      if (!(typeof row.action === "string" && START_ACTIONS.has(row.action))) possibleStops += 1;
      continue;
    }
    if (typeof row.uuid === "string" && row.uuid !== "") {
      commands.push(remember(command(row)));
      continue;
    }
    noUuid += 1;
    if (!(typeof row.action === "string" && START_ACTIONS.has(row.action))) possibleStops += 1;
  }
  // A row that is not a command at all (counted by rowsOf): its action cannot be read, so it may be a stop.
  possibleStops += unreadCount(unreadable, list) - before;
  // `noUuid`: the rows counted here -- one with no uuid, and one the control plane said it could not read.
  if (noUuid > 0 && unreadable[list] !== NOT_A_LIST) unreadable[list] = unreadCount(unreadable, list) + noUuid;
  if (stops && possibleStops > 0) stops[list] = possibleStops;
  return commands;
}

export async function state(engineId?: string): Promise<FailsafeStateView> {
  const params = new URLSearchParams();
  if (engineId) params.set("engine_id", engineId);
  const query = engineId ? `?engine_id=${encodeURIComponent(engineId)}` : "";
  // The stop lane's read (failsafe:state): where a second operator finds the stop awaiting their signature.
  const response = await call(`/api/failsafe/state/${query}`, { stop: true });
  // When the control plane's answer came (a clock read, nothing waited on): the reading's time.
  const readAt = new Date().toISOString();
  heardFrom(response);
  if (!response.ok) {
    throw new FailsafeUnavailable(
      `the control plane answered ${response.status}: ${await body(response)}`,
    );
  }
  const payload = asRecord(await jsonWithin(response, failsafeTimeouts.bodyMs, "the failsafe state"));
  // SAFETY: a row that is not a command is counted under its list, never thrown on: one null row failed the
  // whole read (500), and took with it the stop awaiting a second operator's signature. Every good row is
  // shown, and its action learnt (remember). A list that is not one is "not a list", never none.
  // A row with no uuid is counted too, never drawn as a command nobody can open; and one that may be a stop
  // is said as one (possibleStops), so the console never reads the stop awaiting a signature as nothing.
  const got = new Gathered();
  const awaitingSignatures: FailsafeCommand[] = [];
  const ready: FailsafeCommand[] = [];
  const recent: FailsafeCommand[] = [];
  got.rows(payload.awaiting_signatures, "awaitingSignatures", awaitingSignatures, false);
  got.rows(payload.ready, "ready", ready, false);
  // The history: the newest commands, in flight or not (empty under the service token). Counted, not stops.
  got.rows(payload.recent, "recent", recent, false, false);
  got.passedOver(response.header(FAILSAFE_TOO_LARGE_HEADER));
  // What this read's headers say (#242): rows the control plane could not read, and audit rows it could not write.
  let planeUnreadable = countHeader(response.header(FAILSAFE_UNREADABLE_HEADER));
  let auditMissed = countHeader(response.header(FAILSAFE_AUDIT_MISSED_HEADER));
  // A list the control plane cut at its page is followed to its end when it gives the next page, and said to
  // be cut when it cannot be: never shown as whole (DASH-FAILSAFE-3, DASH-FAILSAFE-PAGES). A later page holds
  // the commands in flight only (its `recent` is empty), each learnt as the first page's are.
  const first = morePastThePage(payload.more, response.header(FAILSAFE_MORE_HEADER));
  const walk = await followPages("/api/failsafe/state/", params, "a page of the failsafe state", first,
    nextPageOf(response.header(FAILSAFE_NEXT_HEADER), payload.next), (raw, page) => {
      const later = asRecord(raw);
      heardFrom(page);
      got.rows(later.awaiting_signatures, "awaitingSignatures", awaitingSignatures, true);
      got.rows(later.ready, "ready", ready, true);
      got.passedOver(page.header(FAILSAFE_TOO_LARGE_HEADER));
      planeUnreadable = countsTogether(planeUnreadable, countHeader(page.header(FAILSAFE_UNREADABLE_HEADER)), true);
      auditMissed = countsTogether(auditMissed, countHeader(page.header(FAILSAFE_AUDIT_MISSED_HEADER)), false);
      return {
        more: morePastThePage(later.more, page.header(FAILSAFE_MORE_HEADER)),
        next: nextPageOf(page.header(FAILSAFE_NEXT_HEADER), later.next),
      };
    });
  return {
    readAt,
    engineId: typeof payload.engine_id === "string" ? payload.engine_id : null,
    engineState: typeof payload.engine_state === "string" ? payload.engine_state : null,
    engineStateAvailable: payload.engine_state_available === true,
    ...engineHoldOf(payload),
    awaitingSignatures,
    ready,
    recent,
    ...(serviceToken() !== null ? { startsApart: true as const } : {}),
    ...got.fields(),
    ...moreField(walk.more),
    ...(walk.pages ? { pages: walk.pages } : {}),
    ...(worthSaying(planeUnreadable) ? { planeUnreadable } : {}),
    ...(worthSaying(auditMissed) ? { auditMissed } : {}),
  };
}

/**
 * The control plane's commands. With a service token these are the stops in
 * flight and nothing else; `account` reads the list as the console's own
 * account instead (startsInFlight), within `signal`.
 */
export async function listCommands(
  opts: { engineId?: string; status?: string; account?: boolean } = {}, signal?: AbortSignal,
): Promise<FailsafeCommandList> {
  const params = new URLSearchParams();
  if (opts.engineId) params.set("engine_id", opts.engineId);
  if (opts.status) params.set("status", opts.status);
  const query = params.toString() ? `?${params.toString()}` : "";
  // The stop lane's read (failsafe:commands, GET).
  const account = opts.account === true;
  const response = await call(`/api/failsafe/commands/${query}`, { stop: true, account }, true, signal);
  heardFrom(response);
  if (!response.ok) {
    throw new FailsafeUnavailable(
      `the control plane answered ${response.status}: ${await body(response)}`,
    );
  }
  const payload = await jsonWithin(response, failsafeTimeouts.bodyMs, "the list of commands");
  // SAFETY: every good row is learnt (remember) whatever the rows beside it; a bad one is counted, never thrown
  // on. A null row threw, so the kill switch's read learnt none of the list -- and a resume listed there went
  // out, with the switch engaged, as a possible stop (then withdrawn). A command that could not be read stays
  // not known here: its signature is relayed as a possible stop, never refused as absent.
  // A row with no uuid is counted too, and one that may be a stop is said as one (possibleStops).
  const got = new Gathered();
  const commands: FailsafeCommand[] = [];
  got.rows(payload, "commands", commands, false);
  got.passedOver(response.header(FAILSAFE_TOO_LARGE_HEADER));
  // The list's body is a bare array: whether the control plane cut it, and its next page, ride in its headers
  // only (DASH-FAILSAFE-3). Every page's rows are learnt as the first page's are, deduped by uuid.
  const first = morePastThePage(undefined, response.header(FAILSAFE_MORE_HEADER));
  const walk = await followPages("/api/failsafe/commands/", params, "a page of the list of commands", first,
    nextPageOf(response.header(FAILSAFE_NEXT_HEADER), undefined), (raw, page) => {
      heardFrom(page);
      got.rows(raw, "commands", commands, true);
      got.passedOver(page.header(FAILSAFE_TOO_LARGE_HEADER));
      return {
        more: morePastThePage(undefined, page.header(FAILSAFE_MORE_HEADER)),
        next: nextPageOf(page.header(FAILSAFE_NEXT_HEADER), undefined),
      };
    }, account);
  return {
    commands,
    ...got.fields(),
    ...moreField(walk.more),
    ...(walk.pages ? { pages: walk.pages } : {}),
  };
}

/** The resumes and releases in flight, read apart from the stops (startsInFlight). */
export interface FailsafeStarts {
  /** When this server began to read them (ISO). */
  readAt: string;
  awaitingSignatures: FailsafeCommand[];
  ready: FailsafeCommand[];
  /** Only when the control plane did not give these lists whole, or gave a row that could not be read: one may be missing. */
  partial?: true;
}

/**
 * The resumes and releases awaiting a signature or waiting on the engine, read
 * as the console's own account, for the second operator who signs one: with a
 * service token the state holds the stops alone (`startsApart`). Null without a
 * service token: the state has them. It is a read of its own, so that neither
 * the state nor any stop waits on that account; each is learnt (remember).
 */
export async function startsInFlight(engineId?: string): Promise<FailsafeStarts | null> {
  if (serviceToken() === null) return null;
  const readAt = new Date().toISOString();
  const [awaiting, ready] = await asOwnAccount("a resume or a release", (signal) => Promise.all([
    listCommands({ engineId, status: "awaiting_signatures", account: true }, signal),
    listCommands({ engineId, status: "ready", account: true }, signal),
  ]));
  const starts = (list: FailsafeCommandList) => list.commands.filter((one) => START_ACTIONS.has(one.action));
  const partial = [awaiting, ready].some((list) => list.more !== undefined || list.unreadable !== undefined || list.tooLarge !== undefined);
  return { readAt, awaitingSignatures: starts(awaiting), ready: starts(ready), ...(partial ? { partial: true as const } : {}) };
}

/**
 * Draft a command. A refusal (a 403 for terminate from a non-admin service
 * account, say) is returned to the caller with its reason so the console can
 * show exactly why, rather than swallowing it into a generic failure.
 */
export async function draftCommand(input: {
  action: string;
  engineId: string;
  reason: string;
}): Promise<{ ok: true; drafted: DraftedCommand } | { ok: false; status: number; detail: string }> {
  // A pause, stand-down or terminate is a stop (safety/stops.py `_stop_draft`); a resume or a release is not.
  const stop = STOP_ACTIONS.has(input.action);
  const send = () => call("/api/failsafe/commands/", {
    method: "POST",
    body: JSON.stringify({ action: input.action, engine_id: input.engineId, reason: input.reason }),
    stop,
  });
  const response = await send();
  if (response.status === 403 || response.status === 400) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    throw new FailsafeUnavailable(
      `the control plane answered ${response.status}: ${await body(response)}`,
    );
  }
  // A stop's draft has been made by now: its answer is waited for no longer than a stop's.
  const bodyMs = stop ? failsafeTimeouts.stopBodyMs : failsafeTimeouts.bodyMs;
  const read = async (one: ControlPlaneResponse) => asRecord(await jsonWithin(one, bodyMs, "the draft"));
  const { answer, said: payload } = stop ? await readStop(response, "the draft", send, read) : { answer: response, said: await read(response) };
  const drafted = remember(command(payload));
  return {
    ok: true,
    drafted: {
      // Audit rows of this draft the control plane could not write are said (the header of the answer in hand).
      command: { ...drafted, ...auditMissedOf(answer.header(FAILSAFE_AUDIT_MISSED_HEADER)) },
      signingBytes: typeof payload.signing_bytes === "string" ? payload.signing_bytes : "",
      draft: draftFrom(payload),
      // Drafted, but with no id to open it by: said, never hidden (DASH-FAILSAFE-3). Nothing here reads the
      // control plane again for it -- the draft has gone, and is answered now.
      ...(drafted.uuid === "" ? {
        unopenable: "the control plane's answer to the draft named no command id (uuid), so this console cannot read " +
          "the command, relay a signature to it or withdraw it by its id",
      } : {}),
    },
  };
}

/**
 * A command by its uuid, with the bytes its signers sign; null when the control
 * plane has none. A stop in flight is answered to the service token, and
 * nothing more is asked. What the token is not shown -- a resume, a release, a
 * command that is over -- is then read as the console's own account
 * (asOwnAccount); without a service token the first read was the account's.
 * `shown`: that first read, when it is under way already.
 */
export async function getCommand(uuid: string, shown = commandDetail(uuid)): Promise<DraftedCommand | null> {
  const first = await shown;
  if (first !== null || serviceToken() === null) return first;
  return asOwnAccount("this command", (signal) => commandDetail(uuid, true, signal));
}

/** One read of a command; null when it was answered 404. `account`: as the console's own account, without the service token. */
async function commandDetail(uuid: string, account = false, signal?: AbortSignal): Promise<DraftedCommand | null> {
  // The stop lane's read (failsafe:command-detail): the bytes a stop's signers sign.
  const response = await call(`/api/failsafe/commands/${encodeURIComponent(uuid)}/`, { stop: true, account }, true, signal);
  if (response.status === 404) {
    void response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.ok) {
    throw new FailsafeUnavailable(
      `the control plane answered ${response.status}: ${await body(response)}`,
    );
  }
  const payload = asRecord(await jsonWithin(response, failsafeTimeouts.bodyMs, "the command"));
  return {
    command: remember(command(payload)),
    signingBytes: typeof payload.signing_bytes === "string" ? payload.signing_bytes : "",
    draft: draftFrom(payload),
  };
}

/**
 * Relay one out-of-band operator signature. A rejected signature (bad key,
 * forged, already signed) is a result the operator needs verbatim, so a 400/409
 * is returned rather than thrown.
 */
export async function submitSignature(
  uuid: string,
  signature: { keyId: string; sig: string },
): Promise<{ ok: true; command: FailsafeCommand } | { ok: false; status: number; detail: string }> {
  const stop = signatureStops(uuid);
  const send = () => call(`/api/failsafe/commands/${encodeURIComponent(uuid)}/signatures/`, {
    method: "POST",
    body: JSON.stringify({ key_id: signature.keyId, sig: signature.sig }),
    stop,
  });
  const response = await send();
  if (response.status === 400 || response.status === 409) {
    return { ok: false, status: response.status, detail: await body(response) };
  }
  if (!response.ok) {
    // The same sentence as ever; and, from a control plane that keeps stops in force, its own words beside it
    // (a start held back, 503: "Held, not done ... Sign it again"). Nothing here sends the signature again.
    const refused = await refusalOf(response);
    throw new FailsafeAnswered(`the control plane answered ${response.status}: ${refused.raw}`, response.status, refused.said);
  }
  // The signature has been taken by now (2xx): its answer is waited for no longer than a stop's.
  const read = async (one: ControlPlaneResponse) => asRecord(await jsonWithin(one, failsafeTimeouts.stopBodyMs, "the signature"));
  let answer = response;
  let payload: Record<string, unknown>;
  try {
    ({ answer, said: payload } = stop ? await readStop(response, "the signature", send, read) : { answer: response, said: await read(response) });
  } catch (cause) {
    if (cause instanceof FailsafeStopUnknown) throw cause;
    throw new FailsafeUnavailable(
      `${cause instanceof Error ? cause.message : String(cause)}. The control plane answered ${response.status}: it took ` +
      "the signature; read the command again to see where it stands",
    );
  }
  return { ok: true, command: { ...remember(command(payload)), ...auditMissedOf(answer.header(FAILSAFE_AUDIT_MISSED_HEADER)) } };
}

export async function cancelCommand(
  uuid: string,
): Promise<{ ok: true; command: FailsafeCommand } | { ok: false; status: number; detail: string; said?: string }> {
  const stop = withdrawalStops(uuid);
  const send = () => call(`/api/failsafe/commands/${encodeURIComponent(uuid)}/cancel/`, { method: "POST", stop });
  const response = await send();
  if (response.status === 403 || response.status === 409) {
    // `detail` is the body as it was always quoted. `said`: the control plane's own sentence, from one that keeps
    // stops in force -- a cancel never ends a stop in force, and its 409 says what does.
    const refused = await refusalOf(response);
    return { ok: false, status: response.status, detail: refused.raw, ...(refused.said !== undefined ? { said: refused.said } : {}) };
  }
  if (!response.ok) {
    throw new FailsafeUnavailable(
      `the control plane answered ${response.status}: ${await body(response)}`,
    );
  }
  const read = async (one: ControlPlaneResponse) => asRecord(await jsonWithin(one, failsafeTimeouts.bodyMs, "the withdrawal"));
  const { answer, said: payload } = stop ? await readStop(response, "the withdrawal", send, read) : { answer: response, said: await read(response) };
  return {
    ok: true,
    command: {
      ...remember(command(payload)),
      // The cancel of a start that had been made ready: the stops it had lifted, back in force or not (#242).
      ...backInForceOf(payload, answer.header(FAILSAFE_BACK_IN_FORCE_HEADER)),
      ...auditMissedOf(answer.header(FAILSAFE_AUDIT_MISSED_HEADER)),
    },
  };
}

export async function audit(opts: { command?: string; cursor?: string } = {}): Promise<FailsafeAuditTrail> {
  const asked = new URLSearchParams({ ...(opts.command ? { command: opts.command } : {}), ...(opts.cursor ? { cursor: opts.cursor } : {}) }).toString();
  const query = asked === "" ? "" : `?${asked}`;
  const response = await call(`/api/failsafe/audit/${query}`);
  if (!response.ok) {
    throw new FailsafeUnavailable(
      `the control plane answered ${response.status}: ${await body(response)}`,
    );
  }
  const payload = await jsonWithin(response, failsafeTimeouts.bodyMs, "the audit trail");
  // A row that is not an event is counted, never dropped unsaid, and never fails the read.
  const unreadable: UnreadableRows = {};
  const events = rowsOf(payload, unreadable, "events").map(auditEvent);
  return { events, page: trailPageOf((name) => response.header(name)), ...withUnreadable(unreadable) };
}

/** Test seam: forget any cached access token, and every command action known here. */
export function _resetForTests(): void {
  cachedAccess = null;
  cachedRefresh = null;
  tokenInFlight = null;
  tokenFailed = null;
  generation += 1;
  if (refreshTimer !== null) clearTimeout(refreshTimer);
  refreshTimer = null;
  knownActions.clear();
  stopsInForceServed = false;
}
