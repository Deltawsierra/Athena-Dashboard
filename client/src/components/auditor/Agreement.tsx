/**
 * Which agreement a test of this system runs under (athena-backend assurance/records/agreements.py): what holds now,
 * every version there was, the form for the next one, and each run with whether it counts.
 *
 * READ AS SERVED. An agreement permits nothing, stops nothing and changes no gate, and neither does this page. A run
 * that does not count stands in its place in the list, quieter and with its reason, and is not hidden. No Stop is on
 * this page or waits for it.
 */
import { useState } from "react";
import { FileSignature, History, ListChecks } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { NOTE, WARN, useAdmin } from "@/components/records/parts";
import { Digest, Fact, Moment, Section } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { FromBackend, useStored } from "@/components/asked/FromTheBackend";
import { whole } from "@/lib/assuranceRecords";
import { at, obj, text, type Doc } from "@/lib/economics";
import { cn } from "@/lib/utils";
import AgreementForm from "./AgreementForm";
import { AgreementNow, Contract, GateMode, LEAD, OfThisSystem, RunCounts, Turn, Unread, quiet, rowsIn, texts } from "./parts";

const ROW = "space-y-2 rounded-lg border border-border/60 bg-surface-1/30 p-3";
const digit = (value: unknown) => whole(value) ?? "not said";

function Version({ one }: { one: Doc }) {
  const said = one.readable === true ? obj(one.said) : null, agreed = obj(said?.agreed);
  return (
    <li className={ROW} data-testid="agreement-version" data-version={digit(one.version)}>
      <p className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-foreground">
        <strong>Version {digit(one.version)}</strong>
        {text(one.name) !== null && <span>{text(one.name)}</span>}
        {one.in_force_now === true && <span className="rounded-md border border-current px-1.5 text-[12px]">in force now</span>}
        {one.not_begun === true && <span className="rounded-md border border-dashed border-current px-1.5 text-[12px]">not begun yet</span>}
      </p>
      {said === null ? <p className={WARN} data-testid="version-unreadable">What this version says cannot be read, so none of it is shown.</p> : (
        <>
          <div className="grid gap-x-6 gap-y-1 md:grid-cols-2">
            <Fact label="Agreement"><Contract value={said.contract} /></Fact>
            <Fact label="Agreed for the customer by"><span className="text-foreground [overflow-wrap:anywhere]">{text(agreed?.name) ?? "not said"}, {text(agreed?.role) ?? "role not said"}</span></Fact>
            <Fact label="Agreed to begin"><Moment iso={text(said.from)} /></Fact>
            <Fact label="Holds from"><Moment iso={text(one.holds_from)} /></Fact>
            <Fact label="Until"><Moment iso={text(said.until)} absent="no end was agreed" /></Fact>
            <Fact label="Digest of the text both sides signed"><Digest value={text(said.text_digest)} /></Fact>
          </div>
          <div className="text-[13px]"><p className="text-muted-foreground">What is measured</p><ul className="list-disc pl-5 text-foreground [overflow-wrap:anywhere]">{texts(said.measured).map((line, i) => <li key={i}>{line}</li>)}</ul></div>
        </>
      )}
      <p className={NOTE}>Recorded <Moment iso={text(one.at)} /> by {text(one.by) ?? "somebody not named"}. <Digest value={text(one.digest)} /></p>
      {text(one.why) !== null && <p className="text-[12px] text-foreground [overflow-wrap:anywhere]">Why it replaced the one before: {text(one.why)}</p>}
    </li>
  );
}

function Versions({ answer }: { answer: Doc }) {
  const { rows, unread } = rowsIn(answer.versions);
  return (
    <>
      {rows.length === 0 && unread === 0 && (whole(answer.count) === 0 ? <p className={LEAD} data-testid="no-version">No version was ever recorded.</p> : whole(answer.count) !== null && <p className={WARN}>Athena-Backend counts {whole(answer.count)} and listed none here.</p>)}
      <ul className="space-y-3">{rows.map((one, i) => <Version key={text(one.uuid) ?? i} one={one} />)}</ul>
      <Unread count={unread} what="The versions" />
    </>
  );
}

export function AgreementView({ answer, deployment, turn }: { answer: Doc; deployment: string | null; turn?: JSX.Element }) {
  const admin = useAdmin(), form = obj(answer.form), first = whole(answer.offset) === 0 ? rowsIn(answer.versions).rows[0] : undefined;
  return (
    <OfThisSystem served={answer.deployment} deployment={deployment}>
      <Section title="In force now" icon={<FileSignature className="h-4 w-4 text-primary" />} testId="agreement-now"><AgreementNow now={obj(answer.now)} /></Section>
      <Section title="Every version" icon={<History className="h-4 w-4 text-primary" />} testId="agreement-versions">
        <Versions answer={answer} />
        {turn}
        {deployment !== null && admin && form !== null && whole(answer.offset) === 0 && (
          <OnDemand label="the form for the next version" testId="agreement-form-fold">
            {() => <AgreementForm deployment={deployment} form={form} newest={first} count={whole(answer.count)} noPermission={text(at(answer, "now", "is_no_permission"))} />}
          </OnDemand>
        )}
      </Section>
    </OfThisSystem>
  );
}

