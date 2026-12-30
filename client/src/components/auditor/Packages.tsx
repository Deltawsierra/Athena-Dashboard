/**
 * One workflow, one package: the packages made of this system, the form that makes one, and the one that is open
 * (?package=, so a link and the Back button lead to it).
 *
 * A PACKAGE IS KEPT AS IT WAS MADE. Reading it again changes nothing in it; a new one is made for a new state. The
 * form is an administrator's and names what is on record; what the backend refuses is said in its words. The open
 * package is read by itself: it reads everything behind it again. No Stop is on this page or waits for it.
 */
import { useId, useState, type FormEvent } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { FileCheck2, FilePlus2 } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { BUTTON, FIELD, Labelled, NOTE, WARN, useAdmin } from "@/components/records/parts";
import { Absent, Moment, Section, dayWords } from "@/components/authority/parts";
import { WhatBecame, useRecordWrite } from "@/components/authority/recordWrite";
import { FromBackend, useStored } from "@/components/asked/FromTheBackend";
import { DEPLOYMENT_ID } from "@/lib/menu";
import { whole } from "@/lib/assuranceRecords";
import { obj, text, type Doc } from "@/lib/economics";
import PackageDocument, { Recommendation } from "./PackageDocument";
import { LEAD, OfThisSystem, Turn, Unread, rowsIn, texts } from "./parts";

const hrefOf = (deployment: string, one?: string) => `/authority/package?deployment=${encodeURIComponent(deployment)}${one === undefined ? "" : `&package=${encodeURIComponent(one)}`}`;

