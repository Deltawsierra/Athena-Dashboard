/**
 * The reach map: for one deployment, as of a chosen instant, what the backend
 * recorded it could reach (its agents, the accounts they act as, their tools and
 * the permissions those declare), with the path one recorded chain took marked
 * step by step; and beside it the same map at a later instant, with the edges the
 * path used shown as removed when the history records them removed.
 *
 * Read from Athena-Backend through this console's server (server/reach-history.ts,
 * the one file that knows the backend's paths and fields):
 *
 *   /api/assurance/deployments/:uuid/edge-history?at=          the edges in force then
 *   /api/assurance/deployments/:uuid/edge-history/changes?...  one edge's recorded changes
 *   /api/assurance/deployments/:uuid/authority-chains/:chain   the recorded path
 *
 * and the chain list the operator picks from (/authority-chains, as the authority
 * chains screen reads it). Nothing is inferred: a node or a line is drawn only for
 * an edge the history holds in force, a step only over the edge row its own
 * reading cites, and a step with none says it is not recorded. A failed or partial
 * read is said as one, never drawn as an empty map. A backend that does not serve
 * these reads is said so.
 *
 * Reads only. Nothing here sends a write or a stop, and nothing any Stop does
 * waits on these reads.
 */
import { useId, useState, type ReactNode } from "react";
import { useQueries, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { Map as MapIcon, Route } from "lucide-react";
import { ApiError } from "@/lib/queryClient";
import { errorMessage } from "@/lib/loaded";
import { SamplePanelLabel } from "@/sample";
import {
  CHAIN_NOT_FOUND, REACH_NOT_SERVED, type EdgeChange, type EdgeChanges, type EdgeHistoryAsOf, type RecordedPath,
} from "@shared/reach-history";
import { Absent, NotServed, Section, When } from "./parts";
import { VerdictChip } from "./AuthorityChains";
import type { AuthorityChains } from "./types";
import {
  AFTER_STATUS_TEXT, COLUMNS, LAYOUT, NOT_RECORDED_STEP, RECORD_STATUS_TEXT, afterTheFix, buildReachMap, firstRemovalAfter,
  layoutReachMap, pathSteps, reachTable, recordLabel, stepsOnEdges, usedEdges,
  type AfterModel, type MapEdge, type MapNode, type PathStep, type ReachMapModel,
} from "./reachMapModel";

// ---- the words ----

export const RECORDED_ONLY =
  "This map shows only reach the platform recorded. A system nobody declared does not appear, so the map may be incomplete.";
export const NOT_RECORDED_KINDS =
  "Data stores and downstream systems are not recorded in the reach history, so they are not drawn.";
export const NOT_SERVED_TEXT = "This backend does not serve reach history yet.";
export const SIMULATED = "Simulated environment";

// ---- what a read is, as this screen reads it ----

export type Read<T> =
  | { state: "loading" }
  | { state: "ready"; data: T }
  | { state: "not_served" }
  | { state: "not_found" }
  | { state: "error"; message: string };

/** A query as this screen reads it: a 404 the server names as not served, or as no such chain, is its own state. */
export function readOf<T>(query: UseQueryResult<T>): Read<T> {
  if (query.isError) {
    const error = query.error;
    if (error instanceof ApiError && error.status === 404) {
      if (error.body?.code === REACH_NOT_SERVED) return { state: "not_served" };
      if (error.body?.code === CHAIN_NOT_FOUND) return { state: "not_found" };
    }
    return { state: "error", message: errorMessage(error) };
  }
  // Data kept from the previous key (the app's keepPreviousData) is another instant's: it reads as loading here.
  if (query.data === undefined || query.isPlaceholderData) return { state: "loading" };
  return { state: "ready", data: query.data };
}

const ready = <T,>(data: T): Read<T> => ({ state: "ready", data });

// ---- what the screen is handed ----

export interface ChainChoice {
  uuid: string;
  label: string;
}

export interface ReachMapViewProps {
  sample: boolean;
  /** The chains the operator may pick from; null in sample mode, which has its one. */
  chains: Read<ChainChoice[]>;
  chain: string;
  onChain: (uuid: string) => void;
  /** The recorded path; null when no chain is chosen. */
  path: Read<RecordedPath> | null;
  /** The instant the map is read at, and where it came from. */
  at: string | null;
  atFrom: "asked" | "dispatch" | "opened";
  onAt: (iso: string | null) => void;
  before: Read<EdgeHistoryAsOf> | null;
  /** Each edge the path used, by its key, with its recorded changes as read. */
  changes: Map<string, Read<EdgeChanges>>;
  after: string | null;
  afterFrom: "asked" | "first_removal" | "none";
  onAfter: (iso: string | null) => void;
  afterMap: Read<EdgeHistoryAsOf> | null;
}

// ---- the live screen ----

function chainLabel(chain: AuthorityChains["chains"][number]): string {
  const when = chain.observedAt ?? chain.recordedAt ?? "no time recorded";
  return `${chain.workflow || "no workflow named"} · ${chain.effect || "no effect named"} · ${when} · ${chain.uuid}`;
}

export default function ReachMapScreen({ deployment }: { deployment: string }) {
  const search = new URLSearchParams(useSearch());
  const [location, navigate] = useLocation();
  // When the screen was opened: the instant read when no chain and no time is chosen. Taken once.
  const [opened] = useState(() => new Date().toISOString());
  const chain = search.get("chain") ?? "";
  const askedAt = search.get("at");
  const askedAfter = search.get("after");

  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(search);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    navigate(`${location}?${next.toString()}`);
  };

  const chains$ = readOf(useQuery<AuthorityChains>({ queryKey: [`/api/assurance/deployments/${deployment}/authority-chains`] }));
  const path$ = readOf(
    useQuery<RecordedPath>({ queryKey: [`/api/assurance/deployments/${deployment}/authority-chains/${chain}`], enabled: chain !== "" }),
  );
  const path = chain === "" ? null : path$;

  let at: string | null;
  let atFrom: ReachMapViewProps["atFrom"];
  if (askedAt) {
    at = askedAt;
    atFrom = "asked";
  } else if (path === null) {
    at = opened;
    atFrom = "opened";
  } else if (path.state === "ready" && path.data.dispatchAt) {
    at = path.data.dispatchAt;
    atFrom = "dispatch";
  } else if (path.state === "loading") {
    at = null;
    atFrom = "dispatch";
  } else {
    at = opened;
    atFrom = "opened";
  }

  const before$ = readOf(
    useQuery<EdgeHistoryAsOf>({ queryKey: [`/api/assurance/deployments/${deployment}/edge-history`, { at: at ?? "" }], enabled: at !== null }),
  );
  const before = at === null ? null : before$;

  const used = usedOn(path, before);
  const changesPath = `/api/assurance/deployments/${deployment}/edge-history/changes`;
  const changeQueries = useQueries({
    queries: used.map((edge) => ({
      queryKey: [changesPath, { kind: edge.query.kind, source: edge.query.source, target: edge.query.target }],
    })),
  });
  const changes = new Map(used.map((edge, i) => [edge.key, readOf(changeQueries[i] as UseQueryResult<EdgeChanges>)]));

  const { after, afterFrom } = afterInstant(askedAfter, path, changes);
  const afterMap$ = readOf(
    useQuery<EdgeHistoryAsOf>({ queryKey: [`/api/assurance/deployments/${deployment}/edge-history`, { at: after ?? "" }], enabled: after !== null }),
  );

  const chains: Read<ChainChoice[]> =
    chains$.state === "ready" ? ready(chains$.data.chains.map((one) => ({ uuid: one.uuid, label: chainLabel(one) }))) : chains$;

  return (
    <ReachMapView
      sample={false}
      chains={chains}
      chain={chain}
      onChain={(uuid) => go({ chain: uuid, at: null, after: null })}
      path={path}
      at={at}
      atFrom={atFrom}
      onAt={(iso) => go({ at: iso })}
      before={before}
      changes={changes}
      after={after}
      afterFrom={afterFrom}
      onAfter={(iso) => go({ after: iso })}
      afterMap={after === null ? null : afterMap$}
    />
  );
}