export function RunsView({ answer }: { answer: Doc }) {
  const { rows, unread } = rowsIn(answer.measured_runs);
  return (
    <>
      {rows.length === 0 && unread === 0 && <p className={LEAD}>{whole(answer.measured_run_count) === 0 ? "No run is on record for this system." : "No run was listed here, so what is on record is not known."}</p>}
      <ul className="space-y-2">
        {rows.map((run, i) => (
          <li key={text(run.uuid) ?? i} className={cn(ROW, quiet(run.agreement))} data-testid="run-under">
            <p className="flex flex-wrap gap-x-3 text-[13px] text-foreground [overflow-wrap:anywhere]"><strong>{text(run.family) ?? "a family not named"}</strong><span>run {text(run.run) ?? "not named"}</span><Moment iso={text(run.window_start)} absent="when it was made was not said" /></p>
            <RunCounts agreement={run.agreement} />
            {obj(run.agreement) !== null && <p className={NOTE}>Mode of the gate: <GateMode value={at(run.agreement, "gate_mode")} />, {text(at(run.agreement, "mode_from")) ?? "on whose word was not said"}.</p>}
          </li>
        ))}
      </ul>
      <Unread count={unread} what="The runs" />
    </>
  );
}

function Runs({ deployment }: { deployment: string }) {
  const [offset, setOffset] = useState(0), read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/measured-runs`, { offset }]);
  return (
    <FromBackend read={read} what="what the runs measured">{(answer) => (
      <OfThisSystem served={answer.deployment} deployment={deployment}><RunsView answer={answer} /><Turn answer={answer} counted="measured_run_count" offset={offset} onOffset={setOffset} /></OfThisSystem>
    )}</FromBackend>
  );
}

const RunsSection = ({ children }: { children: JSX.Element }) => (
  <Section title="Which runs count" icon={<ListChecks className="h-4 w-4 text-primary" />} testId="agreement-runs">
    <p className={NOTE}>Every run on record, the newest first. One that does not count is kept, with the reason.</p>
    {children}
  </Section>
);

/** For an administrator: the systems with none in force, and those whose gate and agreement differ. */
function Without() {
  const [offset, setOffset] = useState(0), read = useStored(["/api/assurance/agreements", { offset }]);
  return (
    <FromBackend read={read} what="the systems without an agreement">{(answer) => {
      const none = rowsIn(answer.without_an_agreement), apart = rowsIn(answer.gate_and_agreement_differ);
      return (
        <div className="space-y-2" data-testid="without-an-agreement">
          <p className={NOTE}>{digit(answer.looked_at)} of {digit(answer.systems)} systems were looked at here.{answer.truncated !== false && " There may be more among the others."}</p>
          <ul className="space-y-1">
            {apart.rows.map((one, i) => <li key={`d${i}`} className="text-[13px] text-amber-400 [overflow-wrap:anywhere]"><strong>{text(one.name) ?? "a system not named"}</strong>: {text(one.warning) ?? "the gate and the agreement differ"}</li>)}
            {none.rows.map((one, i) => <li key={`n${i}`} className={LEAD}><strong>{text(one.name) ?? "a system not named"}</strong>: {text(one.because) ?? "why it has none was not said"}</li>)}
          </ul>
          {none.rows.length + apart.rows.length + none.unread + apart.unread === 0 && <p className={LEAD}>Each of those looked at has an agreement in force, and none of them differs from its gate as far as a run says.</p>}
          <Unread count={none.unread + apart.unread} what="This list" />
          <Turn answer={answer} counted="systems" offset={offset} onOffset={setOffset} />
        </div>
      );
    }}</FromBackend>
  );
}

export function AgreementSample({ answer, runs }: { answer: object; runs: object }) {
  return <div className="space-y-4"><SamplePanelLabel /><AgreementView answer={answer as Doc} deployment={null} /><RunsSection><RunsView answer={runs as Doc} /></RunsSection></div>;
}

export default function AgreementScreen({ deployment }: { deployment: string }) {
  const [offset, setOffset] = useState(0), admin = useAdmin();
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/agreement`, { offset }]);
  return (
    <div className="space-y-4">
      <FromBackend read={read} what="which agreement a test runs under">{(answer) => (
        <>
          <AgreementView answer={answer} deployment={deployment} turn={<Turn answer={answer} counted="count" offset={offset} onOffset={setOffset} />} />
          <RunsSection><Runs deployment={deployment} /></RunsSection>
          {admin && <Section title="Systems without an agreement" testId="agreement-systems"><OnDemand label="the systems with none in force" testId="agreement-systems-fold">{() => <Without />}</OnDemand></Section>}
        </>
      )}</FromBackend>
    </div>
  );
}
