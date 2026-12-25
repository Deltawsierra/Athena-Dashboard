/**
 * How much of one answer from another service this server reads.
 *
 * The engine's, Athena-Backend's and the assistant's answers are read whole and
 * parsed on the event loop every Stop is answered on, so what one of them costs
 * is bounded here, for every read there is: at most `limit` bytes are taken, the
 * rest is let go unread (its connection is closed), and an answer that was
 * longer is never parsed. It says so: a reader is told the answer was larger
 * than this server reads, never that the answer was empty, or was not JSON
 * (tests/every-answer-another-service-sends-is-read-within-a-limit.test.ts).
 *
 * SAFETY: a stop's own answer that is too large says nothing of the stop. It is
 * read as neither taken nor refused: the stop is sent once more
 * (stopSentAgain, and server/engine.ts abortRun), and when that answer cannot be
 * read either, what came of the stop is said to be unknown.
 */
import type { IncomingMessage } from "node:http";

/** The most of one answer that is read, in bytes: 4 MiB. */
export const MAX_ANSWER_BYTES = 4 * 1024 * 1024;

/** The most of an error answer that is read: its words are quoted by their first few hundred characters. */
export const MAX_ERROR_ANSWER_BYTES = 64 * 1024;

/** An answer's body as far as it was read. `cut`: it was longer than the limit, and `text` is only its start. */
export interface AnswerBody {
  text: string;
  cut: boolean;
}

/** An answer larger than this server reads, in words: whose, to what, and that none of it was used. */
export function tooLargeWords(whose: string, what: string, limit = MAX_ANSWER_BYTES): string {
  return `${whose}'s answer to ${what} was larger than the ${sizeWords(limit)} this dashboard reads of one answer, so none of it was used`;
}

export function sizeWords(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MiB` : `${Math.round(bytes / 1024)} KiB`;
}

/** Collects an answer's pieces as text until `limit` bytes have come; `add` says whether there is room for more. */
function collector(limit: number) {
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  return {
    /** False once the answer is longer than the limit: what fitted is kept, and nothing more is taken. */
    add(piece: Uint8Array): boolean {
      const room = limit - size;
      size += piece.byteLength;
      const kept = piece.byteLength > room ? piece.subarray(0, room) : piece;
      text += decoder.decode(kept, { stream: true });
      return size <= limit;
    },
    whole: (): AnswerBody => ({ text: text + decoder.decode(), cut: false }),
    cut: (): AnswerBody => ({ text, cut: true }),
  };
}

/** The body of an answer fetch gave, or one shaped like it. Rejects as its stream does (the connection closed, the read cancelled). */
export async function bodyOf(response: Pick<Response, "body">, limit = MAX_ANSWER_BYTES): Promise<AnswerBody> {
  const reader = response.body?.getReader();
  const got = collector(limit);
  if (reader === undefined) return got.whole();
  for (;;) {
    const next = await reader.read();
    if (next.done) return got.whole();
    if (!got.add(next.value)) {
      void reader.cancel().catch(() => undefined);
      return got.cut();
    }
  }
}

/** The body of a node:http answer. `letGo` closes its connection. Rejects when the connection closed before the answer ended. */
export function bodyOfMessage(res: IncomingMessage, letGo: () => void, limit = MAX_ANSWER_BYTES): Promise<AnswerBody> {
  return new Promise<AnswerBody>((resolve, reject) => {
    const got = collector(limit);
    let ended = false;
    res.on("data", (piece: Buffer) => {
      if (ended || got.add(piece)) return;
      ended = true;
      resolve(got.cut());
      letGo();
    });
    res.on("end", () => { if (!ended) { ended = true; resolve(got.whole()); } });
    res.on("close", () => { if (!ended) reject(new Error("the connection closed before the answer ended")); });
  });
}

/**
 * What a stop's 2xx says, read by `read` -- or, when the answer was too large to
 * read, what the same stop says sent once more by `again`. A stop sent twice
 * stops what it stopped, and nothing else.
 *
 * Only a second 2xx that can be read is taken as the stop's answer. Anything else
 * the second time -- a refusal (the first one may have been taken, and there is
 * nothing left to do), an answer too large again, none at all -- leaves what came
 * of the stop unknown: `unknown` is thrown with why, never a stop taken and never
 * one refused.
 */
export async function stopSentAgain<A extends { ok: boolean; status: number; body: { cancel(): Promise<unknown> } | null }, T>(
  first: A,
  { read, again, tooLarge, unknown }: {
    read: (answer: A) => Promise<T>;
    again: () => Promise<A>;
    tooLarge: (cause: unknown) => boolean;
    unknown: (why: string) => Error;
  },
): Promise<{ answer: A; said: T }> {
  try {
    return { answer: first, said: await read(first) };
  } catch (cause) {
    if (!tooLarge(cause)) throw cause;
  }
  let why: string;
  try {
    const answer = await again();
    if (answer.ok) {
      try {
        return { answer, said: await read(answer) };
      } catch (cause) {
        why = tooLarge(cause) ? `it was sent again, and that answer (${answer.status}) was too large as well`
          : `it was sent again, and that answer (${answer.status}) could not be read either`;
      }
    } else {
      void answer.body?.cancel().catch(() => undefined);
      why = `it was sent again, and answered ${answer.status}, which does not say what the first one did`;
    }
  } catch (cause) {
    why = `it was sent again, and no answer came: ${cause instanceof Error ? cause.message : String(cause)}`;
  }
  throw unknown(why);
}
