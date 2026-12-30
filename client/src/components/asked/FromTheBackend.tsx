/**
 * What the pages about one deployment share where Athena-Backend keeps the record (server/incident-questions.ts):
 * one page of a list as served, and one box in which an administrator writes a word of a record.
 *
 * THE BOX holds the document as the backend takes it, begun from what is on record or from each question as nobody
 * has answered it, so nothing is filled in here. The backend judges it and says in its own words what it refuses;
 * where it takes something for a key, the box is emptied. No Stop is on these parts or waits for them.
 */
import { useQuery } from "@tanstack/react-query";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { BUTTON, FIELD, NOTE, WARN, type FormWrite } from "@/components/records/parts";
import { WhatBecame } from "@/components/authority/recordWrite";
import { NotInHand, served } from "@/components/authority/parts";
import { notKeptYet } from "@/lib/exposure";
import { whole } from "@/lib/assuranceRecords";
import { obj, type Doc } from "@/lib/economics";

/** One read of a record: its whole key, written out by whoever reads it. */
export function useStored(key: [string] | [string, Record<string, string | number>]) {
  const query = useQuery<unknown>({ queryKey: key });
  return { source: served(query), error: query.error };
}
export function FromBackend({ read: { source, error }, what, children }: { read: ReturnType<typeof useStored>; what: string; children: (answer: Doc) => ReactNode }) {
  if (notKeptYet(error)) return <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not keep {what} yet. A newer version does.</p>;
  if (source.state !== "ready") return <NotInHand source={source} what={what} />;
  const answer = obj(source.data);
  return answer === null ? <p className={WARN} data-testid="records-unreadable">The answer could not be read, so {what} is not known here.</p> : <>{children(answer)}</>;
}

export function Pager({ answer, offset, onOffset, words: [before, after] = ["Newer", "Older"] }: { answer: Doc; offset: number; onOffset: (offset: number) => void; words?: readonly [string, string] }) {
  const size = whole(answer.page_size) ?? 0, total = whole(answer.total) ?? 0;
  if (size === 0 || total <= size) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={BUTTON} disabled={offset === 0} onClick={() => onOffset(Math.max(0, offset - size))}>{before}</button>
      <button type="button" className={BUTTON} disabled={offset + size >= total} onClick={() => onOffset(offset + size)}>{after}</button>
      <span className={NOTE}>{offset + 1} to {Math.min(total, offset + size)} of {total}</span>
    </div>
  );
}

export function WordBox({ label, start, again, write, body, testId }: {
  label: string;
  start: object;
  /** Whether a word is on record already: then why it is replaced has to be said. */
  again: boolean;
  write: FormWrite;
  body: (document: Doc, why: string) => Record<string, unknown>;
  testId: string;
}) {
  const begin = JSON.stringify(start, null, 2), [words, setWords] = useState(begin), [why, setWhy] = useState(""), [problem, setProblem] = useState<string | null>(null), box = useId();
  const refusedAsKey = write.said?.code === "looks_like_a_key";
  const [emptied, setEmptied] = useState(false);
  if (refusedAsKey && !emptied) { setEmptied(true); setWords(""); }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    let document: Doc | null = null;
    try { document = obj(JSON.parse(words)); } catch { /* said below */ }
    if (document === null) return setProblem("This is not one object in JSON yet.");
    if (again && why.trim() === "") return setProblem("Say why this replaces the word on record.");
    setProblem(null);
    setEmptied(false);
    write.send(body(document, why.trim()));
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid={testId}>
      <label htmlFor={box} className="text-[12px] text-muted-foreground">{label}</label>
      <textarea id={box} className={`${FIELD} h-56 font-mono`} spellCheck={false} value={words} onChange={(event) => { setWords(event.target.value); setProblem(null); }} data-testid={`${testId}-box`} />
      {again && <label className="block space-y-1 text-[12px] text-muted-foreground"><span>Why this replaces the word on record</span><input className={FIELD} maxLength={1000} value={why} onChange={(event) => { setWhy(event.target.value); setProblem(null); }} /></label>}
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : "Record this"}</button>
        <button type="button" className={BUTTON} onClick={() => setWords(begin)}>Begin again</button>
      </div>
      <WhatBecame said={write.said} testId={`${testId}-became`} />
    </form>
  );
}