function Packages({ answer, deployment }: { answer: Doc; deployment: string }) {
  const { rows, unread } = rowsIn(answer.packages);
  return (
    <Section title="Packages on record" icon={<FileCheck2 className="h-4 w-4 text-primary" />} testId="packages">
      {rows.length === 0 && unread === 0 && <p className={LEAD} data-testid="no-package">{whole(answer.package_count) === 0 ? "No package has been made of this system yet." : "No package was listed here, so what is on record is not known."}</p>}
      <ul className="space-y-3">
        {rows.map((one, i) => {
          const uuid = text(one.uuid), period = obj(one.period), decision = obj(one.decision), title = text(one.title) ?? text(one.key) ?? "A package not named";
          return (
            <li key={uuid ?? i} className="space-y-1.5 rounded-lg border border-border/60 bg-surface-1/30 p-3" data-testid="package-row">
              <h3 className="text-[14px] font-semibold [overflow-wrap:anywhere]">{uuid === null ? title : <Link href={hrefOf(deployment, uuid)} className="text-primary underline-offset-2 hover:underline">{title}</Link>}</h3>
              {one.readable !== true ? <p className={WARN}>It cannot be read{text(one.because) === null ? "" : `: ${text(one.because)}`}.</p> : (
                <>
                  <p className={NOTE}>{dayWords(text(period?.from) ?? "not said")} to {dayWords(text(period?.to) ?? "not said")}. Read <Moment iso={text(one.read_at)} />, made by {text(one.made_by) ?? "somebody not named"}.</p>
                  <dl className="grid gap-x-4 gap-y-1 text-[13px] sm:grid-cols-3">
                    <div><dt className="text-[12px] text-muted-foreground">Recommendation</dt><dd><Recommendation value={one.recommendation} /></dd></div>
                    <div><dt className="text-[12px] text-muted-foreground">Release decision, of the whole system</dt><dd className="text-foreground">{text(obj(one.release_decision)?.reads) ?? <Absent>not known</Absent>}</dd></div>
                    <div><dt className="text-[12px] text-muted-foreground">The customer&apos;s decision</dt><dd className="text-foreground">{text(decision?.reads) ?? <Absent>{one.decided === false ? "not decided yet" : "not known"}</Absent>}</dd></div>
                  </dl>
                  {obj(one.newer) !== null && <p className={WARN}>{text(obj(one.newer)?.says) ?? "There is a newer package."}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <Unread count={unread} what="The packages" />
    </Section>
  );
}

function Several({ title, options, chosen, onChange }: { title: string; options: Array<[value: string, label: string]>; chosen: string[]; onChange: (chosen: string[]) => void }) {
  if (options.length === 0) return null;
  return (
    <fieldset className="min-w-0 space-y-1">
      <legend className="text-[12px] text-muted-foreground">{title}</legend>
      <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-border/60 p-2">
        {options.map(([value, label]) => (
          <label key={value} className="flex min-h-7 items-center gap-2 text-[13px] text-foreground">
            <input type="checkbox" checked={chosen.includes(value)} onChange={(event) => onChange(event.target.checked ? [...chosen, value] : chosen.filter((one) => one !== value))} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;
function MakeOne({ deployment, canName }: { deployment: string; canName: Doc | null }) {
  const [, navigate] = useLocation(), pick = useId();
  const [workflow, setWorkflow] = useState(""), [title, setTitle] = useState(""), [key, setKey] = useState("");
  const [tools, setTools] = useState<string[]>([]), [families, setFamilies] = useState<string[]>([]), [stores, setStores] = useState<string[]>([]);
  const [from, setFrom] = useState(() => new Date(Date.now() - NINETY_DAYS_MS).toISOString().slice(0, 10)), [to, setTo] = useState(""), [problem, setProblem] = useState<string | null>(null);
  const workflows = rowsIn(canName?.workflows).rows.flatMap((one) => { const slug = text(one.slug); return slug === null ? [] : [[slug, text(one.name) ?? slug] as [string, string]]; });
  const known = rowsIn(canName?.tools).rows.flatMap((one) => { const uuid = text(one.uuid); return uuid === null ? [] : [[uuid, text(one.name) ?? uuid] as [string, string]]; });
  const plain = (value: unknown) => texts(value).map((one) => [one, one] as [string, string]);
  const write = useRecordWrite<Doc>({
    what: "this package", recorded: "Made. It is kept as it is.", refused: {}, feeds: `/api/assurance/deployments/${encodeURIComponent(deployment)}/workflow-packages`,
    onRecorded: (number) => { if (number !== null) navigate(hrefOf(deployment, number)); },
    send: (body) => [`/api/assurance/deployments/${encodeURIComponent(deployment)}/workflow-packages`, body],
  });
  const choose = (slug: string) => {
    const name = workflows.find(([one]) => one === slug)?.[1] ?? "";
    setWorkflow(slug); setTitle(name.slice(0, 120)); setKey(slug.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 64)); setProblem(null);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (workflow === "" && tools.length === 0) return setProblem("Choose a workflow, or at least one tool.");
    if (!/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(key)) return setProblem("The short name is a to z, 0 to 9, dot, dash and underscore.");
    setProblem(null);
    write.send({
      key, title: title.trim(), from: `${from}T00:00:00+00:00`, ...(to === "" ? {} : { to: `${to}T00:00:00+00:00` }), ...(workflow === "" ? {} : { workflows: [workflow] }),
      ...(tools.length === 0 ? {} : { tools }), ...(families.length === 0 ? {} : { families }), ...(stores.length === 0 ? {} : { trace_stores: stores }),
    });
  };
  return (
    <Section title="Make a package" icon={<FilePlus2 className="h-4 w-4 text-primary" />} testId="make-package">
      <form className="space-y-3" onSubmit={submit}>
        {workflows.length === 0 && <p className={WARN}>No approved workflow of this system was listed. A package can still be made of its tools.</p>}
        <div className="space-y-1 text-[12px] text-muted-foreground">
          <label htmlFor={pick}>Workflow</label>
          <select id={pick} className={FIELD} value={workflow} onChange={(event) => choose(event.target.value)}>
            <option value="">Choose a workflow</option>
            {workflows.map(([slug, name]) => <option key={slug} value={slug}>{name}</option>)}
          </select>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Labelled label="Title on the package"><input required maxLength={120} className={FIELD} value={title} onChange={(event) => setTitle(event.target.value)} /></Labelled>
          <Labelled label="Short name: the same one for each new package of this workflow"><input required maxLength={64} spellCheck={false} className={FIELD} value={key} onChange={(event) => { setKey(event.target.value); setProblem(null); }} /></Labelled>
          <Labelled label="From (UTC)"><input type="date" required className={FIELD} value={from} onChange={(event) => setFrom(event.target.value)} /></Labelled>
          <Labelled label="Up to, and not including (UTC). Empty: up to now"><input type="date" className={FIELD} value={to} onChange={(event) => setTo(event.target.value)} /></Labelled>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <Several title="More tools it uses" options={known} chosen={tools} onChange={(chosen) => { setTools(chosen); setProblem(null); }} />
          <Several title="Families of test runs" options={plain(canName?.families)} chosen={families} onChange={setFamilies} />
          <Several title="Stores of what the AI was asked" options={plain(canName?.trace_stores)} chosen={stores} onChange={setStores} />
        </div>
        <p className={NOTE}>What you do not name is left aside, and the package says so.</p>
        {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
        <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Reading everything on record…" : "Make the package"}</button>
        <WhatBecame said={write.said} testId="package-became" />
      </form>
    </Section>
  );
}

function One({ deployment, uuid }: { deployment: string; uuid: string }) {
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/workflow-packages/${encodeURIComponent(uuid)}`]);
  return (
    <div className="space-y-4">
      <p className="no-print"><Link href={hrefOf(deployment)} className="text-[13px] text-primary hover:underline">All packages of this system</Link></p>
      <FromBackend read={read} what="this package">{(answer) => <PackageDocument answer={answer} deployment={deployment} />}</FromBackend>
    </div>
  );
}

function All({ deployment }: { deployment: string }) {
  const [offset, setOffset] = useState(0), admin = useAdmin();
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/workflow-packages`, { offset }]);
  return (
    <FromBackend read={read} what="packages on one workflow">{(answer) => (
      <OfThisSystem served={answer.deployment} deployment={deployment}>
        <div className="space-y-4">
          <Packages answer={answer} deployment={deployment} />
          <Turn answer={answer} counted="package_count" offset={offset} onOffset={setOffset} />
          {admin && <MakeOne deployment={deployment} canName={obj(answer.can_name)} />}
        </div>
      </OfThisSystem>
    )}</FromBackend>
  );
}

export const PackageSample = ({ answer }: { answer: object }) => <div className="space-y-4"><SamplePanelLabel /><PackageDocument answer={answer as Doc} deployment={null} /></div>;

export default function PackageScreen({ deployment }: { deployment: string }) {
  const asked = new URLSearchParams(useSearch()).get("package") ?? "";
  return DEPLOYMENT_ID.test(asked) ? <One key={asked} deployment={deployment} uuid={asked} /> : <All deployment={deployment} />;
}
