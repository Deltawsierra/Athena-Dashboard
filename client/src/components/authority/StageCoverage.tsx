/**
 * What was looked at of each running copy: its network, its host, its identity and its application
 * (athena-backend assurance/records/stages.py). Each stage reads "looked at", or "not looked at" with
 * why, in the backend's own words.
 *
 * LOOKED AT IS NOT A RESULT. It says that checks were run and gave an answer; how many held stands
 * beside it with its total, and no copy or stage is called good. A copy nobody listed and nobody saw
 * is not here, and the page says so in the backend's words. READ, NEVER ACTED ON: one read, no poll,
 * and no Stop is on it or waits for it.
 */
import { useQuery } from "@tanstack/react-query";
import { ScanSearch } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { rowsOf, type UnreadableRows as Unread } from "@shared/unreadable-rows";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { CARD, NOTE, Say, WARN, counted } from "@/components/records/parts";
import { Chip, Fact, NotInHand, Section, UnreadableRows, Moment, served } from "./parts";
import { answeredFor } from "./history";

const LOOKED = "looked at", NOT_LOOKED = "not looked at";
/** What a check of a look answered, in the order it is said. */
const ANSWERS: Array<[string, string]> = [["held", "as it should be"], ["did_not_hold", "not as it should be"], ["could_not_tell", "could not tell"], ["not_run", "not run"]];
const title = (stage: string) => `${stage.charAt(0).toUpperCase()}${stage.slice(1)}`;

function Stage({ name, stage }: { name: string; stage: Doc | null }) {
  const reads = text(stage?.reads), because = text(stage?.because), checks = whole(stage?.check_count);
  return (
    <div className="min-w-0 space-y-1 rounded-md border border-border/50 bg-surface-0/40 p-2.5" data-testid="stage" data-stage={name} data-reads={reads ?? ""}>
      <dt className="text-[12px] font-medium text-foreground">{title(name)}</dt>
      <dd className="space-y-1 text-[12px]">
        <Chip tone={reads === LOOKED ? "info" : reads === NOT_LOOKED ? "caution" : "critical"} testId="stage-reads">{reads === null ? "not known" : reads === LOOKED || reads === NOT_LOOKED ? reads : `not recognized here: ${reads}`}</Chip>
        {reads !== LOOKED && <p className="text-foreground [overflow-wrap:anywhere]" data-testid="stage-because">{because === null ? "Why was not said." : `Because ${because}.`}</p>}
        {checks !== null && (
          <p className="text-muted-foreground" data-testid="stage-checks">
            Of {counted(checks, "check")}: {ANSWERS.map(([key, says]) => `${whole(stage?.[key]) ?? "a number not said"} ${says}`).join(", ")}.
          </p>
        )}
        {text(stage?.looked_at) !== null && <p className="text-muted-foreground">{reads === LOOKED ? "Looked at" : "The newest look"}: <Moment iso={text(stage?.looked_at)} />, signed by <Say value={stage?.signed_by} absent="nobody named" /></p>}
      </dd>
    </div>
  );
}

function Copy({ copy, stages }: { copy: Doc; stages: string[] }) {
  const of = obj(copy.stages);
  return (
    <li className={CARD} data-testid="copy" data-copy={text(copy.copy) ?? ""}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{text(copy.software) ?? "A program not named"}, {text(copy.copy) ?? "a copy not named"}</h3>
        <span className={NOTE}>
          {text(copy.named) !== null && <><Say value={copy.named} />. </>}
          {copy.on_a_list === true ? "On a list of copies." : copy.on_a_list === false ? "On no list: a collector saw it." : "Whether it is on a list was not said."}
        </span>
      </div>
      <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{stages.map((name) => <Stage key={name} name={name} stage={obj(of?.[name])} />)}</dl>
    </li>
  );
}

/** Rows left out of the table, each kind said where there is any, or where how many is not known. */
function LeftOut({ value, some, unknown }: { value: unknown; some: (n: number) => string; unknown: string }) {
  const n = whole(value);
  return n === 0 ? null : <p className={WARN}>{n === null ? unknown : some(n)}</p>;
}

