/**
 * Authority chains: the chain of authority recorded behind each effect -- every
 * hop from a person to the effect, with the backend's verdict on it (proven and
 * by what, unproven and why, broken and why) -- and every effect the approvals
 * cover, with whether a chain in force names it. Read from Athena-Backend's
 * GET /api/assurance/deployments/<uuid>/authority-chains/ (through
 * /api/assurance/deployments/:uuid/authority-chains on this server).
 *
 * A hop nothing proves is named on the chain as an unproven hop, and one the
 * record contradicts as a broken hop: a reader goes to the hop rather than infers
 * it. A verdict this console does not know is shown as served and read as none
 * of the three.
 *
 * Each chain lists the reconciliation receipts read back into its produces hop,
 * with whether each verifies and binds and the backend's words for why not, and
 * says when one that cannot be compared holds back the effect's proof. Beside the
 * chains, each observed effect's record (./ObservedEffects.tsx), read on its own, and on
 * a press the chains that cite it (./CitingChains.tsx), one effect's at a time.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Waypoints } from "lucide-react";
import { RECONCILIATION_CANNOT_COMPARE } from "@shared/observed-effect";
import Part from "@/components/Part";
import { Absent, Chip, Count, Digest, Fact, NotInHand, Section, ToolName, UnreadableRows, VerdictChip, When, served, unreadableIn, type Tone } from "./parts";
import type { AuthorityChain, AuthorityChains, ChainHop, ChainNode, ConsequentialEffect } from "./types";
import { CitingChainsControl } from "./CitingChains";
import { ObservedEffectsSection, ObservedEffectsView } from "./ObservedEffects";
import { SamplePanelLabel } from "@/sample";
import type { CitingChains } from "@shared/citing-chains";
import type { ChainOutcomes } from "@shared/observed-effect";

export { VerdictChip } from "./parts";

const RELATIONS: Record<string, string> = {
  authenticated_as: "signed in as",
  delegates_to: "delegates to",
  under_policy: "acts under the approval",
  invokes: "invokes",
  through_identity: "acts through the account",
  performs: "performs",
  produces: "produces",
};

function Node({ node }: { node: ChainNode }) {
  return (
    <span className="text-foreground">
      <span className="text-muted-foreground">{node.kind || "kind not served"}</span>{" "}
      <code className="font-mono text-[12px]">{node.ref || "(no reference)"}</code>
      {node.version && (
        <>
          {" "}
          <span className="text-muted-foreground">version</span> <Digest value={node.version} />
        </>
      )}
    </span>
  );
}

function HopRow({ hop }: { hop: ChainHop }) {
  const readings = hop.verdict === "proven" ? hop.provenBy : hop.reasons;
  const readingsList = hop.verdict === "proven" ? "provenBy" : "reasons";
  return (
    <li
      className="space-y-1 rounded-md border border-border/50 bg-surface-1/40 p-2"
      data-hop={hop.index ?? ""}
      data-hop-verdict={hop.verdict}
    >
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="font-mono text-muted-foreground">#{hop.index ?? "?"}</span>
        <Node node={hop.from} />
        <span className="text-muted-foreground">{RELATIONS[hop.relation] ?? hop.relation}</span>
        <Node node={hop.to} />
        <VerdictChip verdict={hop.verdict} hop testId="hop-verdict" />
      </div>
      {readings.length === 0 && unreadableIn(hop, readingsList) === 0 ? (
        <p className="text-[11px]">
          <Absent>{hop.verdict === "proven" ? "nothing named as proving it" : "no reason served"}</Absent>
        </p>
      ) : (
        <ul className="space-y-0.5">
          {readings.map((reading, i) => (
            <li key={`${reading.code}-${i}`} className="text-[11px] text-muted-foreground" data-reading={reading.code}>
              <code className="font-mono">{reading.code}</code>
              {reading.detail ? `: ${reading.detail}` : ""}
            </li>
          ))}
        </ul>
      )}
      <UnreadableRows from={hop} list={readingsList} />
    </li>
  );
}

const ROUTES: Record<string, string> = {
  current: "recorded against the route serving now",
  moved: "recorded against a route that no longer serves",
  unrecorded: "the route it was recorded against is not recorded",
};

/**
 * Where a reconciliation receipt cannot be compared with another record of the chain's
 * dispatch (two key ids, or a keyed reference beside a plain digest), it binds nothing
 * and the produces hop reads unproven, even beside an observed effect that would prove
 * it alone (Athena-Backend #234): said at the top of the chain, with the backend's
 * own sentence for each such reading.
 */
