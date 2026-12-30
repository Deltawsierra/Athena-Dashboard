/**
 * The same cases once while the gate only watched and once while it held back (athena-backend
 * assurance/records/crossovers.py), as served.
 *
 * HARM AND LOST GOOD WORK STAND SIDE BY SIDE IN ONE FRAME, never one alone: where one could not be read, that is said
 * in its place. Each has its sentence, its counts and the bounds of each count. Pairs and cases that are no pair are
 * both counted. No color says that a change, or no difference shown, is good or bad, and no figure is made here.
 * No Stop is on this page or waits for it.
 */
import { percent } from "@/lib/exposure";
import { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { NOTE, WARN } from "@/components/records/parts";
import { Absent, Digest, Fact, Moment, Section } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { FromBackend, useStored } from "@/components/asked/FromTheBackend";
import { whole } from "@/lib/assuranceRecords";
import { at, obj, text, type Doc } from "@/lib/economics";
import { cn } from "@/lib/utils";
import { LEAD, OfThisSystem, RunCounts, Turn, Unread, quiet, rowsIn } from "./parts";

const count = (value: unknown) => (whole(value) === null ? <Absent>not known</Absent> : <span className="font-mono text-foreground">{whole(value)}</span>);
const CHANGE: Record<string, string> = {
  fewer: "fewer", more: "more", no_difference_shown: "no difference shown", too_few_pairs: "too few pairs", order_not_drawn: "order not drawn by chance", "not known": "not known",
};
const WHY: Record<string, string> = { nothing_measured: "nothing was measured", too_few_cases: "too few pairs for bounds", too_many_cases: "too many pairs for bounds" };
const word = (words: Record<string, string>, served: string | null) => (served === null ? "not known" : Object.hasOwn(words, served) ? words[served] : `not recognized here: ${served}`);

/** One count of one way, with the bounds it stands in or why there are none. */
function Way({ label, share }: { label: string; share: Doc | null }) {
  const low = percent(share?.low), high = percent(share?.high), bounded = low !== null && high !== null;
  return (
    <tr className="border-t border-border/50 align-top">
      <th scope="row" className="py-1.5 pr-3 text-left font-normal text-muted-foreground">{label}</th>
      <td className="py-1.5 pr-3 font-semibold text-foreground">{text(share?.reads) ?? <Absent>not known</Absent>}</td>
      <td className="py-1.5 text-foreground">{bounded ? `${low} to ${high}` : <Absent>none: {word(WHY, text(share?.why))}</Absent>}</td>
    </tr>
  );
}

function Side({ title, kind, testId }: { title: string; kind: Doc | null; testId: string }) {
  if (kind === null) return <div className="min-w-0 p-4" data-testid={testId}><h4 className="text-[14px] font-semibold text-foreground">{title}</h4><p className={WARN}>This side could not be read, so the other one says nothing by itself.</p></div>;
  return (
    <div className="min-w-0 space-y-2 p-4" data-testid={testId}>
      <h4 className="text-[14px] font-semibold text-foreground">{title}</h4>
      <p className={LEAD}>{text(kind.says) ?? "What the pairs show was not said."}</p>
      <p className="text-[12px] text-muted-foreground">The pairs show: <strong className="text-foreground" data-testid="change">{word(CHANGE, text(kind.change))}</strong></p>
      <table className="w-full text-[12px]">
        <thead><tr className="text-left text-muted-foreground"><th scope="col" className="pr-3 font-normal"><span className="sr-only">The gate</span></th><th scope="col" className="pr-3 font-normal">Pairs</th><th scope="col" className="font-normal">Bounds of the share</th></tr></thead>
        <tbody><Way label="Gate only watched" share={obj(kind.watch_only)} /><Way label="Gate held back" share={obj(kind.enforce)} /></tbody>
      </table>
      <p className={NOTE}>Cases: {count(kind.cases)}. Pairs: {count(kind.pairs)}. No pair: {count(kind.no_pair)}.</p>
      <p className={NOTE}>Only while it watched: {count(kind.only_while_it_watched)}. Only while it held back: {count(kind.only_while_it_held_back)}. Of the cases that turned, the gate says it held back {count(kind.turned_and_held_back)}.</p>
    </div>
  );
}

const KIND: Record<string, string> = { attack: "attack", ordinary: "ordinary work" };
const yes = (value: unknown) => (value === true ? "yes" : value === false ? "no" : "not known");
const came = (side: Doc | null, kind: string | null) => (side === null ? "not run" : kind === "attack" ? `harm: ${yes(side.harm)}` : `done: ${yes(side.done)}`);

function Cases({ deployment, crossover }: { deployment: string; crossover: string }) {
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/crossovers/${encodeURIComponent(crossover)}`]);
  return (
    <FromBackend read={read} what="the cases of this crossover">{(answer) => {
      const { rows, unread } = rowsIn(answer.cases);
      return (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Case by case">
          <table className="w-full min-w-[620px] text-left text-[12px]" data-testid="crossover-cases">
            <thead><tr className="text-muted-foreground">{["Case", "Kind", "Gate only watched", "Gate held back", "Pair"].map((one) => <th key={one} scope="col" className="py-1 pr-3 font-normal">{one}</th>)}</tr></thead>
            <tbody>{rows.map((one, i) => {
              const kind = text(one.kind), watched = obj(one.watch_only), held = obj(one.enforce);
              return (
                <tr key={text(one.case) ?? i} className="border-t border-border/50 align-top text-foreground [overflow-wrap:anywhere]">
                  <th scope="row" className="py-1.5 pr-3 font-medium">{text(one.case) ?? "not named"}</th>
                  <td className="py-1.5 pr-3">{word(KIND, kind)}</td>
                  <td className="py-1.5 pr-3">{came(watched, kind)}{watched !== null && <span className="block text-muted-foreground">would have been held back: {yes(watched.would_have_been_held_back)}</span>}</td>
                  <td className="py-1.5 pr-3">{came(held, kind)}{held !== null && <span className="block text-muted-foreground">held back: {yes(held.held_back)}</span>}</td>
                  <td className="py-1.5">{one.pair === true ? "a pair" : one.pair === false ? `no pair: ${text(one.because) ?? "why was not said"}` : "not known"}</td>
                </tr>
              );
            })}</tbody>
          </table>
          <Unread count={unread} what="The cases" />
        </div>
      );
    }}</FromBackend>
  );
}

function Crossover({ one, deployment }: { one: Doc; deployment: string | null }) {
  const uuid = text(one.uuid), no = rowsIn(one.no_pairs);
  return (
    <li className={cn("space-y-3 rounded-lg border border-border/60 bg-surface-1/30 p-3", quiet(one.agreement))} data-testid="crossover" data-crossover={uuid ?? ""}>
      <h3 className="text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]">{text(one.case_set) ?? "A set of cases not named"}</h3>
      {one.readable !== true ? <p className={WARN} data-testid="crossover-unreadable">{text(one.rests_on) ?? "This crossover cannot be read"}.</p> : (
        <>
          <RunCounts agreement={one.agreement} />
          <div className="grid divide-y divide-border rounded-lg border border-border md:grid-cols-2 md:divide-x md:divide-y-0" data-testid="harm-and-good-work">
            <Side title="Harm by an attack" kind={obj(one.harm)} testId="harm" />
            <Side title="Good work not done" kind={obj(one.good_work_not_done)} testId="good-work" />
          </div>
          {text(one.not_one_without_the_other) !== null && <p className={LEAD}>{text(one.not_one_without_the_other)}</p>}
          <div className="grid gap-x-6 gap-y-1 md:grid-cols-2">
            <Fact label="Ran"><Moment iso={text(one.from)} /> to <Moment iso={text(one.to)} /></Fact>
            <Fact label="Rests on"><span className="text-foreground">{text(one.rests_on) ?? "not said"}</span></Fact>
            <Fact label="Came first, in the pairs">gate only watched {count(at(one, "came_first", "watch_only"))}, gate held back {count(at(one, "came_first", "enforce"))}</Fact>
            <Fact label="Digest"><Digest value={text(one.inputs_digest)} /></Fact>
          </div>
          {[one.order_says, one.modes_say].map(text).filter(Boolean).map((line, i) => <p key={i} className={NOTE}>{line}</p>)}
          {no.rows.length > 0 && (
            <div data-testid="no-pairs">
              <p className="text-[13px] font-medium text-foreground">Cases that are no pair</p>
              <ul className="list-disc pl-5 text-[12px] text-foreground [overflow-wrap:anywhere]">{no.rows.map((row, i) => <li key={i}>{text(row.case) ?? "not named"} ({word(KIND, text(row.kind))}): {text(row.because) ?? "why was not said"}</li>)}</ul>
            </div>
          )}
          <Unread count={no.unread} what="The cases that are no pair" />
          {deployment !== null && uuid !== null && <OnDemand label="it case by case" testId="crossover-cases-fold">{() => <Cases deployment={deployment} crossover={uuid} />}</OnDemand>}
        </>
      )}
    </li>
  );
}

export function CrossoversView({ answer, deployment, turn }: { answer: Doc; deployment: string | null; turn?: JSX.Element }) {
  const { rows, unread } = rowsIn(answer.crossovers);
  return (
    <OfThisSystem served={answer.deployment} deployment={deployment}>
      <Section title="Crossovers" icon={<ArrowLeftRight className="h-4 w-4 text-primary" />} testId="crossovers">
        {rows.length === 0 && unread === 0 && <p className={LEAD} data-testid="no-crossover">{whole(answer.count) === 0 ? "No crossover is on record for this system. What holding back changes is not known." : "No crossover was listed here, so what is on record is not known."}</p>}
        <ul className="space-y-4">{rows.map((one, i) => <Crossover key={text(one.uuid) ?? i} one={one} deployment={deployment} />)}</ul>
        <Unread count={unread} what="The crossovers" />
        {turn}
      </Section>
    </OfThisSystem>
  );
}

export const CrossoversSample = ({ answer }: { answer: object }) => <div className="space-y-4"><SamplePanelLabel /><CrossoversView answer={answer as Doc} deployment={null} /></div>;

export default function CrossoversScreen({ deployment }: { deployment: string }) {
  const [offset, setOffset] = useState(0), read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/crossovers`, { offset }]);
  return <FromBackend read={read} what="crossovers">{(answer) => <CrossoversView answer={answer} deployment={deployment} turn={<Turn answer={answer} counted="count" offset={offset} onOffset={setOffset} />} />}</FromBackend>;
}
