/**
 * The consoles of the two other products, Achilles and Minotaur: where they are, and what this one
 * no longer holds of theirs.
 *
 *   GET /api/other-consoles   the two addresses the operator set, or null for each that is not set
 *
 * It is read by the page that answers an old address (client/src/pages/MovedOut.tsx) and by nothing
 * else: no stop and no page with a stop reads it. It asks neither product anything.
 *
 * This console has no use for any key of theirs but the ones that stop. A server that starts with one
 * of the others still set says which, by its name alone, so that it is withdrawn at the product.
 */
import type { Express } from "express";

import { REPLICA_STOP_KEY_ENV } from "./replicas";
import { plainHttps, type OtherConsoles } from "@shared/other-consoles";

const CONSOLE_ENV = { minotaur: "ATHENA_MINOTAUR_CONSOLE_URL", achilles: "ATHENA_ACHILLES_CONSOLE_URL" } as const;

/** Read by nothing here any more. Each opens more than a stop. */
const LEFT_BEHIND = [
  "ATHENA_REPLICA_READ_KEY", "ATHENA_REPLICA_BUILD_KEY", "ATHENA_REPLICA_REFEREE_KEY", "ATHENA_REPLICA_KEEPER_KEY",
  "ATHENA_ACTION_GATE_REVIEW_KEY",
] as const;

const set = (name: string): string => (process.env[name] ?? "").trim();

function addressIn(name: string): string | null {
  const address = plainHttps(set(name));
  if (set(name) !== "" && address === null) console.warn(`[other consoles] ${name} is not a plain https address, so no link is shown.`);
  return address;
}

/** Mounted behind the `/api` guards (server/routes.ts). */
export function registerOtherConsoles(app: Express): void {
  const consoles: OtherConsoles = { minotaur: addressIn(CONSOLE_ENV.minotaur), achilles: addressIn(CONSOLE_ENV.achilles) };
  const left = LEFT_BEHIND.filter((name) => set(name) !== "");
  if (left.length > 0) {
    console.warn(`[other consoles] Still set: ${left.join(", ")}. This console uses none of them any more. Take them out here, and withdraw each key at the product that gave it.`);
  }
  if (set(REPLICA_STOP_KEY_ENV) !== "" && left.some((name) => set(name) === set(REPLICA_STOP_KEY_ENV))) {
    console.warn(`[other consoles] ${REPLICA_STOP_KEY_ENV} holds the same key as one of those: give it a key that can only stop.`);
  }
  app.get("/api/other-consoles", (_req, res) => { res.json(consoles); });
}
