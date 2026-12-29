/**
 * The pages on what a loss would cost, for one deployment: the tabs, the scenario they are about,
 * and the page the address names. The scenario is the one the address names, or the newest version
 * with a completed run that no other listed one replaced: Athena-Backend lists the oldest first, so
 * a long list is read at its last page too. Every page is read-only but for the short forms, holds no Stop, polls
 * nothing, and no Stop waits for any of its reads.
 */
import { Link, useLocation } from "wouter";
import { list, obj, text, type Doc } from "@/lib/economics";
import { GROUPS, VIEWS, asksForScenario, viewHref, type At, type View } from "@/lib/exposure";
import { cn } from "@/lib/utils";
import GlassCard from "@/components/GlassCard";
import { DeploymentChoice } from "@/components/economics/ScenarioPicker";
import { FIELD, NOTE, useAdmin } from "@/components/records/parts";
import Ahead from "./Ahead";
import Changed from "./Changed";
import Checks from "./Checks";
import Company from "./Company";
import Concerns from "./Concerns";
import Cover from "./Cover";
import Desk from "./Desk";
import First from "./First";
import Glance from "./Glance";
import HowOften from "./HowOften";
import Insurance from "./Insurance";
import Learning from "./Learning";
import Lines from "./Lines";
import Measure from "./Measure";
import Others from "./Others";
import Outside from "./Outside";
import OneProvider from "./OneProvider";
import Paths from "./Paths";
import Places from "./Places";
import Practice from "./Practice";
import Repairs from "./Repairs";
import Reports from "./Reports";
import Starting from "./Starting";
import Together from "./Together";
import Waiting from "./Waiting";
import { PageLink, TEXT, useRead } from "./parts";

const PAGE: Record<Exclude<View, "report" | "desk">, (props: { at: At }) => JSX.Element> = { glance: Glance, lines: Lines, often: HowOften, insurance: Insurance, checks: Checks, outside: Outside, repairs: Repairs, waiting: Waiting, cover: Cover, provider: OneProvider, ahead: Ahead, others: Others, changed: Changed, company: Company, path: Paths, together: Together, learning: Learning, measure: Measure, reports: Reports, concerns: Concerns, places: Places, first: First, practice: Practice, starting: Starting };

