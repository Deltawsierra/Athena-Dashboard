/**
 * The two permissions of the chat assistant as Athena-Backend keeps them, beside this console's own yes and no
 * (server/permissions.ts). BOTH HAVE TO SAY YES, so off wins wherever the two differ:
 *
 *   the backend    the default, the lock, one customer's own setting, who, when and why. Asked right before each use.
 *   this console   for which endpoint and model a yes was given, since only this console knows them; and a no, which
 *                  holds from the press on whether or not the backend can be told.
 *
 * What cannot be read at the backend is off. Where no backend is connected, or it is a version that serves neither of the
 * two, this console's own switch decides alone, as it did.
 *
 * THE MOVE. What was said here before the backend kept it goes on holding, for exactly what it was said for, until it is
 * taken over once (`takeOver`): by an administrator's press, or before the first yes given on the Permissions page. After
 * that a yes that is only here counts no more. A no is taken over too.
 *
 * SAFETY: no Stop reads, awaits or passes through anything here.
 */
import { customerSchema, pageSchema, type PermissionDefault } from "@shared/scan-permissions";
import type * as assistant from "./assistant";
import { UUID } from "./assurance-records";
import { ControlPlaneUnavailable, isConfigured } from "./control-plane";
import {
  ASSISTANT_READS_ALERTS, ASSISTANT_READS_SUMMARY, EVERYWHERE, customerScope, lastNo, readPermission, setPermission, type PermissionStands,
} from "./permissions";
import { NotServed, ROOT, Refused, sent } from "./permissions-relay";
import { storage } from "./storage-unified";

/** What each is called at the backend. */
export const KEPT_AS: Record<string, string> = {
  [ASSISTANT_READS_ALERTS]: "assistant_reads_alerts",
  [ASSISTANT_READS_SUMMARY]: "assistant_told_results",
};
export const ownName = (id: string): string | null => Object.keys(KEPT_AS).find((name) => KEPT_AS[name] === id) ?? null;

const pathOf = (permission: string, customer: string | null) => customer === null
  ? `/api/assurance/scan-permissions/defaults/${KEPT_AS[permission]}/`
  : `/api/assurance/scan-permissions/customers/${customer}/${KEPT_AS[permission]}/`;
const scopeOf = (customer: string | null) => (customer === null ? EVERYWHERE : customerScope(customer));
const withCustomer = pageSchema.extend({ customer: customerSchema.optional() });

/** How it stands at the backend, asked now. */
export type Kept =
  | { by: "console" }
  | { by: "nobody"; because: string }
  | { by: "backend"; on: boolean; said: string; version: number; stored: boolean; ownSetting: boolean; mayTurnOn: boolean };

export async function askBackend(permission: string, customer: string | null): Promise<Kept> {
  if (!isConfigured()) return { by: "console" };
  try {
    const named = customer !== null && UUID.test(customer);
    const page = await sent(named ? `${ROOT}?customer=${customer}` : ROOT, withCustomer);
    const all = page.permissions.find((one) => one.id === KEPT_AS[permission]);
    if (all === undefined) return { by: "console" };
    const default_ = { on: all.on, said: all.on ? "On by default" : all.locked ? "Locked off." : "It is off on the Permissions page.", version: all.version, stored: all.stored };
    if (customer === null) return { by: "backend", ...default_, ownSetting: false, mayTurnOn: page.you.may_change_defaults && !all.locked };
    const own = page.customer?.permissions[KEPT_AS[permission]];
    if (own === undefined) return { by: "nobody", because: "Athena-Backend did not say how it stands for this customer, so it is off." };
    return {
      by: "backend", on: own.on, said: own.level === "default" ? default_.said : `${own.said}.`, version: own.version,
      stored: all.stored || own.version > 0, ownSetting: own.level === "customer", mayTurnOn: own.may_turn_on,
    };
  } catch (cause) {
    if (cause instanceof NotServed) return { by: "console" };
    if (cause instanceof Refused || cause instanceof ControlPlaneUnavailable) return { by: "nobody", because: `How it stands could not be read at Athena-Backend, so it is off (${cause.message}).` };
    throw cause;
  }
}

