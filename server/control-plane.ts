/**
 * A minimal client for the Athena control plane (Athena-Backend).
 *
 * The dashboard's own Express+SQLite server is what the browser talks to; the
 * control plane is the separate Django backend that is the *system of record*
 * for assurance — deployments, findings, evidence, the six-state decision, and
 * the Unknowns Register. This module is the one place that reaches it, so a
 * caller (see server/assurance.ts) never has to know two origins or two auth
 * schemes: it hands this a backend path and gets a `fetch` Response back.
 *
 * Who a call goes as (T6, the owner's decision 8):
 *
 *   - Everything that is not a stop -- every read, and every write that is not
 *     one -- goes as the signed-in PERSON whose request is being served, with
 *     their own backend token (server/person-credential.ts), so the backend's
 *     tenant scoping and role checks apply to them and the backend attributes
 *     the act to them. A person the backend refuses a deployment (403/404) is
 *     refused it here too. With no person, or one with no credential the
 *     backend takes, nothing is sent (ControlPlaneSignInRequired). It is never
 *     sent as the service account.
 *   - A stop (a deployment paused, a claim revoked or contradicted: `stop` on
 *     call) goes exactly as it always has: it presents the failsafe service
 *     token, when one is configured, and waits on no sign-in
 *     (server/failsafe-service-token.ts); a token of the SERVICE ACCOUNT in hand
 *     rides along, and without the service token the stop goes on that account's
 *     token. The service account is the stop credential and nothing else: it
 *     exchanges a configured credential for a short-lived access token, caches
 *     it, and renews it on expiry -- by the refresh token its sign-in issued, and
 *     by the password only when that fails. A person's credential, stale or
 *     not, plays no part in a stop.
 *
 * How a stop goes (SAFETY): over node:http, its address read from the cache the
 * failsafe client keeps warm for this same host (server/dns-cache.ts;
 * failsafe.ts warmUp and primeNow, both started before the first request is
 * accepted), so it waits on no live name lookup and on no thread of the pool one
 * runs on, which a flood of sign-ins fills (sendStop). So does the sign-in or
 * refresh of the service account a stop may wait on. Everything else goes by
 * fetch, as it did.
 *
 * Configured from the environment (ATHENA_FAILSAFE_*), not the in-app settings
 * row: the backend address and the stop credential are a property of the
 * deployment, set once by whoever stands the backend up. The assurance API and
 * the failsafe API are the same Django backend, so they share one address and
 * one stop credential rather than duplicating the configuration.
 */

import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { MAX_ERROR_ANSWER_BYTES, bodyOf, stopSentAgain, tooLargeWords, type AnswerBody } from "./answer-body";
import * as dnsCache from "./dns-cache";
import { SERVICE_TOKEN_HEADER, serviceToken, withoutServiceToken } from "./failsafe-service-token";
import { PersonCredentialUnavailable, PersonSignInRequired, personAccessToken, renewPersonToken } from "./person-credential";
import { currentReadSignal } from "./read-deadline";
import { withoutTrailingSlashes } from "@shared/trim";

const URL_ENV = "ATHENA_FAILSAFE_URL";
const USER_ENV = "ATHENA_FAILSAFE_USER";
const PASSWORD_ENV = "ATHENA_FAILSAFE_PASSWORD";

/**
 * How long any single call to the control plane may wait for its answer's
 * status and headers (call), and how long a sign-in or a refresh may take whole
 * (signIn, refreshTokens). `call` hands its answer back with the body unread.
 */
const TIMEOUT_MS = 15_000;

/** The most of the control plane's error body we will quote back. */
const MAX_ERROR_BODY = 500;

/**
 * The control plane is not there, not answering, or has no service credential.
 * A 503, not a 500: a fact about the deployment, not a bug in this server.
 */
export class ControlPlaneUnavailable extends Error {}

/**
 * The request itself was sent and no answer came back (the connection failed
 * or was cut): it may have reached the backend, and may have been acted on.
 * Unlike every other ControlPlaneUnavailable -- no address, no credential, no
 * token -- which is raised before the request is sent.
 */
