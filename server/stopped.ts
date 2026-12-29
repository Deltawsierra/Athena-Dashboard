/**
 * GET /api/stopped: what stands stopped from this console, for the line under the bar of every page
 * (shared/stopped.ts). The kill switch, with when and by whom, and the stops of Achilles sent from here.
 *
 * CHEAP: memory, the switch's own row and one account's name. It asks Athena-Backend nothing: which deployments are
 * paused is that record's, read by each person as themselves (client/src/components/HeldLine.tsx).
 *
 * SAFETY: this is no stop and on no stop's path. The store is waited for WITHIN_MS and no longer, and a switch
 * that could not be read is "not read", never "not engaged".
 */
import type { AIControlSetting } from "@shared/schema";
import type { KillSwitchStands, Stopped } from "@shared/stopped";
import type { ProductStops } from "@shared/product-stops";
import { rowEngaged } from "@shared/kill-switch-flag";
import { storage } from "./storage-unified";

const WITHIN_MS = 1_500;

/** The first press since the switch was last off, as this process saw it; null: none. */
export interface FirstPress { at: Date; userId: string | null }

function inTime<T>(read: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, refuse) => { timer = setTimeout(() => refuse(new Error("this server's own store did not answer in time")), WITHIN_MS); });
  return Promise.race([read, late]).finally(() => clearTimeout(timer));
}

async function nameOf(userId: string | null): Promise<string | null> {
  if (userId === null) return null;
  // A name that cannot be read costs the name, not the line.
  return inTime(storage.getUser(userId)).then((user) => user?.username ?? null, () => null);
}

async function killSwitchStands(press: FirstPress | null, engagedInMemory: boolean): Promise<KillSwitchStands> {
  if (engagedInMemory && press !== null) return { state: "engaged", at: press.at.toISOString(), atIs: "pressed", by: await nameOf(press.userId) };
  let row: AIControlSetting | null | undefined;
  try {
    row = await inTime(storage.getAIControlSettings());
  } catch (cause) {
    return { state: "not_read", why: cause instanceof Error ? cause.message : String(cause) };
  }
  if (!engagedInMemory && !rowEngaged(row)) return { state: "not_engaged" };
  if (press !== null) return { state: "engaged", at: press.at.toISOString(), atIs: "pressed", by: await nameOf(press.userId) };
  const at = row?.lastModifiedAt;
  return { state: "engaged", at: at instanceof Date && !Number.isNaN(at.getTime()) ? at.toISOString() : null, atIs: "last_changed", by: await nameOf(row?.lastModifiedBy ?? null) };
}

export async function stoppedNow({ press, engagedInMemory, products, deployments }: {
  press: FirstPress | null; engagedInMemory: boolean; products: ProductStops; deployments: boolean;
}): Promise<Stopped> {
  const killSwitch = await killSwitchStands(press, engagedInMemory);
  return {
    readAt: new Date().toISOString(), killSwitch, deployments,
    achilles: products.achilles.customers.flatMap(({ customer, notSetUp, last }) => (
      notSetUp !== null || last === null || last.state === "refused" ? [] : [{ customer, state: last.state, since: last.since, pressedAt: last.pressedAt }])),
  };
}
