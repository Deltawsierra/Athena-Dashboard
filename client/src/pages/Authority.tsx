/**
 * Authority: the read-only screens over the assurance records Athena-Backend
 * keeps for a deployment, each at its own route.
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
 *   /authority/handovers   From Achilles: the weak spots that Athena and Achilles hand each other, from seen to
 *                          closed on both sides, and a person's yes to each; ?thread=<uuid> is one of them.
 *   /authority/learned     What we learned: which check and which repair held up, what is held, a customer's yes, and
 *                          the proposed order beside the shipped one. The lessons need no deployment
 *   /authority/back        Back to service: whether service may be called back after an incident and
 *                          what is missing, its eight gates, and the order of the work;
 *                          ?finding=<uuid> is one incident's. Under it, the retests that are owed.
 *   /authority/own         Our own incidents: what happened in a product of ours, eight stages each said
 *                          by itself, what did not report, and who was behind it.
 *   /authority/incident    Was this a break-in: each incident in three judgments, none filled from another
 *   /authority/taken       Keys of an incident: which of them their issuers still accept, since when, and what came back
 *                          when somebody tried one. No key is tried or turned off here.
 *   /authority/traces      Who can read what the AI was asked: from the lists a customer handed in, over all stores
 *                          and store by store; an administrator hands a list in and makes findings of it.
 *   /authority/keys        What stops working if I turn this key off: what hangs on each key and DNS name
 *   /authority/package     One workflow, one package: what is on record of one workflow, kept as it was made, with a
 *                          recommendation by written rules (?package=<uuid> is one of them, to read and to print).
 *   /authority/agreement   Which agreement a test runs under: what holds now, every version, and which runs count.
 *   /authority/crossovers  Crossovers: the same cases run once each way, harm beside good work not done.
 *   /authority/connections Connections: the ways into the deployment that people listed, and which were
 *                          looked at.
 *   /authority/looked      What was looked at: each running copy, and which of its network, host,
 *                          identity and application were looked at, or not and why.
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
 * service and who does a retest (components/authority/BackToService.tsx, RetestsOwed.tsx), and each step
 * between Athena and Achilles (components/handovers/Yes.tsx). No Stop waits on any of them;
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
import WatchedScreen, { WatchedSampleScreen } from "@/components/authority/Watched";
import OutsideReportsScreen, { OutsideReportsSampleScreen } from "@/components/authority/OutsideReports";
import RepairPlansScreen, { RepairPlansSampleScreen } from "@/components/authority/RepairPlans";
import LearnedScreen, { LearnedSampleScreen } from "@/components/handovers/Learned";
import HandoversScreen, { HandoversSampleScreen } from "@/components/handovers/Handovers";
import BackToServiceScreen from "@/components/authority/BackToService";
import BeforeAKeyIsOff from "@/components/asked/BeforeAKeyIsOff";
import { FleetPart, OutagePart, OutageSample, RepairParts } from "@/components/asked/Parts";
import { DefenseNumbersSample } from "@/components/authority/DefenseNumbers";
import WasItABreakIn from "@/components/asked/WasItABreakIn";
import IncidentKeys, { IncidentKeysSample } from "@/components/asked/IncidentKeys";
import AiLog, { AiLogSample } from "@/components/asked/AiLog";
import OwnIncidentsScreen from "@/components/own/OwnIncidents";
import ConnectionsScreen from "@/components/own/Connections";
import WithoutAnAnswerScreen from "@/components/own/WithoutAnAnswer";
import StageCoverageScreen, { StageCoverageSampleScreen } from "@/components/authority/StageCoverage";
import DataDestinationsScreen, { DestinationsSample } from "@/components/authority/DataDestinations";
import PackageScreen, { PackageSample } from "@/components/auditor/Packages";
import AgreementScreen, { AgreementSample } from "@/components/auditor/Agreement";
import CrossoversScreen, { CrossoversSample } from "@/components/auditor/Crossovers";
import ObligationsScreen, { ObligationsSample } from "@/components/authority/Obligations";
import { SampleModeBanner, incidentKeysSample, agreementSample, crossoversSample, packageSample, destinationsSample, handoversSample, learnedSample, obligationsSample, effectsSample, defenseNumbersSample, ownOrdersSample, isSampleMode, measuredRunsSample, outcomesSample, outsideReportsSample, reachSample, repairPlansSample, stageCoverageSample, traceStoresSample, watchedSample } from "@/sample";
import { Absent, decisionLabel } from "@/components/authority/parts";
import UnreadableReads from "@/components/UnreadableReads";
import { loaded } from "@/lib/loaded";
import { BACKEND_RECORD } from "@/lib/sourceLabels";
import { DEPLOYMENT_ID, isScreen, screenLabel, tabsAt, type ScreenKey } from "@/lib/menu";
import { cn } from "@/lib/utils";

/** The screen a path names; the first when it names none or one that is not a screen. */
export function screenOf(name: string | undefined): ScreenKey {
  return isScreen(name) ? name : "workflows";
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

function hrefFor(screen: ScreenKey, deployment: string): string {
  return deployment ? `/authority/${screen}?deployment=${encodeURIComponent(deployment)}` : `/authority/${screen}`;
}

/** The screens that share this one's place in the menu; no strip where it stands alone. */
function ScreenTabs({ current, deployment }: { current: ScreenKey; deployment: string }) {
  // A question that is asked with a record of its own (pages/Ask.tsx) may stand beside a screen of the deployment.
  const together = tabsAt(`/authority/${current}`).map(({ path, label }) => {
    const name = path.slice("/authority/".length), key = path.startsWith("/authority/") && isScreen(name) ? name : null;
    return key === null ? { key: path.slice(1).replace("/", "-"), label, href: path } : { key, label: screenLabel(key), href: hrefFor(key, deployment) };
  });
  if (together.length === 0) return null;
  return (
    <nav className="tabs" aria-label="Screens that belong together">
      {together.map((screen) => (
        <Link
          key={screen.key}
          href={screen.href}
          data-testid={`authority-tab-${screen.key}`}
          aria-current={current === screen.key ? "page" : undefined}
        >
          {screen.label}
        </Link>
      ))}
    </nav>
  );
}

/** What each screen is for, under its title. The two that need no deployment say it on their own pages. */
const ABOUT: Record<Exclude<ScreenKey, "gateway" | "unanswered">, string> = {
  release: "Whether this deployment may go live, as Athena-Backend decides it, and every input the decision is made from.",
  workflows: "What is approved on this deployment, the tools each approval covers, and what each tool was allowed to do when it was approved.",
  contracts: "What each tool is registered to do, beside what it was allowed to do when it was approved.",
  criteria: "What test runs have to meet, written by one administrator before a run and agreed to by another.",
  runs: "What this deployment's test runs measured, each figure with its counts and with what it rests on.",
  lists: "The checklist, and what is followed up after a fraud, in the words that are in force.",
  looked: "Each running copy, and whether anybody looked at its network, its host, its identity and its application. Where nobody has, the page says why.",
  connections: "The ways into this deployment that people listed, and which of them somebody looked at.",
  outside: "What scanners, test tools and traces you already use reported, each line beside what our own tests say.",
  records: "Promised fixes, what is in each copy, what devices are set to, who mends a failure, how many people are affected, and what suppliers have: first what needs somebody today, then each record in full.",
  repairs: "What a repair changes, who does it, who said yes, and the two tests it is held to: the attack again, and ordinary work. At the top: whether it may be called done, and what is missing.",
  handovers: "What Achilles got through and what Athena found, handed from one to the other: where each weak spot stands, whose turn it is, and what a person has to say yes to.",
  learned: "Which check and which repair held up, over the weak spots that were handed over and answered. It changes the order in which they are proposed, and nothing else.",
  outcomes: "How long it took to find a weakness and to answer it, how many alarms were wrong, and what a change did to a fixed list of cases.",
  chains: "Who stands behind each action this deployment took: every step from a person to the action, and the steps nobody could show.",
  reach: "What this deployment could reach at a time you choose, as recorded, with the path one recorded action took.",
  watched: "When the last record of each kind arrived, and whether the engines still ask for their commands.",
  recovery: "Each incident's recovery steps, every one with what supports it. An administrator may declare an incident's scope.",
  back: "Whether service may be called back after an incident, and what is missing: eight gates, each with who said so and what it rests on, and beside them whether remote control can be trusted.",
  incident: "Whether somebody got in, judged apart from what happened and who did it, with what nobody has answered yet.",
  taken: "Which keys of an incident still open a door, by what their issuer answered when somebody tried them.",
  destinations: "Which outside systems and addresses may take data of this deployment, what is taken out first, and what is held.",
  obligations: "The laws and rules on record for this deployment, each with its versions and why one was replaced.",
  package: "What is on record of one workflow, put together for somebody outside: the agreement, a recommendation with its reasons, and what is not known.",
  agreement: "Whether the gate only watches in a test or holds back, as both sides agreed it, and which runs count as evidence under that.",
  crossovers: "The same cases, once while the gate only watched and once while it held back: harm by an attack beside good work that was not done.",
  traces: "Who can read, change or delete the store that keeps what the AI was asked and answered, from the lists a customer handed in.",
  keys: "What still uses a key or a DNS name, what recovery needs of it, and whether somebody saw it refused.",
  own: "What happened in a product of ours, in eight stages, each said by itself, with what did not report and who was behind it.",
};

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
      return <div key={`${deployment} ${finding}`} className="space-y-4"><RepairPlansScreen deployment={deployment} finding={finding} /><RepairParts deployment={deployment} /></div>;
    case "handovers":
      return <HandoversScreen key={deployment} deployment={deployment} />;
    case "learned":
      return <LearnedScreen key={deployment} deployment={deployment} />;
    case "back":
      return <div key={`${deployment} ${finding}`} className="space-y-4"><BackToServiceScreen deployment={deployment} finding={finding} /><OutagePart deployment={deployment} /></div>;
    case "incident":
      return <WasItABreakIn key={deployment} deployment={deployment} />;
    case "taken":
      return <IncidentKeys key={deployment} deployment={deployment} />;
    case "traces":
      return <AiLog key={deployment} deployment={deployment} />;
    case "keys":
      return <BeforeAKeyIsOff key={deployment} deployment={deployment} />;
    case "destinations":
      return <DataDestinationsScreen key={deployment} deployment={deployment} />;
    case "package":
      return <PackageScreen key={deployment} deployment={deployment} />;
    case "agreement":
      return <AgreementScreen key={deployment} deployment={deployment} />;
    case "crossovers":
      return <CrossoversScreen key={deployment} deployment={deployment} />;
    case "obligations":
      return <ObligationsScreen key={deployment} deployment={deployment} />;
    case "own":
      return <OwnIncidentsScreen key={deployment} deployment={deployment} />;
    case "connections":
      return <ConnectionsScreen key={deployment} deployment={deployment} />;
    case "looked":
      return <StageCoverageScreen key={deployment} deployment={deployment} />;
    case "watched":
      return <div key={deployment} className="space-y-4"><WatchedScreen deployment={deployment} /><FleetPart /></div>;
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
  outcomes: () => <div className="space-y-4"><OutcomesSampleScreen answer={outcomesSample()} /><DefenseNumbersSample answer={defenseNumbersSample()} /></div>,
  back: () => <OutageSample answer={ownOrdersSample()} />,
  watched: () => <WatchedSampleScreen answer={watchedSample()} />,
  outside: () => <OutsideReportsSampleScreen answer={outsideReportsSample()} />,
  repairs: () => <RepairPlansSampleScreen answer={repairPlansSample()} />,
  handovers: () => <HandoversSampleScreen sample={handoversSample()} />,
  learned: () => <LearnedSampleScreen sample={learnedSample()} />,
  looked: () => <StageCoverageSampleScreen answer={stageCoverageSample()} />,
  taken: () => <IncidentKeysSample answer={incidentKeysSample()} />,
  destinations: () => <DestinationsSample answer={destinationsSample()} />,
  obligations: () => <ObligationsSample answer={obligationsSample()} />,
  package: () => <PackageSample answer={packageSample()} />,
  agreement: () => { const { answer, runs } = agreementSample(); return <AgreementSample answer={answer} runs={runs} />; },
  crossovers: () => <CrossoversSample answer={crossoversSample()} />,
  traces: () => <AiLogSample answer={traceStoresSample()} />,
};