export class ControlPlaneUnanswered extends ControlPlaneUnavailable {}

/** Athena-Backend's answer to `what` was larger than this dashboard reads (server/answer-body.ts): none of it was used. */
export class ControlPlaneAnswerTooLarge extends ControlPlaneUnavailable {
  constructor(what: string) {
    super(tooLargeWords("Athena-Backend", what));
  }
}

/**
 * A call that goes as the signed-in person, who has no credential the backend
 * takes: no person at all (a request with no signed-in session), never signed
 * in to the backend, or their sign-in ended. Raised before anything is sent.
 * Answered 503 with `code` (SIGN_IN_REQUIRED), never 401: a 401 would send the
 * browser back to this console's sign-in screen, away from the kill switch.
 */
export class ControlPlaneSignInRequired extends ControlPlaneUnavailable {
  readonly code = "backend_sign_in_required";
}

/**
 * The backend refused a person's read: 403 (their role may not) or 404 (not
 * theirs to see, or there is no such record -- the backend does not say which,
 * and neither does this). Passed on with its status, so the view says so.
 */
export class ControlPlaneRefused extends ControlPlaneUnavailable {
  constructor(message: string, readonly status: 403 | 404) {
    super(message);
  }
}

/** The person's access token, or why there is none, in this client's terms. */
async function personAccess(): Promise<string> {
  try {
    return await personAccessToken();
  } catch (cause) {
    throw personFailure(cause);
  }
}

/** A new access token for the person after the backend refused `rejected` (401), in this client's terms. */
async function personRenewed(rejected: string | null): Promise<string> {
  try {
    return await renewPersonToken(rejected);
  } catch (cause) {
    throw personFailure(cause);
  }
}

function personFailure(cause: unknown): unknown {
  if (cause instanceof PersonSignInRequired) return new ControlPlaneSignInRequired(cause.message);
  if (cause instanceof PersonCredentialUnavailable) return new ControlPlaneUnavailable(cause.message);
  return cause;
}

/** The configured backend base URL with any trailing slash removed, or null. */
export function baseUrl(): string | null {
  const raw = (process.env[URL_ENV] ?? "").trim();
  return raw ? withoutTrailingSlashes(raw) : null;
}

export function isConfigured(): boolean {
  return baseUrl() !== null;
}

let cachedAccess: string | null = null;
/**
 * The refresh token the last sign-in or refresh answered with, or null. The
 * backend rotates it on every refresh and blacklists the one spent, so the one
 * each refresh answers with is the one kept and used next. A refresh that
 * fails is not tried again: the password is.
 */
let cachedRefresh: string | null = null;
/**
 * The renewal in flight, shared by every call that needs a token: two
 * refreshes with one refresh token would spend it twice, and the backend
 * answers only the first.
 */
let tokenInFlight: Promise<string> | null = null;
/** Bumped by _resetForTests: a token obtained for an earlier generation is not cached. */
let generation = 0;

/** Quote at most the first `MAX_ERROR_BODY` characters of a response body: no more than MAX_ERROR_ANSWER_BYTES of it is read. */
export async function body(response: Response): Promise<string> {
  try {
    return withoutServiceToken((await bodyOf(response, MAX_ERROR_ANSWER_BYTES)).text).slice(0, MAX_ERROR_BODY);
  } catch {
    return "";
  }
}

/**
 * An answer's body as JSON; null when it is not JSON, or did not arrive whole.
 * One too large to read is ControlPlaneAnswerTooLarge, never null: `what` it was
 * the answer to is said with it.
 */
export async function jsonOf(response: Response, what = "this request"): Promise<unknown> {
  let read: AnswerBody;
  try {
    read = await bodyOf(response);
  } catch {
    return null;
  }
  if (read.cut) throw new ControlPlaneAnswerTooLarge(what);
  try {
    return JSON.parse(read.text) as unknown;
  } catch {
    return null;
  }
}

