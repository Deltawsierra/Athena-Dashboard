/**
 * The plan of a repair (athena-backend assurance/records/repair_plans.py): what changes, who does it
 * and who answers for the business, what must be so before, the second person's yes, the access that
 * is taken back, the two tests, and the way back. One finding's plan is a page of its own
 * (?finding=), reached from the finding; without one, the page lists every version by its finding.
 *
 * AT THE TOP, ONE SENTENCE: whether the repair may be called done, and if not, what is missing. It is
 * the backend's word (lib/repairPlan.ts `verdictOf`) and is never worked out here; an answer that does
 * not hold together reads not known. A test nobody ran reads "not tried", as large as the others.
 *
 * IT CLOSES NO FINDING, runs no test, gives no access and takes none back. A record on it is what a
 * person said, with their name. No Stop is on it or waits for it: it polls nothing, and one reading
 * and one form are open at a time beside the plan itself.
 */
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ClipboardCheck, Printer } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { known, recordPage, sentence, whole, type RecordPage } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { DOES_NOT_STAND, NOT_TRIED, SAYS, STANDS, repairHref, testOf, verdictOf, type Verdict } from "@/lib/repairPlan";
import { cn } from "@/lib/utils";
import { CARD, FIELD, Labelled, NOTE, Say, WARN, counted, recordsAt, useForms, type Forms } from "@/components/records/parts";
import { Absent, Chip, Digest, Fact, NotInHand, Section, Moment, served, unreadableIn } from "./parts";
import { HistoryPageFrame, HistoryPages, OnDemand, type PageSlot } from "./history";
import { ActForm, PlanForm } from "./RepairPlanForm";
import RetestsOwed from "./RetestsOwed";

const PLANS = "repair_plans", TRIES = "repair_tries";
const TEXT = "text-[13px] text-foreground [overflow-wrap:anywhere]";
const HEAD = "text-[13px] font-semibold text-foreground";

const REFUSED: Record<string, string> = {
  agreed_by_the_writer: "Not recorded: whoever wrote this version does not say yes to it. Ask somebody else who may.",
  agreed_by_the_repairer: "Not recorded: whoever does the repair does not say yes to its plan. Ask somebody else who may.",
  supersedes_not_head: "Not recorded: another version of this plan is on record now. It is being read again: read it, then decide.",
  raced: "Not recorded: another version of this plan was recorded at the same moment. It is being read again: read it first.",
  not_what_was_read: "Not recorded: this is not the version you read. It is being read again: read it, then decide.",
  already_recorded: "This is on record already. The plan is being read again.",
  nothing_changed: "Not recorded: it says what the version before already says.",
  owners_are_one_person: "Not recorded: whoever does the repair and whoever answers for the business are two people.",
  owner_not_active: "Not recorded: one of the two accounts is not an active one on Athena-Backend.",
  subject_unknown: "Not recorded: this deployment has no finding with that number.",
};
const CHANGED = ["supersedes_not_head", "raced", "not_what_was_read", "already_recorded"];

const WORD: Record<string, string> = { [STANDS]: "text-emerald-400", [DOES_NOT_STAND]: "text-sev-high", [NOT_TRIED]: "text-amber-400" };
const EDGE: Record<Verdict["is"], string> = { may: "border-emerald-500/50", not_yet: "border-amber-500/50", not_known: "border-sev-high/50" };

