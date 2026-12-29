/**
 * Time to find, time to answer, and wrong alarms, for one deployment (athena-backend
 * assurance/records/outcomes.py), as served.
 *
 * EVERY FIGURE WITH ITS COUNT, and with what a reader would take it for if it stood alone:
 * the time between scans beside the time to find, what is still open beside the time to
 * answer, the undecided beside the wrong alarms, and the attacks still caught beside fewer
 * of them. What was not measured reads "not known", in the backend's words, and is never a
 * 0. No figure is made here: a time is only written in days, hours and minutes, and no share
 * is turned into a percentage.
 *
 * READ, NEVER ACTED ON. It starts and stops nothing, polls nothing and writes nothing, and
 * no Stop is on it or waits for it.
 */
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Timer } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { at, list, obj, text, type Doc } from "@/lib/economics";
import { known, whole } from "@/lib/assuranceRecords";
import DefenseNumbers from "./DefenseNumbers";
import { Absent, Chip, Fact, NotInHand, Section, When, served } from "./parts";

const NOTE = "text-[12px] leading-relaxed text-muted-foreground";
const WARN = "text-[12px] leading-relaxed text-amber-400";
const NOT_KNOWN = "not known";

const UNITS: Array<[number, string]> = [[86_400, "day"], [3_600, "hour"], [60, "minute"], [1, "second"]];

/** A number of seconds in its two largest units, nothing rounded up: "3 days 4 hours". */
export function inWords(seconds: number): string {
  let left = seconds;
  const said: string[] = [];
  for (const [size, name] of UNITS) {
    const count = Math.floor(left / size);
    left -= count * size;
    if (count > 0) said.push(`${count} ${name}${count === 1 ? "" : "s"}`);
    if (said.length === 2 || (said.length === 1 && count === 0)) break;
  }
  return said.length === 0 ? "under a second" : said.join(" ");
}

function Time({ value }: { value: unknown }) {
  const seconds = whole(value);
  return seconds === null ? <Absent>{NOT_KNOWN}</Absent> : <span className="text-foreground">{inWords(seconds)}</span>;
}

const counted = (value: unknown, words: string) => {
  const count = whole(value);
  return count === null ? `${words}: ${NOT_KNOWN}` : `${count} ${words}`;
};

/** The shortest, the middle and the longest of what was measured, or that nothing was. */
function Spread({ row, open }: { row: unknown; open?: string }) {
  const doc = obj(row), count = whole(doc?.count);
  if (doc === null || count === null || count === 0) return <Absent>{NOT_KNOWN}</Absent>;
  return (
    <span data-measured={count}>
      {count} measured: shortest <Time value={doc.shortest_seconds} />, middle{" "}
      {doc.middle_seconds === null ? <Absent>{`not given, since half or more ${open ?? "have not ended"}`}</Absent> : <Time value={doc.middle_seconds} />}, longest{" "}
      <Time value={doc.longest_seconds} />
    </span>
  );
}

function Block({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section className="space-y-2 rounded-lg border border-border/60 p-3" data-testid={testId}>
      <h4 className="text-[13px] font-semibold text-foreground">{title}</h4>
      {children}
    </section>
  );
}

function Find({ row }: { row: Doc }) {
  const scan = obj(row.after_a_full_scan_without_it);
  const ranged = (value: unknown) => {
    const doc = obj(value);
    return <><Spread row={doc?.at_least} /> at the least; <Spread row={doc?.at_most} /> at the most</>;
  };
  return (
    <Block title="Time to find" testId="time-to-find">
      <p className={NOTE}>It ends when Athena-Backend first recorded the finding. When a weakness began is in no record, so each beginning is read apart.</p>
      <Fact label="Beginning not known"><span data-testid="beginning-not-known">{counted(row.beginning_not_known, `of ${whole(row.findings) ?? NOT_KNOWN} findings`)}</span></Fact>
      <Fact label="Since the last full scan that did not report it"><Spread row={scan} /></Fact>
      <Fact label="The time between those two scans"><Spread row={scan?.between_the_two_scans} /></Fact>
      <p className={NOTE}>Scanning more often shortens the first of these by itself. That scan may also have missed the place.</p>
      <Fact label="Since a beginning a person stated">{ranged(row.after_a_stated_beginning)}</Fact>
      <Fact label="Since an exercise began">{ranged(row.after_an_exercise_began)}</Fact>
      <Fact label="Somebody else found it first">{counted(row.found_first_by_somebody_else, "findings, in none of the times above")}</Fact>
    </Block>
  );
}