/**
 * SAFETY: what a stop's 2xx says, read by `read` -- or, when it was too large to
 * read, what the same stop sent once more says (server/answer-body.ts
 * stopSentAgain). When neither tells, what came of the stop is unknown and said
 * as that: ControlPlaneUnavailable, never a stop taken and never one refused.
 */
export async function readStop<T>(first: Response, what: string, again: () => Promise<Response>, read: (response: Response) => Promise<T>): Promise<T> {
  const { said } = await stopSentAgain(first, {
    read, again,
    tooLarge: (cause) => cause instanceof ControlPlaneAnswerTooLarge,
    unknown: (why) => new ControlPlaneUnavailable(`${tooLargeWords("Athena-Backend", what)}: ${why}. ` +
      "Whether this stop is in force is not known: read the state again, or send the stop again"),
  });
  return said;
}

/** Answers that carry no body: a Response made with one for them is refused. */
const NO_BODY = new Set([101, 204, 205, 304]);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** As fetch follows them. */
const MAX_REDIRECTS = 20;
/** The headers that carry a credential of this server's (call). */
const CREDENTIAL_HEADERS = ["Authorization", SERVICE_TOKEN_HEADER];

interface StopRequest {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
  /** The body is itself a credential (a sign-in's password, a refresh's token): it is sent to no other origin. */
  secretBody?: boolean;
}

/**
 * Whether a redirect only moves the caller from a host's http to the same
 * host's https, each on its standard port.
 *
 * SAFETY: a backend configured by its http address that sends its callers to
 * https has always taken a stop there by the service token, and must go on
 * doing so. It gives nothing away: that host was sent the same credentials a
 * moment ago, unencrypted, and here its certificate is checked.
 */
function toItsOwnHttps(from: URL, to: URL): boolean {
  return from.protocol === "http:" && to.protocol === "https:" && from.hostname === to.hostname && from.port === "" && to.port === "";
}