function usedOn(path: Read<RecordedPath> | null, before: Read<EdgeHistoryAsOf> | null): MapEdge[] {
  if (path?.state !== "ready" || before?.state !== "ready") return [];
  return usedEdges(pathSteps(path.data, buildReachMap(before.data)));
}

function afterInstant(
  asked: string | null,
  path: Read<RecordedPath> | null,
  changes: Map<string, Read<EdgeChanges>>,
): { after: string | null; afterFrom: ReachMapViewProps["afterFrom"] } {
  if (asked) return { after: asked, afterFrom: "asked" };
  if (path?.state !== "ready") return { after: null, afterFrom: "none" };
  const lists: EdgeChange[][] = [];
  // An edge with nothing ever recorded has no change after the dispatch either.
  for (const read of Array.from(changes.values())) if (read.state === "ready" && read.data.changes !== null) lists.push(read.data.changes);
  const first = firstRemovalAfter(path.data.dispatchAt, lists);
  return first === null ? { after: null, afterFrom: "none" } : { after: first, afterFrom: "first_removal" };
}

// ---- the sample screen ----

/** The sample: its one path, read at its dispatch and after its fix. Its times are fixed; nothing is read. */
export function ReachMapSampleScreen({ figures }: { figures: SampleFigures }) {
  const at = figures.dispatch;
  const before = ready(figures.before);
  const used = usedOn(ready(figures.path), before);
  const changes = new Map(used.map((edge) => [edge.key, ready<EdgeChanges>({ changes: figures.changesOf(edge.record), begun: figures.before.begun, truncated: false })]));
  const { after, afterFrom } = afterInstant(null, ready(figures.path), changes);
  return (
    <ReachMapView
      sample
      chains={ready([{ uuid: figures.path.uuid ?? "", label: `${figures.path.workflow} · ${figures.path.effect} · ${figures.dispatch}` }])}
      chain={figures.path.uuid ?? ""}
      onChain={() => {}}
      path={ready(figures.path)}
      at={at}
      atFrom="dispatch"
      onAt={() => {}}
      before={before}
      changes={changes}
      after={after}
      afterFrom={afterFrom}
      onAfter={() => {}}
      afterMap={after === null ? null : ready({ ...figures.after, at: after })}
    />
  );
}

