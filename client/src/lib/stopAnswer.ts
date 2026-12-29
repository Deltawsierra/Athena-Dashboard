/**
 * What a stop's answer says, read by its fields, and never more.
 *
 * A Stop on a screen is three things that are not one: the person's press
 * (this page sent the request), the engine's answer to it (as this server
 * relayed it), and what the scan last reported (a later read of its record).
 * The screens read only `alreadyFinished` and called everything else "The
 * engine accepted the stop": a stop whose answer the server could not read
 * (`answerUnread`), and a stop the engine answered by not knowing the run
 * (`unknownRun`, `namedOnly`), were both said as accepted. This reads every
 * field the abort routes serve (server/routes.ts, POST /api/scans/:testId/abort
 * and POST /api/retests/:runId/abort), and reads an answer it cannot read as
 * one that may not have stopped anything: unreadable means caution.
 *
 * Display only. Nothing here is on a stop's path: it reads an answer that has
 * already come back, and sends, waits on and writes nothing.
 */

import { acceptanceServed, notInForceSentence, type StopAcceptance } from "@shared/stop-acceptance";

/** The engine's answer to a stop, as far as it was read. */
export type EngineAnswer =
  /** The engine took the stop and its answer was read. */
  | "accepted"
  /** The engine has the stop and says it is not in force yet: the run goes on until it is. */
  | "not-in-force"
  /** The engine answered 2xx and the rest of its answer was not read: whether it took the stop is not known. */
  | "answer-unread"
  /** The engine answered that the run had already ended: nothing was stopped. */
  | "already-finished"
  /** The engine does not know the run: it ended or never ran. */
  | "unknown-run"
  /** The engine does not know the run an unread answer named: a run it started may still be running under another id. */
  | "named-only"
  /** The answer could not be read as any of these: the scan may still be running. */
  | "unreadable";

export interface StopAnswerRead {
  engine: EngineAnswer;
  /** A toast's title. */
  title: string;
  /** What the answer says about `what`, in a sentence. */
  sentence: string;
  /** Whether the run may still be running after this answer. */
  mayStillBeRunning: boolean;
  /** What the engine said of when it took the stop into force, as this console's server served it; null when it served nothing of it. */
  acceptance: StopAcceptance | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Read a stop's answer about `what` ("run 0a1b", "this scan"). `accepted`
 * replaces the sentence for an answer the engine took, for a screen that says
 * more about what taking it means.
 */
export function readStopAnswer(body: unknown, what: string, accepted?: string): StopAnswerRead {
  const read = readAnswer(body, what, accepted);
  // Owed by the server, which goes on sending it (server/product-stops.ts keepUntilAnswered).
  const sentence = isRecord(body) && body.sentAgain === true ? `${read.sentence} This server sends the stop again until the engine answers.` : read.sentence;
  return { ...read, sentence, acceptance: isRecord(body) ? acceptanceServed(body.acceptance) : null };
}

function readAnswer(body: unknown, what: string, accepted?: string): Omit<StopAnswerRead, "acceptance"> {
  if (!isRecord(body)) {
    return {
      engine: "unreadable",
      title: "Stop sent, answer not read",
      sentence: `The answer to the stop for ${what} could not be read, so whether the engine took it is not known; it may still be running.`,
      mayStillBeRunning: true,
    };
  }
  const detail = typeof body.detail === "string" && body.detail !== "" ? ` (${body.detail})` : "";
  if (body.notInForce === true) {
    return {
      engine: "not-in-force",
      title: "Stop not in force yet",
      sentence: notInForceSentence(body.detail, what),
      mayStillBeRunning: true,
    };
  }
  if (body.alreadyFinished === true) {
    return {
      engine: "already-finished",
      title: "Already finished",
      sentence: `The engine answered that ${what} had already ended; nothing was stopped.`,
      mayStillBeRunning: false,
    };
  }
  if (body.unknownRun === true && body.namedOnly === true) {
    return {
      engine: "named-only",
      title: "May still be running",
      sentence: `The engine does not know the run named for ${what}; a run it started may still be running under another id: ` +
        "the kill switch or a failsafe pause stops it.",
      mayStillBeRunning: true,
    };
  }
  if (body.unknownRun === true) {
    return {
      engine: "unknown-run",
      title: "Not known to the engine",
      sentence: `The engine does not know ${what}: it has ended or never ran, so nothing was stopped.`,
      mayStillBeRunning: false,
    };
  }
  if (body.stopped === true && body.answerUnread === true) {
    return {
      engine: "answer-unread",
      title: "Stop sent, answer unread",
      sentence: `The engine answered the stop for ${what}, but the rest of its answer was not read, ` +
        `so whether it is stopping it is not known${detail}.`,
      mayStillBeRunning: true,
    };
  }
  if (body.stopped === true) {
    return {
      engine: "accepted",
      title: "Stop sent",
      sentence: accepted ?? `The engine accepted the stop for ${what}.`,
      mayStillBeRunning: false,
    };
  }
  return {
    engine: "unreadable",
    title: "Stop sent, answer not read",
    sentence: `The answer to the stop for ${what} said none of what this page reads${detail}, so whether the engine took it is ` +
      "not known; it may still be running.",
    mayStillBeRunning: true,
  };
}

/** A toast from a read answer: marked destructive when the run may still be running. */
export function stopToast(read: StopAnswerRead): { title: string; description: string; variant?: "destructive" } {
  return read.mayStillBeRunning
    ? { title: read.title, description: read.sentence, variant: "destructive" }
    : { title: read.title, description: read.sentence };
}

/** The run a stop's answer names ("run 0a1b"), or "this scan" when it names none. */
export function runNamedIn(result: unknown): string {
  const runId = isRecord(result) ? result.runId : undefined;
  return typeof runId === "string" && runId !== "" ? `run ${runId}` : "this scan";
}