export function ExposureTabs({ view, at }: { view: View; at: At }) {
  const admin = useAdmin(), [, setLocation] = useLocation();
  const shown = VIEWS.filter((one) => one.key !== "desk" || admin);
  // Two levels: what the pages are about, and the pages of the one that is open.
  const group = VIEWS.find((one) => one.key === view)!.group;
  return (
    <>
      <label className="block space-y-1 text-[12px] text-muted-foreground md:hidden"><span>Page</span>
        <select className={cn(FIELD, "py-2 text-sm")} value={view} onChange={(event) => setLocation(viewHref(event.target.value as View, at))} data-testid="exposure-page">
          {GROUPS.map((group) => <optgroup key={group} label={group}>{shown.filter((one) => one.group === group).map((one) => <option key={one.key} value={one.key}>{one.label}</option>)}</optgroup>)}
        </select>
      </label>
      <nav className="hidden space-y-3 md:block" aria-label="Economic exposure of this deployment">
        <div role="group" aria-label="What the pages are about" className="flex flex-wrap gap-x-5 gap-y-1 border-b border-border">
          {GROUPS.map((label) => ({ label, key: shown.find((one) => one.group === label)!.key })).map((one) => (
            <Link key={one.key} href={viewHref(one.key, at)} aria-current={one.label === group ? "true" : undefined} data-testid={`exposure-group-${one.key}`}
              className={cn("-mb-px border-b-2 px-1 py-2 text-[13px] font-medium transition-colors", one.label === group ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {one.label}
            </Link>
          ))}
        </div>
        <div role="group" aria-label={group} className="flex flex-wrap gap-2">
          {shown.filter((one) => one.group === group).map((one) => (
            <Link key={one.key} href={viewHref(one.key, at)} aria-current={view === one.key ? "page" : undefined} data-testid={`exposure-tab-${one.key}`}
              className={cn("rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors", view === one.key ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
              {one.label}
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}

const runOf = (entry: Doc | null | undefined) => text(obj(entry?.latest_exposure_run)?.uuid);

export default function ExposureScreen({ view, deployment, scenario, simulation }: { view: Exclude<View, "report">; deployment: string } & Omit<At, "deployment">) {
  const [, setLocation] = useLocation(), asks = asksForScenario(view);
  const listed = useRead(["/api/economics/scenarios", { deployment }], "the scenarios of this deployment", { enabled: deployment !== "" && asks });
  const pages = listed.doc?.pages, long = typeof pages === "number" && pages > 1;
  const newest = useRead(["/api/economics/scenarios", { deployment, page: long ? String(pages) : undefined }], "the newest scenarios of this deployment", { enabled: deployment !== "" && asks && long });
  // With one page the second read has the first one's key, and so its answer: it is not a second list.
  const entries = [...(long ? list(newest.doc?.scenarios) : []).reverse(), ...list(listed.doc?.scenarios).reverse()].map(obj).filter((one): one is Doc => one !== null && text(one.uuid) !== null);
  // A page that asks for none is given none, though its own read of the list fills the same cache: it would begin anew.
  const old = new Set(entries.map((one) => one.supersedes)), run = entries.filter((one) => obj(one.latest_exposure_run)?.status === "completed");
  const chosen = scenario ?? (!asks || (long && !newest.over) ? null : text((run.find((one) => !old.has(one.uuid)) ?? run[0] ?? entries[0])?.uuid));
  const at: At = { deployment, scenario: chosen, simulation: simulation ?? runOf(entries.find((one) => one.uuid === chosen)) };
  const Page = view === "desk" ? null : PAGE[view];
  return (
    <div className="space-y-4" data-view={view}>
      <GlassCard hover={false} glow={false}>
        <div className="grid gap-3 md:grid-cols-2">
          <DeploymentChoice deployment={deployment} />
          {deployment !== "" && asks && (entries.length === 0 || (long && !newest.over) ? <div className="self-end">{listed.instead ?? newest.instead ?? <p className={TEXT} data-testid="no-scenarios">No scenario is recorded for this deployment, so what a loss would cost is not known.</p>}{listed.over && listed.doc !== null && entries.length === 0 && <p className="mt-1"><PageLink view="places" at={at}>Begin with where money moves</PageLink></p>}</div> : (
            <label className="block text-sm"><span className="text-muted-foreground">Scenario</span>
              <select className={cn(FIELD, "mt-1 text-sm")} value={chosen ?? ""} data-testid="exposure-scenario"
                onChange={(event) => setLocation(viewHref(view, { deployment, scenario: event.target.value, simulation: runOf(entries.find((one) => one.uuid === event.target.value)) }))}>
                {entries.every((one) => one.uuid !== chosen) && chosen !== null && <option value={chosen}>the scenario named in this address</option>}
                {entries.map((one) => <option key={text(one.uuid)!} value={text(one.uuid)!}>{text(one.title) ?? "a scenario without a title"}, {(text(one.recorded_at) ?? "day not known").slice(0, 10)}{runOf(one) === null ? " (never run)" : ""}</option>)}
              </select>
              {long && (newest.doc === null ? newest.instead : pages > 2 && <span className={cn(NOTE, "mt-1 block")}>These are the newest and the oldest. The whole report lists every one.</span>)}
            </label>
          ))}
        </div>
      </GlassCard>
      <ExposureTabs view={view} at={at} />
      {Page === null ? <Desk /> : deployment === "" && view !== "others" && view !== "practice" ? null : chosen !== null || !asks || view === "checks" || ((view === "reports" || view === "starting") && listed.over) ? <Page key={`${view} ${deployment} ${chosen}`} at={at} /> : null}
    </div>
  );
}
