/**
 * The client for the assistant behind the chat screen.
 *
 * What this replaced: the page picked one of five strings written into its
 * own source, at random, and wrote it into the database as an AI message.
 *
 *   const responses = ["I'm analyzing the security data you provided…", …];
 *   sendMutation.mutate({ message: responses[Math.floor(Math.random() * 5)],
 *                         sender: "ai" });
 *
 * That is worse than the fake progress bar it sits next to, for two reasons.
 * The lie is persisted -- it goes into the chat history and stays there, so
 * afterwards nobody can tell which messages an assistant produced and which
 * the app invented. And it repeats: three messages in, the same sentence
 * comes back.
 *
 * So this talks to an OpenAI-compatible endpoint, and when there is not one
 * it says so and answers nothing. The same shape as server/engine.ts, on
 * purpose: there should be one way this app talks to something outside
 * itself, and one way it behaves when that thing is absent.
 */

import * as settings from "./settings";
import { MAX_ERROR_ANSWER_BYTES, bodyOf, tooLargeWords } from "./answer-body";
import { fetchWithin } from "./same-address";
import { withoutTrailingSlashes } from "@shared/trim";
import { COMPLETION } from "./alert-text";
import { destinationOf, type Destination } from "./assistant-endpoint";
import { promptWithNothing, systemPrompt } from "./assistant-words";
import type { Voice } from "@shared/athena-words";

export { promptWithNothing, systemPrompt };

const ASSISTANT_URL = settings.FIELDS.assistantUrl.env;
const ASSISTANT_KEY = settings.FIELDS.assistantKey.env;

/** How long one completion may take before the operator gets an answer. */
const TIMEOUT_MS = 45_000;

/** The most of an error body we will quote back into a browser. */
const MAX_ERROR_BODY = 500;

/**
 * How much of the conversation goes back with each turn.
 *
 * Bounded because the history is unbounded: a chat somebody has been using
 * for a month would otherwise grow the request until the endpoint refused it,
 * and the failure would arrive as a wall of provider JSON.
 */
const MAX_HISTORY = 20;

/** A reply longer than this is not an answer, it is a runaway. */
const MAX_REPLY_CHARS = 4_000;

export class AssistantUnavailable extends Error {}

export interface AssistantStatus {
  configured: boolean;
  reachable: boolean;
  model: string | null;
  detail: string;
}

export interface Turn {
  role: "system" | "user" | "assistant";
  content: string;
}

function baseUrl(): string | null {
  // Through settings, for the same reason engine.ts is: a packaged build has
  // no shell, so the settings screen has to be able to reach this.
  const raw = settings.get("assistantUrl");
  return raw ? withoutTrailingSlashes(raw) : null;
}

function model(): string {
  return settings.get("assistantModel") || "gpt-4o-mini";
}

export function isConfigured(): boolean {
  return baseUrl() !== null;
}

/** The endpoint, the model and the key as they are at this moment, for one request that must go to exactly what was asked about. */
export interface Endpoint { url: string; model: string; key: string | null; to: Destination }
export function endpoint(): Endpoint | null {
  const url = baseUrl();
  const to = url === null ? null : destinationOf(url, model());
  return url === null || to === null ? null : { url, model: model(), key: settings.get("assistantKey") || null, to };
}

async function body(response: Response): Promise<string> {
  try {
    return (await bodyOf(response, MAX_ERROR_ANSWER_BYTES)).text.slice(0, MAX_ERROR_BODY);
  } catch {
    return "";
  }
}

async function call(path: string, init?: RequestInit, at?: Endpoint): Promise<Response> {
  const base = at?.url ?? baseUrl();
  if (!base) {
    throw new AssistantUnavailable(
      `no assistant is configured; set an OpenAI-compatible endpoint on the ` +
        `Settings screen, or ${ASSISTANT_URL} and ${ASSISTANT_KEY} in the ` +
        `environment`,
    );
  }
  const key = at ? at.key : settings.get("assistantKey");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // The conversation, and the summary of this deployment that goes with it, are for the endpoint configured and for
    // nobody it points to: fetch posted them wherever a 307 or a 308 did.
    return await fetchWithin(new URL(`${base}${path}`), {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    }, (status, to) => new AssistantUnavailable(
      `the assistant's endpoint at ${base} answered ${status}, to another address, ${to.origin}: nothing of the conversation was sent there. ` +
        `Set the endpoint, on the Settings screen or in ${ASSISTANT_URL}, to the address the assistant itself answers at`,
    ));
  } catch (cause) {
    if (cause instanceof AssistantUnavailable) throw cause;
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new AssistantUnavailable(`could not reach the assistant: ${why}`);
  } finally {
    clearTimeout(timer);
  }
}

export async function status(): Promise<AssistantStatus> {
  if (!isConfigured()) {
    return {
      configured: false,
      reachable: false,
      model: null,
      detail:
        `no assistant is configured, so this screen keeps a record of what you ` +
        `type and answers nothing. Set an OpenAI-compatible endpoint on the ` +
        `Settings screen, or ${ASSISTANT_URL} and ${ASSISTANT_KEY} in the ` +
        `environment.`,
    };
  }
  // Deliberately not a live probe. A completions endpoint has no free health
  // check -- asking one costs a request and a token bill on every page load --
  // so this reports what is configured and lets the first message find out
  // whether it answers. The failure, when it comes, is shown in full.
  return {
    configured: true,
    reachable: true,
    model: model(),
    detail: `messages are sent to the configured endpoint as ${model()}`,
  };
}

/**
 * One turn. Returns the assistant's reply, or raises.
 *
 * Raising rather than returning a placeholder is the whole point: there is no
 * string this can return that is honest when the endpoint did not answer.
 *
 * `voice`: the position of the dial that holds for whoever asks (server/athena-voice.ts voiceFor). Left out, it is plain.
 */
export async function reply(history: Turn[], context: string | null, at?: Endpoint, voice: Voice = "plain"): Promise<string> {
  return complete([context === null ? promptWithNothing(voice) : systemPrompt(context, voice), ...history.slice(-MAX_HISTORY)], at);
}

/**
 * One completion. The request names no tool and has no field for one, and of the answer only its text is read: whatever
 * else a model sends back is not looked at.
 */
export async function complete(messages: Turn[], at?: Endpoint): Promise<string> {
  const response = await call("/chat/completions", {
    method: "POST",
    body: JSON.stringify({ model: at?.model ?? model(), messages, ...COMPLETION }),
  }, at);

  if (!response.ok) {
    throw new AssistantUnavailable(
      `the assistant answered ${response.status}: ${await body(response)}`,
    );
  }

  const read = await bodyOf(response);
  if (read.cut) throw new AssistantUnavailable(tooLargeWords("the assistant", "this message"));
  const payload = JSON.parse(read.text) as Record<string, any>;
  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== "string" || text.trim() === "") {
    // An empty completion is not an answer. Storing one would put a blank
    // message in the record with `sender: "ai"` beside it.
    throw new AssistantUnavailable(
      "the assistant returned nothing this app could read as a reply",
    );
  }
  return text.trim().slice(0, MAX_REPLY_CHARS);
}
