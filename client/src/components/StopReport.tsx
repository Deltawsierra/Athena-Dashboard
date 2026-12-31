/**
 * A Stop's three things, kept apart where the Stop is (item 57):
 *
 *   1. the press: this page sent the stop, and when;
 *   2. the engine's answer, as this server relayed it (lib/stopAnswer.ts), and
 *      when this page received it -- and when this console's server read it,
 *      where the answer says (its `readAt`) -- and when the engine says it took
 *      the stop into force, by its own clock, or that it states no time
 *      (shared/stop-acceptance.ts). That is not when the run ended, and the
 *      clocks are never set against one another;
 *   3. what the scan last reported, and when that was read: a read from before
 *      the press is said to be from before it.
 *
 * A press never reads as "stopped" on its own: until an answer is in, the
 * engine's line says it has not answered. Display only: this is drawn from a
 * press already sent and answers already in, and sends, waits on and writes
 * nothing. useStopReports keeps them; a screen records a press after it has
 * started the stop (`stop.mutate(id)` first), never before.
 */
import { useCallback, useState } from "react";

import { servedReadTime } from "@/components/ReadingAge";
import { readStopAnswer, type StopAnswerRead } from "@/lib/stopAnswer";
import { acceptanceSentence } from "@shared/stop-acceptance";

/** One Stop's press and answer, as this page saw them. */
export interface StopReportState {
  pressedAt: number;
  /** `servedAt`: when this console's server read the engine's answer, where it said (its readAt); else absent. */
  answer: { at: number; read: StopAnswerRead; servedAt?: number } | { at: number; refused: string } | null;
}

/** The record of each Stop pressed on this page, by the id its Stop names. */
export function useStopReports() {
  const [reports, setReports] = useState<Record<string, StopReportState>>({});
  /** Called after the stop was sent: a new press clears the answer to the one before. */
  const pressed = useCallback((id: string) => {
    const at = Date.now();
    setReports((previous) => ({ ...previous, [id]: { pressedAt: at, answer: null } }));
  }, []);
  const answered = useCallback((id: string, body: unknown, what: string) => {
    const at = Date.now();
    const servedAt = servedReadTime(body, 0);
    setReports((previous) => ({
      ...previous,
      [id]: {
        pressedAt: previous[id]?.pressedAt ?? at,
        answer: { at, read: readStopAnswer(body, what), ...(servedAt > 0 ? { servedAt } : {}) },
      },
    }));
  }, []);
  const refused = useCallback((id: string, message: string) => {
    const at = Date.now();
    setReports((previous) => ({ ...previous, [id]: { pressedAt: previous[id]?.pressedAt ?? at, answer: { at, refused: message } } }));
  }, []);
  return { reports, pressed, answered, refused };
}

const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { timeZoneName: "short" });

export default function StopReport({ report, status, readAt, testId }: {
  report: StopReportState | undefined;
  /** What the scan's record last said of it ("running"), as last read. */
  status: string;
  /** When that read came back; null when not known. */
  readAt: number | null;
  testId?: string;
}) {
  if (report === undefined) return null;
  const { answer } = report;
  const engine = answer === null
    ? "not answered yet: whether it took the stop is not known"
    : "refused" in answer
      ? `the stop was not taken: ${answer.refused}`
      : answer.read.sentence;
  return (
    <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground" data-testid={testId}>
      <dt>Your press</dt>
      <dd data-testid={testId && `${testId}-press`}>sent from this page at {clock(report.pressedAt)}</dd>
      <dt>The engine</dt>
      <dd data-testid={testId && `${testId}-engine`} data-engine={answer === null ? "pending" : "refused" in answer ? "refused" : answer.read.engine}>
        {engine}
        {answer !== null && (
          <>
            {" · "}
            {"servedAt" in answer && answer.servedAt !== undefined && (
              <span data-testid={testId && `${testId}-served`}>answer read by this console&apos;s server at {clock(answer.servedAt)}; </span>
            )}
            answer received here at {clock(answer.at)}
            {/* A stop not in force yet has said why it states no time already. */}
            {"read" in answer && answer.read.engine !== "not-in-force" && (
              <span data-testid={testId && `${testId}-engine-time`}>{" · "}{acceptanceSentence(answer.read.acceptance, clock)}</span>
            )}
          </>
        )}
      </dd>
      <dt>Last reported</dt>
      <dd data-testid={testId && `${testId}-reported`}>
        {status}
        {readAt === null
          ? " · when it was read is not known"
          : ` · read at ${clock(readAt)}${readAt < report.pressedAt ? ", before the press" : ""}`}
      </dd>
    </dl>
  );
}
