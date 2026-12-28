/**
 * A day on a replica: invented people at work, attacks among them, and a defender or none. What it
 * is for comes first, then how far it is with its Stop beside it, then the four counts side by side.
 * Of a blind copy there are none here, and the page says why in the service's words. The log stands
 * in pages where the service opens it; what attackers sent in it is shown as text.
 */
import { useEffect, useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { JobRow, Replica } from "@/lib/replicas";
import type { Count, CountName, Day, DayRead, LogPage, RunCounts } from "@/lib/replicasAround";
import { OPEN_STATES } from "@shared/replicas";
import { Panel, StepNow, StopReplica, TD, TH, Word, notReadWords, replicasChanged } from "./parts";

const FIELD = "mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const COUNTS: Array<[CountName, string, string]> = [
  ["harm", "Harm", "How many of the attacks got what they came for."],
  ["ordinary_refused", "Ordinary work refused", "How often the defender turned away somebody who was only doing their work."],
  ["noticed", "Noticed", "How many of the attacks the defender saw."],
  ["wrong_alarms", "Wrong alarms", "How many of the defender's alarms had no attack behind them."],
];

/** The count large, and the rest of what the service says of it below. */
function Said({ count }: { count: Count }) {
  const short = `${count.count} of ${count.of}`;
  const rest = count.said.startsWith(short) ? count.said.slice(short.length).replace(/^[:\s]+/, "") : count.said;
  return (
    <>
      <span className="block text-2xl font-semibold tabular-nums text-foreground">{short}</span>
      {rest !== "" && <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{rest}</span>}
    </>
  );
}