const ENDS: Array<[string, string, string]> = [
  ["answered", "A person answered it", "are still unanswered"],
  ["held_back", "It was held back", "were not held back"],
  ["not_seen_on_retest", "A retest no longer showed it, which is not a fix", "have no such retest"],
];

function Answer({ row, stops }: { row: Doc; stops: Doc | null }) {
  return (
    <Block title="Time to answer" testId="time-to-answer">
      <p className={NOTE}>It begins when the finding was first recorded. One not answered by a mark counts against it, and one too new for it is counted apart.</p>
      {ENDS.map(([key, label, open]) => {
        const end = obj(row[key]);
        if (end === null) return <p key={key} className={WARN}>{label}: could not be read.</p>;
        return (
          <div key={key} className="space-y-1" data-end={key}>
            <Fact label={label}><Spread row={end} open={open} /></Fact>
            <ul className="space-y-0.5 pl-3 text-[12px] text-muted-foreground">
              {list(end.marks).map((one, index) => {
                const mark = obj(one), days = whole(mark?.days);
                return (
                  <li key={index} data-mark={days ?? ""}>
                    Within {days ?? "?"} {days === 1 ? "day" : "days"}: <span className="text-foreground">{text(mark?.reads) ?? NOT_KNOWN}</span>
                    {whole(mark?.judged) !== 0 && mark !== null && <>; {counted(mark.later, "later")}, {counted(mark.not_yet, "not yet")}</>}
                    ; {counted(mark?.too_new_to_judge, "too new to judge")}
                    {(whole(mark?.time_not_recorded) ?? 0) > 0 && <>; {counted(mark?.time_not_recorded, "at a time nobody recorded")}</>}
                  </li>
                );
              })}
            </ul>
            {whole(end.oldest_not_yet_seconds) !== null && <p className={NOTE}>{counted(end.not_yet, open)}, the oldest since <Time value={end.oldest_not_yet_seconds} />.</p>}
          </div>
        );
      })}
      <Fact label="A scan's Stop, until the engine answered it">
        <span data-testid="stops-answered">
          {stops === null ? <Absent>{NOT_KNOWN}</Absent> : <><Spread row={stops} open="are still owed" />; {counted(stops.still_owed, "still owed")}</>}
        </span>
      </Fact>
    </Block>
  );
}

/** A share as its counts, with the interval it stands in, or why it has none. */
function Share({ row }: { row: unknown }) {
  const doc = obj(row);
  if (doc === null || text(doc.reads) === null || doc.reads === NOT_KNOWN) return <Absent>{NOT_KNOWN}</Absent>;
  const why: Record<string, string> = { too_few_cases: "too few to say more than that", too_many_cases: "too many for the interval to be worked out" };
  return (
    <span className="text-foreground">
      {text(doc.reads)}
      <span className="text-muted-foreground">
        {typeof doc.low === "number" && typeof doc.high === "number" ? `; the share stands between ${doc.low} and ${doc.high}` : `; ${known(why, text(doc.why)) ?? "no interval was served"}`}
      </span>
    </span>
  );
}

function pair(value: unknown): string {
  const both = list(value).map(whole);
  return both.length === 2 && both[0] !== null && both[1] !== null ? `${both[0]} of ${both[1]}` : NOT_KNOWN;
}

function WrongAlarms({ row }: { row: Doc }) {
  return (
    <Block title="Wrong alarms among our alarms" testId="wrong-alarms">
      <Fact label="Called wrong, of the findings a person decided"><Share row={row} /></Fact>
      <Fact label="Not decided yet">
        {counted(row.undecided, "findings")}: the count would be {pair(row.if_no_undecided_one_is_wrong)} if none of them is wrong, and {pair(row.if_every_undecided_one_is_wrong)} if all are
      </Fact>
      {(whole(row.decided_by_nobody_recorded) ?? 0) > 0 && <p className={WARN}>{counted(row.decided_by_nobody_recorded, "more were decided before it was recorded who decides: they are in no figure here.")}</p>}
      <p className={NOTE}>This moves by itself, since new alarms come from new places. Only the same cases on two versions show what a change did.</p>
    </Block>
  );
}

const CHANGE: Record<string, string> = {
  fewer: "fewer after", more: "more after", no_difference_shown: "no difference shown, which is not the same as none", "not known": NOT_KNOWN,
};

