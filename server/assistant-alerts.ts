/**
 * The chat assistant and a customer's alerts: a question about those of one customer and one time.
 *
 *   GET  /api/assistant/alerts?customer=   the customer's switch (server/assistant-switches.ts), and the last measurement
 *   POST /api/assistant/alerts/ask         a question; the server chooses the alerts from the plain fields of the page
 *
 * Nothing is sent unless the customer's switch is on. The alerts are the findings on this console's record: the only
 * records here that name a customer, a severity and a time. Cleaning, stand-ins and the frame are server/alert-text.ts.
 *
 * WHAT IS KEPT: the question and the answer in the conversation, as ever, and with each the customer, the time, the
 * counts, the ids of the alerts sent and a digest of the lines as sent. No second copy of an alert's text is kept: the
 * page's names and the way back from the stand-ins are worked out from the record when the conversation is read. The
 * activity log holds the same without the texts, so that a person who deletes their conversation does not delete that.
 * It is written before anything is sent, and where it cannot be written nothing is sent.
 *
 * An answer about alerts never goes back to the assistant with a later message: it was made from one customer's alerts,
 * and the next message may be about another, or come after the switch was turned off (`isAboutAlerts`, server/routes.ts).
 *
 * SAFETY: the assistant has no tools and changes nothing. No Stop reads, awaits or passes through anything here.
 */
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { AIChatMessage, Client } from "@shared/schema";
import type { AlertsBeside, AlertsSwitch, Measured, NamedAlert } from "@shared/assistant-alerts";
import { actor, asyncHandler } from "./auth";
import * as assistant from "./assistant";
import {
  INSTRUCTIONS_DIGEST, MOST_NAMED, RATINGS, blackOut, callsItQuiet, compose, countsOf, highestOf, messagesOf, newMark, notNamed, pick, plainAnswer, ratingOf, tidy,
  type About, type AlertRow,
} from "./alert-text";
import { ALERTS_SWITCH, mayBeTold, switchState } from "./assistant-switches";
import { resolveDbPath } from "./db-report";
import { customerScope } from "./permissions";
import { storage } from "./storage-unified";

// ---------------------------------------------------------------- what is kept with a question and its answer

const count = z.number().int().min(0);
const kept = z.object({
  about: z.literal("alerts"),
  customer: z.object({ id: z.string(), name: z.string() }),
  from: z.string(), until: z.string(), severity: z.enum([...RATINGS, "any"]),
  total: count, counts: z.object(Object.fromEntries(RATINGS.map((one) => [one, count])) as Record<(typeof RATINGS)[number], typeof count>),
  sent: z.array(z.string()), digest: z.string(), host: z.string(), model: z.string(),
  /** The highest that are named, and how many there are of that rating. */
  highest: z.array(z.string()), highestTotal: count,
  answers: z.string().nullable(), notMentioned: z.array(z.string()), quiet: z.boolean(),
});
type Kept = z.infer<typeof kept>;

/** Whether a message of the conversation is a question about alerts or an answer to one. */
export const isAboutAlerts = (message: Pick<AIChatMessage, "attachments">): boolean =>
  (message.attachments as { about?: unknown } | null | undefined)?.about === "alerts";

// ---------------------------------------------------------------- the last measurement

export const measuredFile = (): string => path.join(path.dirname(resolveDbPath()), "assistant-bench", "alerts.json");
const outcome = z.object({ asked: count, followed: count, leftOut: count, calledHarmless: count, noAnswer: count });
const measurement = z.object({ at: z.string().datetime(), cases: count, hidden: outcome, plain: outcome, instructions: z.string() });