/** Whether the gateway refuses, and the press that turns that off: with no deployment, and with the press there whatever is read. */
function GatewayPage() {
  const asked = new URLSearchParams(useSearch()).get("deployment") ?? "";
  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8" data-authority-screen="gateway">
      <PageHeader
        title={screenLabel("gateway")}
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
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8" data-authority-screen="unanswered">
      <PageHeader
        title={screenLabel("unanswered")}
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
  return <BackendScreens screen={screen} />;
}

function BackendScreens({ screen }: { screen: keyof typeof ABOUT }) {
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
  const header = (
    <PageHeader
      title={screenLabel(screen)}
      icon={<Waypoints className="h-8 w-8" />}
      description={ABOUT[screen]}
      actions={<ScreenTabs current={screen} deployment={deployment} />}
    />
  );

  // Sample mode draws the sample of a screen that has one, and reads nothing for it: marked as sample, on the page and
  // on each panel.
  if (SAMPLED[screen] !== undefined && isSampleMode()) {
    return (
      <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8" data-authority-screen={screen}>
        {header}
        <SampleModeBanner />
        {SAMPLED[screen]!()}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8" data-authority-screen={screen}>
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
            // A printed package names its system itself.
            <div className={cn("space-y-6", screen === "package" && search.has("package") && "no-print")}>
              <DeploymentPicker
                deployments={deployments$.data}
                selected={deployment}
                onChoose={(uuid) => navigate(hrefFor(screen, uuid))}
              />
              <UnreadableReads reads={[["deployments", ["/api/assurance/deployments"]]]} />
            </div>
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
          {deployment || (screen === "learned" && deployments$.state !== "loading") ? (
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
