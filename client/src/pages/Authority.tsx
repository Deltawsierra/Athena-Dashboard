/**
 * Authority: the read-only screens over the assurance records Athena-Backend
 * keeps for a deployment, and one over what the action gate lists, each at its
 * own route.
 *
 *   /authority/workflows   Approved workflows: what is approved, the tools each
 *                          approval binds, and the contract each was approved under.
 *   /authority/chains      Authority chains: the chain of authority behind each
 *                          effect, every hop with its verdict, unproven hops named.
 *   /authority/contracts   Tool contracts: each tool's effective contract, and the
 *                          contract each approval of it was bound under.
 *   /authority/release     Release gate: the deployment's release decision and every
 *                          input the backend combines into it.
 *   /authority/recovery    Recovery records: each incident's recovery steps, every
 *                          state with what supports it (SPINE SP-1); ?finding=<uuid>
 *                          reads one incident's.
 *   /authority/reach       Reach map: what the deployment could reach as of a time, as
 *                          recorded, with the path one recorded chain took marked
 *                          (?chain=, ?at=, ?after=).
 *   /authority/runs        Measured runs: what the deployment's runs measured, each figure
 *                          with what it was measured under and what it rests on.
 *   /authority/criteria    Acceptance criteria: what the runs are to meet, written by one
 *                          administrator and agreed to by another, each version by itself.
 *   /authority/lists       Fixed lists: the checklist and the fraud follow-through, in the words
 *                          Athena-Backend has in force, or said to have none.
 *   /authority/outcomes    Time and wrong alarms: how long until a weakness was found and
 *                          answered, how many alarms were wrong, and what a change did to a
 *                          fixed list of cases.
 *   /authority/records     Records to act on: what needs somebody today, and in full the promised
 *                          fixes, what is in each copy, the devices, the failure cards, the people
 *                          affected and the suppliers (?record=).
 *   /authority/watched     What still arrives: until when each kind of record about the
 *                          deployment arrived, and whether the engines still ask for their
 *                          commands.
 *   /authority/outside     Other tools: what scanners, test tools and traces the customer
 *                          already uses reported, each line beside what our own tests say.
 *   /authority/repairs     Plans of repairs: whether each repair may be called done and what is
 *                          missing, its plan, the second person's yes, and the two tests;
 *                          ?finding=<uuid> is one finding's plan.
 *   /authority/back        Back to service: whether service may be called back after an incident and
 *                          what is missing, its eight gates, and the order of the work;
 *                          ?finding=<uuid> is one incident's. Under it, the retests that are owed.
 *   /authority/own         Our own incidents: what happened in a product of ours, eight stages each said
 *                          by itself, what did not report, and who was behind it.
 *   /authority/connections Connections: the ways into the deployment that people listed, and which were
 *                          looked at.
 *   /authority/looked      What was looked at: each running copy, and which of its network, host,
 *                          identity and application were looked at, or not and why.
 *   /authority/exercises   Stop exercises: the records the engine behind the action gate keeps of
 *                          them. It asks nothing of Athena-Backend and needs no deployment.
 *   /authority/reapprovals Re-approvals: the approvals a stop cancelled, as the action
 *                          gate lists them. It asks nothing of Athena-Backend and needs
 *                          no deployment (components/authority/Reapprovals.tsx).
 *   /authority/gateway     Gateway: whether Athena-Backend's gateway refuses requests or only
 *                          watches, who turned that on, and the press that turns it off. It
 *                          needs no deployment.
 *   /authority/unanswered  Without an answer: what each route does when the gateway gets none, and the
 *                          delay it adds. It needs no deployment.
 *
 * The deployment is chosen from the deployments Athena-Backend lists for you
 * (?deployment=<uuid>). Every read goes there as you, through this console's
 * server (server/assurance.ts), exactly as the Assurance page's do: the backend's
 * tenant scoping and role checks apply, and a person with no backend sign-in signs
 * in from the banner here. Nothing on these screens starts anything, and one of them stops
 * something: the gateway's blocking, turned off by one press that waits for no read
 * (components/authority/GatewayMode.tsx). The other writes are an administrator's: an
 * incident's next scope revision on the recovery screen
 * (components/authority/DeclareScope.tsx), and acceptance criteria and the agreement to them
 * (components/authority/Criteria.tsx); and the plan of a repair and what is said of it, which
 * Athena-Backend takes from whom it lets (components/authority/RepairPlans.tsx), as it does a word on the way back to
 * service and who does a retest (components/authority/BackToService.tsx, RetestsOwed.tsx). No Stop waits on any of them;
 * the live poll and every other Stop are elsewhere and untouched.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { RefreshCw, ShieldQuestion, Waypoints } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import GlassCard from "@/components/GlassCard";
import { BackendSignIn, bannerHeadline } from "@/pages/Assurance";
import ApprovedWorkflowsScreen from "@/components/authority/ApprovedWorkflows";
import AuthorityChainsScreen, { AuthorityChainsSampleScreen } from "@/components/authority/AuthorityChains";
import ToolContractsScreen from "@/components/authority/ToolContracts";
import ReleaseGateScreen from "@/components/authority/ReleaseGate";
import RecoveryRecordsScreen from "@/components/authority/RecoveryRecords";
import ReachMapScreen, { ReachMapSampleScreen } from "@/components/authority/ReachMap";
import CriteriaScreen from "@/components/authority/Criteria";
import FixedListsScreen from "@/components/authority/FixedLists";
import MeasuredRunsScreen, { MeasuredRunsSampleScreen } from "@/components/authority/MeasuredRuns";
import GatewayModeScreen from "@/components/authority/GatewayMode";
import OutcomesScreen, { OutcomesSampleScreen } from "@/components/authority/Outcomes";
import RecordsScreen from "@/components/records/RecordsScreen";
import ReapprovalsScreen from "@/components/authority/Reapprovals";
import WatchedScreen, { WatchedSampleScreen } from "@/components/authority/Watched";
import OutsideReportsScreen, { OutsideReportsSampleScreen } from "@/components/authority/OutsideReports";
import RepairPlansScreen, { RepairPlansSampleScreen } from "@/components/authority/RepairPlans";
import BackToServiceScreen from "@/components/authority/BackToService";
import OwnIncidentsScreen from "@/components/own/OwnIncidents";
import ConnectionsScreen from "@/components/own/Connections";
import WithoutAnAnswerScreen from "@/components/own/WithoutAnAnswer";
import StageCoverageScreen, { StageCoverageSampleScreen } from "@/components/authority/StageCoverage";
import StopExercisesScreen from "@/components/authority/StopExercises";
import { SampleModeBanner, effectsSample, isSampleMode, measuredRunsSample, outcomesSample, outsideReportsSample, reachSample, reapprovalsSample, repairPlansSample, stageCoverageSample, stopExercisesSample, watchedSample } from "@/sample";
import { Absent, decisionLabel } from "@/components/authority/parts";
import UnreadableReads from "@/components/UnreadableReads";
import { loaded } from "@/lib/loaded";
import { BACKEND_RECORD } from "@/lib/sourceLabels";
import { cn } from "@/lib/utils";

export const SCREENS = [
  { key: "workflows", label: "Approved workflows" },
  { key: "chains", label: "Authority chains" },
  { key: "contracts", label: "Tool contracts" },
  { key: "release", label: "Release gate" },
  { key: "recovery", label: "Recovery records" },
  { key: "back", label: "Back to service" },
  { key: "own", label: "Our own incidents" },
  { key: "connections", label: "Connections" },
  { key: "reach", label: "Reach map" },
  { key: "runs", label: "Measured runs" },
  { key: "criteria", label: "Acceptance criteria" },
  { key: "lists", label: "Fixed lists" },
  { key: "outcomes", label: "Time and wrong alarms" },
  { key: "watched", label: "What still arrives" },
  { key: "outside", label: "Other tools" },
  { key: "repairs", label: "Plans of repairs" },
  { key: "looked", label: "What was looked at" },
  { key: "exercises", label: "Stop exercises" },
  { key: "reapprovals", label: "Re-approvals" },
  { key: "gateway", label: "Gateway" },
  { key: "unanswered", label: "Without an answer" },
  { key: "records", label: "Records to act on" },
] as const;

export type ScreenKey = (typeof SCREENS)[number]["key"];

/** The screen a path names; the first when it names none or one that is not a screen. */
export function screenOf(name: string | undefined): ScreenKey {
  return SCREENS.find((screen) => screen.key === name)?.key ?? "workflows";
}