function ProofHeldBack({ chain }: { chain: AuthorityChain }) {
  const readings = chain.hops.flatMap((hop) => [...hop.reasons, ...hop.provenBy]).filter((reading) => reading.code === RECONCILIATION_CANNOT_COMPARE);
  if (readings.length === 0) return null;
  return (
    <div className="space-y-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-[12px] text-amber-400" data-testid="effect-proof-held-back">
      <p>A reconciliation receipt that cannot be compared holds back the proof of this effect.</p>{" "}
      {readings.map((reading, i) => (
        <p key={i} data-testid="held-back-detail">
          Athena-Backend: {reading.detail || "no sentence served"}
        </p>
      ))}
    </div>
  );
}

/** Whether a receipt verifies now, as served; not said is said. */
function receiptVerified(verified: boolean | null): string {
  if (verified === null) return "whether it verifies now is not said";
  return verified ? "verifies now" : "does not verify now";
}

/** Whether a receipt binds, as served: it is read as binding only where the backend says it does. */
function ReceiptBinds({ binds }: { binds: boolean | null }) {
  if (binds === true) return <Chip tone="info" testId="receipt-binds">binds</Chip>;
  if (binds === false) return <Chip tone="caution" testId="receipt-binds">binds nothing</Chip>;
  return <Chip tone="caution" testId="receipt-binds">whether it binds is not said</Chip>;
}

