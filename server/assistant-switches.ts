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
 * Both are permissions of server/permissions.ts, and a page of permissions uses that store or these routes. A yes is for
 * one endpoint and one model: another one ends it, for all, until an administrator says yes again.
 *
 * SAFETY: no Stop reads, awaits or passes through anything here.
 */
import type { Request, Response } from "express";
import type { SwitchState } from "@shared/assistant-alerts";
import { actor, asyncHandler } from "./auth";
import * as assistant from "./assistant";
import { whereItGoes } from "./assistant-endpoint";
import {
  ASSISTANT_READS_ALERTS, ASSISTANT_READS_SUMMARY, EVERYWHERE, customerScope, permissionHistory, readPermission, setPermission, turnOffWhereGivenForAnother,
} from "./permissions";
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

/** Every yes given for another endpoint or model ends, and says so in its history. Called at the start and after the connections are saved. */
export async function endWhereTheEndpointChanged(): Promise<void> {
  for (const { permission } of [SUMMARY_SWITCH, ALERTS_SWITCH]) {
    try {
      await turnOffWhereGivenForAnother(permission, assistant.endpoint()?.to.boundTo ?? null, ENDPOINT_CHANGED);
    } catch (cause) {
      // It stays off in this process all the same (server/permissions.ts).
      console.error("[assistant] the switches could not be written off after a change of the endpoint:", cause instanceof Error ? cause.message : cause);
    }
  }
}

/** Whether it may be told now, by the endpoint one request goes to. */
export const mayBeTold = (kind: Kind, scope: string, at: assistant.Endpoint) => readPermission(kind.permission, scope, at.to.boundTo);

export async function switchState(kind: Kind, scope: string): Promise<SwitchState> {
  const at = assistant.endpoint();
  const [stands, rows, users] = await Promise.all([
    readPermission(kind.permission, scope, at?.to.boundTo ?? null),
    permissionHistory(kind.permission, scope).catch(() => null),
    storage.getAllUsers().catch(() => []),
  ]);
  const names = new Map(users.map((one) => [one.id, one.username]));
  return {
    on: stands.on, because: stands.because,
    goes: at === null ? null : { host: at.to.host, model: at.model, place: at.to.place, sentence: whereItGoes(at.to, kind.what), boundTo: at.to.boundTo },
    history: rows === null ? null : rows.map((one) => ({
      on: one.allowed, at: one.at.toISOString(), because: one.because, goes: one.boundWords,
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

/** Behind requireAdmin. The page sends back what it showed: a yes is to that and to nothing that came since. */
export const turnOnHandler = (kind: Kind) => asyncHandler(async (req: Request, res: Response) => {
  const customer = kind.customers ? saidCustomer(req.body) : null;
  if (kind.customers && (customer === null || !(await storage.getClient(customer)))) return noCustomer(res);
  const at = assistant.endpoint();
  if (at === null) return void res.status(409).json({ error: "No assistant is set, so there is nothing to turn on." });
  if (at.to.boundTo !== req.body?.boundTo) return void res.status(409).json({ error: "The endpoint or the model changed since this page was read. Nothing was turned on. Read where the text goes, and press again." });
  await turnOffWhereGivenForAnother(kind.permission, at.to.boundTo, ENDPOINT_CHANGED);
  // The log first: a yes that is not on record is not given.
  await storage.createActivityLog({ action: `${kind.action}_on`, ...entityOf(customer), details: { host: at.to.host, model: at.model, place: at.to.place }, ...actor(req) });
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
  res.json({ on: false });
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
  const stands = await switchState(SUMMARY_SWITCH, EVERYWHERE);
  // Said until somebody decides: it went with every message before there was a switch.
  const undecided = stands.history !== null && stands.history.length === 0;
  const sentBefore = undecided && (await storage.getAllChatMessages()).some((one) => one.sender === "ai" && (one.attachments as { about?: unknown } | null)?.about === undefined);
  res.json({ ...stands, sentBefore });
});