interface AssuranceStatus {
  configured: boolean;
  reachable: boolean | null;
  authorized: boolean | null;
  url: string | null;
  detail: string;
  code?: string;
  signedInAs?: string | null;
}

interface DeploymentRow {
  uuid: string;
  name: string;
  environment: string;
  decision: string | null;
  decisionLabel: string;
}

const SIGN_IN_REQUIRED = "backend_sign_in_required";

/**
 * A deployment id as this page will put it in a read's path: letters, digits,
 * '-' and '_' only (Athena-Backend's are UUIDs). ?deployment= is whatever the link
 * says, so anything else -- "..", "/", "?", "#", "%" -- would walk the read off this
 * deployment's record onto another route; such a link reads nothing.
 */
const DEPLOYMENT_ID = /^[0-9A-Za-z][0-9A-Za-z_-]*$/;

function hrefFor(screen: ScreenKey, deployment: string): string {
  return deployment ? `/authority/${screen}?deployment=${encodeURIComponent(deployment)}` : `/authority/${screen}`;
}

function ScreenTabs({ current, deployment }: { current: ScreenKey; deployment: string }) {
  return (
    <nav className="inline-flex flex-wrap overflow-hidden rounded-lg border border-border/60" aria-label="Authority screens">
      {SCREENS.map((screen) => (
        <Link
          key={screen.key}
          href={hrefFor(screen.key, deployment)}
          data-testid={`authority-tab-${screen.key}`}
          aria-current={current === screen.key ? "page" : undefined}
          className={cn(
            "px-3 py-1.5 text-[12px] font-medium transition-colors",
            current === screen.key
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground hover:bg-surface-1/50 hover:text-foreground",
          )}
        >
          {screen.label}
        </Link>
      ))}
    </nav>
  );
}