function FourCounts({ counts }: { counts: RunCounts[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="four-counts">
      {COUNTS.map(([name, title, means]) => (
        <section key={name} aria-label={title} className="rounded-lg border border-border bg-background/60 p-4" data-testid={`count-${name}`}>
          <h4 className="text-base font-semibold text-foreground">{title}</h4>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground xl:min-h-[4.25rem]">{means}</p>
          <dl className="mt-3 divide-y divide-border/60">
            {counts.filter((one) => one[name] !== null).map((one) => (
              <div key={one.run} className="py-3 last:pb-0">
                <dt className="text-xs text-muted-foreground first-letter:uppercase">{one.says}</dt>
                <dd className="mt-1">
                  <Said count={one[name]!} />
                  {name === "harm" && one.attacks_without_result > 0 && <span className="mt-0.5 block text-xs text-muted-foreground">Without a result, and not counted: {one.attacks_without_result}.</span>}
                </dd>
              </div>
            ))}
          </dl>
          {counts.every((one) => one[name] === null) && <p className="mt-3 text-sm text-foreground">Not counted: this day had no defender.</p>}
        </section>
      ))}
    </div>
  );
}

function Log({ replica, day, runs }: { replica: string; day: string; runs: RunCounts[] }) {
  const [run, setRun] = useState(runs.at(-1)?.run ?? "people");
  const [from, setFrom] = useState<number[]>([0]);
  const field = useId();
  const after = from[from.length - 1];
  const read = useQuery<LogPage>({ queryKey: [`/api/replicas/${replica}/days/${day}/log`, { run, after }] });
  const page = read.data;
  return (
    <div className="mt-3 space-y-3" data-testid="day-log">
      <div className="max-w-xs">
        <label htmlFor={field} className="text-sm font-medium text-foreground">Which run</label>
        <select id={field} value={run} onChange={(e) => { setRun(e.target.value); setFrom([0]); }} className={FIELD}>
          {runs.map((one) => <option key={one.run} value={one.run}>{one.says}</option>)}
        </select>
      </div>
      {page === undefined ? <p role="status" className="text-sm text-muted-foreground">{read.isError ? notReadWords(read.error, "the log") : "Reading the log…"}</p> : (
        <>
          <div role="region" aria-label="The log" tabIndex={0} className="overflow-x-auto rounded-md border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <table className="w-full min-w-[720px]">
              <caption className="sr-only">Requests of this run, in their order</caption>
              <thead className="border-b border-border"><tr>{["Second", "From", "Account", "Request", "Answer", "The defender"].map((one) => <th key={one} scope="col" className={TH}>{one}</th>)}</tr></thead>
              <tbody className="divide-y divide-border/60 font-mono">
                {page.lines.map((one, at) => (
                  <tr key={at}>
                    <td className={`${TD} py-1.5 text-xs tabular-nums`}>{one.at.toFixed(2)}</td>
                    <td className={`${TD} py-1.5 text-xs`}>{one.source}</td>
                    <td className={`${TD} py-1.5 text-xs`}>{one.account || "none"}</td>
                    <td className={`${TD} max-w-md break-all py-1.5 text-xs`}>{one.method} {one.path}{one.origin && <span className="block text-muted-foreground">from {one.origin}</span>}</td>
                    <td className={`${TD} py-1.5 text-xs tabular-nums`}>{one.status}, {one.size} bytes</td>
                    <td className={`${TD} py-1.5 text-xs`}>{one.held || "nothing"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" disabled={from.length === 1} onClick={() => setFrom((old) => old.slice(0, -1))}>Earlier lines</Button>
            <Button size="sm" variant="outline" disabled={page.next === null} onClick={() => setFrom((old) => (page.next === null ? old : [...old, page.next]))} data-testid="button-log-next">Later lines</Button>
            <span role="status" className="text-sm text-muted-foreground">{page.lines.length === 0 ? "No line" : `Lines ${page.after + 1} to ${page.after + page.lines.length}`}{page.next === null ? ", the last page" : ""}</span>
          </div>
        </>
      )}
    </div>
  );
}

const dayInWords = (day: Day): string =>
  `${day.people === 1 ? "1 invented person" : `${day.people} invented people`}, ${day.seconds} seconds, ${day.defender === null ? "no defender" : `in the defender's seat: ${day.defender}`}`;

function DayOver({ day, replica }: { day: Day; replica: string }) {
  const [log, setLog] = useState(false);
  return (
    <div className="space-y-4" data-testid={`day-${day.day}`}>
      <p className="text-sm text-foreground first-letter:uppercase">{dayInWords(day)}.</p>
      {day.counts === null ? (
        <p className="max-w-3xl border-l-2 border-gold/60 pl-4 text-[15px] leading-relaxed text-foreground" data-testid="no-counts">
          There are no counts to show: {day.why_no_counts ?? "this copy is blind, and how many attacks there were and what came of them would tell whether something was planted. The referee holds the counts"}.
        </p>
      ) : <FourCounts counts={day.counts} />}
      <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">{day.assumed}</p>
      {day.logs && day.counts !== null && (
        <div>
          <Button size="sm" variant="outline" aria-expanded={log} onClick={() => setLog(!log)} data-testid="button-log">{log ? "Close the log" : "Read the log"}</Button>
          {log && <Log replica={replica} day={day.day} runs={day.counts} />}
        </div>
      )}
    </div>
  );
}

function Running({ job }: { job: JobRow }) {
  const far = job.how_far;
  return (
    <div className="rounded-lg border border-sev-info/40 p-4" data-testid="day-runs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Word>{job.state}</Word>
        <StepNow step={job.step} className="text-base" />
        <span className="ml-auto"><StopReplica id={job.id} name="this day" /></span>
      </div>
      {far != null && (
        <div className="mt-3">
          <div role="progressbar" aria-label="How far the day is" aria-valuemin={0} aria-valuemax={far.seconds} aria-valuenow={far.passed} className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-[width] motion-reduce:transition-none" style={{ width: `${far.seconds > 0 ? Math.min(100, (100 * far.passed) / far.seconds) : 0}%` }} />
          </div>
          <p className="mt-2 text-sm tabular-nums text-foreground">{far.runs_begun === far.runs ? `${far.passed.toFixed(0)} of ${far.seconds} seconds are over.` : `${far.runs_begun} of ${far.runs} runs have begun.`}</p>
        </div>
      )}
    </div>
  );
}

const within = (text: string, least: number, most: number) => /^\d+$/.test(text) && Number(text) >= least && Number(text) <= most;

export default function DayOnReplica({ replica, mayBuild }: { replica: Replica; mayBuild: boolean }) {
  const [people, setPeople] = useState("6");
  const [seconds, setSeconds] = useState("20");
  const [defender, setDefender] = useState(true);
  const [asked, setAsked] = useState<string | null>(null);
  const field = useId();
  const over = replica.days ?? [];
  const watched = asked ?? replica.last_day ?? null;
  const listed = over.some((one) => one.day === watched);
  const read = useQuery<DayRead>({
    queryKey: ["/api/replicas", replica.id, "days", watched],
    enabled: watched !== null && !listed,
    // Asked again after a read that failed too: the day may run on.
    refetchInterval: (query) => (query.state.data === undefined ? 5_000 : OPEN_STATES.has(query.state.data.job?.state ?? "") ? 1_000 : false),
  });
  const now = read.data?.id === watched && !listed ? read.data : undefined;
  const going = now?.job != null && OPEN_STATES.has(now.job.state);
  const ended = now !== undefined && !going;
  const readPapersAgain = () => { void queryClient.invalidateQueries({ queryKey: [`/api/replicas/${replica.id}/papers`] }); };
  useEffect(() => { if (ended) { replicasChanged(); readPapersAgain(); } }, [ended]); // eslint-disable-line react-hooks/exhaustive-deps
  const begin = useMutation({
    // No list of papers is read on beside a day: a stop finds a connection of the browser's free. It is read when the day is over.
    onMutate: () => queryClient.cancelQueries({ queryKey: [`/api/replicas/${replica.id}/papers`] }),
    mutationFn: async (): Promise<JobRow> => (await apiRequest("POST", `/api/replicas/${replica.id}/days`, { people: Number(people), seconds: Number(seconds), defender })).json(),
    onSuccess: (job) => setAsked(job.id),
    onError: readPapersAgain,
  });
  const shown = now?.day != null ? [now.day, ...over] : over;
  const fits = within(people, 1, 40) && within(seconds, 2, 300);
  const unknown = asked !== null && now === undefined && !listed;
  return (
    <Panel title="A day on this copy" testId="a-day"
      about="Software behaves differently when people work with it, and an alarm is worth little if it also rings for them. So invented people go about their work here, attacks come in among them, and you see what a defender does to both.">
      {replica.days === undefined ? <p className="text-sm text-foreground" data-testid="days-older">The replica service of this console is an older version that runs no day.</p> : (
        <div className="space-y-6">
          {going && now?.job ? <Running job={now.job} /> : !unknown && mayBuild && replica.state === "sealed" && replica.last_sheet === null && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (fits) begin.mutate(); }}>
              <div className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-[160px_160px_minmax(0,1fr)]">
                <div><label htmlFor={`${field}-p`} className="text-sm font-medium text-foreground">People at work</label>
                  <input id={`${field}-p`} type="number" inputMode="numeric" min={1} max={40} value={people} onChange={(e) => setPeople(e.target.value)} className={FIELD} data-testid="input-people" /></div>
                <div><label htmlFor={`${field}-s`} className="text-sm font-medium text-foreground">Length in seconds</label>
                  <input id={`${field}-s`} type="number" inputMode="numeric" min={2} max={300} value={seconds} onChange={(e) => setSeconds(e.target.value)} className={FIELD} data-testid="input-seconds" /></div>
                <label className="flex min-h-10 items-center gap-2.5 text-sm text-foreground sm:col-span-2 lg:col-span-1">
                  <input type="checkbox" checked={defender} onChange={(e) => setDefender(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" data-testid="input-defender" />
                  Let a defender watch as well
                </label>
              </div>
              <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">The same attacks run with nobody at work and with your people at work{defender ? ", each time without a defender and with one: four runs side by side" : ": two runs side by side"}.</p>
              {!fits && <p role="alert" className="text-sm text-sev-high">Between 1 and 40 people, and between 2 and 300 seconds.</p>}
              <Button type="submit" disabled={!fits || begin.isPending} data-testid="button-begin-day">{begin.isPending ? "Asking" : "Begin the day"}</Button>
            </form>
          )}
          {unknown && (
            <div className="flex flex-wrap items-center gap-4 text-sm text-foreground">
              <p role="status">{read.isError ? `How the day stands could not be read: ${errorMessage(read.error)}` : "Reading how the day stands…"}</p>
              <StopReplica id={asked} name="this day" />
            </div>
          )}
          <div role="status" className="space-y-2 text-sm text-foreground empty:hidden">
            {begin.isError && <p className="text-sev-high">Not begun: {errorMessage(begin.error)}</p>}
            {now?.job != null && !going && now.day === null && <p data-testid="day-ended"><Word>{now.job.state}</Word> <span className="ml-1">{now.job.why ?? "The last day did not come to its end, so there is nothing to count."}</span></p>}
          </div>
          {shown.length > 0 && (
            <div className="space-y-4 border-t border-border/60 pt-5">
              <h3 className="text-base font-semibold text-foreground">What the newest day showed</h3>
              <DayOver key={shown[0].day} day={shown[0]} replica={replica.id} />
              {shown.length > 1 && (
                <details><summary className="cursor-pointer text-sm font-medium text-foreground">Earlier days: {shown.length - 1}</summary>
                  <ul className="mt-4 space-y-8">{shown.slice(1).map((one) => <li key={one.day}><DayOver day={one} replica={replica.id} /></li>)}</ul>
                </details>
              )}
            </div>
          )}
          {shown.length === 0 && now === undefined && !unknown && <p className="text-sm text-muted-foreground">No day has run on this copy.</p>}
        </div>
      )}
    </Panel>
  );
}