export interface SampleFigures {
  dispatch: string;
  before: EdgeHistoryAsOf;
  after: EdgeHistoryAsOf;
  path: RecordedPath;
  changesOf: (record: string | null) => EdgeChange[];
}

// ---- the view ----

export function ReachMapView(props: ReachMapViewProps) {
  const { sample, before, path } = props;
  const notServed = [before, path, props.afterMap, ...Array.from(props.changes.values())].some((read) => read?.state === "not_served");
  const beforeModel = before?.state === "ready" ? buildReachMap(before.data) : null;
  const steps = path?.state === "ready" && beforeModel ? pathSteps(path.data, beforeModel) : [];
  const used = usedEdges(steps);
  const afterModel = props.afterMap?.state === "ready" ? buildReachMap(props.afterMap.data) : null;
  const changeLists = new Map<string, EdgeChange[] | null>(
    used.map((edge) => {
      const read = props.changes.get(edge.key);
      // Nothing ever recorded for the edge (changes: null) is no recorded change at all, which is not an unread list.
      return [edge.key, read?.state === "ready" ? (read.data.changes ?? []) : null];
    }),
  );
  const fix = afterModel && path?.state === "ready" ? afterTheFix(used, afterModel, changeLists, path.data.dispatchAt) : null;
  const neverRecorded = new Set(
    used.filter((edge) => {
      const read = props.changes.get(edge.key);
      return read?.state === "ready" && read.data.changes === null;
    }).map((edge) => edge.key),
  );

  return (
    <div className="space-y-4" data-testid="reach-map" data-sample={sample ? "true" : "false"}>
      <Section title="Reach map" icon={<MapIcon className="h-4 w-4 text-primary" />} testId="reach-map-head">
        {sample && (
          <div className="flex flex-wrap items-center gap-2">
            <SamplePanelLabel />
            <p className="text-[12px] font-semibold text-primary" data-testid="reach-simulated">
              {SIMULATED}
            </p>
          </div>
        )}
        <p className="text-[12px] text-muted-foreground" data-testid="reach-recorded-only">
          {RECORDED_ONLY}
        </p>
        <p className="text-[12px] text-muted-foreground" data-testid="reach-not-recorded-kinds">
          {NOT_RECORDED_KINDS}
        </p>
        {notServed ? (
          <NotServed testId="reach-not-served">
            {NOT_SERVED_TEXT} Nothing is drawn here until it does: the map draws only what the backend records.
          </NotServed>
        ) : (
          <Controls {...props} />
        )}
      </Section>

      {!notServed && (
        <>
          <PathSummary path={path} />
          <div className="grid gap-4 2xl:grid-cols-2">
            <MapPanel
              testId="reach-before"
              title={props.at ? `As of ${props.at}` : "As of the dispatch"}
              sample={sample}
              read={before}
              waiting="Reading the recorded path first, to read the map as of its dispatch…"
              model={beforeModel}
              steps={steps}
              effect={path?.state === "ready" ? path.data : null}
            />
            <MapPanel
              testId="reach-after"
              title={props.after ? `After the fix, as of ${props.after}` : "After the fix"}
              sample={sample}
              read={props.afterMap}
              waiting={afterWaiting(props, used)}
              model={afterModel}
              steps={[]}
              fix={fix}
              before={beforeModel}
            />
          </div>
          <Tables model={beforeModel} steps={steps} fix={fix} sample={sample} neverRecorded={neverRecorded} />
        </>
      )}
    </div>
  );
}

