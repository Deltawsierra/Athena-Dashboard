/**
 * The cases to judge, oldest first. A person says right, wrong or cannot tell, and why; the keys do it too:
 * up and down (or k and j) move, r, w and c judge the case in hand. A reason stays in its field until changed.
 */
import { useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { WAS, type ActKind } from "@shared/acting-alone";
import { obj, text, type Doc } from "@/lib/economics";
import { cn } from "@/lib/utils";
import { BUTTON, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { Moment, NotInHand, served } from "@/components/authority/parts";
import { AT, KIND_WORDS, WasSaid, docs, lines, n, useAct } from "./actingParts";

const KEYS: Record<string, (typeof WAS)[number]> = { r: "right", w: "wrong", c: "cannot tell" };
const BUTTON_WORDS = { right: "Right (R)", wrong: "Wrong (W)", "cannot tell": "Cannot tell (C)" } as const;

export function CasesView({ answer, canWrite }: { answer: Doc; canWrite: boolean }) {
  const found = docs(answer.cases), act = useAct();
  const [at, setAt] = useState(0), [because, setBecause] = useState(""), [record, setRecord] = useState(""), [needsWhy, setNeedsWhy] = useState(false);
  const why = useRef<HTMLInputElement>(null), rows = useRef<Array<HTMLLIElement | null>>([]);
  const here = Math.min(at, Math.max(0, found.length - 1));

  const move = (to: number) => { const next = Math.max(0, Math.min(found.length - 1, to)); setAt(next); rows.current[next]?.focus(); };
  const judge = (row: number, was: (typeof WAS)[number]) => {
    const id = n(found[row]?.id);
    if (!canWrite || id === null || act.pending) return;
    if (because.trim() === "") { setNeedsWhy(true); why.current?.focus(); return; }
    setNeedsWhy(false);
    setAt(row);
    act.send(`${AT}/cases/${id}/judge`, { was, because: because.trim(), ...(record.trim() === "" ? {} : { record: record.trim() }) }, () => [`Case ${id} judged ${was}.`]);
  };
  const keys = (event: KeyboardEvent<HTMLUListElement>) => {
    const from = event.target as HTMLElement;
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || ["INPUT", "SELECT", "TEXTAREA"].includes(from.tagName)) return;
    const key = event.key.toLowerCase();
    if (key === "arrowdown" || key === "j") move(here + 1);
    else if (key === "arrowup" || key === "k") move(here - 1);
    else if (KEYS[key]) judge(here, KEYS[key]);
    else return;
    event.preventDefault();
  };

  if (found.length === 0) return <p className={NOTE} data-testid="no-cases">No case waits here.</p>;
  return (
    <div className="space-y-3">
      {canWrite && (
        <div className="space-y-2">
          <p className={NOTE}>Judge from the top: an older case without a word counts as wrong once a younger one is judged. Keys: ↑ ↓ move, R right, W wrong, C cannot tell.</p>
          <div className="grid gap-2 md:grid-cols-2">
            <Labelled label="Why (kept for the next case until you change it)"><input ref={why} className={FIELD} value={because} maxLength={500} onChange={(event) => setBecause(event.target.value)} data-testid="case-why" /></Labelled>
            <Labelled label="Read from a record? Name it (else it is your own judgement)"><input className={FIELD} value={record} maxLength={500} onChange={(event) => setRecord(event.target.value)} /></Labelled>
          </div>
          {needsWhy && <p className={WARN} role="alert">Write why first, then judge.</p>}
        </div>
      )}
      <WasSaid act={act} />
      <ul className="space-y-2" onKeyDown={keys}>
        {found.map((one, i) => <Case key={n(one.id) ?? i} one={one} row={(node) => { rows.current[i] = node; }} chosen={canWrite && i === here} choose={() => setAt(i)} canWrite={canWrite} judge={(was) => judge(i, was)} pending={act.pending} />)}
      </ul>
    </div>
  );
}

function Case({ one, row, chosen, choose, canWrite, judge, pending }: { one: Doc; row: (node: HTMLLIElement | null) => void; chosen: boolean; choose: () => void; canWrite: boolean; judge: (was: (typeof WAS)[number]) => void; pending: boolean }) {
  const act = useAct(), id = n(one.id), kind = one.kind as ActKind, proposal = obj(one.proposal), judged = docs(one.judged)[0];
  const answered = text(one.answered), times = n(one.times);
  // Beside, a hold can be ended and a slowing cannot: the engine says so itself if asked.
  const back = one.done === true && one.step === 2 && kind !== "refuse_request" && !answered;
  return (
    <li ref={row} tabIndex={0} onFocus={choose} data-testid="case" data-case={id ?? ""} data-chosen={String(chosen)}
      className={cn("space-y-2 rounded-lg border bg-surface-0/50 p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring", chosen ? "border-primary" : "border-border")}>
      <p className="text-[13px] font-semibold text-foreground">{KIND_WORDS[kind] ?? "A kind this console does not know"}: <span className="font-mono">{text(one.address) || "no address"}</span></p>
      <p className="text-[13px] text-foreground">{text(one.says)}</p>
      <p className={NOTE}>Seen for: {text(one.reason)?.replace(/_/g, " ") ?? "not said"}{lines(one.matched).length > 0 ? ` (${lines(one.matched).join(", ").replace(/_/g, " ")})` : ""}. First seen <Moment iso={text(one.first_at)} />{times !== null && times > 1 ? `, ${times} times` : ""}.{answered ? ` ${answered}.` : ""}</p>
      {judged && <p className="text-[12px] font-medium text-foreground">Judged {text(judged.was)} by {text(judged.by)}: {text(judged.because)}</p>}
      {proposal && (
        <div className="space-y-2">
          <p className="text-[13px] text-foreground">Proposed: {text(proposal.if_you_do_it)}</p>
          <OnDemand label="what it reaches and could break" testId="proposal">{() => <ul className="space-y-1">{docs(proposal.options).map((each, i) => <li key={i} className={NOTE}>{text(each.what)} Reaches: {text(each.reaches)} Could break: {text(each.could_break)} Taking it back: {text(each.taking_it_back)}</li>)}</ul>}</OnDemand>
        </div>
      )}
      {canWrite && (
        <div className="flex flex-wrap gap-2">
          {WAS.map((was) => <button key={was} type="button" className={BUTTON} disabled={pending} data-testid={`judge-${was.replace(" ", "-")}`} onClick={() => judge(was)}>{BUTTON_WORDS[was]}</button>)}
          {proposal && !answered && <button type="button" className={BUTTON} disabled={act.pending} data-testid="button-do" onClick={() => act.send(`${AT}/cases/${id}/do`, {}, (done) => [text(done.done) ?? "Done."])}>Do it</button>}
          {back && <button type="button" className={BUTTON} disabled={act.pending} data-testid="button-take-back" onClick={() => act.send(`${AT}/cases/${id}/take-back`, {}, (done) => [text(done.taken_back) ?? "Taken back."])}>Take it back</button>}
        </div>
      )}
      <WasSaid act={act} />
    </li>
  );
}

export default function ActingCases({ kind: from, canWrite }: { kind: ActKind | ""; canWrite: boolean }) {
  const [kind, setKind] = useState<ActKind | "">(from), [waiting, setWaiting] = useState(true), [after, setAfter] = useState(0);
  const query = useQuery<unknown>({ queryKey: ["/api/engine/acting-alone/cases", { kind, only_without_a_word: waiting ? "true" : "", after: after || "" }], retry: false });
  const source = served(query), answer = obj(obj(source.state === "ready" ? source.data : null)?.answer), next = n(answer?.next_after);
  return (
    <section className="space-y-3" data-testid="cases">
      <h3 className="text-[16px] font-semibold text-foreground">Cases to judge, oldest first</h3>
      <div className="flex flex-wrap items-end gap-3">
        <Labelled label="Which kind"><select className={FIELD} value={kind} onChange={(event) => { setKind(event.target.value as ActKind | ""); setAfter(0); }}><option value="">all three</option>{Object.entries(KIND_WORDS).map(([key, words]) => <option key={key} value={key}>{words}</option>)}</select></Labelled>
        <label className="flex min-h-9 items-center gap-2 text-[13px] text-foreground"><input type="checkbox" checked={waiting} onChange={(event) => { setWaiting(event.target.checked); setAfter(0); }} />Only those nobody judged</label>
      </div>
      {source.state !== "ready" ? <NotInHand source={source} what="the cases" /> : answer === null ? <p className={WARN}>Not known: the cases could not be read.</p> : <CasesView answer={answer} canWrite={canWrite} />}
      <div className="flex flex-wrap gap-2">
        {after > 0 && <button type="button" className={BUTTON} onClick={() => setAfter(0)}>Back to the oldest</button>}
        {next !== null && <button type="button" className={BUTTON} onClick={() => setAfter(next)}>Next cases</button>}
      </div>
    </section>
  );
}
