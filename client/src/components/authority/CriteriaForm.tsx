/**
 * The form acceptance criteria are written in (Criteria.tsx): a name for the list and its
 * criteria, each a sentence for people and what it asks of a run.
 *
 * What a criterion may ask is picked, never typed: the figures, how each may be read, which way
 * its limit goes and what it counts in are Athena-Backend's own (shared/acceptance-criteria.ts).
 * Before anything is sent, each criterion is shown as the sentence Athena-Backend will read it
 * by, and one it would refuse is said with why. It decides all the same.
 *
 * The next version of a list starts from the version in force, where every one of its criteria
 * could be read back to the word; otherwise it starts empty, and says so.
 */
import { useState, type ReactNode } from "react";
import {
  CASES_MOST, CRITERIA_MOST, EVIDENCE, FIGURES, READ_ON, RECORD_NAME, asksOf, criteriaProblem, criterionServed,
  type Criterion, type WriteCriteriaBody,
} from "@shared/acceptance-criteria";
import { obj } from "@/lib/economics";

const NOTE = "text-[12px] leading-relaxed text-muted-foreground";
const WARN = "text-[12px] leading-relaxed text-amber-400";
const BUTTON = "rounded-md border border-border px-2 py-1 text-[12px] font-medium text-foreground hover:bg-muted disabled:opacity-60";
const FIELD = "w-full rounded-md border border-border bg-background px-2 py-1 text-[12px] text-foreground";

/** A criterion as it is typed: the fewest cases is text until it is sent. */
type Draft = Omit<Criterion, "minItems"> & { minItems: string };
const FIRST = Object.keys(FIGURES)[0];
const EMPTY: Draft = { id: "", text: "", family: "", figure: FIRST, on: FIGURES[FIRST].on[0], unit: FIGURES[FIRST].units[0], limit: "", minItems: "", evidence: EVIDENCE[0] };
const typed = (one: Criterion): Draft => ({ ...one, minItems: String(one.minItems) });
const criterionOf = (one: Draft): Criterion => ({ ...one, minItems: /^[0-9]{1,6}$/.test(one.minItems) ? Number(one.minItems) : NaN });

const EVIDENCE_WORDS: Record<string, string> = {
  observed: "observed: signed by the engine that saw it", reported: "reported: an administrator's word is enough", simulated: "made in a lab is enough",
};

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-0.5 text-[12px] text-muted-foreground"><span>{label}</span>{children}</label>;
}

function OneCriterion({ at, one, change, remove, pending }: { at: number; one: Draft; change: (part: Partial<Draft>) => void; remove: (() => void) | null; pending: boolean }) {
  const figure = FIGURES[one.figure] ?? FIGURES[FIRST];
  const share = one.on === "rate" || one.on === "upper_95";
  const pick = (value: string, onChange: (value: string) => void, options: Array<[string, string]>, testId: string) => (
    <select className={FIELD} value={value} disabled={pending} onChange={(event) => onChange(event.target.value)} data-testid={`${testId}-${at}`}>
      {options.map(([key, words]) => <option key={key} value={key}>{words}</option>)}
    </select>
  );
  const type = (value: string, part: keyof Draft, testId: string) => (
    <input className={FIELD} value={value} disabled={pending} autoComplete="off" onChange={(event) => change({ [part]: event.target.value })} data-testid={`${testId}-${at}`} />
  );
  return (
    <fieldset className="space-y-2 rounded-md border border-border/60 p-2" data-testid="criterion-form">
      <legend className="px-1 text-[12px] font-medium text-foreground">Criterion {at + 1}</legend>
      <Labelled label="What it says, in one line for people">{type(one.text, "text", "criterion-text")}</Labelled>
      <div className="grid gap-2 md:grid-cols-2">
        <Labelled label="A short name: a to z, 0 to 9, dot, dash and underscore">{type(one.id, "id", "criterion-id")}</Labelled>
        <Labelled label="The case family of the runs it reads">{type(one.family, "family", "criterion-family")}</Labelled>
        <Labelled label="The figure">
          {pick(one.figure, (key) => change({ figure: key, on: FIGURES[key].on[0], unit: FIGURES[key].units[0] }), Object.entries(FIGURES).map(([key, { label }]) => [key, label]), "criterion-figure")}
        </Labelled>
        <Labelled label="Read as">{pick(one.on, (on) => change({ on }), figure.on.map((on) => [on, READ_ON[on]]), "criterion-on")}</Labelled>
        <Labelled label="Counted in">{pick(one.unit, (unit) => change({ unit }), figure.units.map((unit) => [unit, `${unit}s`]), "criterion-unit")}</Labelled>
        <Labelled label={`${figure.side === "at_most" ? "At most" : "At least"}: ${share ? "a share from 0 to 1, as 0.02" : "a whole number"}`}>{type(one.limit, "limit", "criterion-limit")}</Labelled>
        <Labelled label={`From at least this many cases, 1 to ${CASES_MOST}`}>{type(one.minItems, "minItems", "criterion-least")}</Labelled>
        <Labelled label="On evidence that is">{pick(one.evidence, (evidence) => change({ evidence }), EVIDENCE.map((one_) => [one_, EVIDENCE_WORDS[one_]]), "criterion-evidence")}</Labelled>
      </div>
      {remove !== null && <button type="button" className={BUTTON} disabled={pending} onClick={remove}>Take criterion {at + 1} out</button>}
    </fieldset>
  );
}