const TAKEN = (permission: string) => `${permission}.taken_over`;
/** Not readable counts as taken over: a yes that is only here then counts no more. */
const takenOver = async (permission: string): Promise<boolean> => {
  try {
    return (await storage.getPermissionChanges(TAKEN(permission), EVERYWHERE, 1)).length > 0;
  } catch {
    return true;
  }
};

export interface Stands extends PermissionStands { kept: Kept; /** It holds by what was said here before the backend kept it. */ before: boolean }

/** Whether it may be used now: the backend's answer and this console's own, and off wins. */
export async function standsNow(permission: string, customer: string | null, boundTo: string | null): Promise<Stands> {
  const kept = await askBackend(permission, customer);
  // Read after the backend answered: an off pressed while it was asked holds.
  const here = await readPermission(permission, scopeOf(customer), boundTo);
  const off = (because: string): Stands => ({ on: false, no: here.no, because, last: here.last, kept, before: false });
  if (kept.by === "console") return { ...here, kept, before: false };
  if (kept.by === "nobody") return off(kept.because);
  if (!kept.stored && !(await takenOver(permission))) return { ...here, kept, before: here.on };
  if (here.no) return off(here.because ?? "It was turned off here.");
  if (!kept.on) return off(kept.said);
  // Whose yes it is: the customer's own, or the one for all.
  const yes = customer === null || kept.ownSetting ? here : await readPermission(permission, EVERYWHERE, boundTo);
  return yes.on ? { ...here, on: true, because: null, kept, before: false }
    : off("Athena-Backend has it on, but nobody turned it on in this console for the endpoint and model that are set now.");
}

const MOST_WHY = 500;
const nameOf = async (user: string | null) => (user === null ? "this console" : (await storage.getUser(user))?.username ?? "an account that is gone");

/** What was said here before, stored at the backend once; whether this did it. Throws where it cannot be done; what is stored by then stays. */
export async function takeOver(permission: string, at: assistant.Endpoint | null): Promise<boolean> {
  if (await takenOver(permission)) return false;
  for (const one of await storage.getPermissionStates(permission)) {
    const customer = one.scope === EVERYWHERE ? null : one.scope.slice(customerScope("").length);
    const on = (await readPermission(permission, one.scope, at?.to.boundTo ?? null)).on;
    // With nothing stored there a default is off already, and a customer that is gone needs nothing.
    if (customer === null ? !on : !UUID.test(customer) || !(await storage.getClient(customer))) continue;
    const why = `Taken over from this console: turned ${on ? "on" : "off"} there by ${await nameOf(one.changedBy)} on ${one.at.toISOString().slice(0, 10)}${on && one.boundWords ? `, for ${one.boundWords}` : ""}`;
    try {
      await sent(pathOf(permission, customer), pageSchema, { version: 0, on, why: why.slice(0, MOST_WHY) });
    } catch (cause) {
      // Somebody said something there already, or it is locked off: that holds.
      if (!(cause instanceof Refused && ["changed_meanwhile", "nothing_changed", "locked"].includes(cause.code ?? ""))) throw cause;
    }
  }
  await setPermission(TAKEN(permission), EVERYWHERE, { on: true, by: null });
  return true;
}

/** A yes for exactly this endpoint and model: stored at the backend with the reason, and only then here. */
export async function sayYes(permission: string, customer: string | null, at: assistant.Endpoint, said: { why: string; by: string | null; version?: number }): Promise<void> {
  const words = `${at.model} at ${at.to.host}`, noBefore = lastNo(permission, scopeOf(customer));
  let kept = await askBackend(permission, customer);
  if (kept.by === "backend" && said.version !== undefined && said.version !== kept.version) {
    throw new Refused(409, "changed_meanwhile", "Somebody changed this meanwhile. Nothing was stored. Look at it again.");
  }
  if (await takeOver(permission, at)) kept = await askBackend(permission, customer);
  if (kept.by === "backend" && kept.on && !(await standsNow(permission, customer, at.to.boundTo)).on) {
    // It is on there and off here: the off is stored first, so that the history says it.
    await sent(pathOf(permission, customer), pageSchema, { on: false, why: "As it was turned off in this console" });
    kept = await askBackend(permission, customer);
  }
  if (kept.by !== "backend") throw new ControlPlaneUnavailable(kept.by === "nobody" ? kept.because : "Athena-Backend no longer serves this permission");
  const why = said.why.trim();
  await sent(pathOf(permission, customer), pageSchema, { on: true, version: kept.version, why: why === "" ? "" : `${why.slice(0, MOST_WHY - words.length - 8)} (for ${words})` });
  if (lastNo(permission, scopeOf(customer)) !== noBefore) throw new Refused(409, "turned_off_meanwhile", "Somebody turned it off in this console meanwhile, and that holds.");
  await setPermission(permission, scopeOf(customer), { on: true, by: said.by, boundTo: at.to.boundTo, boundWords: words });
}