function afterWaiting(props: ReachMapViewProps, used: MapEdge[]): string {
  if (props.path === null) return "Choose a recorded path to see the map after the fix.";
  if (props.path.state !== "ready") return "The map after the fix is read once the recorded path is.";
  if (used.length === 0) return "No step of the recorded path is drawn on the map, so there is no edge to follow after the fix. Choose a time in the field for after the fix to read the map then.";
  const reads = [...Array.from(props.changes.values())];
  if (reads.some((read) => read.state === "loading")) return "Reading the recorded changes of the edges the path used…";
  if (reads.some((read) => read.state === "error")) {
    return "The recorded changes of an edge the path used could not be read, so the time of the fix is not known. Choose a time in the field for after the fix.";
  }
  return "The history records no change after the dispatch that took an edge this path used out of force. Choose a time in the field for after the fix to read the map then.";
}

// ---- controls ----

/** An ISO instant as a datetime-local input shows it, in the reader's own time. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at.toISOString().replace(/\.000Z$/, "Z");
}

const AT_FROM: Record<ReachMapViewProps["atFrom"], string> = {
  asked: "the time you chose",
  dispatch: "the dispatch instant of the recorded path",
  opened: "when this screen was opened",
};

const AFTER_FROM: Record<ReachMapViewProps["afterFrom"], string> = {
  asked: "the time you chose",
  first_removal: "the first recorded change after the dispatch that took an edge the path used out of force",
  none: "no time chosen",
};

function Controls(props: ReachMapViewProps) {
  const chainId = useId();
  const atId = useId();
  const afterId = useId();
  return (
    <div className="grid gap-3 text-[12px] md:grid-cols-3">
      <div className="space-y-1">
        <label htmlFor={chainId} className="block text-muted-foreground">
          Recorded path
        </label>
        {props.chains.state === "ready" ? (
          <select
            id={chainId}
            data-testid="reach-chain"
            className="w-full rounded-md border border-border/60 bg-surface-1/60 px-2 py-1 text-foreground"
            value={props.chain}
            disabled={props.sample}
            onChange={(event) => props.onChain(event.target.value)}
          >
            <option value="">No path: the map alone</option>
            {props.chains.data.map((one) => (
              <option key={one.uuid} value={one.uuid}>
                {one.label}
              </option>
            ))}
            {props.chain && !props.chains.data.some((one) => one.uuid === props.chain) && (
              <option value={props.chain}>{props.chain} (not in the newest chains listed)</option>
            )}
          </select>
        ) : (
          <p data-testid="reach-chains-not-in-hand">
            <Absent>
              {props.chains.state === "error" ? `The recorded chains could not be read: ${props.chains.message}` : "Reading the recorded chains…"}
            </Absent>
          </p>
        )}
        <p className="text-muted-foreground">The path a chain recorded. It is not linked to any finding.</p>
      </div>
      <div className="space-y-1">
        <label htmlFor={atId} className="block text-muted-foreground">
          Map as of (your time)
        </label>
        <input
          id={atId}
          type="datetime-local"
          step={1}
          data-testid="reach-at"
          className="w-full rounded-md border border-border/60 bg-surface-1/60 px-2 py-1 text-foreground"
          value={toLocalInput(props.at)}
          disabled={props.sample}
          onChange={(event) => props.onAt(fromLocalInput(event.target.value))}
        />
        <p className="text-muted-foreground" data-testid="reach-at-from">
          From {AT_FROM[props.atFrom]}.
        </p>
      </div>
      <div className="space-y-1">
        <label htmlFor={afterId} className="block text-muted-foreground">
          After the fix, as of (your time)
        </label>
        <input
          id={afterId}
          type="datetime-local"
          step={1}
          data-testid="reach-after-at"
          className="w-full rounded-md border border-border/60 bg-surface-1/60 px-2 py-1 text-foreground"
          value={toLocalInput(props.after)}
          disabled={props.sample}
          onChange={(event) => props.onAfter(fromLocalInput(event.target.value))}
        />
        <p className="text-muted-foreground" data-testid="reach-after-from">
          From {AFTER_FROM[props.afterFrom]}.
        </p>
      </div>
    </div>
  );
}

// ---- the recorded path's summary ----

function PathSummary({ path }: { path: Read<RecordedPath> | null }) {
  if (path === null) return null;
  return (
    <Section title="The recorded path" icon={<Route className="h-4 w-4 text-primary" />} testId="reach-path">
      {path.state === "loading" && <p className="text-[12px] text-muted-foreground">Reading the recorded path…</p>}
      {path.state === "not_found" && (
        <p className="text-[12px] text-muted-foreground" data-testid="reach-path-not-found">
          Athena-Backend has no recorded chain with this id for this deployment. Choose one from the list above. The map is drawn without a path.
        </p>
      )}
      {path.state === "error" && (
        <p className="text-[12px] text-muted-foreground" data-testid="reach-path-error">
          The recorded path could not be read: {path.message}. The map is drawn without it.
        </p>
      )}
      {path.state === "ready" && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
          <span>
            <span className="text-muted-foreground">Workflow </span>
            {path.data.workflow ?? <Absent>not named</Absent>}
          </span>
          <span>
            <span className="text-muted-foreground">Effect </span>
            {path.data.effect ?? <Absent>not named</Absent>}
          </span>
          <span>
            <span className="text-muted-foreground">Dispatched </span>
            <When iso={path.data.dispatchAt} testId="reach-dispatch-at" />
          </span>
          <span>
            <span className="text-muted-foreground">Observed effect </span>
            {path.data.effectOutcomeId ?? <Absent>no observed effect recorded</Absent>}
          </span>
          <VerdictChip verdict={path.data.verdict ?? ""} />
        </div>
      )}
    </Section>
  );
}

// ---- one map ----

function MapPanel({
  testId,
  title,
  sample,
  read,
  waiting,
  model,
  steps,
  effect,
  fix,
  before,
}: {
  testId: string;
  title: string;
  sample: boolean;
  read: Read<EdgeHistoryAsOf> | null;
  waiting: string;
  model: ReachMapModel | null;
  steps: PathStep[];
  effect?: RecordedPath | null;
  fix?: AfterModel | null;
  before?: ReachMapModel | null;
}) {
  return (
    <Section title={title} testId={testId}>
      {sample && <SamplePanelLabel />}
      <MapBody read={read} waiting={waiting} model={model} steps={steps} effect={effect ?? null} fix={fix ?? null} before={before ?? null} title={title} />
    </Section>
  );
}

function Said({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <p className="text-[12px] leading-relaxed text-muted-foreground" data-testid={testId}>
      {children}
    </p>
  );
}

function MapBody({
  read,
  waiting,
  model,
  steps,
  effect,
  fix,
  before,
  title,
}: {
  read: Read<EdgeHistoryAsOf> | null;
  waiting: string;
  model: ReachMapModel | null;
  steps: PathStep[];
  effect: RecordedPath | null;
  fix: AfterModel | null;
  before: ReachMapModel | null;
  title: string;
}) {
  if (read === null) return <Said testId="reach-map-waiting">{waiting}</Said>;
  if (read.state === "loading") return <Said testId="reach-map-loading">Reading the recorded reach…</Said>;
  if (read.state === "not_served") return <Said testId="reach-map-not-served">{NOT_SERVED_TEXT}</Said>;
  if (read.state === "not_found") return <Said testId="reach-map-failed">Athena-Backend answered that it has nothing for this deployment. Nothing is drawn in its place.</Said>;
  if (read.state === "error") {
    return <Said testId="reach-map-failed">The reach could not be read: {read.message}. Nothing is drawn in its place.</Said>;
  }
  if (!model) return null;
  if (model.state === "not_begun") {
    return (
      <Said testId="reach-map-not-begun">
        History not begun: the platform has not begun recording this deployment's reach, so nothing records what it could reach at any time. This is not a map with nothing reachable.
      </Said>
    );
  }
  if (model.state === "not_covered") {
    return (
      <Said testId="reach-map-not-covered">
        Not covered at this time: reach is recorded from {model.begun}, and nothing records what was in force at {model.at ?? "the time asked"}. Choose a time on or after {model.begun}.
      </Said>
    );
  }
  if (model.state === "not_listed") {
    return (
      <Said testId="reach-map-not-listed">
        Athena-Backend said its reach history covers this time and served no list of edges, so nothing is drawn. This is not a map with nothing reachable.
      </Said>
    );
  }
  if (model.state === "not_said") {
    return (
      <Said testId="reach-map-not-said">
        Athena-Backend did not say whether its reach history covers this time, so nothing is drawn.
      </Said>
    );
  }
  return (
    <div className="space-y-2">
      <Partial model={model} />
      {model.edges.length === 0 && !fix?.edges.some((one) => one.status === "removed") ? (
        <Said testId="reach-map-none-recorded">
          No reach is recorded as in force at {model.at}. That is what was recorded, not a finding that nothing was reachable.
        </Said>
      ) : (
        <Drawing model={model} steps={steps} effect={effect} fix={fix} before={before} title={title} />
      )}
      {fix && <FixSummary fix={fix} />}
    </div>
  );
}

function Partial({ model }: { model: ReachMapModel }) {
  const { partial } = model;
  if (!partial.isPartial) return null;
  const counts =
    partial.truncated === null
      ? "Athena-Backend did not say whether this is every edge in force."
      : partial.truncated
        ? `Partial: ${partial.returned ?? "an unsaid number"} of ${partial.total ?? "an unsaid number of"} recorded edges in force were read.`
        : "";
  const rows = (n: number) => (n === 1 ? "1 row" : `${n} rows`);
  // Two counts, kept apart: the rows this console could not read, and the rows Athena-Backend itself could not read.
  const unread = partial.unreadable > 0 ? ` ${rows(partial.unreadable)} could not be read here.` : "";
  const backend = (partial.backendUnreadable ?? 0) > 0 ? ` ${rows(partial.backendUnreadable as number)} could not be read by Athena-Backend.` : "";
  return (
    <p className="text-[12px] text-amber-400" data-testid="reach-map-partial" data-truncated={String(partial.truncated)}>
      {`${counts}${unread}${backend}`.trim()} What is not read is not drawn, and a step whose edge is not read says so.
    </p>
  );
}

function FixSummary({ fix }: { fix: AfterModel }) {
  const removed = fix.edges.filter((one) => one.status === "removed").length;
  let said: string;
  if (fix.edges.length === 0) said = "No edge of the recorded path is drawn, so none can be followed here.";
  else if (fix.narrowed) said = "Narrowed: a permission the path used was removed, and the account and tool edges it used remain.";
  else if (removed > 0) said = `${removed === 1 ? "1 edge" : `${removed} edges`} the path used ${removed === 1 ? "is" : "are"} recorded removed by this time.`;
  else said = "Every edge the path used that could be read is still in force at this time, or what became of it is not known.";
  return (
    <p className="text-[12px] text-foreground" data-testid="reach-fix-summary">
      {said}
    </p>
  );
}

// ---- the drawing: plain SVG ----

const STROKE = {
  edge: "hsl(var(--muted-foreground))",
  path: "hsl(var(--primary))",
  removed: "hsl(var(--destructive))",
  node: "hsl(var(--border))",
  fill: "hsl(var(--card))",
  text: "hsl(var(--foreground))",
  muted: "hsl(var(--muted-foreground))",
};

/** The line styles, so the path and a removal read without colour. */
export const LINE = {
  edge: { width: 1.25, dash: undefined as string | undefined },
  path: { width: 3, dash: "9 5" },
  removed: { width: 2, dash: "2 4" },
};

