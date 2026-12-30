/**
 * The two things the chat assistant may be told, each behind a switch that is off until an administrator turns it on:
 *
 *   /api/assistant/deployment   the summary of this deployment (server/summary.ts), one switch for the installation
 *   /api/assistant/alerts       the alerts of one customer (server/assistant-alerts.ts), one switch for each, `customer`
 *
 *   GET        how it stands, where the text goes, and who turned it on or off
 *   POST /on   an administrator, for exactly the endpoint and model that were shown
 *   POST /off  anyone signed in; it holds from the press on, and the kill switch does not refuse it
 *
 * Both are permissions Athena-Backend keeps, with their default, lock and history on the Permissions page; this console's
 * own yes and no stand beside it and off wins (server/assistant-kept.ts). There a yes is the backend's to allow; where no
 * backend keeps them, an administrator of this console says it, as before. A yes is for one endpoint and one model:
 * another one ends it, for all, until somebody says yes again. An off holds here first, and is then passed on.
 *
 * SAFETY: no Stop reads, awaits or passes through anything here.
 */
import type { Request, RequestHandler, Response } from "express";
import type { SwitchState } from "@shared/assistant-alerts";
import { actor, asyncHandler, requireAdmin } from "./auth";
import * as assistant from "./assistant";
import { whereItGoes } from "./assistant-endpoint";
import { KEPT_AS, askBackend, passOnTheNo, sayYes, standsNow } from "./assistant-kept";
import { ControlPlaneUnavailable } from "./control-plane";
import {
  ASSISTANT_READS_ALERTS, ASSISTANT_READS_SUMMARY, EVERYWHERE, customerScope, permissionHistory, setPermission, turnOffWhereGivenForAnother,
} from "./permissions";
import { Refused } from "./permissions-relay";
import { storage } from "./storage-unified";

const ENDPOINT_CHANGED = "The endpoint or the model was changed.";

/** One of the two: what it is called on record, and whose it is in a request. */
interface Kind {
  permission: string;
  /** The first words of its lines in the activity log. */
  action: string;
  /** What leaves, as the page says it. */
  what: string;
  customers: boolean;
}
export const SUMMARY_SWITCH: Kind = { permission: ASSISTANT_READS_SUMMARY, action: "assistant_summary", what: "The summary of this deployment", customers: false };
export const ALERTS_SWITCH: Kind = { permission: ASSISTANT_READS_ALERTS, action: "assistant_alerts", what: "The text of the alerts", customers: true };
export const ASSISTANT_SWITCHES = [SUMMARY_SWITCH, ALERTS_SWITCH];
/** Where the text of one of them goes, by the name the backend keeps it under. */
export const sentenceOf = (id: string, at: assistant.Endpoint | null): string | null => {
  const kind = ASSISTANT_SWITCHES.find((one) => KEPT_AS[one.permission] === id);
  return kind === undefined || at === null ? null : whereItGoes(at.to, kind.what);
};

/** Every yes given for another endpoint or model ends, and says so in its history. Called at the start and after the connections are saved. */
export async function endWhereTheEndpointChanged(): Promise<void> {
  for (const { permission } of ASSISTANT_SWITCHES) {
    try {
      await turnOffWhereGivenForAnother(permission, assistant.endpoint()?.to.boundTo ?? null, ENDPOINT_CHANGED);
    } catch (cause) {
      // It stays off in this process all the same (server/permissions.ts).
      console.error("[assistant] the switches could not be written off after a change of the endpoint:", cause instanceof Error ? cause.message : cause);
    }
  }
}

/** Whether it may be told now, by the endpoint one request goes to. Asked right before each use. */
export const mayBeTold = (kind: Kind, customer: string | null, at: assistant.Endpoint) => standsNow(kind.permission, customer, at.to.boundTo);

export async function switchState(kind: Kind, customer: string | null): Promise<SwitchState> {
  const at = assistant.endpoint(), scope = customer === null ? EVERYWHERE : customerScope(customer);
  const [stands, rows, users] = await Promise.all([
    standsNow(kind.permission, customer, at?.to.boundTo ?? null),
    permissionHistory(kind.permission, scope).catch(() => null),
    storage.getAllUsers().catch(() => []),
  ]);
  const names = new Map(users.map((one) => [one.id, one.username]));
  return {
    on: stands.on, because: stands.because, kept: stands.kept.by, before: stands.before,
    mayTurnOn: stands.kept.by === "backend" ? stands.kept.mayTurnOn : null,
    goes: at === null ? null : { host: at.to.host, model: at.model, place: at.to.place, sentence: whereItGoes(at.to, kind.what), boundTo: at.to.boundTo },
    history: rows === null ? null : rows.map((one) => ({
      on: one.allowed && one.boundTo !== null, normal: one.allowed && one.boundTo === null, at: one.at.toISOString(), because: one.because, goes: one.boundWords,
      by: one.changedBy === null ? null : names.get(one.changedBy) ?? "an account that is gone",
    })),
  };
}

