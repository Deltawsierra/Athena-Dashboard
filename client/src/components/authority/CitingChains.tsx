/**
 * Which recorded chains cite one observed effect, on the effect's own card: read from
 * GET /api/assurance/deployments/<uuid>/chain-outcomes/<outcome_id>/citing-chains/
 * (through the same path on this server, server/citing-chains.ts).
 *
 * A chain names the effect it cites; the list of chains stops at the newest hundred, so
 * the chains that cite one effect are asked of the backend by the effect's id. Every
 * count is the backend's, over all of them, whichever this page holds.
 *
 * ONE PRESS, ONE READ. Nothing is asked until the button is pressed. One effect's chains
 * are open at a time (AuthorityChains.tsx holds which): opening another's closes the
 * first, and a closed list's read is cancelled, so this section never keeps more than one
 * of the browser's connections. A read that failed is asked again only on a press.
 *
 * NOT READ IS NEVER NONE. "No recorded chain cites this effect" is said only when the
 * backend counts none and every row was read.
 *
 * OFF THE STOP PATH. A GET through the app's cache, cancelled when its card or the screen
 * is left and cut at the read deadline (server/read-deadline.ts). It writes nothing, polls
 * nothing and shares no state with any Stop.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { CITING_CHAINS_NOT_SERVED, type CitingChain, type CitingChains } from "@shared/citing-chains";
import { Absent, Chip, NotInHand, NotServed, UnreadableRows, VerdictChip, When, served, unreadableIn } from "./parts";

const BUTTON = "rounded-md bg-primary/15 px-3 py-1 text-[12px] font-medium text-primary hover:bg-primary/25";

function ChainRow({ chain, deployment }: { chain: CitingChain; deployment: string }) {
  return (
    <li className="space-y-1 rounded-md border border-border/50 bg-surface-1/40 p-2 text-[12px]" data-testid="citing-chain" data-chain-cites={chain.uuid}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-all font-semibold text-foreground">
          {chain.workflow || "no workflow named"} <span className="font-normal text-muted-foreground">to</span>{" "}
          <code className="font-mono text-[12px]">{chain.effect || "no effect named"}</code>
        </span>{" "}
        <VerdictChip verdict={chain.verdict} />{" "}
        {chain.standing === true && <Chip tone="neutral">In force for its effect</Chip>}
        {chain.standing === false && <Chip tone="neutral">Superseded by a later chain</Chip>}
        {chain.standing === null && <Absent>whether it is in force was not said</Absent>}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-muted-foreground">Recorded at</span> <When iso={chain.recordedAt} />
        {chain.uuid ? (
          <Link
            href={`/authority/reach?deployment=${encodeURIComponent(deployment)}&chain=${encodeURIComponent(chain.uuid)}`}
            className="text-primary underline-offset-2 hover:underline"
          >
            Show this chain on the reach map
          </Link>
        ) : (
          <Absent>no id served, so it cannot be shown on the reach map</Absent>
        )}
      </div>
    </li>
  );
}

/** What stands in the list's place when no chain is in it: none only where the backend counts none and every row was read. */
function noChainWords(data: CitingChains): string | null {
  if (data.chains.length > 0 || unreadableIn(data, "chains") > 0) return null;
  if (data.matchingCount === 0) return "No recorded chain cites this effect.";
  if (data.matchingCount === null) return "The backend listed no chain, and did not say how many cite this effect.";
  return `The backend counts ${data.matchingCount} that cite this effect and listed none of them: which they are is not known.`;
}

/** One observation proves one chain (athena-backend assurance/authority_chain.py): with more in force, it proves none. */
function sharedWords(standing: number): string {
  return `${standing} chains in force cite this effect. One observation proves one chain, so ${standing === 2 ? "neither" : "none of them"} is proven by it.`;
}