const EFFECT_NODE = "effect";

function Drawing({
  model,
  steps,
  effect,
  fix,
  before,
  title,
}: {
  model: ReachMapModel;
  steps: PathStep[];
  effect: RecordedPath | null;
  fix: AfterModel | null;
  before: ReachMapModel | null;
  title: string;
}) {
  const titleId = useId();
  const descId = useId();
  const onPath = stepsOnEdges(steps);
  const removed = (fix?.edges ?? []).filter((one) => one.status === "removed").map((one) => one.edge);
  // A removed edge is drawn between its ends as the earlier map recorded them, each end marked removed if it is not in force now.
  const nodes: (MapNode & { ghost?: boolean })[] = [...model.nodes];
  const present = new Set(nodes.map((node) => node.id));
  for (const edge of removed) {
    for (const id of [edge.from, edge.to]) {
      const node = before?.nodes.find((one) => one.id === id);
      if (node && !present.has(id)) {
        nodes.push({ ...node, ghost: true, label: `${node.label} (removed)` });
        present.add(id);
      }
    }
  }
  if (effect?.effect) {
    nodes.push({ id: EFFECT_NODE, column: "effect", kind: "effect", name: effect.effect, ref: effect.effect, label: effect.effect });
  }
  const layout = layoutReachMap(nodes);
  const anchor = (id: string, side: "in" | "out") => {
    const at = layout.placed.get(id);
    if (!at) return null;
    return { x: side === "out" ? at.x + LAYOUT.nodeWidth : at.x, y: at.y + LAYOUT.nodeHeight / 2 };
  };

  const line = (edge: MapEdge, style: "edge" | "path" | "removed", label: string | null) => {
    const from = anchor(edge.from, "out");
    const to = anchor(edge.to, "in");
    if (!from || !to) return null;
    const stroke = STROKE[style];
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    return (
      <g
        key={`${style}:${edge.key}`}
        data-testid={style === "path" ? "reach-path-edge" : style === "removed" ? "reach-removed-edge" : "reach-edge"}
        data-record={edge.record ?? ""}
        data-style={style}
      >
        <line
          x1={from.x}
          y1={from.y}
          x2={to.x}
          y2={to.y}
          stroke={stroke}
          strokeWidth={LINE[style].width}
          strokeDasharray={LINE[style].dash}
          markerEnd={style === "edge" ? undefined : `url(#${titleId}-arrow-${style})`}
        >
          <title>{`${edge.relation}, ${recordLabel(edge.record)}`}</title>
        </line>
        {label && (
          <g>
            <rect x={mid.x - 34} y={mid.y - 9} width={68} height={16} rx={4} fill={STROKE.fill} stroke={stroke} strokeWidth={1} />
            <text x={mid.x} y={mid.y + 3} textAnchor="middle" fontSize={10} fontWeight={600} fill={STROKE.text}>
              {label}
            </text>
          </g>
        )}
      </g>
    );
  };

  return (
    <div className="overflow-x-auto">
      <svg
        role="img"
        aria-labelledby={`${titleId} ${descId}`}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width="100%"
        // Scaled to the panel, never wider than drawn: every column, the effect's included, stays in view.
        style={{ maxWidth: layout.width, minWidth: 480 }}
        className="h-auto"
        data-testid="reach-drawing"
      >
        <title id={titleId}>{`Reach map, ${title}`}</title>
        <desc id={descId}>
          Recorded edges are thin solid lines. The recorded path is a thick dashed line with arrows, each segment labelled with its step.
          An edge removed after the fix is a dotted line labelled Removed. The same data is in the tables below.
        </desc>
        <defs>
          {(["path", "removed"] as const).map((style) => (
            <marker key={style} id={`${titleId}-arrow-${style}`} viewBox="0 0 10 10" refX={9} refY={5} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={STROKE[style]} />
            </marker>
          ))}
        </defs>
        {COLUMNS.map((column, index) => (
          <text key={column.key} x={LAYOUT.pad + index * LAYOUT.columnWidth} y={LAYOUT.pad + 12} fontSize={11} fontWeight={600} fill={STROKE.muted}>
            {column.label}
          </text>
        ))}
        {model.edges.filter((edge) => !onPath.has(edge.key)).map((edge) => line(edge, "edge", null))}
        {removed.map((edge) => line(edge, "removed", "Removed"))}
        {model.edges
          .filter((edge) => onPath.has(edge.key))
          .map((edge) => {
            const on = onPath.get(edge.key) ?? [];
            return line(edge, "path", `${on.length === 1 ? "Step" : "Steps"} ${on.join(", ")}`);
          })}
        {Array.from(layout.placed.values()).map(({ node, x, y }) => {
          const ghost = (node as { ghost?: boolean }).ghost === true;
          const isEffect = node.id === EFFECT_NODE;
          return (
            <g key={node.id} data-testid="reach-node" data-node={node.id} data-column={node.column} data-ghost={ghost ? "true" : undefined}>
              <rect
                x={x}
                y={y}
                width={LAYOUT.nodeWidth}
                height={LAYOUT.nodeHeight}
                rx={6}
                fill={STROKE.fill}
                stroke={ghost ? STROKE.removed : isEffect ? STROKE.path : STROKE.node}
                strokeDasharray={ghost ? LINE.removed.dash : undefined}
                strokeWidth={isEffect ? 2 : 1}
              />
              <text x={x + 8} y={y + 15} fontSize={11} fill={node.name === null ? STROKE.muted : STROKE.text} fontStyle={node.name === null ? "italic" : undefined}>
                {clip(node.name ?? "unnamed", 24)}
              </text>
              <text x={x + 8} y={y + 28} fontSize={9} fill={STROKE.muted} fontFamily="var(--font-mono)">
                {clip(isEffect ? effectNote(effect) : ghost ? "removed after the fix" : node.name === null ? node.ref : kindLabel(node), 28)}
              </text>
              <title>{isEffect ? `${node.label}: ${effectNote(effect)}` : node.label}</title>
            </g>
          );
        })}
      </svg>
      <Legend />
    </div>
  );
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function kindLabel(node: MapNode): string {
  return node.kind ?? "kind not recorded";
}

function effectNote(effect: RecordedPath | null): string {
  return effect?.effectOutcomeId ? `observed effect ${effect.effectOutcomeId}` : "no observed effect recorded";
}

function Legend() {
  const sample = (style: keyof typeof LINE) => (
    <svg width={36} height={10} aria-hidden="true">
      <line x1={0} y1={5} x2={36} y2={5} stroke={STROKE[style]} strokeWidth={LINE[style].width} strokeDasharray={LINE[style].dash} />
    </svg>
  );
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground" data-testid="reach-legend">
      <li className="flex items-center gap-1.5">{sample("edge")} Recorded edge: thin solid line</li>
      <li className="flex items-center gap-1.5">{sample("path")} Recorded path: thick dashed line with arrows, labelled Step N</li>
      <li className="flex items-center gap-1.5">{sample("removed")} Removed after the fix: dotted line, labelled Removed</li>
    </ul>
  );
}