/** One request on a connection of its own, answered with its headers (dnsCache.byHeldAddress makes it). */
function sendOnce(url: URL, init: StopRequest, lookup: LookupFunction, connectWithinMs?: number): Promise<Response> {
  const secure = url.protocol === "https:";
  return new Promise<Response>((resolve, reject) => {
    const req = (secure ? https : http).request(url, {
      method: init.method,
      headers: { ...init.headers, ...(init.body !== undefined ? { "Content-Length": Buffer.byteLength(init.body) } : {}) },
      signal: init.signal,
      // A connection of its own: none the backend is closing, and none a read is on.
      agent: false,
      lookup,
    }, (res) => {
      const headers = new Headers();
      for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) {
        try {
          headers.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
        } catch {
          // A header this runtime will not carry is left out: never why a stop's answer is lost.
        }
      }
      const status = res.statusCode ?? 0;
      if (NO_BODY.has(status)) {
        res.resume();
        resolve(new Response(null, { status, headers }));
        return;
      }
      try {
        resolve(new Response(Readable.toWeb(res) as NodeReadableStream<Uint8Array> as ReadableStream<Uint8Array>, { status, headers }));
      } catch (cause) {
        // A status no answer has (outside 200 to 599).
        req.destroy();
        reject(cause);
      }
    });
    const nothingSent = dnsCache.watchConnection(req, secure, connectWithinMs);
    req.on("error", (cause) => reject(nothingSent() && !init.signal.aborted ? new dnsCache.NeverConnected(cause) : cause));
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}

/**
 * Send a stop -- or the service account's sign-in or refresh, which a stop may
 * wait on -- and answer as fetch would.
 *
 * SAFETY: it goes by the addresses held (dnsCache.byHeldAddress), so no live
 * getaddrinfo is run for it, and none queues behind a sign-in flood's hashes on
 * the thread pool. fetch looks a name up each time it opens a connection and
 * takes no `lookup` of ours: behind a flood of 48 failed sign-ins a claim's
 * revocation left only once nearly all of them had been hashed.
 *
 * A redirect is followed as fetch follows one: 307 and 308 with the same method
 * and body; 301 and 302 as a GET when the request was a POST, and 303 as a GET;
 * to http or https only. To another origin the request goes without this
 * server's credentials: fetch held back the bearer token alone, and sent the
 * service token's header on. A body that is a credential is not sent there at
 * all -- or a stop refused there for want of the token would next have had the
 * service account's password posted to the same place. A host's own https is
 * not another address (toItsOwnHttps).
 */
async function sendStop(target: string, init: StopRequest): Promise<Response> {
  let url = new URL(target);
  let request = init;
  for (let hops = 0; ; hops += 1) {
    const response = await dnsCache.byHeldAddress(url, (lookup, connectWithinMs) => sendOnce(url, request, lookup, connectWithinMs));
    const location = REDIRECTS.has(response.status) ? response.headers.get("location") : null;
    if (location === null) return response;
    void response.body?.cancel().catch(() => undefined);
    const next = new URL(location, url);
    if (next.protocol !== "http:" && next.protocol !== "https:") throw new Error(`answered ${response.status} to ${next.protocol}, not followed`);
    if (hops + 1 > MAX_REDIRECTS) throw new Error(`redirected more than ${MAX_REDIRECTS} times`);
    const asGet = response.status === 303 ? request.method !== "GET" && request.method !== "HEAD"
      : (response.status === 301 || response.status === 302) && request.method === "POST";
    const headers = { ...request.headers };
    if (next.origin !== url.origin && !toItsOwnHttps(url, next)) {
      const instead = `set ${URL_ENV} to the address the backend itself answers at`;
      if (request.secretBody && !asGet) {
        throw new Error(`it answered ${response.status}, to another address, ${next.origin}, where the service credential is not sent; ${instead}`);
      }
      if (CREDENTIAL_HEADERS.some((name) => name in headers)) {
        console.warn(`[control-plane] ${url.origin} sent a stop on to another address, ${next.origin}: it goes there without this server's credentials, and may be refused; ${instead}`);
      }
      for (const name of CREDENTIAL_HEADERS) delete headers[name];
    }
    if (asGet) delete headers["Content-Type"];
    request = { ...request, headers, ...(asGet ? { method: "GET", body: undefined } : {}) };
    url = next;
  }
}

/** An access token, and the refresh token that renews it (null when the answer carried none). */
interface Tokens {
  access: string;
  refresh: string | null;
}

/** The access token in hand, or the one being obtained now for every caller. */
function accessToken(base: string): Promise<string> {
  if (cachedAccess !== null) return Promise.resolve(cachedAccess);
  if (tokenInFlight === null) {
    const mine = generation;
    const refresh = cachedRefresh;
    const obtained = renewTokens(base, refresh).then(
      (tokens) => {
        if (mine === generation) {
          cachedAccess = tokens.access;
          cachedRefresh = tokens.refresh;
        }
        return tokens.access;
      },
      (cause: unknown) => {
        // The refresh token was refused (and the password after it): it is not tried again.
        if (mine === generation && refresh !== null && cachedRefresh === refresh) cachedRefresh = null;
        throw cause;
      },
    );
    tokenInFlight = obtained;
    const clear = () => { if (tokenInFlight === obtained) tokenInFlight = null; };
    obtained.then(clear, clear);
  }
  return tokenInFlight;
}

/** A new access token: by the refresh token when one is held, and by the password only when there is none or the refresh fails. */
async function renewTokens(base: string, refresh: string | null): Promise<Tokens> {
  if (refresh !== null) {
    try {
      return await refreshTokens(base, refresh);
    } catch (cause) {
      console.warn(`[control-plane] the service account's token could not be refreshed (${cause instanceof Error ? cause.message : String(cause)}); ` +
        "signing in with its password instead");
    }
  }
  return signIn(base);
}

/**
 * Renew by the refresh token (SimpleJWT /api/token/refresh/). The rotated
 * refresh token in the answer is the one returned; an answer without one
 * leaves the one sent in use. Headers and body within TIMEOUT_MS.
 */
async function refreshTokens(base: string, refresh: string): Promise<Tokens> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await sendStop(`${base}/api/token/refresh/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh }),
        secretBody: true,
        signal: controller.signal,
      });
    } catch (cause) {
      const why = dnsCache.whyNotConnected(cause);
      throw new ControlPlaneUnavailable(`could not reach the Athena control plane at ${base}: ${why}`);
    }
    if (!response.ok) {
      throw new ControlPlaneUnavailable(`the Athena control plane answered ${response.status} to the refresh: ${await body(response)}`);
    }
    const payload = (await jsonOf(response, "the refresh")) as Record<string, unknown> | null;
    const access = payload && typeof payload.access === "string" && payload.access ? payload.access : null;
    if (!access) {
      throw new ControlPlaneUnavailable("the Athena control plane's refresh returned no access token");
    }
    return { access, refresh: typeof payload?.refresh === "string" && payload.refresh ? payload.refresh : refresh };
  } finally {
    clearTimeout(timer);
  }
}

/** Sign in with the service account's password (SimpleJWT /api/token/). Headers and body within TIMEOUT_MS. */
async function signIn(base: string): Promise<Tokens> {
  const username = (process.env[USER_ENV] ?? "").trim();
  const password = process.env[PASSWORD_ENV] ?? "";
  if (!username || !password) {
    throw new ControlPlaneUnavailable(
      `the Athena control plane is configured at ${base}, but no service ` +
        `credential is set; set ${USER_ENV} and ${PASSWORD_ENV} to an ` +
        `operator account the backend knows`,
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await sendStop(`${base}/api/token/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
        secretBody: true,
        signal: controller.signal,
      });
    } catch (cause) {
      const why = dnsCache.whyNotConnected(cause);
      throw new ControlPlaneUnavailable(`could not reach the Athena control plane at ${base}: ${why}`);
    }
    if (response.status === 401) {
      throw new ControlPlaneUnavailable(
        `the Athena control plane rejected the service credential; check ${USER_ENV} and ${PASSWORD_ENV}`,
      );
    }
    if (!response.ok) {
      throw new ControlPlaneUnavailable(
        `the Athena control plane answered ${response.status} when obtaining a token: ${await body(response)}`,
      );
    }
    const payload = (await jsonOf(response, "the sign-in")) as Record<string, unknown> | null;
    const access = payload && typeof payload.access === "string" ? payload.access : null;
    if (!access) {
      throw new ControlPlaneUnavailable("the Athena control plane returned no access token");
    }
    return { access, refresh: typeof payload?.refresh === "string" && payload.refresh ? payload.refresh : null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What a call sends: fetch's own options, and `stop` -- the request is a stop
 * by the backend's own judgement (athena-backend safety/stops.py: a
 * deployment's recompute with `paused` true, a claim's transition to revoked
 * or contradicted), so it presents the failsafe service token, when one is
 * configured, and waits on no sign-in. Never set on anything else.
 */
