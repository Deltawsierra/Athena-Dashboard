/**
 * The pages on what a loss would cost, for one deployment: the tabs, the scenario they are about,
 * and the page the address names. The scenario is the one the address names, or the newest listed
 * with a completed run. Every page is read-only but for the short forms, holds no Stop, polls
 * nothing, and no Stop waits for any of its reads.
 */
import { Link, useLocation } from "wouter";
import { list, obj, text, type Doc } from "@/lib/economics";
import { VIEWS, viewHref, type At, type View } from "@/lib/exposure";
import { cn } from "@/lib/utils";
import GlassCard from "@/components/GlassCard";
import { DeploymentChoice } from "@/components/economics/ScenarioPicker";
import { FIELD, NOTE, useAdmin } from "@/components/records/parts";
import Checks from "./Checks";
import Desk from "./Desk";
import Glance from "./Glance";
import HowOften from "./HowOften";
import Insurance from "./Insurance";
import Lines from "./Lines";
import Outside from "./Outside";
import { TEXT, useRead } from "./parts";

const PAGE: Record<Exclude<View, "report" | "desk">, (props: { at: At }) => JSX.Element> = { glance: Glance, lines: Lines, often: HowOften, insurance: Insurance, checks: Checks, outside: Outside };

export function ExposureTabs({ view, at }: { view: View; at: At }) {
  const admin = useAdmin();
  return (
    <nav className="flex flex-wrap gap-2" aria-label="Economic exposure of this deployment">
      {VIEWS.filter((one) => one.key !== "desk" || admin).map((one) => (
        <Link key={one.key} href={viewHref(one.key, at)} aria-current={view === one.key ? "page" : undefined} data-testid={`exposure-tab-${one.key}`}
          className={cn("rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors", view === one.key ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:bg-surface-1/50 hover:text-foreground")}>
          {one.label}
        </Link>
      ))}
    </nav>
  );
}

const runOf = (entry: Doc | null | undefined) => text(obj(entry?.latest_exposure_run)?.uuid);

export default function ExposureScreen({ view, deployment, scenario, simulation }: { view: Exclude<View, "report">; deployment: string } & Omit<At, "deployment">) {
  const [, setLocation] = useLocation();
  const listed = useRead("/api/economics/scenarios", "the scenarios of this deployment", { query: { deployment }, enabled: deployment !== "" && view !== "desk" });
  const entries = list(listed.doc?.scenarios).map(obj).filter((one): one is Doc => one !== null && text(one.uuid) !== null);
  const chosen = scenario ?? text((entries.find((one) => obj(one.latest_exposure_run)?.status === "completed") ?? entries[0])?.uuid);
  const at: At = { deployment, scenario: chosen, simulation: simulation ?? runOf(entries.find((one) => one.uuid === chosen)) };
  const Page = view === "desk" ? null : PAGE[view];
  return (
    <div className="space-y-4" data-view={view}>
      <GlassCard hover={false} glow={false}>
        <div className="grid gap-3 md:grid-cols-2">
          <DeploymentChoice deployment={deployment} />
          {deployment !== "" && view !== "desk" && (entries.length === 0 ? <div className="self-end">{listed.instead ?? <p className={TEXT} data-testid="no-scenarios">No scenario is recorded for this deployment, so what a loss would cost is not known.</p>}</div> : (
            <label className="block text-sm"><span className="text-muted-foreground">Scenario</span>
              <select className={cn(FIELD, "mt-1 text-sm")} value={chosen ?? ""} data-testid="exposure-scenario"
                onChange={(event) => setLocation(viewHref(view, { deployment, scenario: event.target.value, simulation: runOf(entries.find((one) => one.uuid === event.target.value)) }))}>
                {entries.every((one) => one.uuid !== chosen) && chosen !== null && <option value={chosen}>the scenario named in this address</option>}
                {entries.map((one) => <option key={text(one.uuid)!} value={text(one.uuid)!}>{text(one.title) ?? "a scenario without a title"}, {(text(one.recorded_at) ?? "day not known").slice(0, 10)}{runOf(one) === null ? " (never run)" : ""}</option>)}
              </select>
              {typeof listed.doc?.next === "number" && <span className={cn(NOTE, "mt-1 block")}>These are the newest. The whole report lists every one.</span>}
            </label>
          ))}
        </div>
      </GlassCard>
      <ExposureTabs view={view} at={at} />
      {Page === null ? <Desk /> : deployment === "" ? null : chosen !== null || view === "checks" ? <Page key={`${view} ${deployment} ${chosen}`} at={at} /> : null}
    </div>
  );
}