/** The reconciliation receipts read back into the chain's produces hop, each with whether it binds and the backend's words for why not. */
function Receipts({ chain }: { chain: AuthorityChain }) {
  const receipts = chain.reconciliations;
  if (receipts === undefined) {
    return (
      <Fact label="Reconciliation receipts">
        <Absent testId="chain-receipts-not-reported">not reported by this backend</Absent>
      </Fact>
    );
  }
  return (
    <div className="space-y-1" data-testid="chain-receipts">
      <span className="text-[12px] text-muted-foreground">Reconciliation receipts about its dispatch</span>
      {receipts.length === 0 && unreadableIn(chain, "reconciliations") === 0 ? (
        <p className="text-[12px]">
          <Absent testId="chain-no-receipts">none recorded</Absent>
        </p>
      ) : (
        <ul className="space-y-1">
          {receipts.map((receipt, i) => (
            <li
              key={`${receipt.receiptId ?? ""}-${i}`}
              className="space-y-0.5 rounded-md border border-border/50 bg-surface-1/40 p-2 text-[12px]"
              data-testid="chain-receipt"
              data-receipt={receipt.receiptId ?? ""}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">receipt</span>
                {receipt.receiptId ? <code className="font-mono">{receipt.receiptId}</code> : <Absent>no id served</Absent>}
                <span className="text-muted-foreground">attempt</span>
                <Count value={receipt.attempt} />
                <span className="text-muted-foreground">answer</span>
                {receipt.answer ? <code className="font-mono">{receipt.answer}</code> : <Absent>not served</Absent>}
                <span className="text-muted-foreground">conclusion</span>
                {receipt.conclusion ? <code className="font-mono">{receipt.conclusion}</code> : <Absent>not served</Absent>}
                <Chip tone={receipt.verified === true ? "neutral" : "caution"} testId="receipt-verified">{receiptVerified(receipt.verified)}</Chip>
                <ReceiptBinds binds={receipt.binds} />
              </div>
              <Fact label="Read back">
                <When iso={receipt.readAt} />{" "}
                <span className="text-muted-foreground">from</span>{" "}
                {receipt.provider ? <span className="text-foreground">{receipt.provider}</span> : <Absent>no provider served</Absent>}
              </Fact>
              {receipt.why && (
                <p className="text-muted-foreground" data-testid="receipt-why">
                  {receipt.why}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <UnreadableRows from={chain} list="reconciliations" label="reconciliation receipts" />
    </div>
  );
}

function ChainCard({ chain }: { chain: AuthorityChain }) {
  const hops = [...chain.hops].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return (
    <li className="space-y-2 rounded-lg border border-border/60 bg-surface-1/30 p-3" data-chain={chain.uuid} data-chain-verdict={chain.verdict}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold text-foreground">
          {chain.workflow || "no workflow named"} <span className="text-muted-foreground">to</span>{" "}
          <code className="font-mono text-[12px]">{chain.effect || "no effect named"}</code>
        </h3>
        <VerdictChip verdict={chain.verdict} testId="chain-verdict" />
        {chain.standing === true && <Chip tone="neutral" testId="chain-standing">In force for its effect</Chip>}
        {chain.standing === false && <Chip tone="neutral" testId="chain-standing">Superseded by a later chain</Chip>}
        {chain.standing === null && <Absent testId="chain-standing">whether it is in force was not said</Absent>}
      </div>
      {chain.unprovenHops.length > 0 && (
        <p className="text-[12px] text-amber-400" data-testid="unproven-hops">
          Unproven hop{chain.unprovenHops.length === 1 ? "" : "s"}: {chain.unprovenHops.map((i) => `#${i}`).join(", ")}
        </p>
      )}
      {chain.brokenHops.length > 0 && (
        <p className="text-[12px] text-sev-high" data-testid="broken-hops">
          Broken hop{chain.brokenHops.length === 1 ? "" : "s"}: {chain.brokenHops.map((i) => `#${i}`).join(", ")}
        </p>
      )}
      <ProofHeldBack chain={chain} />
      <div className="grid gap-1 md:grid-cols-2">
        <Fact label="Rests on">
          {chain.basisInForce === "demonstrated" ? (
            <span className="text-foreground">a signature by {chain.observerEngine ?? "an engine"} that verifies now</span>
          ) : chain.basisInForce === "attested" ? (
            <span className="text-foreground">
              {chain.basis === "demonstrated"
                ? "a signature that no longer verifies: read as typed in"
                : "what was typed in: no engine signed it"}
            </span>
          ) : (
            <Absent>not said</Absent>
          )}
        </Fact>
        <Fact label="Route">
          {chain.route ? <span className="text-foreground">{ROUTES[chain.route] ?? chain.route}</span> : <Absent>not said</Absent>}
        </Fact>
        <Fact label="Effect observed at">
          <When iso={chain.observedAt} />
        </Fact>
        <Fact label="Recorded at">
          <When iso={chain.recordedAt} />
        </Fact>
        <Fact label="Recorded by">
          {chain.recordedBy ? <span className="text-foreground">{chain.recordedBy}</span> : <Absent>not on record</Absent>}
        </Fact>
        <Fact label="Chain digest">
          <Digest value={chain.digest || null} />
        </Fact>
        <Fact label="Observed effect it cites">
          {chain.effectOutcomeId ? (
            <code className="font-mono text-[12px] text-foreground" data-testid="chain-effect-outcome">{chain.effectOutcomeId}</code>
          ) : (
            <Absent testId="chain-effect-outcome">none cited</Absent>
          )}
        </Fact>
      </div>
      {chain.note && <p className="text-[12px] text-muted-foreground">{chain.note}</p>}
      {hops.length === 0 && unreadableIn(chain, "hops") === 0 ? (
        <Absent>no hops served</Absent>
      ) : (
        <ol className="space-y-1.5">
          {hops.map((hop, i) => (
            <HopRow key={`${hop.index ?? i}`} hop={hop} />
          ))}
        </ol>
      )}
      <UnreadableRows from={chain} list="hops" />
      <Receipts chain={chain} />
    </li>
  );
}

const EFFECT_STATUS: Record<string, { label: string; tone: Tone }> = {
  covered: { label: "A chain in force names it", tone: "info" },
  missing: { label: "No chain in force names it", tone: "caution" },
  unknown: { label: "Effect class unknown", tone: "caution" },
  not_required: { label: "Read-only: needs no chain", tone: "neutral" },
};

const EFFECT_KINDS: Record<string, string> = {
  consequential: "Consequential",
  read_only: "Read-only",
  unknown: "Unknown",
};

export function EffectRow({ effect }: { effect: ConsequentialEffect }) {
  const status = EFFECT_STATUS[effect.status];
  return (
    <li className="space-y-1 rounded-md border border-border/50 bg-surface-1/40 p-2" data-effect={effect.digest} data-effect-status={effect.status}>
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <ToolName kind={effect.toolKind} identifier={effect.toolIdentifier} />
        <span className="text-muted-foreground">for</span>
        {effect.workflow ? (
          <code className="font-mono text-[12px] text-foreground">{effect.workflow}</code>
        ) : (
          <Absent>no approval binds it</Absent>
        )}
        <Chip tone={status?.tone ?? "neutral"} testId="effect-status">
          {status?.label ?? `status not recognised here: ${effect.status || "none served"}`}
        </Chip>
      </div>
      <Fact label="Declared effect class">
        {effect.effectClass === null ? (
          <Absent testId="effect-class">not declared</Absent>
        ) : (
          <code className="font-mono text-[12px] text-foreground" data-testid="effect-class">{effect.effectClass}</code>
        )}
      </Fact>
      <Fact label="Read as">
        <span className="text-foreground">{EFFECT_KINDS[effect.effectKind] ?? (effect.effectKind || "not said")}</span>
      </Fact>
      {effect.reasons.length > 0 && (
        <Fact label="Why">
          <span className="font-mono text-[11px] text-muted-foreground">{effect.reasons.join(", ")}</span>
        </Fact>
      )}
      {effect.toDo && <p className="text-[12px] text-amber-400" data-testid="effect-to-do">To do: {effect.toDo}</p>}
    </li>
  );
}

function Census({ census, labels, testId }: { census: Record<string, number>; labels: Record<string, string>; testId: string }) {
  const entries = Object.entries(census);
  if (entries.length === 0) return <Absent testId={testId}>no census was served</Absent>;
  return (
    <div className="flex flex-wrap gap-2" data-testid={testId}>
      {entries.map(([key, count]) => (
        <Chip key={key} tone="neutral">
          {labels[key] ?? key}: {count}
        </Chip>
      ))}
    </div>
  );
}

export function AuthorityChainsView({ data }: { data: AuthorityChains }) {
  const approvals = Object.entries(data.approvalsInForce);
  return (
    <div className="space-y-4" data-screen="authority-chains">
      <Section title="Chains recorded" icon={<Waypoints className="h-4 w-4 text-primary" />} testId="chains-section">
        <div className="grid gap-1 md:grid-cols-3">
          <Fact label="Recorded">
            <Count value={data.recorded} testId="chains-recorded" />
          </Fact>
          <Fact label="In force">
            <Count value={data.standing} testId="chains-standing" />
          </Fact>
          <Fact label="Superseded">
            <Count value={data.superseded} testId="chains-superseded" />
          </Fact>
        </div>
        <Fact label="Chains in force, by verdict">
          <Census census={data.verdictCensus} labels={{ proven: "Proven", unproven: "Unproven", broken: "Broken" }} testId="verdict-census" />
        </Fact>
        {data.truncated === true && (
          <p className="text-[12px] text-amber-400" data-testid="chains-truncated">
            Showing the newest {data.returned ?? "few"} of {data.recorded ?? "more"}: the backend returns at most{" "}
            {data.pageSize ?? "a page"} at a time.
          </p>
        )}
        {data.chains.length === 0 && unreadableIn(data, "chains") === 0 ? (
          <p className="text-[13px]" data-testid="no-chains">
            <Absent>No authority chain is recorded for this deployment.</Absent>
          </p>
        ) : (
          <ul className="space-y-3">
            {data.chains.map((chain) => (
              <Part key={chain.uuid || chain.digest}><ChainCard chain={chain} /></Part>
            ))}
          </ul>
        )}
        <UnreadableRows from={data} list="chains" />
      </Section>
      <Section title="Effects the approvals cover" testId="effects-section">
        <Fact label="By status">
          <Census census={data.effectCensus} labels={Object.fromEntries(Object.entries(EFFECT_STATUS).map(([k, v]) => [k, v.label]))} testId="effect-census" />
        </Fact>
        {data.effects.length === 0 && unreadableIn(data, "effects") === 0 ? (
          <p className="text-[13px]" data-testid="no-effects">
            <Absent>No effect is covered by an approval: no approved workflow, or none that reaches a tool.</Absent>
          </p>
        ) : (
          <ul className="space-y-2">
            {data.effects.map((effect) => (
              <EffectRow key={effect.digest} effect={effect} />
            ))}
          </ul>
        )}
        <UnreadableRows from={data} list="effects" />
      </Section>
      <Section title="Approval versions in force" testId="approvals-in-force-section">
        <p className="text-[12px] text-muted-foreground">
          What a chain&apos;s policy hop names: each approved workflow&apos;s approval, as a digest over what it covers.
        </p>
        {approvals.length === 0 ? (
          <Absent testId="no-approvals-in-force">No approval is in force.</Absent>
        ) : (
          <ul className="space-y-1">
            {approvals.map(([slug, digest]) => (
              <li key={slug} className="text-[12px]" data-approval-in-force={slug}>
                <code className="font-mono text-foreground">{slug}</code> <Digest value={digest} />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

export default function AuthorityChainsScreen({ deployment }: { deployment: string }) {
  const source = served(
    useQuery<AuthorityChains>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/authority-chains`] }),
  );
  // Which effect's citing chains are open: one at a time, so their reads never hold more than one connection.
  const [open, setOpen] = useState<string | null>(null);
  // The observed effects are read beside the chains, never before them: neither waits on the other.
  return (
    <div className="space-y-4">
      {source.state !== "ready" ? <NotInHand source={source} what="the authority chains" /> : <AuthorityChainsView data={source.data} />}
      <ObservedEffectsSection
        deployment={deployment}
        citing={(outcomeId) => (
          <CitingChainsControl
            deployment={deployment}
            outcomeId={outcomeId}
            open={outcomeId !== null && open === outcomeId}
            onToggle={() => setOpen(open === outcomeId ? null : outcomeId)}
          />
        )}
      />
    </div>
  );
}

// ---- the sample screen ----

export interface SampleEffects {
  deployment: string;
  page: ChainOutcomes;
  citing: CitingChains;
}

/** The sample: one observed effect and the chains that cite it, drawn by the views a real read is drawn by. Nothing is read. */
export function AuthorityChainsSampleScreen({ figures }: { figures: SampleEffects }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-4" data-testid="effects-sample">
      <p className="text-[13px] text-muted-foreground" data-testid="sample-effects-scope">
        The sample holds one observed effect and the chains that cite it. The list of recorded chains has no sample, and the
        reach map draws its one sample path for either chain.
      </p>
      <ObservedEffectsView
        data={figures.page}
        citing={(outcomeId) => (
          <>
            <SamplePanelLabel />
            <CitingChainsControl
              deployment={figures.deployment}
              outcomeId={outcomeId}
              open={open}
              onToggle={() => setOpen(!open)}
              sample={figures.citing}
            />
          </>
        )}
      />
    </div>
  );
}