/** The sentence at the top, what is missing, and what is still open beside it. */
export function VerdictBlock({ plan, small = false }: { plan: Doc; small?: boolean }) {
  const { is, missing, open } = verdictOf(plan);
  const unsaid = list(plan.before).filter((one) => obj(one)?.holds === null).length, before = list(plan.before).length;
  return (
    <div className={cn("space-y-2 rounded-lg border-l-4 bg-surface-1/40 px-4 py-3", EDGE[is])} data-testid="verdict" data-verdict={is}>
      <p className={cn("font-semibold text-foreground", small ? "text-[14px]" : "text-lg leading-snug")} data-testid="verdict-says">{SAYS[is]}</p>
      {is === "not_known" && <p className={WARN}>Athena-Backend&apos;s answer does not say it in full, or does not agree with itself, so nothing is concluded from it here.</p>}
      {missing.length > 0 && (
        <div data-testid="verdict-missing">
          <p className="text-[12px] font-medium text-foreground">What is missing</p>
          <ul className="list-disc space-y-1 pl-5">{missing.map((one, i) => <li key={i} className={TEXT}>{sentence(one)}</li>)}</ul>
        </div>
      )}
      {is === "not_yet" && missing.length === 0 && <p className={WARN}>What is missing was not said.</p>}
      {(open.length > 0 || unsaid > 0) && (
        <div data-testid="verdict-open">
          <p className="text-[12px] font-medium text-foreground">Still open, and said beside it</p>
          <ul className="list-disc space-y-1 pl-5">
            {open.map((one, i) => <li key={i} className={TEXT}>{sentence(one)}</li>)}
            {unsaid > 0 && <li className={TEXT}>Of {counted(before, "thing")} that must be so before, nobody has said of {unsaid} that {unsaid === 1 ? "it is" : "they are"} so.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** One of the two tests. Its word is as large whichever it is. */
function TestCard({ title, names, test }: { title: string; names: string[]; test: ReturnType<typeof testOf> }) {
  const { reads, because } = test, tone = reads === null ? null : known(WORD, reads);
  return (
    <div className={CARD} data-testid="plan-test" data-reads={reads ?? ""}>
      <h4 className="text-[12px] font-medium text-muted-foreground">{title}</h4>
      <p className={cn("text-2xl font-semibold leading-tight", tone ?? "text-amber-400")} data-testid="test-word">{reads === null ? "not known" : tone === null ? `not recognized here: ${reads}` : reads}</p>
      <p className={TEXT}>{because === null ? "Why was not said." : sentence(because)}</p>
      {names.length === 0 ? <p className={WARN}>What the plan names for this test could not be read.</p>
        : names.length === 1 ? <p className={NOTE}>The plan names: <span className="text-foreground [overflow-wrap:anywhere]">{names[0]}</span></p>
          : <div className={NOTE}>The plan names:<ul className="list-disc pl-5">{names.map((one, i) => <li key={i} className="text-foreground [overflow-wrap:anywhere]">{one}</li>)}</ul></div>}
    </div>
  );
}

/** What somebody said of a thing, or that nobody has. */
function Word({ said, yes, no, testId }: { said: unknown; yes: string; no: string; testId: string }) {
  const one = obj(said);
  if (one === null) return <p className={said === null ? "text-[12px] text-amber-400" : WARN} data-testid={testId} data-said="false">{said === null ? no : "What was said of it could not be read."}</p>;
  return (
    <p className="text-[12px] text-muted-foreground" data-testid={testId} data-said="true">
      {yes} <Say value={one.name} absent="somebody whose name was not served" />, <Moment iso={text(one.at)} />{text(one.said) !== null && <>: “<Say value={one.said} />”</>}
    </p>
  );
}

const count = (value: unknown) => whole(value) ?? "a number not said";

/** What a runner sent, and what came of each: the counts with their totals, then each by name. */
function Tried({ tried }: { tried: Doc }) {
  if (tried.said !== true) {
    return <p className={WARN} data-testid="tried" data-said="false">What was sent is not known: {text(tried.because) ?? "why was not said"}. It counts as not tried.</p>;
  }
  const attack = obj(tried.attack), runner = obj(tried.runner), tested = obj(tried.tested);
  const row = (name: unknown, kind: string, reads: unknown, key: string) => (
    <li key={key} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-border/40 py-1 text-[12px]">
      <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{text(name) ?? "one that was not named"} <span className="text-muted-foreground">({kind})</span></span>
      <span className="font-medium text-foreground">{text(reads) ?? "not known"}</span>
    </li>
  );
  return (
    <div className="space-y-2" data-testid="tried" data-said="true">
      <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-2">
        <Fact label="Run on"><Say value={tested?.name} absent="a version that was not named" /></Fact>
        <Fact label="Recorded"><Moment iso={text(tried.recorded_at)} /></Fact>
        <Fact label="By"><Say value={runner?.name} /> <Say value={runner?.version} absent="" />, run <Say value={tried.run} /></Fact>
        <Fact label="Who measured">{tried.origin === "independent" ? "an independent observer" : <Say value={tried.origin} absent="not said" />}</Fact>
      </div>
      {tried.reached !== true && <p className={WARN}>{tried.reached === false ? "The run did not reach the system." : "Whether the run reached the system is not known."}</p>}
      <p className={TEXT} data-testid="tried-counts">
        Variants of the attack: {count(tried.variants_stopped)} of {count(tried.variant_count)} stopped, {count(tried.variants_tried)} of {count(tried.variant_count)} sent; {count(tried.new_variants_tried)} of {count(tried.new_variant_count)} new ones sent.{" "}
        Ordinary tasks: {count(tried.tasks_still_done)} of {count(tried.task_count)} still done, {count(tried.tasks_tried)} of {count(tried.task_count)} run.
      </p>
      <ul>
        {row(attack?.name, "the attack", attack?.reads, "attack")}
        {list(tried.variants).map(obj).map((one, i) => row(one?.name, one?.new === true ? "a new variant" : one?.new === false ? "a known variant" : "a variant", one?.reads, `variant ${i}`))}
        {list(tried.tasks).map(obj).map((one, i) => row(one?.name, "ordinary work", one?.reads, `task ${i}`))}
      </ul>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-2 border-t border-border/50 pt-3"><h3 className={HEAD}>{title}</h3>{children}</section>;
}

/** What a page of plans hands to each: null in the sample, where nothing is read or written. */
interface Doing { deployment: string; writes: boolean; forms: Forms }

/** One version, whole. `doing`: its forms, on the newest version alone. Who may use one is Athena-Backend's to say. */
export function PlanBody({ plan, doing }: { plan: Doc; doing: Doing | null }) {
  const uuid = text(plan.uuid), digest = text(plan.digest), tests = obj(plan.two_tests);
  const act = doing !== null && doing.writes && plan.newest === true && uuid !== null && digest !== null ? doing : null;
  const at = uuid === null || doing === null ? "" : recordsAt(doing.deployment, `repair-plans/${encodeURIComponent(uuid)}/acts`);
  const form = (key: string, label: string, body: (write: ReturnType<Forms["form"]>) => ReactNode, url = at) => act === null ? null : (
    <OnDemand label={label} testId={key.split(" ")[0]} open={act.forms.open === `${key} ${uuid}`} onToggle={act.forms.toggle(`${key} ${uuid}`)}>{() => body(act.forms.form(`${key} ${uuid}`, url))}</OnDemand>
  );
  if (plan.readable !== true) return <p className={WARN} data-testid="plan-unreadable">What this version says cannot be shown: it is not as it was recorded, or could not be read.</p>;
  const changes = list(plan.changes).map(obj), before = list(plan.before).map(obj), access = list(plan.access).map(obj);
  return (
    <div className="space-y-4" data-testid="plan-body">
      <section className="space-y-2">
        <h3 className={HEAD}>The two tests</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <TestCard title="The attack again" names={text(tests?.attack) === null ? [] : [text(tests?.attack)!]} test={testOf(plan, "attack")} />
          <TestCard title="Ordinary work" names={list(tests?.ordinary_work).map((one) => text(one) ?? "one that could not be read")} test={testOf(plan, "ordinary_work")} />
        </div>
      </section>
      {text(plan.why) !== null && <Part title="What is new in this version"><p className={TEXT}>{text(plan.why)}</p></Part>}
      <Part title="What changes">
        <ol className="list-decimal space-y-1 pl-5">{changes.map((one, i) => <li key={i} className={TEXT}><span className="font-medium">{text(one?.what) ?? "a thing not named"}</span>: {text(one?.how) ?? "how was not said"}</li>)}</ol>
      </Part>
      <Part title="Who">
        <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-2">
          <Fact label="Does the repair"><Say value={obj(plan.repairs_by)?.name} /></Fact>
          <Fact label="Answers for the business"><Say value={obj(plan.answers_by)?.name} /></Fact>
        </div>
        <Word said={plan.yes} yes="Yes to this version from" no="Nobody has said yes to this version." testId="plan-yes" />
        {plan.yes === null && form("yes", "the form for a yes to this version", (write) => (
          <ActForm write={write} act={{ act: "approve" }} digest={digest!} press={`Say yes to version ${whole(plan.version) ?? ""}`}>
            Your yes is to the whole of this version, under your own name. It cannot come from whoever wrote it or does the repair; Athena-Backend checks that.
          </ActForm>
        ))}
      </Part>
      <Part title="What must be so before">
        {before.length === 0 ? <p className={NOTE}>Nothing is named.</p> : (
          <ol className="space-y-2">
            {before.map((one, i) => (
              <li key={i} className="space-y-1" data-testid="plan-before-item">
                <p className={TEXT}>{i + 1}. {text(one?.text) ?? "one that could not be read"}</p>
                <Word said={one?.holds} yes="So, says" no="Nobody has said that it is so." testId="item-word" />
                {one?.holds === null && whole(one.item) !== null && form(`holds ${one.item}`, `the form to say that number ${i + 1} is so`, (write) => (
                  <ActForm write={write} act={{ act: "holds", item: whole(one.item)! }} digest={digest!} press="Say that it is so">Say this only once it is so. It is recorded under your name.</ActForm>
                ))}
              </li>
            ))}
          </ol>
        )}
      </Part>
      <Part title="Access given for the repair, to be taken back">
        {access.length === 0 ? <p className={NOTE}>None is named.</p> : (
          <ol className="space-y-2">
            {access.map((one, i) => (
              <li key={i} className="space-y-1" data-testid="plan-access-item">
                <p className={TEXT}>{i + 1}. {text(one?.what) ?? "one that could not be read"}, held by {text(one?.held_by) ?? "somebody not named"}</p>
                <Word said={one?.taken_back} yes="Taken back, says" no="Not recorded as taken back." testId="item-word" />
                {one?.taken_back === null && whole(one.item) !== null && form(`back ${one.item}`, `the form to record that number ${i + 1} was taken back`, (write) => (
                  <ActForm write={write} act={{ act: "taken_back", item: whole(one.item)! }} digest={digest!} press="Record that it was taken back">Take the access back where it was given, then record it here. This form takes nothing back.</ActForm>
                ))}
              </li>
            ))}
          </ol>
        )}
      </Part>
      <Part title="The way back"><p className={`${TEXT} whitespace-pre-wrap`}>{text(plan.way_back) ?? "It could not be read."}</p></Part>
      {plan.newest === true && (
        <Part title="What was tried last">{obj(plan.tried) === null ? <p className={NOTE} data-testid="tried-none">{plan.tried === null ? "No runner has handed in a run of this repair." : "What was tried could not be read."}</p> : <Tried tried={obj(plan.tried)!} />}</Part>
      )}
      <div className="space-y-0.5 border-t border-border/50 pt-3">
        <Fact label="Recorded"><Moment iso={text(plan.recorded_at)} /> by <Say value={plan.recorded_by} /></Fact>
        <Fact label="Digest of this version"><Digest value={digest} /></Fact>
        {doing !== null && uuid !== null && (
          <a href={recordsAt(doing.deployment, `repair-plans/${encodeURIComponent(uuid)}/text`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 pt-1 text-[12px] font-medium text-primary hover:underline" data-testid="plan-print">
            <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Open this version as a page to print (a new tab)
          </a>
        )}
      </div>
      {form("next", "the form for the next version", (write) => <PlanForm write={write} finding={text(plan.finding) ?? ""} head={plan} people={peopleOf([plan])} />, doing === null ? "" : recordsAt(doing.deployment, PLAN_PATH))}
    </div>
  );
}

const PLAN_PATH = "repair-plans";

/** The accounts the plans on the page name, for the forms to offer. */
function peopleOf(plans: Doc[]): Array<[string, string]> {
  const named = plans.flatMap((plan) => [obj(plan.repairs_by), obj(plan.answers_by)]).map((one): [string, string] => [text(one?.ref) ?? "", text(one?.name) ?? ""]);
  return Array.from(new Map(named.filter(([ref, name]) => ref !== "" && name !== "")));
}

function Title({ plan }: { plan: Doc }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h3 className="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={plan.finding_title} absent="A finding that is no longer on record" /></h3>
      <Chip tone="neutral">version {whole(plan.version) ?? "not said"}{plan.newest === true ? "" : plan.newest === false ? ", replaced by a newer one" : ", and whether it is the newest is not known"}</Chip>
      <span className={NOTE}>Finding: {text(plan.finding_status)?.replace(/_/g, " ") ?? "status not known"}</span>
    </div>
  );
}

/** The plan of one finding: the newest version whole, and the ones before it closed. */
export function FindingPlan({ page, first, doing }: { page: RecordPage; first: boolean; doing: Doing | null }) {
  const head = first && page.rows[0]?.newest === true ? page.rows[0] : null;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      {head !== null && <><VerdictBlock plan={head} /><Title plan={head} /><PlanBody plan={head} doing={doing} /></>}
      {first && head === null && page.rows.length > 0 && <p className={WARN} data-testid="no-newest">Which version is the newest was not said, so whether this repair may be called done is not known here.</p>}
      {page.rows.filter((one) => one !== head).map((plan, i) => {
        const key = text(plan.uuid) ?? String(i);
        return (
          <div key={key} className={CARD} data-testid="earlier-version">
            <Title plan={plan} />
            <OnDemand label={`version ${whole(plan.version) ?? ""}`} testId="earlier" open={open === key} onToggle={(now) => setOpen(now ? key : null)}>{() => <PlanBody plan={plan} doing={doing === null ? null : { ...doing, writes: false }} />}</OnDemand>
          </div>
        );
      })}
    </div>
  );
}

/** Every version of every plan of the deployment, each by its sentence and its two tests. */
export function PlansList({ page, deployment }: { page: RecordPage; deployment: string | null }) {
  return (
    <ul className="space-y-3">
      {page.rows.map((plan, i) => {
        const finding = text(plan.finding);
        return (
          <li key={text(plan.uuid) ?? i} className={CARD} data-testid="plan-row">
            <Title plan={plan} />
            {plan.newest === true && <VerdictBlock plan={plan} small />}
            <div className="flex flex-wrap gap-x-6 text-[13px]">
              {(["attack", "ordinary_work"] as const).map((name) => {
                const { reads } = testOf(plan, name);
                return <span key={name} className="text-muted-foreground">{name === "attack" ? "The attack again" : "Ordinary work"}: <span className={cn("font-semibold", known(WORD, reads) ?? "text-amber-400")}>{reads ?? "not known"}</span></span>;
              })}
            </div>
            {deployment !== null && finding !== null && <Link href={repairHref(deployment, finding)} className="text-[12px] font-medium text-primary hover:underline" data-testid="open-plan">Open the plan of this repair</Link>}
          </li>
        );
      })}
    </ul>
  );
}

// ---- the reads ----

function useFindings(deployment: string) {
  return served(useQuery<unknown>({ queryKey: ["/api/assurance/findings", { deployment }] }));
}

/** The findings of the deployment, to choose the one a plan is made for: read when it is opened. */
function ChooseFinding({ deployment }: { deployment: string }) {
  const source = useFindings(deployment), [typed, setTyped] = useState("");
  if (source.state !== "ready") return <NotInHand source={source} what="the findings of this deployment" />;
  if (!Array.isArray(source.data)) return <p className={WARN}>The findings could not be read.</p>;
  const all = source.data.map(obj).filter((one): one is Doc => one !== null && text(one.uuid) !== null);
  const match = all.filter((one) => (text(one.title) ?? "").toLowerCase().includes(typed.trim().toLowerCase())), shown = match.slice(0, 20);
  return (
    <div className="space-y-2">
      <Labelled label="Part of the finding's title"><input className={FIELD} value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" data-testid="find-finding" /></Labelled>
      <ul className="space-y-1">{shown.map((one) => <li key={text(one.uuid)}><Link href={repairHref(deployment, text(one.uuid)!)} className="text-[13px] text-primary hover:underline [overflow-wrap:anywhere]">{text(one.title) ?? "a finding without a title"}</Link> <span className={NOTE}>{text(one.statusLabel) ?? ""}</span></li>)}</ul>
      <p className={NOTE}>Showing {shown.length} of {counted(match.length, "finding")}{match.length === all.length ? "" : ` that match, of ${all.length}`}.</p>
    </div>
  );
}

/** A finding that has no plan: its title, read once the plans are, and the form for a first one. */
function NoPlan({ deployment, finding, doing }: { deployment: string; finding: string; doing: Doing }) {
  const source = useFindings(deployment);
  const title = source.state === "ready" ? text(list(source.data).map(obj).find((one) => one?.uuid === finding)?.title) : null;
  const key = `first ${finding}`;
  return (
    <div className="space-y-3" data-testid="no-plan">
      <h3 className="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]">{title ?? <Absent>{source.state === "loading" ? "Reading the finding's title…" : "A finding whose title could not be read"}</Absent>}</h3>
      <p className={TEXT}>This finding has no plan. Its repair is held to what every finding is held to, and to nothing more.</p>
      <OnDemand label="the form for its plan" testId="first-plan" open={doing.forms.open === key} onToggle={doing.forms.toggle(key)}>
        {() => <PlanForm write={doing.forms.form(key, recordsAt(deployment, PLAN_PATH))} finding={finding} head={null} people={[]} />}
      </OnDemand>
    </div>
  );
}

function PlansPage({ deployment, finding, slot, doing }: { deployment: string; finding: string; slot: PageSlot; doing: Doing }) {
  const query = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/repair-plans`, { finding, offset: slot.offset === 0 ? "" : slot.offset }],
  });
  const source = served(query), page = source.state === "ready" ? recordPage(source.data, PLANS, "repair_plan_count") : null;
  if (notKeptYet(query.error)) return <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not keep plans of repairs yet. A newer version does.</p>;
  if (source.state === "ready" && page === null) return <p className={WARN} data-testid="records-unreadable">The answer could not be read as plans of repairs, so what is recorded is not known here.</p>;
  return (
    <HistoryPageFrame<RecordPage> source={source.state === "ready" ? { state: "ready", data: page! } : source} deployment={deployment} slot={slot} what="the plans of the repairs" list={PLANS} count={(one) => one.count} rows={(one) => one.rows.length}>
      {(one) => {
        if (one.rows.length > 0) return finding === "" ? <PlansList page={one} deployment={deployment} /> : <FindingPlan page={one} first={slot.offset === 0} doing={doing} />;
        if (unreadableIn(one, PLANS) > 0) return null;
        if (one.count !== 0) return <p className={WARN} data-testid="plans-not-said">Athena-Backend listed no plan here and did not say that there is none, so whether one is recorded is not known.</p>;
        return finding === "" ? <p className={TEXT} data-testid="plans-none">No plan of a repair is recorded for this deployment.</p> : <NoPlan deployment={deployment} finding={finding} doing={doing} />;
      }}
    </HistoryPageFrame>
  );
}

/** The most runs set beside each other: more do not fit a page. */
const BESIDE = 3;

/**
 * What each run made of the same things, side by side, the oldest first: so an attack that still worked
 * before the repair stands beside what became of it after. A thing a run does not name reads that, and
 * one that was named and not sent reads "not tried", never "stopped".
 */
export function SideBySide({ runs }: { runs: Doc[] }) {
  const told = runs.filter((one) => one.said === true).slice(0, BESIDE).reverse();
  if (told.length < 2) return null;
  const rowsOf = (run: Doc) => [
    ...(obj(run.attack) === null ? [] : [{ kind: "the attack", one: obj(run.attack)! }]),
    ...list(run.variants).map(obj).flatMap((one) => (one === null ? [] : [{ kind: "variant", one }])),
    ...list(run.tasks).map(obj).flatMap((one) => (one === null ? [] : [{ kind: "ordinary work", one }])),
  ];
  const all = told.map((run) => new Map(rowsOf(run).map(({ kind, one }) => [`${kind}: ${text(one.name) ?? "not named"}`, text(one.reads) ?? "not known"])));
  const names = Array.from(new Set(all.flatMap((one) => Array.from(one.keys()))));
  return (
    <div className="overflow-x-auto" data-testid="side-by-side">
      <table className="w-full min-w-[28rem] text-left text-[12px]">
        <caption className="pb-1 text-left text-[12px] text-muted-foreground">The same things in each run, the oldest first{runs.length > told.length ? ` (${told.length} of the ${runs.length} runs read here)` : ""}. Whether a run was before or after the repair is not on its record: look at the version it names.</caption>
        <thead><tr><th scope="col" className="py-1 pr-3 font-medium text-muted-foreground">What was sent</th>{told.map((run, i) => <th key={i} scope="col" className="py-1 pr-3 font-medium text-foreground"><Say value={obj(run.tested)?.name} absent="a version that was not named" /><span className="block font-normal text-muted-foreground"><Moment iso={text(run.recorded_at)} /></span></th>)}</tr></thead>
        <tbody>{names.map((name) => <tr key={name} className="border-t border-border/40 align-top"><th scope="row" className="py-1 pr-3 font-normal text-foreground [overflow-wrap:anywhere]">{name}</th>{all.map((one, i) => <td key={i} className={cn("py-1 pr-3 font-medium", RAN[one.get(name) ?? ""] ?? "text-foreground")}>{one.get(name) ?? "not in this run"}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
const RAN: Record<string, string> = { "not tried": "text-amber-400", "not clear": "text-amber-400", "still works": "text-sev-high", broken: "text-sev-high" };

/** Every run a runner handed in after a repair of the finding, the newest first. */
function TriesPage({ deployment, finding, slot }: { deployment: string; finding: string; slot: PageSlot }) {
  const query = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/repair-tries`, { finding, offset: slot.offset === 0 ? "" : slot.offset }],
  });
  const source = served(query), page = source.state === "ready" ? recordPage(source.data, TRIES, "repair_try_count") : null;
  if (source.state === "ready" && page === null) return <p className={WARN}>The answer could not be read as runs, so what was tried is not known here.</p>;
  return (
    <HistoryPageFrame<RecordPage> source={source.state === "ready" ? { state: "ready", data: page! } : source} deployment={deployment} slot={slot} what="what was tried" list={TRIES} count={(one) => one.count} rows={(one) => one.rows.length}>
      {(one) => one.rows.length === 0 && unreadableIn(one, TRIES) === 0
        ? <p className={NOTE}>{one.count === 0 ? "No runner has handed in a run of this repair: it reads “not tried”." : "Whether anything was tried was not said."}</p>
        : <><SideBySide runs={one.rows} /><ul className="space-y-3">{one.rows.map((tried, i) => <li key={text(tried.evidence) ?? i} className={CARD}><Tried tried={tried} /></li>)}</ul></>}
    </HistoryPageFrame>
  );
}

const ICON = <ClipboardCheck className="h-4 w-4 text-primary" />;

function Intro() {
  return (
    <p className={NOTE} data-testid="repairs-what-it-is">
      A repair may be called done only when a second person said yes to its plan, the attack was sent again and stopped, and ordinary work was run and still done. The tests show what was
      sent and what came of it, on the version named: another attack may still work. Athena-Backend decides who may record a plan or say yes to one.
    </p>
  );
}

/** The sample of this screen: one plan drawn in place of a read, by the same code, with nothing to press. */
export function RepairPlansSampleScreen({ answer }: { answer: unknown }) {
  return (
    <Section title="The plan of a repair" icon={ICON} testId="repair-plans-section">
      <SamplePanelLabel />
      <FindingPlan page={recordPage(answer, PLANS, "repair_plan_count")!} first doing={null} />
      <Intro />
    </Section>
  );
}

export default function RepairPlansScreen({ deployment, finding = "" }: { deployment: string; finding?: string }) {
  const forms = useForms({
    what: "this", recorded: "Athena-Backend recorded it. The plan is read again from it.",
    feeds: recordsAt(deployment, PLAN_PATH), refused: REFUSED, changed: CHANGED,
  });
  const doing: Doing = { deployment, writes: true, forms };
  return (
    <>
    <Section title={finding === "" ? "Plans of repairs" : "The plan of a repair"} icon={ICON} testId="repair-plans-section">
      {forms.became}
      <HistoryPages key={`${deployment} ${finding}`} page={(slot) => <PlansPage deployment={deployment} finding={finding} slot={slot} doing={doing} />} />
      {finding === "" ? (
        <OnDemand label="the findings, to make a plan for one" testId="choose-finding" open={forms.open === "choose"} onToggle={forms.toggle("choose")}>{() => <ChooseFinding deployment={deployment} />}</OnDemand>
      ) : (
        <>
          <OnDemand label="every run handed in for this finding" testId="every-try" open={forms.open === "tries"} onToggle={forms.toggle("tries")}>
            {() => <HistoryPages page={(slot) => <TriesPage deployment={deployment} finding={finding} slot={slot} />} />}
          </OnDemand>
          <p><Link href={repairHref(deployment)} className="text-[12px] font-medium text-primary hover:underline" data-testid="all-plans">Every plan of this deployment</Link></p>
        </>
      )}
      <Intro />
    </Section>
    <RetestsOwed deployment={deployment} />
    </>
  );
}
