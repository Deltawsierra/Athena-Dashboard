/**
 * The one thing this console sends to Achilles as a stop: "stop this customer".
 *
 *   POST <address>/action-gate/revoke   {"answer": {"step": "stop_customer", "by": <name>, "why": "stopped from Athena's console"}}
 *
 * `by` is the name of the person who pressed, from memory, and is left out where none is: the engine
 * needs `step` alone, and refuses nothing for what stands beside it.
 *
 * The engine takes the customer from the KEY and from nothing else, so a key under the wrong name
 * would stop somebody else. Each customer the operator names has a variable of their own, and a stop
 * is only ever sent with the key of the customer it was pressed for. Two names that share a variable,
 * or two variables that hold one key, cannot both be right: none of them is used, and both are shown
 * as not set up, with why.
 *
 *   ATHENA_ACHILLES_STOP_URL               where the engine takes its stops
 *   ATHENA_ACHILLES_STOP_CUSTOMERS         the customers, by name, with commas between
 *   ATHENA_ACHILLES_STOP_KEY_<CUSTOMER>    the key of each: capitals, and _ for all but letters and digits
 *
 * Each is a key of the engine's role `stop`, which can do nothing else. Address and keys are read
 * once, as the server starts, and held in memory; none is logged, stored or sent to a browser.
 *
 * WHAT IS TAKEN FOR AN ANSWER. 200 and 202 with the engine's own document: in force. 401, 400, 413
 * and 422: nothing was stopped. Everything else, a 200 in somebody else's words among it, may not be
 * in force, and is sent again (server/product-stops.ts). It lifts nothing: no request can.
 */
import { HEADER_SAFE, below, keepHostNamed, plainAddress, sendOnce, type Outcome } from "./stop-wire";

export const ACHILLES_URL_ENV = "ATHENA_ACHILLES_STOP_URL";
export const ACHILLES_CUSTOMERS_ENV = "ATHENA_ACHILLES_STOP_CUSTOMERS";
export const ACHILLES_KEY_PREFIX = "ATHENA_ACHILLES_STOP_KEY_";

const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,99}$/;
/** The longest answer read: a stop's is a few lines. */
const LONGEST_ANSWER = 65_536;

/** What the engine writes down as the reason of a stop from here. */
const WHY = "stopped from Athena's console";

interface Customer { name: string; key: string | null; why: string | null }
let engine: URL | null = null;
let whyNoEngine: string | null = "nothing was read yet";
let customers: Customer[] = [];

/** The variable that holds a customer's key. */
export const keyVariableOf = (customer: string): string => ACHILLES_KEY_PREFIX + customer.toUpperCase().replace(/[^A-Z0-9]/g, "_");

/** Read the address, the customers and their keys, once. Says which name cannot be used, never what it holds. */
export function loadAchillesStops(): void {
  engine = null;
  customers = [];
  const address = (process.env[ACHILLES_URL_ENV] ?? "").trim();
  const names = Array.from(new Set((process.env[ACHILLES_CUSTOMERS_ENV] ?? "").split(",").map((one) => one.trim()).filter((one) => one !== "")));
  const base = address === "" ? `${ACHILLES_URL_ENV} is not set` : plainAddress(ACHILLES_URL_ENV, address);
  whyNoEngine = typeof base === "string" ? base : names.length === 0 ? `${ACHILLES_CUSTOMERS_ENV} names no customer` : null;
  if (whyNoEngine !== null) {
    if (address !== "" || names.length > 0) console.warn(`[achilles stops] ${whyNoEngine}, so NO CUSTOMER CAN BE STOPPED FROM HERE.`);
    return;
  }
  const held = names.map((name) => ({ name, variable: keyVariableOf(name), key: (process.env[keyVariableOf(name)] ?? "").trim() }));
  customers = held.map((one): Customer => {
    const not = (why: string): Customer => {
      console.warn(`[achilles stops] ${why}, so ${one.name} CANNOT BE STOPPED FROM HERE.`);
      return { name: one.name, key: null, why };
    };
    if (!NAME.test(one.name)) return not(`a name in ${ACHILLES_CUSTOMERS_ENV} holds more than letters, digits, spaces, dots, dashes and underscores`);
    if (held.some((other) => other !== one && other.variable === one.variable)) return not(`${one.variable} would be the key of two customers`);
    if (one.key === "") return not(`${one.variable} is not set`);
    if (!HEADER_SAFE.test(one.key)) return not(`${one.variable} holds a character an HTTP header cannot carry`);
    if (held.some((other) => other !== one && other.key === one.key)) return not(`${one.variable} holds the same key as another customer's`);
    return { name: one.name, key: one.key, why: null };
  });
  engine = base as URL;
  keepHostNamed(engine);
}

/** Why no customer can be stopped from here; null when the engine and a customer are set. */
export const whyNoAchilles = (): string | null => whyNoEngine;

/** Every customer the operator named, and why one of them cannot be stopped. */
export const achillesCustomers = (): Array<{ name: string; why: string | null }> => customers.map(({ name, why }) => ({ name, why }));

const objectOf = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** The engine's answer to a stop. */
export function readAnswer(status: number, text: string): Outcome {
  if (status === 401) return { state: "refused", status, why: "the engine does not know this customer's key" };
  if (status === 400 || status === 413 || status === 422) return { state: "refused", status, why: `the engine could not read the stop (it answered ${status}), which is a fault of this console` };
  if (status !== 200 && status !== 202) return { state: "not_known", why: `it answered ${status}` };
  let said: Record<string, unknown> | null = null;
  try {
    said = objectOf(JSON.parse(text));
  } catch {
    // Said below as an answer that could not be read.
  }
  const answer = objectOf(said?.answer);
  if (answer === null || (typeof answer.stop !== "string" && typeof answer.since !== "number")) {
    return { state: "not_known", why: `it answered ${status} in words that are not the engine's` };
  }
  const since = typeof answer.since === "number" ? new Date(answer.since * 1000) : null;
  return {
    state: "taken",
    since: since === null || Number.isNaN(since.getTime()) ? null : since.toISOString(),
    count: null,
    notes: [
      ...(answer.repeated === true ? ["It was in force already."] : []),
      ...(answer.kept === false ? ["This engine keeps no ledger file, so a restart of it forgets the stop: press again after one."] : []),
      ...(status === 202 || said?.record === "pending" ? ["The engine is still writing its record of it, and goes on by itself."] : []),
      ...(said?.ok === false ? ["Single permits given before it were not withdrawn."] : []),
    ],
  };
}

/** Stop one customer, once, with that customer's own key. Rejects when no whole answer came. */
export async function stopCustomer(name: string, by: string | null, signal?: AbortSignal): Promise<Outcome> {
  const customer = customers.find((one) => one.name === name);
  if (engine === null || !customer || customer.key === null) throw new Error("no address and key to stop this customer with are set here");
  const { status, text, cut } = await sendOnce(below(engine, "/action-gate/revoke"), {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${customer.key}` },
    body: JSON.stringify({ answer: { step: "stop_customer", ...(by === null ? {} : { by }), why: WHY } }),
    agent: false,
    signal,
    longest: LONGEST_ANSWER,
  });
  return readAnswer(status, cut ? "" : text);
}
