/**
 * The records of stop exercises: a stop pressed on purpose, with what was agreed before it and what
 * was seen after it, as the engine behind the action gate keeps them (server/action-gate.ts,
 * shared/stop-exercises.ts). An administrator's to read.
 *
 * READ ONLY. It opens, reports to and closes no exercise, presses no stop and lifts none, and no Stop
 * is on it or waits for it: it polls nothing, and reads one record at a time, when it is opened.
 *
 * A PLACE NOBODY LOOKED AT READS "not looked at", never none. An incomplete record says so first,
 * with what it lacks. That a record is signed is the engine's word: this console checks no signature,
 * and the names of people in it were checked by nobody.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { OctagonPause } from "lucide-react";
import type { PublicUser } from "@shared/schema";
import {
  GATE_LATE, GATE_NOT_CONFIGURED, GATE_NOT_SERVED, GATE_NO_ANSWER, GATE_REFUSED_KEY, GATE_TOO_LONG, GATE_UNREADABLE,
} from "@shared/reapprovals";
import { EXERCISE_FORM, EXERCISE_ID, GATE_NO_SUCH_EXERCISE, THE_ENGINE } from "@shared/stop-exercises";
import { rowsOf, type UnreadableRows as Unread } from "@shared/unreadable-rows";
import { SamplePanelLabel } from "@/sample";
import { known, sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import type { Loaded } from "@/lib/loaded";
import { isAdmin } from "@/utils/auth";
import { BUTTON, CARD, NOTE, Say, WARN, counted } from "@/components/records/parts";
import { Chip, Fact, NotInHand, Section, UnreadableRows, Moment, served } from "./parts";
import { OnDemand } from "./history";

const KINDS: Record<string, string> = {
  contain: "contain: everything the engine does is cut off", pause: "pause", terminate: "terminate",
  stand_down: "stand down: the engine lets go of its targets and stays down",
};
/** The engine's names of its parts, for somebody who does not run it (achilles/stop_exercise.py). */
const PARTS: Record<string, string> = {
  gate: "New work: every decision, dispatch and new scan", outbound: "Actions on their way out", "connections.new": "New connections",
  "connections.open": "Connections already open", credentials: "Credentials for the targets", campaigns: "Campaigns", promotions: "Putting changes into production",
  "children.processes": "Processes started by the engine", "dispatches.handed_out": "Actions already handed to their callers",
};
const NOT_READ: Record<string, string> = {
  [GATE_NOT_CONFIGURED]: "No action gate is set for this console, so whether any stop exercise is on record is not known here.",
  [GATE_REFUSED_KEY]: "The gate refused this console's key, so its records are not known here. It takes a key of the gate's reviewer role.",
  [GATE_NOT_SERVED]: "This gate does not keep records of stop exercises yet, or not at this address. A newer version does.",
  [GATE_LATE]: "The gate did not answer in time, so its records are not known here. Read again.",
  [GATE_NO_ANSWER]: "The gate could not be reached, or stopped before the end of its answer, so its records are not known here.",
  [GATE_TOO_LONG]: "The gate's answer is longer than this console reads, so its records are not known here.",
  [GATE_UNREADABLE]: "The gate's answer could not be read, so its records are not known here.",
  [GATE_NO_SUCH_EXERCISE]: "The gate has no such exercise now.",
};

/** A read's failure in this page's own words, by this console's code for it. */
function Failed({ error, source, what }: { error: unknown; source: Loaded<unknown>; what: string }) {
  const code = (error as { body?: { code?: unknown } | null } | null)?.body?.code, words = known(NOT_READ, text(code));
  return words === null ? <NotInHand source={source} what={what} /> : <p className="text-[13px] text-amber-400" data-testid="exercises-unread" data-code={text(code) ?? ""}>{words}</p>;
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-1.5 border-t border-border/50 pt-3"><h4 className="text-[13px] font-semibold text-foreground">{title}</h4>{children}</section>;
}
const LINE = "text-[12px] text-foreground [overflow-wrap:anywhere]";
const at = (value: unknown) => <Moment iso={text(value)} absent="not known" exact />;

/** What one place saw after the cutoff. Nobody looked: that, and never a zero. */
function Place({ name, row }: { name: string; row: Doc | null }) {
  const engine = name === THE_ENGINE, reports = list(row?.reports).map(obj);
  return (
    <li className="space-y-0.5 border-t border-border/40 py-1.5 first:border-t-0" data-testid="place" data-place={name} data-looked={String(row?.looked === true)}>
      <p className="text-[12px] font-medium text-foreground [overflow-wrap:anywhere]">{engine ? "This engine, by its own count" : name}</p>
      {row === null || typeof row.looked !== "boolean" ? <p className={WARN}>Whether anybody looked could not be read.</p>
        : !row.looked ? <p className="text-[12px] font-medium text-amber-400">not looked at</p>
          : engine ? (
            <>
              <p className={LINE}>{row.at_least === true && "at least "}{whole(row.count) ?? "a number not said"} sent, looked until {at(row.until)}</p>
              {list(row.unseen_after).map((one, i) => <p key={i} className={WARN}>But not between {at(one)} and the end of the process then running.</p>)}
            </>
          ) : reports.length === 0 ? <p className={WARN}>What was seen there was not served.</p>
            : reports.map((one, i) => <p key={i} className={LINE}>{whole(one?.count) ?? "a number not said"} arrived, says <Say value={one?.by} />, who looked from {at(one?.from)} until {at(one?.until)}</p>)}
    </li>
  );
}