export function CriteriaForm({ from, pending, busy, onWrite }: {
  /** The version in force the next one follows; null for a new list. */
  from: { key: string; digest: string; items: unknown[] } | null;
  pending: boolean;
  /** A write of a record is out, this one or another. */
  busy: boolean;
  onWrite: (body: WriteCriteriaBody) => void;
}) {
  const served = (from?.items ?? []).map(obj).map((one) => criterionServed(one?.id, one?.text, one?.asks));
  const whole = served.length > 0 && served.every((one): one is Criterion => one !== null);
  const start = whole ? (served as Criterion[]).map(typed) : [EMPTY];
  const [key, setKey] = useState("");
  const [items, setItems] = useState<Draft[]>(start);
  const [reviewing, setReviewing] = useState(false);
  const name = from?.key ?? key;
  const all = items.map(criterionOf);
  const same = whole && JSON.stringify(all) === JSON.stringify(served);
  const problem = !RECORD_NAME.test(name) ? "The list's name is 1 to 64 of a to z, 0 to 9, dot, dash and underscore, and starts with a letter or a digit."
    : criteriaProblem(all) ?? (same ? "This says what the version in force already says, so there is nothing to write." : null);
  const change = (at: number, part: Partial<Draft>) => { setItems(items.map((one, index) => (index === at ? { ...one, ...part } : one))); setReviewing(false); };
  return (
    <div className="space-y-2" data-testid="criteria-form">
      {from === null ? (
        <Labelled label="A name for these criteria, as they are referred to">
          <input className={FIELD} value={key} disabled={pending} autoComplete="off" onChange={(event) => { setKey(event.target.value); setReviewing(false); }} data-testid="criteria-key" />
        </Labelled>
      ) : (
        <p className={whole ? NOTE : WARN} data-testid="criteria-form-from">
          {whole ? `This starts from the version in force of ${from.key}. The version itself stays as it is.`
            : `What the version in force of ${from.key} asks could not be read back to the word, so nothing is filled in from it: write the whole of the next version here.`}
        </p>
      )}
      {items.map((one, at) => (
        <OneCriterion key={at} at={at} one={one} pending={pending} change={(part) => change(at, part)}
          remove={items.length === 1 ? null : () => { setItems(items.filter((_one, index) => index !== at)); setReviewing(false); }} />
      ))}
      {items.length < CRITERIA_MOST && <button type="button" className={BUTTON} disabled={pending} onClick={() => { setItems([...items, EMPTY]); setReviewing(false); }} data-testid="button-criterion-add">Add a criterion</button>}
      {problem !== null ? <p className={WARN} data-testid="criteria-problem">{problem}</p> : !reviewing ? (
        <div><button type="button" className={BUTTON} onClick={() => setReviewing(true)} data-testid="button-criteria-review">Read it over</button></div>
      ) : (
        <div className="space-y-2 rounded-md border border-border/60 p-2" data-testid="criteria-review">
          <p className={NOTE}>Athena-Backend will read {name} by these words. Criteria are not edited once written, and they judge no run until another administrator agrees to them.</p>
          <ol className="space-y-1">
            {all.map((one) => <li key={one.id} className="text-[12px]"><span className="font-medium text-foreground">{one.text}</span> <span className="text-muted-foreground">{asksOf(one)}</span></li>)}
          </ol>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={busy} onClick={() => onWrite({ key: name, items: all, supersedes: from?.digest ?? null })} data-testid="button-criteria-write">{pending ? "Writing…" : "Write these criteria"}</button>
            <button type="button" className={BUTTON} disabled={pending} onClick={() => setReviewing(false)}>Change them</button>
          </div>
        </div>
      )}
    </div>
  );
}
