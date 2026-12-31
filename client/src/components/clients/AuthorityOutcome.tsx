/**
 * What came of taking authority away from a client: a site taken out, or its testing window
 * closed. Each run that lost its authority is listed by the address it tests, with what is known
 * of it now and a Stop of its own beside it.
 *
 * It says "Stopped" only of a run the engine said is not running. One whose Stop was taken reads
 * "Asked, not confirmed yet", and anything else "Not known". It polls nothing: what is drawn is
 * the answer to the press.
 */
import { Link } from "wouter";

import GlassCard from "@/components/GlassCard";
import { StopOne } from "@/components/StopList";
import { StatusPill, type StatusTone } from "@/components/mythos/atoms";
import type { AuthorityTaken, ClientRun, RunAfterState } from "@shared/client-authority";

/** What a press on the client's page came to: `taken` for an act that takes authority away and was answered. */
export interface Outcome {
  title: string;
  words: string[];
  bad?: boolean;
  taken?: AuthorityTaken;
}

const STATE: Record<RunAfterState, [string, StatusTone]> = {
  stopped: ["Stopped", "complete"], asked: ["Asked, not confirmed yet", "review"], not_known: ["Not known", "attention"],
};
/** Athena-Backend's word for a scan of its own (pentest/withdrawn.py): `stopped`, `owed`, or a word that says neither. */
const stateThere = (word: string | null): RunAfterState => (word === "stopped" ? "stopped" : word === "owed" ? "asked" : "not_known");

export const runName = (run: ClientRun) => run.target ?? (run.runId === null ? "an address that is not on record" : `run ${run.runId}`);
export const runWords = (run: ClientRun) =>
  `${run.kind === "retest" ? "Retest" : "Scan"}${run.startedAt === null ? "" : `, started ${new Date(run.startedAt).toLocaleString(undefined, { timeZoneName: "short" })}`}`;

/** A run's own Stop: a scan's goes by its record, a retest's by its run. */
export function RunStop({ run }: { run: ClientRun }) {
  if (run.runId === null) {
    return (
      <p className="text-[12px] text-muted-foreground">
        The engine gave it no id, so no Stop can name it. <Link href="/stops" className="font-medium text-primary underline underline-offset-2">What stops it</Link>
      </p>
    );
  }
  return (
    <StopOne
      path={run.kind === "retest" ? `/api/retests/${encodeURIComponent(run.runId)}/abort` : `/api/scans/${encodeURIComponent(run.testId)}/abort`}
      what={`${run.kind === "retest" ? "retest run" : "run"} ${run.runId}`}
      testId={`button-stop-${run.runId}`}
    />
  );
}

/** Drawn anew for each press, and given the focus once, so that a keyboard and a screen reader are where the answer is. */
const focusOnce = (element: HTMLDivElement | null) => element?.focus();

export default function AuthorityOutcome({ outcome }: { outcome: Outcome }) {
  const { taken } = outcome;
  return (
    <div ref={focusOnce} tabIndex={-1} role={outcome.bad ? "alert" : "status"} className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="authority-outcome">
      <GlassCard hover={false} ruling>
        <h2 className="text-lg font-semibold">{outcome.title}</h2>
        {outcome.words.map((line) => <p key={line} className="mt-1 break-words text-[13px] text-foreground">{line}</p>)}
        {taken && (
          <div className="mt-3 space-y-3 text-[13px]">
            {taken.runs === null ? (
              <p data-testid="text-runs-not-known">
                Which scans and retests were running is not known: this server has not read its recorded scans since it started. See the{" "}
                <Link href="/stops" className="font-medium text-primary underline underline-offset-2">Stops page</Link>.
              </p>
            ) : taken.runs.length === 0 ? (
              <p className="text-muted-foreground">No scan or retest recorded here was running on it.</p>
            ) : (
              <ul className="space-y-2" aria-label="What became of each run">
                {taken.runs.map((run) => (
                  <li key={`${run.kind}-${run.runId ?? run.testId}`} className="space-y-2 rounded-lg border border-border/60 p-3" data-testid={`run-after-${run.runId ?? run.testId}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="min-w-0 break-all font-medium text-foreground">{runName(run)}</p>
                      <StatusPill tone={STATE[run.state][1]}>{STATE[run.state][0]}</StatusPill>
                    </div>
                    <p className="text-[12px] text-muted-foreground">{runWords(run)}. {run.detail}</p>
                    {run.state !== "stopped" && <RunStop run={run} />}
                  </li>
                ))}
              </ul>
            )}
            {taken.elsewhere.length > 0 && (
              <div data-testid="scans-elsewhere">
                <p>Athena-Backend named scans that this dashboard has no record of:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-[12px] text-muted-foreground">
                  {taken.elsewhere.map((one) => <li key={one.scanId} className="break-words">Scan {one.scanId}: {STATE[stateThere(one.state)][0].toLowerCase()}</li>)}
                </ul>
                <Link href="/engagements" className="mt-1 inline-block font-medium text-primary underline underline-offset-2">Open Engagements to see them</Link>
              </div>
            )}
            {taken.taken === true && !taken.backendNamed && (
              <p data-testid="text-backend-did-not-say">
                Athena-Backend did not say which of its scans it stops{taken.backendSaid === null ? "; an older version never does" : ""}. That is not known here. Each run
                above was sent its Stop from this dashboard.
              </p>
            )}
            {taken.backendSaid !== null && (
              <details className="text-[12px] text-muted-foreground">
                <summary className="cursor-pointer font-medium text-foreground">Athena-Backend&apos;s own words</summary>
                <p className="mt-1 break-words">{taken.backendSaid}</p>
                <p className="mt-1">A retest is stopped from this dashboard, which starts it: Athena-Backend does not know of it.</p>
              </details>
            )}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
