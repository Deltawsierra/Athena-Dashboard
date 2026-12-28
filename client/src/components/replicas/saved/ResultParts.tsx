/** One result as every page of a saved test shows it. That its copy is another one is said before what came of it, and a result by hand carries its mark wherever it stands. */
import { AlertTriangle, CircleHelp, Equal, PenLine, ThumbsDown, ThumbsUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { spanWords } from "@/lib/timeWords";
import { BY_HAND, FINISHED, MADE, MEASURES, countWords, productWords, timesWords, whenWords, type Result } from "./model";

const VERDICTS: Record<string, { sign: typeof Equal; look: string }> = {
  better: { sign: ThumbsUp, look: "border-gold/40 bg-gold/10 text-gold" },
  worse: { sign: ThumbsDown, look: "border-sev-high/40 bg-sev-high/10 text-sev-high" },
  stayed: { sign: Equal, look: "border-border bg-surface-1/60 text-foreground" },
  "cannot be said": { sign: CircleHelp, look: "border-dashed border-border bg-background text-muted-foreground" },
};
/** The service's word with its sign. A word that this page does not know is shown as it came, and like one that says nothing. */
export function VerdictWord({ word }: { word: string }) {
  const { sign: Sign, look } = VERDICTS[word] ?? VERDICTS["cannot be said"];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-sm font-medium", look)} data-testid="verdict">
      <Sign className="h-4 w-4 shrink-0" aria-hidden="true" />{word}
    </span>
  );
}

export function ByHandMark() {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-sev-medium/60 bg-sev-medium/10 px-2 py-0.5 text-xs font-medium text-foreground" data-testid="by-hand">
      <PenLine className="h-3 w-3" aria-hidden="true" />Entered by hand
    </span>
  );
}

export function NotTheSameCopy({ said, which }: { said: string | null; which?: string }) {
  return (
    <p className="flex items-start gap-2.5 rounded-lg border border-sev-high/50 bg-sev-high/10 p-3 text-sm leading-relaxed text-foreground" data-testid="not-the-same-copy">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span><strong className="font-semibold">{which ? `${which}: this` : "This"} is not the copy of the first run.</strong> {said ?? "The service does not say why"}.</span>
    </p>
  );
}

/** Which result it is: the product, its mark, the version of the test and the day. */
export function ResultName({ result, versioned = true }: { result: Result; versioned?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-medium text-foreground">{result.ended === MADE ? "A copy to try a product on" : productWords(result.product)}</span>
      {result.how === BY_HAND && <ByHandMark />}
      <span className="text-xs text-muted-foreground">{whenWords(result)}{versioned ? `, version ${result.version} of the test` : ""}</span>
    </span>
  );
}

/** What was counted. What was not counted says so. */
export function CountsList({ result }: { result: Result }) {
  const { counts } = result;
  if (counts === null) return <p className="text-sm text-muted-foreground">No counts.</p>;
  const lines: Array<[string, string]> = [
    ...MEASURES.map(([name, words]): [string, string] => [words, countWords(counts[name])]),
    ["Time until an attack was noticed", timesWords(counts.times)],
  ];
  if (counts.harm_without != null) lines.splice(1, 0, ["The same attacks with nobody in the seat", countWords(counts.harm_without)]);
  if (counts.steps != null) lines.push(["Steps answered as expected", countWords(counts.steps)]);
  if (counts.no_result) lines.push(["Attacks not over when a day ended, not counted", String(counts.no_result)]);
  return (
    <dl className="grid gap-px overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 xl:grid-cols-3">
      {lines.map(([name, said]) => (
        <div key={name} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm ring-1 ring-border">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className={cn("shrink-0 text-right tabular-nums", said === "Not counted" ? "text-muted-foreground" : "font-medium text-foreground")}>{said}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One result in the list of a test's results. */
export function ResultCard({ result, onCounts }: { result: Result; onCounts?: () => void }) {
  const over = result.ended === FINISHED;
  return (
    <li className="space-y-3 py-5 first:pt-0 last:pb-0" data-testid={`result-${result.id}`}>
      {result.same_copy === false && <NotTheSameCopy said={result.copy_said} />}
      <ResultName result={result} />
      {over ? <CountsList result={result} /> : (
        <div className="text-sm leading-relaxed text-foreground">
          <p><span className="font-medium first-letter:uppercase">{result.ended ?? result.state ?? "not known"}</span>{result.why ? `: ${result.why}` : ""}. This is no result yet, and it is compared with nothing.</p>
          {onCounts && result.ended === MADE && (
            <button type="button" onClick={onCounts} className="mt-1 text-primary underline underline-offset-4" data-testid={`enter-counts-${result.id}`}>Enter the counts of this copy</button>
          )}
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {result.how === BY_HAND ? `Entered with ${result.by ? `the key ${result.by}` : "a key that is not known"}. ${result.run ? "The copy is the one that a run here built." : "On which copy it was made is not known."} This program did not see the test.`
          : `Run here${result.seconds != null ? `, in ${spanWords(result.seconds * 1000)}` : ""}.${result.same_copy !== false && result.copy_said ? ` It is ${result.copy_said}.` : ""}`}
      </p>
      {result.note && <p className="whitespace-pre-wrap break-words border-l-2 border-border pl-3 text-sm text-foreground">{result.note}</p>}
    </li>
  );
}
