/**
 * How the stops of Achilles and Minotaur stand, as this console's server last said, and the press of
 * each (server/product-stops.ts).
 *
 * It reads nothing by itself: the list of what there is to stop carries it (components/StopList.tsx),
 * and so does the answer to every press. Of two the one said later is kept, whichever arrived last. A press waits
 * for nothing and may be made again at any time.
 */
import { useSyncExternalStore } from "react";
import { productStopsIn, type ProductStops } from "@shared/product-stops";
import { apiFetch } from "@/lib/queryClient";

let known: ProductStops | null = null;
/** When `known` arrived, by this page's own clock. */
let arrivedAt = 0;
/** An answer older than the one held is on its way no longer than this. Past it the server's clock was set back, and what it says now is taken. */
const OUT_OF_ORDER_MS = 10_000;
const listeners = new Set<() => void>();

/** Take what an answer says of the stops; whether it said anything. */
export function noteProductStops(body: unknown): boolean {
  const said = productStopsIn(body);
  if (said !== null && (known === null || said.asOf >= known.asOf || performance.now() - arrivedAt > OUT_OF_ORDER_MS)) {
    known = said;
    arrivedAt = performance.now();
    listeners.forEach((tell) => tell());
  }
  return said !== null;
}

/** Null until an answer said it: then nothing is known of what is set up here, and every button is there all the same. */
export function useProductStops(): ProductStops | null {
  return useSyncExternalStore((tell) => {
    listeners.add(tell);
    return () => { listeners.delete(tell); };
  }, () => known);
}

/** What came of sending one: null when the server said it (noteProductStops); else why nothing is known of it. */
async function cameOf(sent: Promise<Response>): Promise<string | null> {
  try {
    const answer = await sent;
    const body = (await answer.json().catch(() => null)) as Record<string, unknown> | null;
    if (noteProductStops(body)) return null;
    const why = [body?.error, body?.message].find((one): one is string => typeof one === "string" && one !== "");
    return `Not sent on: ${why ?? `this console's server answered HTTP ${answer.status}`}`;
  } catch (cause) {
    return `This console's server did not answer (${cause instanceof Error ? cause.message : String(cause)}), so whether the stop was sent is not known. Press again.`;
  }
}

/** Every scan and retest on the console's list, without the kill switch: whoever may stop one may stop them all. */
export function stopEveryScan(): Promise<string | null> {
  return cameOf(apiFetch("POST", "/api/scans/stop-all", undefined));
}

export function stopAllReplicas(): Promise<string | null> {
  return cameOf(apiFetch("POST", "/api/replicas/stop-all", undefined));
}

export function stopEveryCustomer(): Promise<string | null> {
  return cameOf(apiFetch("POST", "/api/achilles/stop-all", undefined));
}

export function stopCustomer(customer: string): Promise<string | null> {
  return cameOf(apiFetch("POST", `/api/achilles/customers/${encodeURIComponent(customer)}/stop`, undefined));
}

/** Test seam: know nothing again. */
export function _resetProductStopsForTests(): void {
  known = null;
}