export function CitingChainsView({ data, deployment }: { data: CitingChains; deployment: string }) {
  const none = noChainWords(data);
  return (
    <div className="space-y-1.5" data-testid="citing-chains">
      {data.effectRecorded === false && (
        <p className="text-[12px] text-amber-400">Athena-Backend holds no observed effect under this id for this deployment.</p>
      )}
      {data.effectRecorded === null && (
        <p className="text-[12px] text-amber-400">Athena-Backend did not say whether it holds this effect for this deployment.</p>
      )}
      {data.standingCount !== null && data.standingCount > 1 && <p className="text-[12px] text-amber-400">{sharedWords(data.standingCount)}</p>}
      {data.truncated === true && (
        <p className="text-[12px] text-amber-400">
          Showing the newest {data.returned ?? "few"} of {data.matchingCount ?? "more"}.
        </p>
      )}
      {none !== null && <p className="text-[12px]"><Absent>{none}</Absent></p>}
      {data.chains.length > 0 && (
        <ul className="space-y-1.5">
          {data.chains.map((chain, i) => <ChainRow key={`${chain.uuid}-${i}`} chain={chain} deployment={deployment} />)}
        </ul>
      )}
      <UnreadableRows from={data} list="chains" label="chains that cite this effect" />
      <p className="text-[11px] text-muted-foreground">A chain that cites the same gate decision and not this effect is not listed.</p>
    </div>
  );
}

/** Whether an answer is the shape this console's server sends. */
function isCitingChains(data: unknown): data is CitingChains {
  const chains = data !== null && typeof data === "object" ? (data as { chains?: unknown }).chains : undefined;
  return Array.isArray(chains) && chains.every((one) => one !== null && typeof one === "object");
}

/** Mounted only while the list is open: opening it is the read, and closing it cancels the read. */
function CitingChainsRead({ deployment, outcomeId }: { deployment: string; outcomeId: string }) {
  const query = useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/chain-outcomes/${encodeURIComponent(outcomeId)}/citing-chains`],
    retry: false,
    refetchOnReconnect: false,
  });
  const source = served(query);
  if (source.state === "loading") return <NotInHand source={source} what="the chains that cite this effect" />;
  if (source.state === "ready" && isCitingChains(source.data)) return <CitingChainsView data={source.data} deployment={deployment} />;
  const code = (query.error as { body?: { code?: unknown } | null } | null)?.body?.code;
  if (code === CITING_CHAINS_NOT_SERVED) {
    return (
      <NotServed testId="citing-not-served">
        Athena-Backend does not serve this read yet, so whether any chain cites this effect is not known here.
      </NotServed>
    );
  }
  return (
    <div className="space-y-1.5">
      {source.state === "error" ? (
        <NotInHand source={source} what="the chains that cite this effect" />
      ) : (
        <p className="text-[13px] text-amber-400">The answer could not be read.</p>
      )}
      <p className="text-[12px] text-amber-400">Whether any chain cites it is not known.</p>
      <button type="button" className={BUTTON} data-testid="button-citing-again" onClick={() => void query.refetch()}>
        Read again
      </button>
    </div>
  );
}

/** The control on one effect's card, and its chains while they are open. `sample` draws figures in place of a read. */
export function CitingChainsControl({
  deployment, outcomeId, open, onToggle, sample,
}: {
  deployment: string;
  outcomeId: string | null;
  open: boolean;
  onToggle: () => void;
  sample?: CitingChains;
}) {
  if (outcomeId === null) {
    return (
      <p className="text-[12px]" data-testid="citing-chains-no-id">
        <Absent>Chains that cite this effect: no id served, so its chains cannot be looked up.</Absent>
      </p>
    );
  }
  return (
    <div className="space-y-1.5" data-testid="citing-chains-control">
      <button type="button" className={BUTTON} aria-expanded={open} data-testid="button-citing-chains" onClick={onToggle}>
        {open ? "Hide the chains that cite this effect" : "Show the chains that cite this effect"}
      </button>
      {open && (
        <div data-testid="citing-chains-section">
          {sample ? <CitingChainsView data={sample} deployment={deployment} /> : <CitingChainsRead deployment={deployment} outcomeId={outcomeId} />}
        </div>
      )}
    </div>
  );
}