export type CallInit = RequestInit & {
  /** With a body, one that is text: every stop's is (sendStop sends no other). */
  stop?: boolean;
  /**
   * How long this one call may wait for its answer to begin (its status and
   * headers), in place of TIMEOUT_MS: a scan launch (server/backend-scans.ts),
   * which the backend answers only after its own target resolution, preflight
   * and engine launch. Never set on a stop, and never longer than a launch
   * needs. As with TIMEOUT_MS, the bound ends once the headers are in: the body
   * is the caller's to read, under the read deadline when it is a read served
   * under one (readSignalFor).
   */
  timeoutMs?: number;
};

/**
 * The read deadline's signal a call is cancelled by (server/read-deadline.ts), or
 * undefined. Only a READ -- a GET or HEAD that is not a stop -- made while a
 * bounded read is being served: the deadline, or a browser that went away, then
 * cancels its backend request, headers and body. A stop, and any write, is never
 * given it: no read's deadline can cut a stop.
 */
export function readSignalFor(init: CallInit): AbortSignal | undefined {
  if (init.stop) return undefined;
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") return undefined;
  return currentReadSignal();
}

/**
 * Call a backend route: a stop as the stop credential, anything else as the
 * signed-in person (see the head of this file).
 *
 * A stop (`init.stop`) presents the failsafe service token as well, when one is
 * configured, and is sent AT ONCE: it waits for no token. A service-account
 * token already in hand rides along, so a service token the backend does not
 * take still leaves the stop the path it always had: the service account.
 *
 * Anything else carries the person's own token, waiting only for their sign-in
 * or refresh when one is in flight; with none the backend takes, it is not
 * sent (ControlPlaneSignInRequired).
 *
 * A 401 means no credential sent was taken -- the short-lived token expired, or
 * a stop's service token was refused with no token in hand -- so this obtains
 * a fresh one (the person's by their refresh token; a stop's the service
 * account's) and retries exactly once. Any other non-ok answer is the
 * caller's to interpret — a 403 is a real "you may not do this", not
 * something to retry.
 */
