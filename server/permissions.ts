/**
 * What this console was allowed to do, for whom, by whom and when: one store, off unless somebody said yes.
 *
 * A permission has a name and a scope: the whole installation, `all`, or one customer, `customer:<id>`. A page of
 * permissions for everything would use the same three functions and the same rows, with more names, and with one scan's
 * own as `scan:<id>`, read from the narrowest that has a row to the widest. Nothing here reads a wider scope by itself:
 * a row for `all` turns no customer's on.
 *
 *   readPermission      how it stands
 *   setPermission       yes or no, with who said it
 *   permissionHistory   every yes and no before it, newest first
 *
 * OFF IS THE ANSWER whenever there is no row, the store cannot be read, or the yes was given for something else than
 * what is there now (`boundTo`: for the assistant, its endpoint and model). A yes that is bound to nothing is none: it
 * only ends a no. What Athena-Backend keeps of the assistant's two is asked beside this (server/assistant-kept.ts). A no holds in this process from the press on,
 * before it is written, and still holds if it cannot be written.
 *
 * It decides nothing about who may say yes: the route does (server/assistant-switches.ts). It knows no Stop, and no Stop
 * reads it or waits for it.
 */
import type { PermissionChange } from "@shared/schema";
import { storage } from "./storage-unified";

/** The chat assistant may read the alerts of one customer; and may be told the summary of this deployment. */
export const ASSISTANT_READS_ALERTS = "assistant_reads_alerts";
export const ASSISTANT_READS_SUMMARY = "assistant_reads_summary";
/** Athena may speak with character on this console's pages (server/athena-voice.ts, where only a no counts). */
export const ATHENA_WITH_CHARACTER = "athena_speaks_with_character";
/** The scope of the whole installation, and of one customer. */
export const EVERYWHERE = "all";
export const customerScope = (id: string): string => `customer:${id}`;

const HISTORY_MOST = 50;

export interface PermissionStands {
  on: boolean;
  /** Somebody said no and nobody yes since, or it cannot be known: off whatever is said elsewhere. */
  no: boolean;
  /** Why it is off, or null. */
  because: string | null;
  /** The newest row, where one could be read. */
  last: PermissionChange | null;
}

/** A no that is not written yet, by permission and scope, with the press it came from; and a permission off as a whole. */
const held = new Map<string, number>();
const heldWhole = new Set<string>();
let presses = 0;
/** The last no of each, by its press. */
const saidNo = new Map<string, number>();
export const lastNo = (permission: string, scope: string): number => saidNo.get(keyOf(permission, scope)) ?? 0;
const keyOf = (permission: string, scope: string) => `${permission} ${scope}`;

/** Writes go one after another, in the order they were pressed: the newest row is the last press. */
let line: Promise<unknown> = Promise.resolve();
function inLine<T>(step: () => Promise<T>): Promise<T> {
  const next = line.then(step, step);
  line = next.catch(() => undefined);
  return next;
}

export async function readPermission(permission: string, scope: string, boundTo: string | null): Promise<PermissionStands> {
  let last: PermissionChange | null;
  try {
    last = (await storage.getPermissionChanges(permission, scope, 1))[0] ?? null;
  } catch (cause) {
    console.error("[permissions] could not be read, so it is off:", cause instanceof Error ? cause.message : cause);
    return { on: false, no: true, because: "How it stands could not be read, so it is off.", last: null };
  }
  const off = (because: string, no = false): PermissionStands => ({ on: false, no, because, last });
  if (held.has(keyOf(permission, scope))) return off("It was turned off.", true);
  if (last === null) return off("Nobody has turned it on.");
  if (!last.allowed) return off(last.because ?? "It was turned off.", true);
  if (heldWhole.has(permission) || boundTo === null || last.boundTo !== boundTo) return off("The endpoint or the model is another than the one it was turned on for.");
  return { on: true, no: false, because: null, last };
}

export interface Said {
  on: boolean;
  by: string | null;
  /** What a yes is for. A no needs none. */
  boundTo?: string | null;
  boundWords?: string | null;
  because?: string | null;
}

export async function setPermission(permission: string, scope: string, said: Said): Promise<void> {
  const key = keyOf(permission, scope);
  const mine = ++presses;
  if (!said.on) {
    held.set(key, mine);
    saidNo.set(key, mine);
  }
  const before = held.get(key);
  await inLine(() => storage.addPermissionChange({
    permission, scope, allowed: said.on, boundTo: said.boundTo ?? null, boundWords: said.boundWords ?? null,
    changedBy: said.by, because: said.because ?? null,
  }));
  // Written. A no pressed since then has a hold of its own, which stays.
  if (held.get(key) === before) held.delete(key);
}

/** Every yes of this permission that was given for something else is turned off, and a row says so. */
export async function turnOffWhereGivenForAnother(permission: string, boundTo: string | null, because: string): Promise<number> {
  heldWhole.add(permission);
  const others = (await storage.getPermissionStates(permission)).filter((one) => one.allowed && one.boundTo !== null && one.boundTo !== boundTo);
  for (const one of others) await setPermission(permission, one.scope, { on: false, by: null, boundTo, because });
  heldWhole.delete(permission);
  return others.length;
}

export const permissionHistory = (permission: string, scope: string): Promise<PermissionChange[]> =>
  storage.getPermissionChanges(permission, scope, HISTORY_MOST);