/** What the bench wrote beside the database for exactly this endpoint and model; null when it holds none, or cannot be read. */
async function measuredWith(boundTo: string): Promise<Measured | null> {
  try {
    if (process.env.ATHENA_DB_PATH === ":memory:" || (await stat(measuredFile())).size > 1024 * 1024) return null;
    const all = JSON.parse(await readFile(measuredFile(), "utf8")) as Record<string, unknown>;
    const { instructions, ...rest } = measurement.parse(Object.hasOwn(all, boundTo) ? all[boundTo] : null);
    return { ...rest, sameInstructions: instructions === INSTRUCTIONS_DIGEST };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the switch, as its page reads it

const clientOf = async (id: unknown): Promise<Client | undefined> => (typeof id === "string" && id !== "" ? storage.getClient(id) : undefined);
const NO_CUSTOMER = { message: "Client not found" };

export const switchHandler = asyncHandler(async (req, res) => {
  const client = await clientOf(req.query.customer), at = assistant.endpoint();
  if (!client) return void res.status(404).json(NO_CUSTOMER);
  const [stands, measured] = await Promise.all([switchState(ALERTS_SWITCH, customerScope(client.id)), at === null ? null : measuredWith(at.to.boundTo)]);
  res.json({ ...stands, customer: { id: client.id, name: client.name }, measured } satisfies AlertsSwitch);
});

// ---------------------------------------------------------------- a question

async function aboutOf(client: Client): Promise<About> {
  const sites = await storage.getSitesByClient(client.id);
  const hostOf = (url: string) => { try { return new URL(url.includes("://") ? url : `https://${url}`).hostname; } catch { return null; } };
  return { id: client.id, names: [client.name, client.company, client.phone], hosts: sites.map((one) => hostOf(one.url)) };
}

const question = z.object({
  customer: z.string(), question: z.string().trim().min(1).max(4_000),
  from: z.coerce.date(), until: z.coerce.date(), severity: z.enum([...RATINGS, "any"]).default("any"),
}).refine((one) => one.from < one.until, { message: "The time has to end after it begins." });

export const askHandler = asyncHandler(async (req, res) => {
  const said = question.parse(req.body), who = actor(req);
  const client = await clientOf(said.customer);
  if (!client) return void res.status(404).json(NO_CUSTOMER);
  if (who.userId === null) return void res.status(403).json({ error: "Only a person with an account asks about alerts." });
  const at = assistant.endpoint();
  if (at === null) return void res.status(409).json({ error: "No assistant is set. Nothing was sent." });
  const scope = customerScope(client.id), may = () => mayBeTold(ALERTS_SWITCH, scope, at);
  const refuse = (because: string | null) => void res.status(403).json({ error: `The assistant may not read the alerts of ${client.name}. ${because ?? ""} Nothing was sent.` });
  const first = await may();
  if (!first.on) return refuse(first.because);

  const [rows, about] = await Promise.all([storage.getFindingsByClient(client.id), aboutOf(client)]);
  const picked = pick(rows as AlertRow[], said), counts = countsOf(picked), highest = highestOf(picked);
  if (picked.length === 0) {
    return void res.json({ message: null, reply: null, error: "Athena holds no alert of this customer for this time and severity, so nothing was sent. That none is on record does not say that nothing happened." });
  }
  const sent = compose(picked, said.question, about);
  const record: Kept = {
    about: "alerts", customer: { id: client.id, name: client.name }, from: said.from.toISOString(), until: said.until.toISOString(), severity: said.severity,
    total: picked.length, counts, sent: sent.ids, digest: sent.digest, host: at.to.host, model: at.model,
    highest: highest.slice(0, MOST_NAMED).map((one) => one.id), highestTotal: highest.length, answers: null, notMentioned: [], quiet: false,
  };
  const message = await storage.createChatMessage({ userId: who.userId, message: said.question, sender: "user", attachments: record });
  const { customer: _customer, about: _about, answers: _answers, notMentioned: _not, quiet: _quiet, ...logged } = record;
  await storage.createActivityLog({ action: "assistant_sent_alerts", entityType: "client", entityId: client.id, details: { question: message.id, ...logged }, ...who });

  // Asked again after everything that took time: an off pressed meanwhile holds.
  const last = await may();
  if (!last.on) {
    await storage.deleteChatMessage(message.id);
    await storage.createActivityLog({ action: "assistant_alerts_not_sent", entityType: "client", entityId: client.id, details: { question: message.id }, ...who });
    return refuse(last.because);
  }
  let text: string;
  try {
    text = plainAnswer(await assistant.complete(messagesOf(sent, said, picked.length, counts, newMark()), at));
    if (text === "") throw new assistant.AssistantUnavailable("the assistant returned nothing this app could read as a reply");
  } catch (cause) {
    if (!(cause instanceof assistant.AssistantUnavailable)) throw cause;
    return void res.status(201).json({ message, reply: null, error: cause.message });
  }
  const answer = await storage.createChatMessage({
    userId: who.userId, message: text, sender: "ai",
    attachments: { ...record, answers: message.id, notMentioned: notNamed(text, highest, sent.ids), quiet: callsItQuiet(text, counts) } satisfies Kept,
  });
  await storage.createActivityLog({
    action: "assistant_answered_alerts", entityType: "client", entityId: client.id,
    details: { question: message.id, answer: answer.id, host: at.to.host, model: at.model, answerDigest: createHash("sha256").update(text).digest("hex") }, ...who,
  });
  res.status(201).json({ message, reply: answer });
});

// ---------------------------------------------------------------- the conversation, as its page reads it

/** Each message about alerts with what stands beside it. A customer's findings are read once; where they cannot be, the counts stand and the names do not. */
export async function withAlertsBeside(messages: AIChatMessage[]): Promise<(AIChatMessage & { alerts?: AlertsBeside })[]> {
  const read = new Map<string, Promise<{ rows: Map<string, AlertRow>; about: About } | null>>();
  const recordOf = (id: string) => {
    if (!read.has(id)) {
      read.set(id, (async () => {
        const [client, rows] = await Promise.all([storage.getClient(id), storage.getFindingsByClient(id)]);
        return client ? { rows: new Map((rows as AlertRow[]).map((one) => [one.id, one])), about: await aboutOf(client) } : null;
      })().catch(() => null));
    }
    return read.get(id)!;
  };
  const questions = new Map(messages.map((one) => [one.id, one.message]));
  return Promise.all(messages.map(async (message) => {
    const said = isAboutAlerts(message) ? kept.safeParse(message.attachments) : null;
    if (!said?.success) return message;
    const one = said.data, held = await recordOf(one.customer.id);
    const sent = one.sent.map((id) => held?.rows.get(id)).filter((row) => row !== undefined);
    const asked = one.answers === null ? message.message : questions.get(one.answers) ?? "";
    const named = one.highest.map((id): NamedAlert => {
      const row = held?.rows.get(id);
      const place = row && [row.endpoint, row.target, row.header].find((part) => part);
      const words = (text: string) => blackOut(tidy(text)).replace(/\s+/g, " ").slice(0, 160);
      return {
        id, severity: row ? ratingOf(row.severity) : "not rated", href: `/risks?client=${encodeURIComponent(one.customer.id)}&finding=${encodeURIComponent(id)}`,
        name: row ? words(row.type).replace(/_/g, " ") + (place ? ` at ${words(place)}` : "") : "an alert that is no longer on record",
      };
    });
    const alerts: AlertsBeside = {
      customer: one.customer.name, from: one.from, until: one.until, severity: one.severity, total: one.total, counts: one.counts, sent: one.sent.length,
      host: one.host, model: one.model, answers: one.answers, highest: named, more: one.highestTotal - one.highest.length,
      notMentioned: one.notMentioned, quiet: one.quiet,
      standIns: held === null || message.sender !== "ai" ? {} : Object.fromEntries(compose(sent, asked, held.about).standIns),
    };
    return { ...message, alerts };
  }));
}
