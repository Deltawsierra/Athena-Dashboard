/**
 * What a scan or a retest came to: the engine's word for it (shared/scan-verdict.ts), with
 * its sign and why. The sign tells the states apart without their colour, and "Audit
 * incomplete" never has the sign or the colour of a good result. An answer without the
 * word says so; nothing is worked out in its place.
 */
import { State, type StateKind } from "@/components/look/marks";
import { NOT_SAID, SCAN_WORD_LABEL, causesInWords, type ScanVerdict, type ScanWord } from "@shared/scan-verdict";

const SIGN: Readonly<Record<ScanWord, StateKind>> = {
  no_finding_in_checks_run: "ok", finding_closed_on_retest: "ok", finding_open: "bad", audit_incomplete: "look", not_tested: "unk", not_run: "unk",
};

export default function CameTo({ verdict, lead, why = true, testId = "came-to" }: {
  verdict: ScanVerdict | null | undefined;
  /** What it is of, before the word: "This scan came to". */
  lead?: string;
  /** Whether the causes are said beside it. */
  why?: boolean;
  testId?: string;
}) {
  const causes = verdict && why ? causesInWords(verdict) : null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]" data-testid={testId} data-word={verdict?.word ?? ""}>
      {lead && <span className="text-muted-foreground">{lead}:</span>}
      {verdict
        ? [verdict.word, ...verdict.also.filter((one) => one !== verdict.word)].map((word) => <State key={word} kind={SIGN[word]}>{SCAN_WORD_LABEL[word]}</State>)
        : <span className="text-muted-foreground">{NOT_SAID}</span>}
      {causes !== null && <span className="text-[12px] text-muted-foreground">{causes}.</span>}
    </span>
  );
}