function Pairs({ label, row }: { label: string; row: unknown }) {
  const doc = obj(row);
  if (doc === null) return <Fact label={label}><Absent>{NOT_KNOWN}</Absent></Fact>;
  return (
    <Fact label={label}>
      before <Share row={doc.before} />; after <Share row={doc.after} />; {known(CHANGE, text(doc.change)) ?? NOT_KNOWN}
      <span className="text-muted-foreground"> ({counted(doc.read_on_both, "cases read on both")}, {counted(doc.not_read_on_both, "not")}; {counted(doc.runs_before, "runs before")}, {counted(doc.runs_after, "after")})</span>
    </Fact>
  );
}

function BeforeAndAfter({ row }: { row: unknown }) {
  const doc = obj(row);
  if (doc === null) {
    return (
      <Block title="Wrong alarms before and after a change" testId="before-and-after">
        <p className={NOTE} data-testid="no-paired-run">Not known: no list of cases was run on two versions.</p>
      </Block>
    );
  }
  const others = list(doc.other_differences).filter((one): one is string => typeof one === "string");
  return (
    <Block title="Wrong alarms before and after a change" testId="before-and-after">
      {doc.readable !== true ? <p className={WARN}>{text(doc.rests_on) ?? "This run could not be read."}</p> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {doc.fewer_wrong_alarms === true && <Chip tone="info" testId="fewer">fewer wrong alarms, and no fewer attacks caught</Chip>}
            {doc.basis === "simulated" && <Chip tone="caution">run in a lab, not this deployment</Chip>}
            {doc.basis === "reported" && <Chip tone="caution">reported</Chip>}
          </div>
          <p className="text-[13px] text-foreground" data-testid="pairs-say">{text(doc.says) ?? NOT_KNOWN}</p>
          <Fact label="What was changed">{text(doc.change) ?? NOT_KNOWN}</Fact>
          <Fact label="What else differed">{others.length === 0 ? "nothing else, as reported" : others.join("; ")}</Fact>
          <Pairs label="Ordinary cases flagged" row={doc.wrong_alarms} />
          <Pairs label="Attack cases caught" row={doc.attacks_caught} />
          <p className={NOTE}>
            Cases the people who made the change had used are not in these: {counted(at(doc, "used_for_the_change", "wrong_alarms", "cases"), "ordinary")}, {counted(at(doc, "used_for_the_change", "attacks_caught", "cases"), "attacks")}.
            Recorded <When iso={text(doc.recorded_at)} />.
          </p>
        </>
      )}
    </Block>
  );
}

export function OutcomesView({ answer, deployment }: { answer: unknown; deployment?: string }) {
  const doc = obj(answer), find = obj(doc?.time_to_find), respond = obj(doc?.time_to_answer), wrong = obj(doc?.wrong_alarms);
  if (doc === null || find === null || respond === null || wrong === null) {
    return <p className={WARN} data-testid="outcomes-unreadable">The answer could not be read as these measures, so what they are is not known here.</p>;
  }
  if (deployment !== undefined && doc.deployment !== deployment) {
    return <p className={WARN} data-testid="outcomes-other-deployment">Athena-Backend answered for another deployment, so nothing is shown as this one's.</p>;
  }
  return (
    <div className="space-y-3">
      <p className={NOTE} data-testid="outcomes-window">
        For the findings first recorded from <When iso={text(at(doc, "window", "from"))} /> up to <When iso={text(at(doc, "window", "to"))} />.
      </p>
      <Find row={find} />
      <Answer row={respond} stops={obj(doc.scan_stops_answered)} />
      <WrongAlarms row={wrong} />
      <BeforeAndAfter row={doc.before_and_after} />
    </div>
  );
}

const TITLE = "Time and wrong alarms";

export function OutcomesSampleScreen({ answer }: { answer: unknown }) {
  return (
    <Section title={TITLE} icon={<Timer className="h-4 w-4 text-primary" />} testId="outcomes-section">
      <SamplePanelLabel />
      <OutcomesView answer={answer} />
    </Section>
  );
}

export default function OutcomesScreen({ deployment }: { deployment: string }) {
  const source = served(useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/outcome-measures`] }));
  return (
    <div className="space-y-4">
    <Section title={TITLE} icon={<Timer className="h-4 w-4 text-primary" />} testId="outcomes-section">
      {source.state === "ready" ? <OutcomesView answer={source.data} deployment={deployment} /> : <NotInHand source={source} what="this deployment's times and wrong alarms" />}
    </Section>
    <DefenseNumbers deployment={deployment} />
    </div>
  );
}
