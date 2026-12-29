/**
 * One question about a record a person hands in (server/asked.ts): one box to paste or open the record in, an
 * example of it, and the answer below. The engine answers; this console keeps nothing of either.
 *
 * AN ANSWER begins with one sentence, then what was looked at and what was not, then the rest. The example is
 * made up, so an answer about it says so. An answer stays marked as one of the record it was asked with: once the
 * box is changed it says that it is of the record from before. No Stop is on these parts or waits for an answer.
 */
import { useId, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { FileQuestion } from "lucide-react";
import { LOGS_MOST } from "@shared/engine-lists";
import { BUTTON, FIELD, NOTE, Say, WARN, lines } from "@/components/records/parts";
import { useQuestion } from "@/components/alerts/Asked";
import { Chip, Moment, Section, type Tone } from "@/components/authority/parts";
import { sentence as ended, whole } from "@/lib/assuranceRecords";
import { obj, text, type Doc } from "@/lib/economics";
import FromCsv, { type CsvInto } from "./FromCsv";

const HEAD = "text-[13px] font-semibold text-foreground", TEXT = "text-[13px] leading-relaxed text-foreground [overflow-wrap:anywhere]";
/** As a sentence. A line that begins with a name, such as report-job or anna.k, keeps it as it is written. */
export const sentence = (words: string): string => (/^[a-z]+(?:[\s,:;]|$)/.test(words) ? ended(words) : /[.!?]$/.test(words) ? words : `${words}.`);
export const HEADING = HEAD, WORDS = TEXT;
/** A count as served, or that it is not known: never a zero nobody counted. */
export const n = (value: unknown): string => whole(value)?.toLocaleString("en-US") ?? "not known";
export const many = (value: unknown, one: string, more = `${one}s`): string => `${n(value)} ${whole(value) === 1 ? one : more}`;

export function Verdict({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <p className="flex items-start gap-2 text-[16px] font-semibold leading-snug text-foreground" data-testid="asked-verdict" data-tone={tone}>
    <span aria-hidden="true" className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${tone === "critical" ? "bg-destructive" : tone === "warning" ? "bg-amber-400" : tone === "positive" ? "bg-emerald-500" : "bg-muted-foreground"}`} />
    <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
  </p>;
}

export function Points({ title, items, testId, none }: { title: string; items: string[]; testId?: string; none?: string }) {
  if (items.length === 0 && none === undefined) return null;
  return (
    <section className="space-y-1" data-testid={testId}>
      <h4 className={HEAD}>{title}</h4>
      {items.length === 0 ? <p className={NOTE}>{none}</p> : <ul className={`list-disc space-y-0.5 pl-5 ${TEXT}`}>{items.map((one, i) => <li key={i}>{sentence(one)}</li>)}</ul>}
    </section>
  );
}

/** What was looked at beside what was not: neither is left out, and what cannot be told stands with the second. */
export function Looked({ at, not }: { at: string[]; not: string[] }) {
  return <div className="grid gap-3 md:grid-cols-2"><Points title="What was looked at" items={at} testId="looked-at" none="Nothing was said of it." /><Points title="What was not, or is not known" items={not} testId="not-looked-at" none="The answer names nothing. That does not say there is nothing." /></div>;
}

/** `who`: null where nobody is named; left out where the record has no place for it. */
export interface Step { who?: string | null; what: ReactNode; because?: string | null }
export function Steps({ steps, none }: { steps: Step[]; none: string }) {
  return (
    <section className="space-y-1" data-testid="asked-steps">
      <h4 className={HEAD}>What to do next, in this order</h4>
      {steps.length === 0 ? <p className={NOTE}>{none}</p> : <ol className={`list-decimal space-y-1.5 pl-5 ${TEXT}`}>{steps.map((one, i) => (
        <li key={i}>{one.what} <span className="text-muted-foreground">{one.who ? `Who: ${one.who}. ` : one.who === null ? "Who does it: nobody is named. " : ""}{one.because ? sentence(one.because) : ""}</span></li>
      ))}</ol>}
    </section>
  );
}

export function Card({ title, chip, tone, children, testId }: { title: ReactNode; chip?: string | null; tone?: Tone; children?: ReactNode; testId?: string }) {
  return (
    <li className="min-w-0 space-y-1 rounded-lg border border-border/60 bg-surface-1/30 p-3" data-testid={testId}>
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground [overflow-wrap:anywhere]"><span className="min-w-0">{title}</span>{chip && <Chip tone={tone ?? "neutral"}>{chip}</Chip>}</p>
      {children}
    </li>
  );
}

export interface QuestionProps {
  title: string;
  /** What to hand in, in a sentence. */
  about: string;
  url: string;
  /** One object; or, for a question that reads lines, the lines. */
  example: object | string;
  /** Each part of the record, and what it says. */
  wants: ReadonlyArray<readonly [part: string, says: string]>;
  /** What else is true of what is kept, where it is not nothing. */
  kept?: string;
  view: (made: Doc) => ReactNode;
  testId: string;
  /** The lists of the record that a CSV export can be read into. */
  csv?: CsvInto;
}

export default function Question({ title, about, url, example, wants, kept, view, testId, csv }: QuestionProps) {
  const { pending, error, answer, ask } = useQuestion(url), box = useId();
  const [record, setRecord] = useState(""), [problem, setProblem] = useState<string | null>(null), [askedWith, setAskedWith] = useState("");
  const asLines = typeof example === "string", made = asLines ? example : JSON.stringify(example, null, 2);
  const put = (words: string) => { setRecord(words); setProblem(null); };
  const open = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    if (file.size > LOGS_MOST) return setProblem(`This file is larger than one question takes: at most ${LOGS_MOST.toLocaleString("en-US")} bytes.`);
    file.text().then(put, () => setProblem("This file could not be read."));
  };
  /** Rows of a CSV in place of one list of the record in the box; why not, where the box holds something else. */
  const takeRows = (name: string, rows: unknown[]): string | null => {
    let now: Doc | null = {};
    if (record.trim() !== "") try { now = obj(JSON.parse(record)); } catch { now = null; }
    if (now === null) return "The box holds something that is no record yet: empty it, or mend it first.";
    put(JSON.stringify({ ...now, [name]: rows }, null, 2));
    return null;
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    let body: unknown;
    if (asLines) {
      if (record.trim() === "") return setProblem("Paste the export first, or put in the example.");
      body = { export: record };
    } else try { body = JSON.parse(record); } catch (cause) { return setProblem(record.trim() === "" ? "Paste a record first, or put in the example." : `This is no JSON yet: ${cause instanceof Error ? cause.message : String(cause)}`); }
    if (obj(body) === null) return setProblem("The record is one object, as in the example.");
    if (new Blob([asLines ? record : JSON.stringify(body)]).size > LOGS_MOST) return setProblem(`The record is larger than one question takes: at most ${LOGS_MOST.toLocaleString("en-US")} bytes.`);
    setAskedWith(record);
    ask(body as Record<string, unknown>);
  };
  const outer = obj(answer?.answer), said = obj(outer?.answer), page = text(outer?.page);
  return (
    <Section title={title} icon={<FileQuestion className="h-4 w-4 text-primary" />} testId={testId}>
      <p className={NOTE}>{about}</p>
      <form className="space-y-2" onSubmit={submit}>
        <label htmlFor={box} className={HEAD}>The record</label>
        <textarea id={box} className={`${FIELD} h-44 font-mono`} spellCheck={false} value={record} onChange={(event) => put(event.target.value)} placeholder="Paste it here, open a file, or put in the example." data-testid={`${testId}-box`} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="rounded-md bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground disabled:opacity-60" disabled={pending} data-testid={`${testId}-ask`}>{pending ? "Asking…" : "Ask"}</button>
          <button type="button" className={BUTTON} onClick={() => put(made)} data-testid={`${testId}-example`}>Put in the example</button>
          <label className={`${BUTTON} cursor-pointer focus-within:ring-2 focus-within:ring-ring`}>Open a file<input type="file" accept=".json,.txt,application/json,text/plain" className="sr-only" onChange={open} /></label>
        </div>
        {problem !== null && <p role="alert" className={WARN} data-testid={`${testId}-problem`}>{problem}</p>}
        {error !== null && <p role="alert" className={WARN} data-testid={`${testId}-error`}>{error}</p>}
        {csv !== undefined && <FromCsv takes={csv} onRead={takeRows} />}
        <details className={NOTE}>
          <summary className="cursor-pointer font-medium text-foreground">What goes in</summary>
          <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">{wants.map(([part, says]) => <div key={part} className="contents"><dt className="font-mono text-foreground">{part}</dt><dd>{says}</dd></div>)}</dl>
          <p className="mt-2">Every time needs its zone, as in 2026-12-27T10:00:00Z. Put in names of keys, never a key.</p>
        </details>
        <p className={NOTE}>What is kept: nothing of the record and nothing of the answer, here or at the engine. {kept}</p>
      </form>
      {answer !== null && (
        <div className="space-y-4 border-t border-border/50 pt-4" data-testid={`${testId}-answer`} aria-live="polite">
          {askedWith === made && <p><Chip tone="info" testId="asked-made-up">Made-up data: this is the example</Chip></p>}
          {askedWith !== record && <p className={WARN}>The box has changed since. This is the answer to the record from before.</p>}
          {said !== null ? view(said) : <Verdict tone="neutral">Not worked out. <Say value={page} absent="The engine did not say why." /></Verdict>}
          <p className={NOTE}>Answered at <Moment iso={text(answer.readAt)} />.</p>
          {page !== null && said !== null && <details className={NOTE}><summary className="cursor-pointer font-medium text-foreground">The same as plain text, to copy</summary><pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-md border border-border/60 p-3 text-[12px] text-foreground [overflow-wrap:anywhere]">{page}</pre></details>}
        </div>
      )}
    </Section>
  );
}

/** The counts of an answer that are not zero, each with its word, as sentences. One that is no number reads "not known". */
export const countsOf = (counts: unknown): string[] => Object.entries(obj(counts) ?? {}).filter(([, value]) => value !== 0).map(([word, value]) => `${word}: ${n(value)}`);
export const names = (value: unknown): string => lines(value).join(", ");
