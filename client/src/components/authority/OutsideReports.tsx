/**
 * What tools the customer already uses reported about a deployment, beside what our own
 * tests have to say of each line (athena-backend assurance/records/outside_reports.py).
 *
 * A LINE IS WHAT THAT TOOL SAID. None is a finding of ours or a proven effect, and the page
 * says so on every report. Confirmed, not confirmed and not examined are counted apart and
 * never added up, and "not examined" is never drawn as a pass: neither is a line where the
 * tool itself found nothing.
 *
 * EVERY TEXT HERE WAS WRITTEN BY SOMEBODY ELSE'S PROGRAM. It is drawn as text: no link, no
 * markup, no address to press. READ, NEVER ACTED ON: it polls nothing, and no Stop is on it
 * or waits for it.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileInput } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { list, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { known, recordPage, sentence, whole, type RecordPage } from "@/lib/assuranceRecords";
import { Absent, Chip, Count, Digest, Fact, Section, When, served, unreadableIn, type Tone } from "./parts";
import { HistoryPageFrame, HistoryPages, OnDemand, type PageSlot } from "./history";

const REPORTS = "outside_reports", LINES = "returned_lines";
const NOTE = "text-[12px] leading-relaxed text-muted-foreground";
const WARN = "text-[12px] leading-relaxed text-amber-400";
const TEXT = "text-foreground [overflow-wrap:anywhere]";

/** What our own tests have to say of a line. None is a pass. */
const STANDING: Record<string, { chip: string; tone: Tone }> = {
  confirmed: { chip: "confirmed by our own test", tone: "warning" },
  not_confirmed: { chip: "our own test did not find it", tone: "info" },
  not_examined: { chip: "not examined here", tone: "caution" },
};
/** What the tool's own result says, in one word. */
const CLAIM: Record<string, string> = {
  found: "the tool reports it", not_found: "the tool found nothing", not_sure: "the tool is not sure", step: "a step the system says it took",
};
const FORMAT: Record<string, string> = {
  sarif: "SARIF 2.1.0", garak: "garak report", pyrit: "PyRIT results", nmap: "Nmap XML", otlp: "OpenTelemetry trace", langfuse: "Langfuse trace",
};
const word = (words: Record<string, string>, value: unknown) => known(words, text(value)) ?? (text(value) === null ? "not said" : `not recognised here: ${text(value)}`);
const pairs = (value: unknown): Array<[string, number]> => Object.entries(obj(value) ?? {}).flatMap(([name, n]) => (whole(n) ?? 0) > 0 ? [[name, whole(n)!] as [string, number]] : []);

/** One test of ours that has something to say of a line, as the backend names it. */
function Test({ one }: { one: Doc }) {
  const title = text(one.title), known_ = text(one.evidence_class);
  return (
    <li className={NOTE}>
      {title !== null ? <>Finding <span className={TEXT}>{title}</span>{known_ !== null && <> ({known_})</>}</>
        : one.kind === "scan_check" ? <>Check <span className={TEXT}>{text(one.check) ?? "not named"}</span> of a scan</>
          : <>{text(one.kind) ?? "a record that was not named"}</>}{" "}
      <Digest value={text(one.ref)} />
    </li>
  );
}

function Line({ row }: { row: Doc }) {
  const standing = known(STANDING, text(row.standing)), step = obj(row.step), examined = obj(row.examination);
  const weaknesses = list(row.weaknesses).flatMap((one) => text(one) ?? []);
  return (
    <li className="space-y-1 border-t border-border/40 pt-2" data-testid="outside-line" data-line={whole(row.line) ?? ""}>
      <div className="flex flex-wrap items-baseline gap-2 text-[12px]">
        <span className="font-mono text-muted-foreground">{whole(row.line) ?? "?"}</span>
        <Chip tone={standing?.tone ?? "critical"} testId="line-standing">{standing?.chip ?? word({}, row.standing)}</Chip>
        <span className="text-muted-foreground" data-testid="line-claim">{word(CLAIM, row.claim)}</span>
        {text(row.level) !== null && text(row.level) !== "" && <span className="text-muted-foreground">its level: {text(row.level)}</span>}
      </div>
      <p className={`text-[13px] ${TEXT}`} data-testid="line-says">
        {text(row.rule) !== null && text(row.rule) !== "" && <code className="mr-2 font-mono text-[12px]">{text(row.rule)}</code>}
        {text(row.says) ?? ""}{row.cut === true && <Absent> (cut short here)</Absent>}
      </p>
      <p className={NOTE} data-testid="line-said">{text(row.said) ?? "What this rests on was not said."}</p>
      {text(row.place) !== null && text(row.place) !== "" && <Fact label="Place"><span className={TEXT}>{text(row.place)}</span></Fact>}
      {weaknesses.length > 0 && <Fact label="Names"><span className={TEXT}>{weaknesses.join(", ")}</span></Fact>}
      {step !== null && (
        <div className="grid gap-x-4 md:grid-cols-2" data-testid="line-step">
          <Fact label="Started"><When iso={text(step.started)} /></Fact>
          <Fact label="Ended"><When iso={text(step.ended)} absent="not said" /></Fact>
          {text(step.model) !== null && text(step.model) !== "" && <Fact label="Model"><span className={TEXT}>{text(step.model)}</span></Fact>}
        </div>
      )}
      {list(row.texts).map((one, i) => {
        const said = obj(one);
        return said === null ? null : (
          <Fact key={i} label={text(said.what) ?? "a text"}><span className={`whitespace-pre-wrap ${TEXT}`}>{text(said.text)}</span>{said.cut === true && <Absent> (cut short here)</Absent>}</Fact>
        );
      })}
      {list(row.notes).map((one, i) => <p key={i} className={NOTE}>{sentence(text(one) ?? "a note that could not be read")}</p>)}
      {examined !== null && <ul data-testid="line-tests">{list(examined.evidence).map((one, i) => <Test key={i} one={obj(one) ?? {}} />)}</ul>}
      {list(row.alike).map((one, i) => {
        const ours = obj(one);
        return ours === null ? null : (
          <p key={i} className={NOTE} data-testid="line-alike">
            Somewhere to look, and no more: our finding <span className={TEXT}>{text(ours.title) ?? "that was not named"}</span> {text(ours.because) ?? ""}.
          </p>
        );
      })}
    </li>
  );
}