function DeploymentPicker({
  deployments,
  selected,
  onChoose,
}: {
  deployments: DeploymentRow[];
  selected: string;
  onChoose: (uuid: string) => void;
}) {
  const listed = deployments.some((d) => d.uuid === selected);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="authority-deployment" className="text-[12px] text-muted-foreground">
        Deployment
      </label>
      <select
        id="authority-deployment"
        data-testid="authority-deployment"
        className="max-w-full rounded-md border border-border/60 bg-surface-1/60 px-2 py-1 text-[12px] text-foreground"
        value={selected}
        onChange={(event) => onChoose(event.target.value)}
      >
        <option value="">Choose a deployment</option>
        {deployments.map((d) => (
          <option key={d.uuid} value={d.uuid}>
            {d.name} · {d.environment} · {d.decision === null ? "not assessed" : decisionLabel(d.decision, d.decisionLabel)}
          </option>
        ))}
        {selected && !listed && <option value={selected}>{selected} (not in your list)</option>}
      </select>
      {selected && !listed && (
        <Absent testId="deployment-not-listed">
          Athena-Backend does not list this deployment for you; what it answers for it is shown as it answers.
        </Absent>
      )}
    </div>
  );
}

function ScreenFor({ screen, deployment, finding }: { screen: ScreenKey; deployment: string; finding: string }) {
  // Keyed by the deployment, so nothing read for one deployment is ever drawn under another.
  switch (screen) {
    case "records":
      return <RecordsScreen key={deployment} deployment={deployment} />;
    case "runs":
      return <MeasuredRunsScreen key={deployment} deployment={deployment} />;
    case "lists":
      return <FixedListsScreen key={deployment} deployment={deployment} />;
    case "criteria":
      return <CriteriaScreen key={deployment} deployment={deployment} />;
    case "outcomes":
      return <OutcomesScreen key={deployment} deployment={deployment} />;
    case "outside":
      return <OutsideReportsScreen key={deployment} deployment={deployment} />;
    case "repairs":
      return <RepairPlansScreen key={`${deployment} ${finding}`} deployment={deployment} finding={finding} />;
    case "back":
      return <BackToServiceScreen key={`${deployment} ${finding}`} deployment={deployment} finding={finding} />;
    case "own":
      return <OwnIncidentsScreen key={deployment} deployment={deployment} />;
    case "connections":
      return <ConnectionsScreen key={deployment} deployment={deployment} />;
    case "looked":
      return <StageCoverageScreen key={deployment} deployment={deployment} />;
    case "watched":
      return <WatchedScreen key={deployment} deployment={deployment} />;
    case "reach":
      return <ReachMapScreen key={deployment} deployment={deployment} />;
    case "recovery":
      return <RecoveryRecordsScreen key={deployment} deployment={deployment} finding={finding || undefined} />;
    case "chains":
      return <AuthorityChainsScreen key={deployment} deployment={deployment} />;
    case "contracts":
      return <ToolContractsScreen key={deployment} deployment={deployment} />;
    case "release":
      return <ReleaseGateScreen key={deployment} deployment={deployment} />;
    default:
      return <ApprovedWorkflowsScreen key={deployment} deployment={deployment} />;
  }
}

