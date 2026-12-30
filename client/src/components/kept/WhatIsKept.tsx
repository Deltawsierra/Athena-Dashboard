/**
 * What is kept of each kind of record, and until when (athena-engine engine/kept.py): the rule, who chose
 * it or that nobody did, the end, and how much was not written because of the rule. Beneath them, what is
 * the same for everybody. An administrator changes a kind's rule and end, under their own name.
 *
 * A SHORTER END reaches older records seven days after it was chosen, and the form says so before the
 * press. This page removes nothing. No Stop reads a rule or waits for one.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Archive } from "lucide-react";
import { KEPT_DAYS_LEAST, KEPT_DAYS_MOST, KEPT_FOR_ALL, KEPT_GRACE_DAYS, KEPT_KINDS, KEPT_RULES } from "@shared/engine-lists";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, CARD, FIELD, Labelled, NOTE, Say, WARN, counted, useAdmin } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { Fact, Section, dayWords } from "@/components/authority/parts";
import { EngineRead, WhatBecame, useEngineWrite } from "./parts";

const MEANS: Record<string, string> = {
  keep: "Each record is written as it was handed in, without what the engine never writes.", shorten: "Each record is written without the part named here.",
  "count only": "No record is written, only how many there were.", "do not write": "No record is written, only how many were left out.",
};
/** Of a file that was handed in only its bytes have an end. */
const KEEPS_A_FILE = "The bytes of the file stay as they came until their end. The record that it came in stays after that.";
const WRITES = ["keep", "shorten"];
const day = (value: unknown) => (text(value) === null ? null : dayWords(text(value)!));

function ChooseForm({ kind, write }: { kind: Doc; write: ReturnType<typeof useEngineWrite> }) {
  const now = whole(kind.days), rules = list(kind.may_be).map(text).filter((one): one is string => one !== null && (KEPT_RULES as readonly string[]).includes(one));
  const [rule, setRule] = useState(text(kind.rule) ?? ""), [days, setDays] = useState(now === null ? "" : String(now)), [problem, setProblem] = useState<string | null>(null);
  const asked = /^[0-9]{1,4}$/.test(days.trim()) ? Number(days) : null, shorter = asked !== null && (now === null || asked < now);
  return (
    <form className="space-y-2" data-testid="kept-form" onSubmit={(event) => {
      event.preventDefault();
      const missing = !rules.includes(rule) ? "Choose a rule." : asked === null || asked < KEPT_DAYS_LEAST || asked > KEPT_DAYS_MOST ? `Choose ${KEPT_DAYS_LEAST} to ${KEPT_DAYS_MOST.toLocaleString("en-US")} days.`
        : rule === kind.rule && asked === now ? "This is what is in force already." : null;
      if (missing !== null) return setProblem(missing);
      write.send("/api/engine/kept", { kind: kind.kind, rule, days: asked });
    }}>
      <div className="grid gap-2 md:grid-cols-2">
        <Labelled label="The rule for what is written from now on">
          <select className={FIELD} value={rule} disabled={write.pending} onChange={(event) => { setRule(event.target.value); setProblem(null); }} data-testid="kept-rule">{rules.map((one) => <option key={one} value={one}>{one}</option>)}</select>
        </Labelled>
        <Labelled label="Days until its end"><input className={FIELD} inputMode="numeric" value={days} disabled={write.pending} autoComplete="off" onChange={(event) => { setDays(event.target.value); setProblem(null); }} data-testid="kept-days" /></Labelled>
      </div>
      {rule === "shorten" && text(kind.shorten_leaves_out) !== null && <p className={NOTE}>Left out: {text(kind.shorten_leaves_out)}.</p>}
      {!WRITES.includes(rule) && <p className={WARN}>From then on no such record is written, and what was not written cannot be brought back.</p>}
      {shorter && (
        <p className={WARN} data-testid="kept-shorter">
          This end is shorter{now === null ? " than one that was not said" : ` than the ${now} days of today`}. {KEPT_GRACE_DAYS} days after you choose it, {KEPT_FOR_ALL.includes(text(kind.kind) ?? "") ? "it reaches the files that are here already: the bytes of those past the new end are then removed." : "it reaches older records too: those past the new end are then in no answer and are removed."} Until then you can take it back by choosing the longer end again.
        </p>
      )}
      <p className={NOTE}>It is recorded under your name, and the choice before it stays on record.</p>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.pending} data-testid="button-kept">{write.pending ? "Recording…" : "Choose this"}</button>
    </form>
  );
}