function LinesView({ page }: { page: RecordPage }) {
  if (page.doc.readable === false) {
    return <p className={WARN} data-testid="report-unreadable">{sentence(text(page.doc.rests_on) ?? "this report cannot be read")} None of its lines is shown.</p>;
  }
  if (page.rows.length === 0 && unreadableIn(page, LINES) === 0) return <p className={NOTE} data-testid="lines-none">No line of this report is one of those asked for.</p>;
  return <ul className="space-y-2">{page.rows.map((row, i) => <Line key={whole(row.line) ?? i} row={row} />)}</ul>;
}

/** A page of lines, from an answer; null for one that is not. A report the backend no longer reads has no lines to serve, and says so. */
function linesPage(answer: unknown): RecordPage | null {
  const doc = obj(answer);
  return doc !== null && doc.readable === false ? recordPage({ ...doc, [LINES]: [] }, LINES, "asked_for") : recordPage(answer, LINES, "asked_for");
}

function Lines({ report, deployment }: { report: string; deployment: string }) {
  const [standing, setStanding] = useState("");
  const [claim, setClaim] = useState("");
  const choose = (label: string, value: string, set: (one: string) => void, words: Array<[string, string]>) => (
    <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
      {label}
      <select value={value} onChange={(event) => set(event.target.value)} className="rounded-md border border-border/60 bg-surface-1 px-2 py-1 text-foreground">
        <option value="">all</option>
        {words.map(([key, says]) => <option key={key} value={key}>{says}</option>)}
      </select>
    </label>
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-4">
        {choose("Our own tests", standing, setStanding, Object.entries(STANDING).map(([key, { chip }]) => [key, chip]))}
        {choose("The tool", claim, setClaim, Object.entries(CLAIM))}
      </div>
      <HistoryPages key={`${standing} ${claim}`} page={(slot) => <LinesPage report={report} deployment={deployment} standing={standing} claim={claim} slot={slot} />} />
    </div>
  );
}