/** A no that holds here already, passed on. Where the backend does not take it, it holds here all the same. */
export async function passOnTheNo(permission: string, customer: string | null): Promise<boolean> {
  try {
    const kept = await askBackend(permission, customer);
    if (kept.by !== "backend") return false;
    if (kept.on) await sent(pathOf(permission, customer), pageSchema, { on: false, why: "Turned off in the console" });
    return true;
  } catch (cause) {
    if (cause instanceof Refused || cause instanceof ControlPlaneUnavailable) return false;
    throw cause;
  }
}

/** The page's change of a default, or of one customer, that is no yes: this console's own no first, where it is one. */
export async function changeKept(permission: string, customer: string | null, at: assistant.Endpoint | null, by: string | null, asked: { on?: boolean | null; locked?: boolean; version: number }): Promise<void> {
  const takesAway = asked.on === false || asked.locked === true;
  if (asked.on === false) await setPermission(permission, scopeOf(customer), { on: false, by });
  let took = false;
  try {
    took = await takeOver(permission, at);
  } catch (cause) {
    // Nothing may keep an off or a lock from being stored. What was not taken over is off from then on.
    if (!takesAway) throw cause;
    console.error("[permissions] what was said here before was not taken over:", cause instanceof Error ? cause.message : cause);
  }
  // Taking over may have added the first version, and then the page's own is the one before it.
  const kept = took && asked.version === 0 ? await askBackend(permission, customer) : null;
  const version = kept?.by === "backend" ? kept.version : asked.version;
  try {
    await sent(pathOf(permission, customer), pageSchema, { ...asked, version });
  } catch (cause) {
    // Off there already: then the no of this console, stored above, was all there was to do.
    if (!(asked.on === false && cause instanceof Refused && cause.code === "nothing_changed")) throw cause;
  }
  // Back to normal: no yes of this customer's own, and no no either.
  if (asked.on === null) await setPermission(permission, scopeOf(customer), { on: true, by, because: "Back to normal" });
}

/** The page's entry of one of the two, with what only this console knows. */
export async function withOwn(one: PermissionDefault, sentence: string | null, at: assistant.Endpoint | null): Promise<PermissionDefault> {
  const permission = ownName(one.id);
  if (permission === null) return one;
  const boundTo = at?.to.boundTo ?? null;
  const [all, clients, taken] = await Promise.all([readPermission(permission, EVERYWHERE, boundTo), storage.getAllClients(), takenOver(permission)]);
  const names = new Map(clients.map((client) => [client.id, client.name]));
  const before = [];
  if (!taken && !one.stored) {
    for (const row of await storage.getPermissionStates(permission)) {
      const name = row.scope === EVERYWHERE ? "this installation" : names.get(row.scope.slice(customerScope("").length));
      if (name !== undefined && (await readPermission(permission, row.scope, boundTo)).on) before.push(name);
    }
  }
  const forAll = !taken && !one.stored ? all.on : one.on && all.on;
  return {
    ...one, on: forAll,
    customers: { ...one.customers, named: await Promise.all(one.customers.named.map(async (each) => ({
      ...each, name: names.get(each.uuid) ?? "a customer that is gone from this console",
      off_here: each.on && !(await readPermission(permission, customerScope(each.uuid), boundTo)).on,
    }))) },
    assistant: { goes: sentence, bound_to: boundTo, before, off_here: one.on && !forAll ? all.because ?? "It was turned off here." : null },
  };
}