function Kind({ kind, admin }: { kind: Doc; admin: boolean }) {
  const [open, setOpen] = useState(false), write = useEngineWrite("kept", "The engine recorded your choice. The list is read again from it.");
  const forAll = KEPT_FOR_ALL.includes(text(kind.kind) ?? "");
  const rule = text(kind.rule), chosen = obj(kind.chosen_by), not = whole(kind.not_written), by = list(kind.not_written_by_month).map(obj), earlier = list(kind.earlier).map(obj), ends = day(kind.written_today_ends), days = whole(kind.days);
  return (
    <li className={CARD} data-testid="kept-kind" data-kind={text(kind.kind) ?? ""}>
      <h3 className="text-[14px] font-semibold text-foreground"><Say value={kind.label} absent="A kind that was not named" /></h3>
      <p className={NOTE}>What a record holds: <Say value={kind.holds} absent="not said" /></p>
      <p className="text-[15px] font-semibold text-foreground" data-testid="kept-rule-says">{rule === null ? "The rule is not known." : `${sentence(rule).replace(/\.$/, "")}${rule === "shorten" && text(kind.shorten_leaves_out) !== null ? `, without ${text(kind.shorten_leaves_out)}` : ""}`}</p>
      {rule !== null && Object.hasOwn(MEANS, rule) && <p className={NOTE}>{forAll && rule === "keep" ? KEEPS_A_FILE : MEANS[rule]}</p>}
      {forAll && <p className={NOTE} data-testid="kept-for-all">The same for every customer of this engine. Only somebody whose key belongs to no single customer can change it.</p>}
      <div className="space-y-0.5">
        <Fact label="Who chose it">{kind.chosen_by === null ? "Nobody chose. This is how the engine comes." : chosen === null ? <span className="text-amber-400">not known</span> : <><Say value={chosen.by} />, on {day(chosen.at) ?? "a day that was not said"}</>}</Fact>
        <Fact label="Its end">{days === null ? <span className="text-amber-400">not known</span> : `${days} days after ${text(kind.days_counted_from) ?? "a day that was not said"}.`}{ends !== null ? ` What is written today ends on ${ends}.` : rule !== null && !WRITES.includes(rule) ? " Nothing is written now." : ""}</Fact>
        <Fact label="Not written so far">{not === null ? <span className="text-amber-400">not known</span> : <span data-testid="kept-not-written">{not.toLocaleString("en-US")}</span>}</Fact>
      </div>
      {(by.length > 0 || earlier.length > 0) && (
        <OnDemand label="what was not written, by month, and the choices before this one" testId="kept-more">
          {() => (
            <ul className="space-y-1 text-[12px] text-foreground">
              {by.map((one, i) => <li key={`m${i}`}><Say value={one?.month} />: {whole(one?.times)?.toLocaleString("en-US") ?? "a number not said"} not written under “<Say value={one?.rule} />”{text(one?.of) !== null && <>, of <Say value={one?.of} /></>}</li>)}
              {earlier.map((one, i) => <li key={`e${i}`}>Before: “<Say value={one?.rule} />”, {counted(whole(one?.days) ?? 0, "day")}, chosen by <Say value={one?.by} /> on {day(one?.at) ?? "a day that was not said"}</li>)}
            </ul>
          )}
        </OnDemand>
      )}
      <WhatBecame became={write.became} />
      {admin && (KEPT_KINDS as readonly string[]).includes(text(kind.kind) ?? "") && <OnDemand label="the form to change it" testId="kept-change" open={open} onToggle={setOpen}>{() => <ChooseForm key={`${rule} ${days}`} kind={kind} write={write} />}</OnDemand>}
    </li>
  );
}

export function KeptView({ answer, admin }: { answer: Doc; admin: boolean }) {
  const kinds = list(answer.kinds).map(obj), fixed = list(answer.not_chosen_here).map(obj);
  return (
    <div className="space-y-4">
      <p className={NOTE}>Kept for <Say value={answer.tenant} absent="a customer whose name was not served" />. {admin ? "You are an administrator here, so you can change a rule." : "Only an administrator changes a rule."}</p>
      <ul className="space-y-3">{kinds.map((one, i) => (one === null ? <li key={i} className={WARN}>A kind that could not be read.</li> : <Kind key={text(one.kind) ?? i} kind={one} admin={admin} />))}</ul>
      <OnDemand label="what is the same for everybody" testId="kept-fixed">
        {() => fixed.length === 0 ? <p className={WARN}>What is the same for everybody was not served.</p> : (
          <ul className="space-y-3">{fixed.map((one, i) => <li key={i} className={CARD}><h4 className="text-[13px] font-semibold text-foreground"><Say value={one?.label} /></h4><Fact label="Written"><Say value={one?.written} /></Fact><Fact label="End"><Say value={one?.ends} /></Fact><Fact label="Why"><Say value={one?.because} /></Fact></li>)}</ul>
        )}
      </OnDemand>
      <p className={NOTE}>
        Past its end a record is in no answer. It is removed with the next record of its kind, and until then it is still in the engine&apos;s own file. Copies you exported or backed up yourself are
        not reached by any of this.
      </p>
    </div>
  );
}

export default function WhatIsKept() {
  const admin = useAdmin(), query = useQuery<unknown>({ queryKey: ["/api/engine/kept"], retry: false });
  return <Section title="What is kept, and until when" icon={<Archive className="h-4 w-4 text-primary" />} testId="kept-section"><EngineRead query={query} what="what is kept">{(answer) => <KeptView answer={answer} admin={admin} />}</EngineRead></Section>;
}
