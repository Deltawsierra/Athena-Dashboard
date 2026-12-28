/**
 * One request to a product that is not this console's own backend, and the hosts its stops go to.
 *
 * SAFETY: the request goes by the address held for its host (server/dns-cache.ts byHeldAddress), so
 * no name is looked up on a stop's way, and with `agent: false` on a connection of its own, so it
 * queues behind no read. The addresses are looked up as the server starts, before it takes its first
 * request (primeStopHosts), and again every TTL_MS in the background.
 *
 * It follows no redirect, so a key goes to the address the operator set and to no other. It reads at
 * most `longest` of an answer, and tries nothing twice: who sends a stop again is server/product-stops.ts.
 */
import http from "node:http";
import https from "node:https";

import { bodyOfMessage } from "./answer-body";
import * as dnsCache from "./dns-cache";
import { withoutTrailingSlashes } from "@shared/trim";

export interface Outgoing {
  method: string;
  headers: Record<string, string>;
  body?: string;
  /** `false`: a connection of its own, as every stop has. */
  agent: false | http.Agent | https.Agent;
  signal?: AbortSignal;
  longest: number;
}

/** An answer, whole; `cut` when it was longer than `longest`, and then its text is not all of it. */
export interface Answered { status: number; text: string; headers: http.IncomingHttpHeaders; cut: boolean }

/** What one try of a stop came to. A try that got no whole answer rejects instead. */
export type Outcome =
  /** The product's own answer says that it was taken. */
  | { state: "taken"; since: string | null; count: number | null; notes: string[] }
  /** It was refused and stopped nothing, and would be refused again. */
  | { state: "refused"; status: number; why: string }
  /** Anything else: it may not have been taken. */
  | { state: "not_known"; why: string };

/** Why a try got no answer, in words for a page: the address it went to is not among them. */
export function whyNoAnswer(cause: unknown): string {
  if (cause instanceof Error && (cause.name === "AbortError" || cause.name === "TimeoutError")) return "no answer came";
  const one = cause as { code?: unknown; errors?: Array<{ code?: unknown }> } | null;
  const code = one?.code ?? one?.errors?.[0]?.code;
  if (code === "ECONNRESET") return "the connection was cut before an answer came";
  if (typeof code === "string") dnsCache.technicalWord(`a stop to another product got no answer: ${code}`);
  if (dnsCache.nobodyAnswers(cause)) return dnsCache.NO_ANSWER;
  return typeof code === "string" ? "it could not be reached" : "it could not be reached, or cut the connection before an answer came";
}

/** What an HTTP header value can carry: printable ASCII. */
export const HEADER_SAFE = /^[\x21-\x7e]+$/;

/** The address an operator set, or why it cannot be used. */
export function plainAddress(name: string, address: string): URL | string {
  let base: URL;
  try {
    base = new URL(address);
  } catch {
    return `${name} is not an address`;
  }
  return (base.protocol !== "http:" && base.protocol !== "https:") || base.username !== "" || base.password !== ""
    ? `${name} is not a plain http or https address` : base;
}

/** `path` at the address `base`, below whatever path that has. */
export const below = (base: URL, path: string): URL => new URL(`${withoutTrailingSlashes(base.pathname)}${path}`, base.origin);

/** Send it once. Rejects when no whole answer came. */
export function sendOnce(url: URL, { method, headers, body, agent, signal, longest }: Outgoing): Promise<Answered> {
  const secure = url.protocol === "https:";
  return dnsCache.byHeldAddress(url, (lookup, connectWithinMs) => new Promise<Answered>((resolve, reject) => {
    const request = (secure ? https : http).request(url, {
      method,
      headers: { ...headers, "Content-Length": body === undefined ? 0 : Buffer.byteLength(body) },
      agent,
      lookup,
      signal,
    }, (response) => {
      bodyOfMessage(response, () => { request.destroy(); }, longest)
        .then((got) => resolve({ status: response.statusCode ?? 0, text: got.text, headers: response.headers, cut: got.cut === true }), reject);
    });
    const nothingSent = dnsCache.watchConnection(request, secure, connectWithinMs);
    request.on("error", (cause) => reject(nothingSent() && signal?.aborted !== true ? new dnsCache.NeverConnected(cause) : cause));
    request.end(body);
  }));
}

/** Each host, and its first look-up. */
const hosts = new Map<string, Promise<void>>();
let warming: ReturnType<typeof setInterval> | null = null;

/** Hold the address of a host that stops go to, from now on. */
export function keepHostNamed(base: URL): void {
  const host = base.hostname.replace(/^\[|\]$/g, "");
  if (!hosts.has(host)) hosts.set(host, dnsCache.prime(host));
  warming ??= setInterval(() => { hosts.forEach((_, one) => void dnsCache.prime(one)); }, dnsCache.TTL_MS);
  warming.unref?.();
}

/** The longest a server that starts waits for those addresses: its own stops are not to wait for another product's resolver. */
const FIRST_LOOK_UP_MS = 2_000;

/** Settles when the first look-up of every such host has, or after FIRST_LOOK_UP_MS: a server waits for it before it takes a request. */
export async function primeStopHosts(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.all(Array.from(hosts.values())), new Promise((done) => { timer = setTimeout(done, FIRST_LOOK_UP_MS); })]);
  clearTimeout(timer);
}

/** Test seam: forget the hosts. */
export function _resetForTests(): void {
  hosts.clear();
  if (warming !== null) clearInterval(warming);
  warming = null;
}