/** The screens a sample build draws from the sample, and never from a read. */
const SAMPLED: Partial<Record<ScreenKey, () => JSX.Element>> = {
  reach: () => <ReachMapSampleScreen figures={reachSample()} />,
  chains: () => <AuthorityChainsSampleScreen figures={effectsSample()} />,
  runs: () => <MeasuredRunsSampleScreen answer={measuredRunsSample()} />,
  outcomes: () => <OutcomesSampleScreen answer={outcomesSample()} />,
  watched: () => <WatchedSampleScreen answer={watchedSample()} />,
  outside: () => <OutsideReportsSampleScreen answer={outsideReportsSample()} />,
  repairs: () => <RepairPlansSampleScreen answer={repairPlansSample()} />,
  looked: () => <StageCoverageSampleScreen answer={stageCoverageSample()} />,
};

/** The approvals a stop cancelled, as the action gate lists them: read with no deployment and no sign-in to Athena-Backend. */
function ReapprovalsPage() {
  const asked = new URLSearchParams(useSearch()).get("deployment") ?? "";
  return (
    <div className="space-y-6 p-6" data-authority-screen="reapprovals">
      <PageHeader
        title="Re-approvals"
        icon={<Waypoints className="h-8 w-8" />}
        description="The approvals a pause, stand-down or terminate cancelled, as the action gate lists them, for their approvers to sign again."
        actions={<ScreenTabs current="reapprovals" deployment={DEPLOYMENT_ID.test(asked) ? asked : ""} />}
      />
      {isSampleMode() && <SampleModeBanner />}
      <ReapprovalsScreen sample={isSampleMode() ? reapprovalsSample() : undefined} />
    </div>
  );
}

/** The records of stop exercises, as the engine behind the action gate keeps them: read with no deployment and no sign-in to Athena-Backend. */
function ExercisesPage() {
  const asked = new URLSearchParams(useSearch()).get("deployment") ?? "";
  return (
    <div className="space-y-6 p-6" data-authority-screen="exercises">
      <PageHeader
        title="Stop exercises"
        icon={<Waypoints className="h-8 w-8" />}
        description="What was agreed before a stop that was pressed on purpose, when each part stopped, what still arrived after it, and who let it go on."
        actions={<ScreenTabs current="exercises" deployment={DEPLOYMENT_ID.test(asked) ? asked : ""} />}
      />
      {isSampleMode() && <SampleModeBanner />}
      <StopExercisesScreen sample={isSampleMode() ? stopExercisesSample() : undefined} />
    </div>
  );
}

/** Whether the gateway refuses, and the press that turns that off: with no deployment, and with the press there whatever is read. */
function GatewayPage() {
  const asked = new URLSearchParams(useSearch()).get("deployment") ?? "";
  return (
    <div className="space-y-6 p-6" data-authority-screen="gateway">
      <PageHeader
        title="Gateway"
        icon={<Waypoints className="h-8 w-8" />}
        description="Whether Athena-Backend's gateway refuses requests or only watches, who turned that on and until when, and one press that turns it off."
        actions={<ScreenTabs current="gateway" deployment={DEPLOYMENT_ID.test(asked) ? asked : ""} />}
      />
      <GatewayModeScreen />
    </div>
  );
}

/** What each route does when the gateway gets no answer: with no deployment, and apart from the press that turns blocking off. */
function UnansweredPage() {
  const asked = new URLSearchParams(useSearch()).get("deployment") ?? "";
  return (
    <div className="space-y-6 p-6" data-authority-screen="unanswered">
      <PageHeader
        title="Without an answer"
        icon={<Waypoints className="h-8 w-8" />}
        description="For each route, whether a request goes on or waits when Athena-Backend's gateway gets no answer, who chose it, and the delay the gateway adds."
        actions={<ScreenTabs current="unanswered" deployment={DEPLOYMENT_ID.test(asked) ? asked : ""} />}
      />
      <WithoutAnAnswerScreen />
    </div>
  );
}

export default function Authority({ params }: { params?: { screen?: string } }) {
  const screen = screenOf(params?.screen);
  if (screen === "gateway") return <GatewayPage />;
  if (screen === "unanswered") return <UnansweredPage />;
  // Pages of their own: the others all read Athena-Backend, and these ask nothing of it.
  if (screen === "exercises") return <ExercisesPage />;
  return screen === "reapprovals" ? <ReapprovalsPage /> : <BackendScreens screen={screen} />;
}

