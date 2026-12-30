/**
 * Where the assistant's text goes, in words, and the digest a yes to it is bound to. It reads no setting and asks nobody:
 * the console and the bench (tools/assistant-bench/alerts.ts) use the same.
 */
import { createHash } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { withoutTrailingSlashes } from "@shared/trim";

export type Place = "this machine" | "your network" | "outside";
export interface Destination { host: string; place: Place; model: string; boundTo: string }

const PRIVATE_4 = /^(?:10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
const OWN_NAME = /\.(?:local|lan|internal|intranet|home\.arpa)$/;

export function placeOf(hostname: string): Place {
  const name = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (name === "localhost" || name.endsWith(".localhost") || name === "::1" || (isIPv4(name) && name.startsWith("127."))) return "this machine";
  if (isIPv4(name)) return PRIVATE_4.test(name) ? "your network" : "outside";
  if (isIPv6(name)) return /^f[cd]|^fe[89ab]/.test(name) ? "your network" : "outside";
  return OWN_NAME.test(name) || !name.includes(".") ? "your network" : "outside";
}

/** The endpoint and the model, exactly: another address or another model is another digest. */
export const boundTo = (url: string, model: string): string =>
  createHash("sha256").update(`${withoutTrailingSlashes(url)}\n${model}`).digest("hex");

/** Null for an address that is none. */
export function destinationOf(url: string, model: string): Destination | null {
  let at: URL;
  try { at = new URL(url); } catch { return null; }
  return { host: at.host, place: placeOf(at.hostname), model, boundTo: boundTo(url, model) };
}

/** One sentence: where the text of the alerts goes once this is on. */
export function whereItGoes(to: Destination, what: string): string {
  if (to.place === "this machine") return `${what} goes to ${to.host} on this machine, to the model ${to.model}.`;
  if (to.place === "your network") return `${what} leaves this machine for ${to.host} on your own network, to the model ${to.model}.`;
  return `${what} leaves your network for ${to.host}, another company's machine unless you know it as yours, to the model ${to.model}.`;
}