function LinesPage({ report, deployment, standing, claim, slot }: { report: string; deployment: string; standing: string; claim: string; slot: PageSlot }) {
  const query = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/outside-reports/${encodeURIComponent(report)}`, { standing, claim, offset: slot.offset === 0 ? "" : slot.offset }],
  });
  const source = served(query);
  const page = source.state === "ready" ? linesPage(source.data) : null;
  if (source.state === "ready" && page === null) return <p className={WARN} data-testid="records-unreadable">The answer could not be read as a report&apos;s lines, so what they are is not known here.</p>;
  return (
    <HistoryPageFrame<RecordPage>
      source={source.state === "ready" ? { state: "ready", data: page! } : source} deployment={deployment} slot={slot} what="this report's lines" list={LINES}
      count={(one) => one.count} rows={(one) => one.rows.length}
    >
      {(one) => <LinesView page={one} />}
    </HistoryPageFrame>
  );
}

function Report({ row, deployment, open, toggle }: { row: Doc; deployment: string | null; open: boolean; toggle: (open: boolean) => void }) {
  const uuid = text(row.uuid), claims = pairs(row.claims), left = pairs(row.left_out), unread = whole(row.unread);
  const tools = list(row.tools).map((one) => obj(one));
  return (
    <li className="space-y-2 rounded-lg border border-border/60 bg-surface-1/30 p-3" data-testid="outside-report" data-report={uuid ?? ""}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className={`text-[13px] font-semibold ${TEXT}`}>
          {tools.length === 0 ? "A tool that is not named" : tools.map((one) => `${text(one?.name) ?? "a tool that is not named"}${text(one?.version) ? ` ${text(one?.version)}` : ""}`).join(", ")}
        </h3>
        <span className="text-[12px] text-muted-foreground">{word(FORMAT, row.format)}</span>
        {tools.some((one) => one?.finished === false) && <Chip tone="caution">its report says it did not finish</Chip>}
      </div>
      <p className={NOTE} data-testid="report-rests-on">{sentence(text(row.rests_on) ?? "what this rests on was not said")}</p>
      <div className="flex flex-wrap gap-x-4 text-[12px]" data-testid="report-counts">
        <Fact label="Lines"><Count value={whole(row.lines)} /></Fact>
        {Object.entries(STANDING).map(([key, { chip }]) => <Fact key={key} label={chip}><Count value={whole(row[key])} /></Fact>)}
      </div>
      {claims.length > 0 && <p className={NOTE}>What it said: {claims.map(([name, n]) => `${n} where ${word(CLAIM, name)}`).join(", ")}.</p>}
      {unread !== 0 && (
        <p className={WARN} data-testid="report-unread">
          {unread === null ? "How many of its rows could not be read was not said." : `${unread} of its rows could not be read, and ${unread === 1 ? "is" : "are"} in none of these counts.`}
        </p>
      )}
      {left.length > 0 && <p className={NOTE} data-testid="report-left-out">Left out of what is kept: {left.map(([name, n]) => `${n} ${name}`).join(", ")}.</p>}
      <div className="grid gap-x-4 md:grid-cols-2">
        <Fact label="Recorded"><When iso={text(row.recorded_at)} /> by <span className={TEXT}>{text(row.recorded_by) ?? "nobody named"}</span></Fact>
        <Fact label="Its file"><Digest value={text(row.file_digest)} /></Fact>
      </div>
      {uuid !== null && deployment !== null && (
        <OnDemand label="its lines" testId="report-lines" open={open} onToggle={toggle}>
          {() => <Lines report={uuid} deployment={deployment} />}
        </OnDemand>
      )}
    </li>
  );
}

/** One report's lines are open at a time: each open one is a read of its own, and a page never holds so many that a Stop finds no connection. */
export function ReportsView({ page, deployment, open, setOpen }: { page: RecordPage; deployment: string | null; open: string | null; setOpen: (report: string | null) => void }) {
  if (page.rows.length === 0 && unreadableIn(page, REPORTS) === 0) {
    return (
      <p className="text-[13px] text-muted-foreground" data-testid="reports-none">
        {page.count === 0 ? "No other tool's report is recorded for this deployment. That says nothing about what one would find."
          : "Athena-Backend listed no report here and did not say that there is none, so whether any is recorded is not known."}
      </p>
    );
  }
  return <ul className="space-y-3">{page.rows.map((row, i) => <Report key={text(row.uuid) ?? i} row={row} deployment={deployment} open={open !== null && open === text(row.uuid)} toggle={(now) => setOpen(now ? text(row.uuid) : null)} />)}</ul>;
}

function Intro() {
  return (
    <p className={NOTE} data-testid="outside-what-it-is">
      What scanners, test tools and traces you already use have said, read beside our own tests. Nothing here proves an effect, and no release decision reads any of it.
    </p>
  );
}

function ReportsPage({ deployment, slot, open, setOpen }: { deployment: string; slot: PageSlot; open: string | null; setOpen: (report: string | null) => void }) {
  const query = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/outside-reports`, slot.offset === 0 ? {} : { offset: slot.offset }],
  });
  const source = served(query);
  const page = source.state === "ready" ? recordPage(source.data, REPORTS, "outside_report_count") : null;
  if (notKeptYet(query.error)) return <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not keep the reports of other tools yet. A newer version does.</p>;
  if (source.state === "ready" && page === null) return <p className={WARN} data-testid="records-unreadable">The answer could not be read as a list of reports, so what is recorded is not known here.</p>;
  return (
    <HistoryPageFrame<RecordPage>
      source={source.state === "ready" ? { state: "ready", data: page! } : source} deployment={deployment} slot={slot} what="what other tools reported" list={REPORTS}
      count={(one) => one.count} rows={(one) => one.rows.length}
    >
      {(one) => <ReportsView page={one} deployment={deployment} open={open} setOpen={setOpen} />}
    </HistoryPageFrame>
  );
}

const ICON = <FileInput className="h-4 w-4 text-primary" />;

/** The sample of this screen: an answer drawn in place of a read, by the same code. Its lines are not offered: opening them would be a read. */
export function OutsideReportsSampleScreen({ answer }: { answer: unknown }) {
  return (
    <Section title="Other tools" icon={ICON} testId="outside-reports-section">
      <SamplePanelLabel />
      <Intro />
      <ReportsView page={recordPage(answer, REPORTS, "outside_report_count")!} deployment={null} open={null} setOpen={() => undefined} />
    </Section>
  );
}

export default function OutsideReportsScreen({ deployment }: { deployment: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Section title="Other tools" icon={ICON} testId="outside-reports-section">
      <Intro />
      <HistoryPages key={deployment} page={(slot) => <ReportsPage deployment={deployment} slot={slot} open={open} setOpen={setOpen} />} />
    </Section>
  );
}
