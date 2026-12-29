/**
 * "Export these findings (CSV)": the Risk Register on screen, as it stands, in a file.
 *
 * Made in the page from the rows it already holds (GET /api/findings gives every one of
 * an engagement's, uncut), so it adds no read, no wait and no poll. A value a spreadsheet
 * could read as a formula is marked as text (shared/inert-csv.ts), and the page says so
 * beside the button.
 */
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@/lib/loaded";
import { saveCsv } from "@/lib/csvFile";
import { isSampleMode } from "@/sample";
import {
  NOT_REPORTED_AGAIN, NOT_REPORTED_AGAIN_SENTENCE, NOT_SAID, SCAN_WORD_LABEL, causesInWords, closedOnRetest, notReportedAgain, noteAsSaid,
  retestVerdictOf,
} from "@shared/scan-verdict";

/**
 * A finding as the findings read gives it. The read gives every row whole; the page types
 * fewer of its fields and hands on the same rows, so those are optional here.
 */
export interface ExportedFinding {
  id: string;
  type: string;
  severity: string | null;
  message: string | null;
  target: string | null;
  endpoint: string | null;
  header?: string | null;
  status: string;
  ownerId: string | null;
  ownerName?: string | null;
  statusNote?: string | null;
  timesSeen?: number | null;
  firstSeenAt?: string | null;
  lastSeenAt?: string | null;
  fixedAt?: string | null;
  fixedByRunId?: string | null;
  fixedScanWord?: string | null;
  checks?: ReadonlyArray<{ verdict: string; checkedAt: string; scanVerdict?: unknown }>;
}

const NOT_RECORDED = "not recorded";

const COLUMNS = [
  "Engagement", "Finding id", "Type", "Severity", "Message", "Target", "Endpoint", "Header", "Status", "Owner", "Note", "Times seen", "First seen", "Last seen",
  "Not reported again at", "Run of that retest", "Last retest, the engine's verdict", "Last retest came to", "Last retest at",
] as const;

/** The stored status in words: `fixed` says no more than that a retest did not report it again, unless the engine said that it is closed. */
const statusSaid = (finding: ExportedFinding): string =>
  closedOnRetest(finding) ? SCAN_WORD_LABEL.finding_closed_on_retest : notReportedAgain(finding) ? NOT_REPORTED_AGAIN : finding.status;
const VERDICT_SAID: Record<string, string> = {
  closed: `closed (${NOT_REPORTED_AGAIN_SENTENCE})`, still_open: "still_open (it was reported again)", inconclusive: "inconclusive (it could not tell)",
};

/** One finding's cells, each as recorded: nothing is worked out but which retest was the last. */
function cells(finding: ExportedFinding, engagement: string): string[] {
  const said = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? NOT_RECORDED : String(value));
  const last = [...(finding.checks ?? [])].sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt))[0];
  const cameTo = last === undefined ? null : retestVerdictOf(last.scanVerdict, last.verdict), causes = cameTo === null ? null : causesInWords(cameTo);
  const lastSaid = cameTo === null ? (last === undefined ? null : NOT_SAID) : `${SCAN_WORD_LABEL[cameTo.word]}${causes === null ? "" : `: ${causes}`}`;
  // An owner whose account is gone still owns it: the id is what is on record.
  const owner = finding.ownerName ?? (finding.ownerId ? `name not known (${finding.ownerId})` : null);
  return [
    engagement, finding.id, finding.type, finding.severity, finding.message, finding.target, finding.endpoint, finding.header, statusSaid(finding), owner,
    noteAsSaid(finding.statusNote), finding.timesSeen, finding.firstSeenAt, finding.lastSeenAt, finding.fixedAt, finding.fixedByRunId,
    last && (Object.hasOwn(VERDICT_SAID, last.verdict) ? VERDICT_SAID[last.verdict] : last.verdict), lastSaid, last?.checkedAt,
  ].map(said);
}

export default function ExportFindings({
  findings, engagement, filter,
}: {
  /** The rows on screen, in the order they are drawn. */
  findings: readonly ExportedFinding[];
  engagement: string;
  /** The filter in force, in words: part of the file's name. */
  filter: string;
}) {
  const { toast } = useToast();
  const none = findings.length === 0;
  const save = () => {
    const sample = isSampleMode();
    const rows = findings.map((finding) => cells(finding, engagement));
    const name = `${sample ? "SAMPLE " : ""}findings ${engagement} ${filter} ${new Date().toISOString().slice(0, 10)}`;
    try {
      // A sample build's file says so on every row: a row copied out of it still does.
      if (sample) saveCsv(name, ["Sample data", ...COLUMNS], rows.map((row) => ["Sample data, not from your environment", ...row]));
      else saveCsv(name, COLUMNS, rows);
    } catch (cause) {
      toast({ title: "Not exported", description: errorMessage(cause), variant: "destructive" });
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" onClick={save} disabled={none} data-testid="button-export-findings">
        <Download className="mr-2 h-4 w-4" />
        {none ? "No findings on screen to export" : "Export these findings (CSV)"}
      </Button>
      <p className="text-[12px] text-muted-foreground" data-testid="text-export-findings">
        The Risk Register below, as filtered. Values that a spreadsheet could read as a formula are marked as text. The last column counts the marks in each row.
      </p>
    </div>
  );
}