/** Whose switch a request means: a customer's by `customer`, or the installation's. */
const saidCustomer = (from: unknown): string | null => {
  const said = (from as { customer?: unknown } | null | undefined)?.customer;
  return typeof said === "string" && said !== "" && said.length <= 200 ? said : null;
};
const noCustomer = (res: Response) => void res.status(404).json({ message: "Client not found" });

/** Who may say yes: the backend judges it where it keeps the switch, and an administrator of this console says it where none does. */
export const mayTurnOn = (kind: Kind): RequestHandler => (req, res, next) => {
  askBackend(kind.permission, null).then((kept) => (kept.by === "backend" ? next() : requireAdmin(req, res, next)), next);
};

/** Behind mayTurnOn. The page sends back what it showed: a yes is to that and to nothing that came since. */
export const turnOnHandler = (kind: Kind) => asyncHandler(async (req: Request, res: Response) => {
  const customer = kind.customers ? saidCustomer(req.body) : null;
  if (kind.customers && (customer === null || !(await storage.getClient(customer)))) return noCustomer(res);
  const at = assistant.endpoint();
  if (at === null) return void res.status(409).json({ error: "No assistant is set, so there is nothing to turn on." });
  if (at.to.boundTo !== req.body?.boundTo) return void res.status(409).json({ error: "The endpoint or the model changed since this page was read. Nothing was turned on. Read where the text goes, and press again." });
  await turnOffWhereGivenForAnother(kind.permission, at.to.boundTo, ENDPOINT_CHANGED);
  const kept = await askBackend(kind.permission, customer);
  if (kept.by === "nobody") return void res.status(503).json({ error: `${kept.because} Nothing was turned on.` });
  const line = { action: `${kind.action}_on`, ...entityOf(customer), details: { host: at.to.host, model: at.model, place: at.to.place }, ...actor(req) };
  if (kept.by === "backend") {
    try {
      await sayYes(kind.permission, customer, at, { why: typeof req.body?.why === "string" ? req.body.why : "", by: actor(req).userId });
    } catch (cause) {
      if (cause instanceof Refused) return void res.status(cause.status).json({ error: cause.message, code: cause.code });
      if (cause instanceof ControlPlaneUnavailable) return void res.status(503).json({ error: `It was not turned on: ${cause.message}` });
      throw cause;
    }
    await storage.createActivityLog(line);
    return void res.json({ on: true });
  }
  // The log first: a yes that is not on record is not given.
  await storage.createActivityLog(line);
  const scope = customer === null ? EVERYWHERE : customerScope(customer);
  await setPermission(kind.permission, scope, { on: true, by: actor(req).userId, boundTo: at.to.boundTo, boundWords: `${at.model} at ${at.to.host}` });
  res.json({ on: true });
});

export const turnOffHandler = (kind: Kind) => asyncHandler(async (req: Request, res: Response) => {
  const customer = kind.customers ? saidCustomer(req.body) : null;
  if (kind.customers && customer === null) return noCustomer(res);
  // Held in this process before anything is read or awaited (server/permissions.ts).
  try {
    await setPermission(kind.permission, customer === null ? EVERYWHERE : customerScope(customer), { on: false, by: actor(req).userId });
  } catch (cause) {
    console.error("[assistant] a switch was turned off and could not be written:", cause instanceof Error ? cause.message : cause);
    return void res.status(500).json({ error: "It is off now. That could not be written down, so it may be on again after this dashboard starts anew. Press again." });
  }
  await storage.createActivityLog({ action: `${kind.action}_off`, ...entityOf(customer), details: null, ...actor(req) });
  // It holds by now, whatever the backend says.
  res.json({ on: false, passedOn: await passOnTheNo(kind.permission, customer) });
});

const entityOf = (customer: string | null) => ({ entityType: customer === null ? "assistant" : "client", entityId: customer });

// ---------------------------------------------------------------- the summary's own

/** What is kept with an answer: whether the summary went with its question. An answer from before this was kept has none, and had it. */
export const toldWith = (deployment: boolean) => ({ about: "deployment", told: deployment });
const madeWithNothing = (message: { attachments: unknown }): boolean => {
  const said = message.attachments as { about?: unknown; told?: unknown } | null | undefined;
  return said?.about === "deployment" && said.told === false;
};

/**
 * The part of a conversation that holds nothing of the deployment from the summary: what follows the last answer that was
 * made with it. While the summary is off, an older answer would carry it out all the same.
 */
export function sinceTheSummary<T extends { sender: string; attachments: unknown }>(history: T[]): T[] {
  const last = history.map((one) => one.sender === "ai" && !madeWithNothing(one)).lastIndexOf(true);
  return history.slice(last + 1);
}

export const summarySwitchHandler = asyncHandler(async (_req, res) => {
  const stands = await switchState(SUMMARY_SWITCH, null);
  // Said until somebody decides: it went with every message before there was a switch.
  const undecided = !stands.on && stands.history !== null && stands.history.length === 0;
  const sentBefore = undecided && (await storage.getAllChatMessages()).some((one) => one.sender === "ai" && (one.attachments as { about?: unknown } | null)?.about === undefined);
  res.json({ ...stands, sentBefore });
});