/** An answer drawn, or null where it is not one. */
export function CoverageView({ answer }: { answer: unknown }) {
  const doc = obj(answer), stages = list(doc?.stages).flatMap((one) => text(one) ?? []);
  if (doc === null || !Array.isArray(doc.copies) || stages.length === 0) {
    return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so what was looked at is not known here.</p>;
  }
  const unreadable: Unread = {}, copies = rowsOf(doc.copies, unreadable, "copies"), by = obj(doc.by_stage), limits = list(doc.limits);
  return (
    <div className="space-y-4">
      <p className="text-[14px] font-medium text-foreground" data-testid="coverage-reads">{text(doc.reads) ?? "How much was looked at was not said."}</p>
      {copies.length > 0 && (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="coverage-counts">
          {stages.map((name) => {
            const stage = obj(by?.[name]), looked = whole(stage?.looked_at), of = whole(stage?.of);
            return (
              <div key={name} className="rounded-md border border-border/60 p-2.5">
                <p className="text-[12px] text-muted-foreground">{title(name)}</p>
                <p className="text-[15px] font-semibold text-foreground">{looked === null || of === null ? "not known" : `${looked} of ${counted(of, "copy", "copies")}`}</p>
                <p className={NOTE}>looked at</p>
              </div>
            );
          })}
        </div>
      )}
      <ul className="space-y-3">{copies.map((copy, i) => <Copy key={`${text(copy.software)} ${text(copy.copy)} ${i}`} copy={copy} stages={stages} />)}</ul>
      <UnreadableRows from={{ unreadable }} list="copies" label="running copies" />
      <LeftOut value={doc.copies_not_shown} some={(n) => `${counted(n, "more copy", "more copies")} ${n === 1 ? "is" : "are"} not shown and in none of these counts.`} unknown="Whether copies are left out here was not said." />
      <LeftOut value={doc.lists_that_cannot_be_read} some={(n) => `${counted(n, "list")} of copies cannot be read, so copies may be missing here.`} unknown="Whether every list of copies could be read was not said." />
      {(whole(doc.gone) ?? 0) > 0 && <p className={NOTE}>{counted(whole(doc.gone)!, "copy", "copies")} last seen gone {whole(doc.gone) === 1 ? "is" : "are"} left out.</p>}
      <div className="space-y-1 border-t border-border/50 pt-3" data-testid="coverage-limits">
        <p className="text-[12px] font-medium text-foreground">What this does not say</p>
        {limits.length === 0 ? <p className={WARN}>What this leaves out was not served.</p> : <ul className="list-disc space-y-1 pl-5">{limits.map((one, i) => <li key={i} className={NOTE}>{sentence(text(one) ?? "one that could not be read")}</li>)}</ul>}
      </div>
      <Fact label="Read at"><Moment iso={text(doc.read_at)} /></Fact>
    </div>
  );
}

const ICON = <ScanSearch className="h-4 w-4 text-primary" />;

/** The sample of this screen: an answer drawn in place of a read, by the same code. */
export function StageCoverageSampleScreen({ answer }: { answer: unknown }) {
  return <Section title="What was looked at" icon={ICON} testId="coverage-section"><SamplePanelLabel /><CoverageView answer={answer} /></Section>;
}

export default function StageCoverageScreen({ deployment }: { deployment: string }) {
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/stage-coverage`] });
  const source = served(query);
  return (
    <Section title="What was looked at" icon={ICON} testId="coverage-section">
      {notKeptYet(query.error) ? <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not say yet which stages of a running copy were looked at. A newer version does.</p>
        : source.state !== "ready" ? <NotInHand source={source} what="what was looked at" />
          : !answeredFor(text(obj(source.data)?.deployment), deployment) ? <p className={WARN} data-testid="other-deployment">Athena-Backend answered for another deployment, so nothing is shown as this one&apos;s.</p>
            : <CoverageView answer={source.data} />}
    </Section>
  );
}