// ---- the table form: the same model as the drawing ----

const cell = "border-b border-border/40 px-2 py-1 align-top";

function Tables({
  model,
  steps,
  fix,
  sample,
  neverRecorded,
}: {
  model: ReachMapModel | null;
  steps: PathStep[];
  fix: AfterModel | null;
  sample: boolean;
  /** The edges the path used whose changes read said nothing was ever recorded for them. */
  neverRecorded: Set<string>;
}) {
  const after = new Map((fix?.edges ?? []).map((one) => [one.edge.key, one]));
  return (
    <Section title="The same data as tables" testId="reach-tables">
      {sample && <SamplePanelLabel />}
      {steps.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]" data-testid="reach-path-table">
            <caption className="mb-1 text-left text-[12px] font-semibold text-foreground">The recorded path, step by step</caption>
            <thead>
              <tr className="text-muted-foreground">
                <th className={cell}>Step</th>
                <th className={cell}>From</th>
                <th className={cell}>Relation</th>
                <th className={cell}>To</th>
                <th className={cell}>Verdict</th>
                <th className={cell}>Resolved assets</th>
                <th className={cell}>Edge history row</th>
                <th className={cell}>After the fix</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((step) => (
                <tr key={step.step} data-testid="reach-path-row" data-step={step.step} data-not-recorded={step.notRecorded ? "true" : undefined}>
                  <td className={cell}>Step {step.step}</td>
                  <td className={cell}>{`${step.hop.from.kind} ${step.hop.from.ref}`}</td>
                  <td className={cell}>{step.hop.relation}</td>
                  <td className={cell}>{`${step.hop.to.kind} ${step.hop.to.ref}`}</td>
                  <td className={cell}>
                    <VerdictChip verdict={step.hop.verdict} hop />
                  </td>
                  <td className={cell}>
                    <div>from {step.hop.resolvedSource ?? <Absent>not recorded</Absent>}</div>
                    <div>to {step.hop.resolvedTarget ?? <Absent>not recorded</Absent>}</div>
                  </td>
                  <td className={cell}>
                    {step.notRecorded ? (
                      <Absent testId="reach-step-not-recorded">{NOT_RECORDED_STEP}</Absent>
                    ) : (
                      step.records.map((one) => (
                        <div key={one.record} data-testid="reach-step-record" data-status={one.status}>
                          {recordLabel(one.record)}: {RECORD_STATUS_TEXT[one.status]}
                        </div>
                      ))
                    )}
                  </td>
                  <td className={cell}>
                    {step.records.length === 0 || !fix ? (
                      <Absent>not followed</Absent>
                    ) : (
                      step.records.map((one) => {
                        const state = one.edge ? after.get(one.edge.key) : undefined;
                        const never = one.edge !== null && neverRecorded.has(one.edge.key);
                        return (
                          <div key={one.record} data-testid="reach-step-after" data-status={state?.status ?? "not_followed"} data-never-recorded={never ? "true" : undefined}>
                            {state ? `${AFTER_STATUS_TEXT[state.status]}${state.removedAt ? ` at ${state.removedAt}` : ""}` : "not followed: not drawn on the map"}
                            {never && "; Athena-Backend records no change of this edge at all"}
                          </div>
                        );
                      })
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {model?.state === "drawn" ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]" data-testid="reach-edge-table">
              <caption className="mb-1 text-left text-[12px] font-semibold text-foreground">{`Recorded reach as of ${model.at ?? "the time read"}`}</caption>
              <thead>
                <tr className="text-muted-foreground">
                  <th className={cell}>From</th>
                  <th className={cell}>Relation</th>
                  <th className={cell}>To</th>
                  <th className={cell}>In force from</th>
                  <th className={cell}>Edge history row</th>
                </tr>
              </thead>
              <tbody>
                {reachTable(model).map((row, i) => (
                  <tr key={`${row.record ?? "none"}:${i}`} data-testid="reach-edge-row" data-record={row.record ?? ""}>
                    <td className={cell}>{row.from}</td>
                    <td className={cell}>{row.relation}</td>
                    <td className={cell}>{row.to}</td>
                    <td className={cell}>
                      <When iso={row.inForceFrom} />
                    </td>
                    <td className={cell}>{recordLabel(row.record)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {model.notDrawn.length > 0 && (
            <div data-testid="reach-not-drawn" className="text-[12px]">
              <p className="font-semibold text-foreground">Recorded and not drawn</p>
              <ul className="list-inside list-disc text-muted-foreground">
                {model.notDrawn.map((row, i) => (
                  <li key={`${row.record ?? "none"}:${i}`} data-testid="reach-not-drawn-row">
                    {recordLabel(row.record)} ({row.kind ?? "kind not recorded"}), from {row.source} to {row.target}: {row.why}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <Said testId="reach-tables-nothing">The tables show the same data as the map. No map is drawn above, so there are no rows to show.</Said>
      )}
    </Section>
  );
}
