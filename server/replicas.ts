/**
 * The stop of everything that runs on a replica, as this console sends it to the replica service
 * (Minotaur): POST <address>/replicas/stop-all. The pages about replicas are in that product's own
 * console; this is the one thing of it that Athena's console does.
 *
 * SAFETY. It leaves at once, on a connection of its own, by the address held for the service
 * (server/stop-wire.ts), so it queues behind no read and no name lookup. Its route, who may press it
 * and how it is sent again until it is answered stand in server/product-stops.ts.
 *
 * It goes with the address and the STOP key, and with nothing else: no other key stands in for it.
 *
 * WHAT IT DOES NOT DO: it reads nothing of a replica, stores no answer, retries nothing and follows no
 * redirect. No address and no key is ever logged or sent to a browser.
 */
import { HEADER_SAFE, below, keepHostNamed, plainAddress, sendOnce } from "./stop-wire";

export const REPLICA_URL_ENV = "ATHENA_REPLICA_URL";
export const REPLICA_STOP_KEY_ENV = "ATHENA_REPLICA_STOP_KEY";
const KEY_HEADER = "X-Minotaur-Key";
/** The longest answer read: twice the most the service sends. */
const LONGEST_ANSWER = 1_048_576;

let loaded = false;
let service: { base: URL; key: string | null } | null = null;

/** Read the address and the key once. Says which name cannot be used, never what it holds. */
export function loadReplicaService(): void {
  loaded = true;
  service = null;
  const address = (process.env[REPLICA_URL_ENV] ?? "").trim();
  if (address === "") return;
  const base = plainAddress(REPLICA_URL_ENV, address);
  if (typeof base === "string") return console.warn(`[replicas] ${base}, so no replica can be stopped from here.`);
  const key = (process.env[REPLICA_STOP_KEY_ENV] ?? "").trim();
  if (key !== "" && !HEADER_SAFE.test(key)) console.warn(`[replicas] ${REPLICA_STOP_KEY_ENV} holds a character an HTTP header cannot carry, so it is not used.`);
  const usable = HEADER_SAFE.test(key) ? key : null;
  if (usable === null) console.warn(`[replicas] ${REPLICA_STOP_KEY_ENV} is not usable, so NO REPLICA CAN BE STOPPED FROM HERE. No other key stands in for it.`);
  service = { base, key: usable };
  // Looked up now, off the stop's path.
  keepHostNamed(base);
}

/** Why the stop of all replicas cannot be sent from here; null when it can. */
export function whyNoReplicaStop(): string | null {
  if (!loaded) loadReplicaService();
  if (service === null) return `${REPLICA_URL_ENV} is not set, or is no address`;
  return service.key === null ? `${REPLICA_STOP_KEY_ENV} is not set, or cannot be used` : null;
}

/**
 * Send the stop of all replicas, once: the service's status, and how many jobs it stopped where it says so. A key that can
 * only stop is told the count alone; to another the jobs are named. Rejects with the cause when no whole answer came.
 */
export async function stopAllReplicas(signal?: AbortSignal): Promise<{ status: number; count: number | null }> {
  if (!loaded) loadReplicaService();
  if (service === null || service.key === null) throw new Error("no address and key to stop with are set here");
  const { status, text } = await sendOnce(below(service.base, "/replicas/stop-all"), {
    method: "POST",
    headers: { Accept: "application/json", [KEY_HEADER]: service.key },
    agent: false,
    signal,
    longest: LONGEST_ANSWER,
  });
  let said: { count?: unknown; jobs?: unknown } | null = null;
  try {
    const document: unknown = JSON.parse(text);
    if (document !== null && typeof document === "object" && !Array.isArray(document)) said = document;
  } catch {
    // Its status is said without it.
  }
  const counted = typeof said?.count === "number" && Number.isInteger(said.count) && said.count >= 0 ? said.count : null;
  return { status, count: counted ?? (Array.isArray(said?.jobs) ? said.jobs.length : null) };
}