/** One record, whole. */
export function ExerciseView({ answer }: { answer: unknown }) {
  const held = obj(answer), record = obj(held?.exercise);
  if (record === null || record.schema !== EXERCISE_FORM) {
    return <p className={WARN} data-testid="exercise-unreadable">This record is in a form this console does not read ({text(record?.schema) ?? "none is named"}), so nothing of it is shown.</p>;
  }
  const missing = list(record.missing), opened = obj(record.opened), stop = obj(record.stop), closed = obj(record.closed), arrived = Object.entries(obj(record.arrived) ?? {});
  const whole_ = record.complete === true && Array.isArray(record.missing) && missing.length === 0;
  arrived.sort(([a], [b]) => Number(b === THE_ENGINE) - Number(a === THE_ENGINE) || a.localeCompare(b));
  return (
    <div className="space-y-3" data-testid="exercise">
      <div className={`rounded-lg border-l-4 bg-surface-1/40 px-4 py-3 ${whole_ ? "border-border" : "border-amber-500/50"}`} data-testid="exercise-complete" data-complete={String(whole_)}>
        <p className="text-[15px] font-semibold text-foreground">{whole_ ? "This record is complete." : record.complete === false ? "This record is incomplete." : "Whether this record is complete is not known."}</p>
        {missing.length > 0 && <ul className="list-disc space-y-0.5 pl-5">{missing.map((one, i) => <li key={i} className={LINE}>{sentence(text(one) ?? "something that could not be read")}</li>)}</ul>}
      </div>
      <Part title="Agreed before">
        <p className={LINE}><Say value={opened?.by} />, at {at(opened?.at)}: {whole(record.cutoff_s) === null ? "after a time that was not said" : `${counted(whole(record.cutoff_s)!, "second")} after the stop is asked for`}, nothing may arrive any more.</p>
      </Part>
      <Part title="The stop">
        {record.stop === null ? <p className={LINE}>No stop was seen.</p> : stop === null ? <p className={WARN}>It could not be read.</p> : (
          <>
            <Fact label="What">{known(KINDS, text(stop.kind)) ?? `not recognized here: ${text(stop.kind) ?? "nothing served"}`}</Fact>
            <Fact label="Asked for by"><Say value={stop.by} absent="not known" /></Fact>
            <Fact label="Asked for at">{at(stop.requested_at)}</Fact>
            <Fact label="Nothing may arrive after">{at(record.cutoff_at)}</Fact>
          </>
        )}
      </Part>
      <Part title="When each part stopped">
        {list(record.parts).length === 0 ? <p className={WARN}>Not known.</p> : (
          <ul>
            {list(record.parts).map(obj).map((one, i) => (
              <li key={i} className="space-y-0.5 border-t border-border/40 py-1.5 first:border-t-0" data-testid="part">
                <p className="text-[12px] font-medium text-foreground">{known(PARTS, text(one?.part)) ?? text(one?.part) ?? "a part not named"}</p>
                <p className={text(one?.stopped_at) === null ? WARN : LINE}>
                  {text(one?.stopped_at) === null ? <>Whether it stopped is not known{text(one?.why) !== null && `: ${text(one?.why)}`}.</> : <>seen stopped at {at(one?.stopped_at)}</>}{" "}
                  <span className="text-muted-foreground">{text(one?.said_at) === null ? "It did not say so itself." : <>It said so at {at(one?.said_at)}.</>}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </Part>
      <Part title="What still arrived after the cutoff">
        {arrived.length === 0 ? <p className={WARN}>Not known: no place was served.</p> : <ul>{arrived.map(([name, row]) => <Place key={name} name={name} row={obj(row)} />)}</ul>}
      </Part>
      <Part title="Started again">
        {list(record.restarts).length === 0 ? <p className={LINE}>{Array.isArray(record.restarts) ? "It was not started again in this exercise." : "Not known."}</p>
          : list(record.restarts).map(obj).map((one, i) => <p key={i} className={LINE}>At {at(one?.at)} it came back {text(one?.came_back_as) ?? "in a state not said"}{list(one?.waits_for).length > 0 && `, waiting for ${list(one?.waits_for).map((each) => text(each) ?? "something not named").join(", ")}`}</p>)}
      </Part>
      <Part title="Let go on">
        {list(record.let_on).map(obj).map((one, i) => <p key={i} className={LINE}>{text(one?.how) ?? "a step not named"}, by <Say value={one?.by} />, at {at(one?.at)}</p>)}
        <p className={LINE}>{text(record.went_on_at) === null ? "It has not been let go on." : <>It took work again at {at(record.went_on_at)}</>}</p>
      </Part>
      <div className="space-y-1 border-t border-border/50 pt-3">
        <p className={LINE}>{record.closed === null ? "This exercise is still open." : <>Closed by <Say value={closed?.by} /> at {at(closed?.at)}.</>}</p>
        <p className={NOTE} data-testid="exercise-signed">
          {obj(held?.envelope) !== null ? "The engine says it signed this record. This console did not check the signature." : `Not signed: ${text(held?.unsigned) ?? "why was not said"}.`}
          {text(held?.kept) !== null && held?.kept !== "written" && ` Kept: ${text(held?.kept)}.`}
        </p>
        <p className={NOTE}>Names of people are as they were written in, and nobody checked them. It shows what the engine did and what people reported. It does not show that nothing arrived in a place nobody looked at.</p>
      </div>
    </div>
  );
}

function ExerciseRead({ id }: { id: string }) {
  const query = useQuery<unknown>({ queryKey: [`/api/action-gate/stop-exercises/${encodeURIComponent(id)}`], retry: false, refetchOnReconnect: false });
  const source = served(query);
  return source.state === "ready" ? <ExerciseView answer={obj(source.data)?.answer} /> : <Failed error={query.error} source={source} what="this record" />;
}

/** The list, each with its record on demand: one open at a time. `whole`: the sample's one record, drawn and not read. */
export function ExercisesView({ answer, readAt, sample }: { answer: unknown; readAt: string | null; sample?: unknown }) {
  const [open, setOpen] = useState<string | null>(null);
  const unreadable: Unread = {}, rows = rowsOf(obj(answer)?.exercises, unreadable, "exercises");
  return (
    <div className="space-y-3">
      {rows.length === 0 && Object.keys(unreadable).length === 0 && <p className="text-[13px] text-muted-foreground" data-testid="exercises-none">The engine lists no stop exercise for this key. This list does not say whether the engine could read what it kept before.</p>}
      <ul className="space-y-3">
        {rows.map((row, i) => {
          const id = text(row.id) ?? "", opened = obj(row.opened);
          return (
            <li key={id || i} className={CARD} data-testid="exercise-row">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={row.title} absent="An exercise without a title" /></h3>
                <Chip tone={row.complete === true ? "neutral" : "caution"}>{row.complete === true ? "record complete" : row.complete === false ? "record incomplete" : "whether it is complete is not known"}</Chip>
                <Chip tone="neutral">{row.closed === true ? "closed" : row.closed === false ? "still open" : "whether it is closed is not known"}</Chip>
              </div>
              <p className={NOTE}>Agreed by <Say value={opened?.by} />, at {at(opened?.at)}</p>
              {(EXERCISE_ID.test(id) || sample !== undefined) && (
                <OnDemand label="this record" testId="exercise-record" open={open === id} onToggle={(now) => setOpen(now ? id : null)}>{() => (sample !== undefined ? <ExerciseView answer={sample} /> : <ExerciseRead id={id} />)}</OnDemand>
              )}
            </li>
          );
        })}
      </ul>
      <UnreadableRows from={{ unreadable }} list="exercises" label="stop exercises" />
      <p className={NOTE}>Read at <Moment iso={readAt} />.</p>
    </div>
  );
}

function ExercisesRead() {
  const query = useQuery<unknown>({ queryKey: ["/api/action-gate/stop-exercises"], retry: false, refetchOnMount: "always", refetchOnReconnect: false });
  const source = served(query), read = source.state === "ready" ? obj(source.data) : null;
  return (
    <div className="space-y-3">
      {source.state !== "ready" ? <Failed error={query.error} source={source} what="the stop exercises" />
        : obj(read?.answer) === null ? <p className={WARN} data-testid="exercises-unread">The answer could not be read, so whether any stop exercise is on record is not known here.</p>
          : <ExercisesView answer={read!.answer} readAt={text(read!.readAt)} />}
      <button type="button" className={BUTTON} data-testid="button-exercises-again" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Reading the records" : "Read again"}</button>
    </div>
  );
}

/** `sample`: a list and one record drawn in place of a read. */
export default function StopExercisesScreen({ sample }: { sample?: { list: unknown; record: unknown } }) {
  const session = served(useQuery<{ user?: PublicUser | null }>({ queryKey: ["/api/auth/check"], enabled: sample === undefined }));
  return (
    <Section title="Stop exercises" icon={<OctagonPause className="h-4 w-4 text-primary" />} testId="exercises-section">
      <p className={NOTE} data-testid="exercises-what-it-is">
        Reading “stopped” is not the same as nothing more happening. Each record holds what was agreed before a stop, when each part stopped, and what still arrived after it. This page only
        reads them: an exercise is opened and closed at the engine, and its stop is pressed where a stop always is.
      </p>
      {sample !== undefined ? <><SamplePanelLabel /><ExercisesView answer={sample.list} readAt={null} sample={sample.record} /></>
        : session.state !== "ready" ? <NotInHand source={session} what="who is signed in" />
          : isAdmin(session.data.user ?? null) ? <ExercisesRead /> : <p className="text-[13px] text-muted-foreground" data-testid="exercises-admin-only">Only an administrator reads these records.</p>}
    </Section>
  );
}