function BackendScreens({ screen }: { screen: ScreenKey }) {
  const search = new URLSearchParams(useSearch());
  const asked = search.get("deployment") ?? "";
  const deployment = DEPLOYMENT_ID.test(asked) ? asked : "";
  // One incident of the recovery screen, its way back, or one finding's plan (?finding=), held to the same id rule as the deployment.
  const askedFinding = screen === "recovery" || screen === "repairs" || screen === "back" ? search.get("finding") ?? "" : "";
  const finding = DEPLOYMENT_ID.test(askedFinding) ? askedFinding : "";
  const [, navigate] = useLocation();

  const status$ = loaded(useQuery<AssuranceStatus>({ queryKey: ["/api/assurance/status"], refetchInterval: 30_000 }));
  const status = status$.state === "ready" ? status$.data : undefined;
  const reachable = status?.configured === true && status?.reachable === true && status?.authorized === true;
  const deployments$ = loaded(useQuery<DeploymentRow[]>({ queryKey: ["/api/assurance/deployments"], enabled: reachable }));
  const title = SCREENS.find((one) => one.key === screen)?.label ?? "Approved workflows";
  const header = (
    <PageHeader
      title={title}
      icon={<Waypoints className="h-8 w-8" />}
      description={screen === "records"
        ? "Promised fixes, what is in each copy, what devices are set to, who mends a failure, how many people are affected, and what suppliers have: first what needs somebody today, then each record in full."
        : screen === "back"
          ? "Whether service may be called back after an incident, and what is missing: eight gates, each with who said so and what it rests on, and beside them whether remote control can be trusted."
        : screen === "repairs"
          ? "What a repair changes, who does it, who said yes, and the two tests it is held to: the attack again, and ordinary work. At the top: whether it may be called done, and what is missing."
          : screen === "looked"
            ? "Each running copy, and whether anybody looked at its network, its host, its identity and its application. Where nobody has, the page says why."
        : "Approvals, the authority behind each effect, the contracts tools are approved under, the release decision, each incident's recovery record, and the recorded reach, as Athena-Backend records them. An administrator may declare an incident's scope."}
      actions={<ScreenTabs current={screen} deployment={deployment} />}
    />
  );

  // Sample mode draws the sample of a screen that has one, and reads nothing for it: marked as sample, on the page and
  // on each panel.
  if (SAMPLED[screen] !== undefined && isSampleMode()) {
    return (
      <div className="space-y-6 p-6" data-authority-screen={screen}>
        {header}
        <SampleModeBanner />
        {SAMPLED[screen]!()}
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6" data-authority-screen={screen}>
      {header}
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" data-testid="text-authority-source">
        {BACKEND_RECORD}
      </p>

      {status$.state === "loading" && (
        <GlassCard bodyClassName="flex items-center gap-3">
          <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
          <p className="text-[13px] text-muted-foreground">Checking the control plane…</p>
        </GlassCard>
      )}
      {status$.state === "error" && (
        <GlassCard bodyClassName="flex items-start gap-3">
          <ShieldQuestion className="mt-0.5 h-5 w-5 shrink-0 text-sev-high" />
          <p className="text-[13px] text-muted-foreground">Could not check the control plane: {status$.message}</p>
        </GlassCard>
      )}
      {status && !reachable && (
        <GlassCard bodyClassName="flex items-start gap-3">
          <ShieldQuestion className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="text-[13px] leading-relaxed">
            <p className="font-medium text-foreground">{bannerHeadline(status)}</p>
            <p className="mt-1 text-muted-foreground">{status.detail}</p>
            {status.code === SIGN_IN_REQUIRED && <BackendSignIn />}
          </div>
        </GlassCard>
      )}

      {reachable && (
        <>
          {deployments$.state === "loading" && <p className="text-[13px] text-muted-foreground">Reading the deployments…</p>}
          {deployments$.state === "error" && (
            <p className="text-[13px] text-muted-foreground">Could not read the deployments: {deployments$.message}</p>
          )}
          {deployments$.state === "ready" && (
            <>
              <DeploymentPicker
                deployments={deployments$.data}
                selected={deployment}
                onChoose={(uuid) => navigate(hrefFor(screen, uuid))}
              />
              <UnreadableReads reads={[["deployments", ["/api/assurance/deployments"]]]} />
            </>
          )}
          {asked && !deployment && (
            <Absent testId="deployment-id-refused">
              This link does not name a deployment id Athena-Backend issues, so no record is read for it.
            </Absent>
          )}
          {askedFinding && !finding && (
            <Absent testId="finding-id-refused">
              This link does not name a finding id Athena-Backend issues, so nothing is read for it.
            </Absent>
          )}
          {deployment ? (
            <ScreenFor screen={screen} deployment={deployment} finding={finding} />
          ) : (
            deployments$.state === "ready" && (
              <p className="text-[13px] text-muted-foreground" data-testid="choose-deployment">
                {deployments$.data.length === 0
                  ? "Athena-Backend lists no deployment for you."
                  : "Choose a deployment to read its records."}
              </p>
            )
          )}
        </>
      )}
    </div>
  );
}