/**
 * A signal aborted when either of two is: the read's own timeout and the read
 * deadline it is served under. AbortSignal.any where the runtime has it (Node
 * 20.3+, Electron's Node); composed by hand where the global is another
 * runtime's (a page test's jsdom globals stand in for Node's).
 */
function eitherSignal(first: AbortSignal, second: AbortSignal): AbortSignal {
  const any = (AbortSignal as unknown as { any?: (signals: AbortSignal[]) => AbortSignal }).any;
  if (typeof any === "function") return any([first, second]);
  const either = new AbortController();
  const relay = (from: AbortSignal) => {
    if (from.aborted) either.abort(from.reason);
    else from.addEventListener("abort", () => either.abort(from.reason), { once: true });
  };
  relay(first);
  relay(second);
  return either.signal;
}

export async function call(path: string, init: CallInit = {}, retryAuth = true): Promise<Response> {
  const base = baseUrl();
  if (!base) {
    throw new ControlPlaneUnavailable(
      `no Athena control plane is configured; set ${URL_ENV} to the backend's address`,
    );
  }
  const { stop, timeoutMs, ...request } = init;
  // SAFETY: a stop with the service token waits on no sign-in and no refresh --
  // failing, throttled, locked or hung -- so none of them holds it back or drops it.
  const presented = stop ? serviceToken() : null;
  // A read served under the read deadline is cancelled with it; a stop never is.
  const read = readSignalFor(init);
  // A stop: exactly as before, and never the person's credential. Anything else:
  // the person's, and never the service account's (T6).
  const access = stop
    ? (presented !== null ? cachedAccess : await accessToken(base))
    : await personAccess();
  const controller = new AbortController();
  // Until the headers are in. A stop is bounded by TIMEOUT_MS as it always was: a longer bound is only ever a launch's.
  const timer = setTimeout(() => controller.abort(), !stop && timeoutMs !== undefined ? timeoutMs : TIMEOUT_MS);
  let response: Response;
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(access !== null ? { Authorization: `Bearer ${access}` } : {}),
      ...(request.headers as Record<string, string> | undefined ?? {}),
      ...(presented !== null ? { [SERVICE_TOKEN_HEADER]: presented } : {}),
    };
    // SAFETY: a stop waits on no live name lookup and on no thread of its pool (sendStop).
    response = stop
      ? await sendStop(`${base}${path}`, {
        method: request.method ?? "GET", headers, signal: controller.signal,
        ...(typeof request.body === "string" ? { body: request.body } : {}),
      })
      : await fetch(`${base}${path}`, { ...request, headers, signal: read ? eitherSignal(controller.signal, read) : controller.signal });
  } catch (cause) {
    const why = dnsCache.whyNotConnected(cause);
    throw new ControlPlaneUnanswered(`could not reach the Athena control plane at ${base}: ${why}`);
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 401 && retryAuth) {
    if (!stop) {
      // The person's token, renewed by their refresh token; never the service account.
      void response.body?.cancel().catch(() => undefined);
      await personRenewed(access);
      return call(path, init, false);
    }
    if (access !== null && cachedAccess === access) cachedAccess = null;
    await accessToken(base);
    return call(path, init, false);
  }
  return response;
}

/** Test seam: forget any cached token. */
export function _resetForTests(): void {
  cachedAccess = null;
  cachedRefresh = null;
  tokenInFlight = null;
  generation += 1;
}
