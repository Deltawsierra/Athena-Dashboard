/**
 * The observed effects' sample: one effect of a simulated deployment and the chains that
 * cite it, in the console's own shapes (shared/observed-effect.ts, shared/citing-chains.ts),
 * so the sample is drawn by exactly the code a real read is drawn by. Every value here was
 * written for a demonstration; none was recorded anywhere.
 *
 * It is the refund of the reach map's sample (./reach.ts): the same workflow, effect and
 * chain. Two approvals stand behind it, one tied to a recipient and one of an older form
 * that names none. Two chains cite it: the one in force, and the earlier one it superseded.
 */
import type { CitingChains } from "@shared/citing-chains";
import type { ChainOutcomes } from "@shared/observed-effect";

const DISPATCH = "2026-11-02T10:00:00Z";
const EFFECT = "sample-outcome-1";
const TIED = "sample-approval-2";
const OLDER = "sample-approval-1";

const PAGE: ChainOutcomes = {
  outcomes: [
    {
      uuid: "sample-effect-row-1",
      outcomeId: EFFECT,
      workflow: "refunds",
      status: "held",
      statusLabel: "Held",
      evidenceKind: "observed_effect",
      evidenceKindLabel: "Observed effect",
      observerEngine: "sample-engine",
      basisInForce: null,
      signed: true,
      observedAt: DISPATCH,
      recordedAt: "2026-11-02T10:00:04Z",
      effect: {
        served: "reading",
        reading: {
          schema: "mythos.observed-effect/v5",
          digests: "keyed: not checkable here",
          digestsServed: "keyed: not checkable here",
          actionReference: { form: "keyed" },
          responseReference: { form: "keyed" },
          keyedUnder: { chain: "v2", chainKey: "sample-chain-key" },
          execution: { state: "accepted", basis: "observed", words: "accepted, as signed" },
          toolBinding: {
            kind: "tool",
            identifier: "payments",
            generation: { form: "keyed" },
            effect: "refund issued",
            targetCount: 1,
            maxTargets: 1,
            targets: { form: "keyed" },
            approvals: [
              { approval: TIED, effect: "refund issued", targetCount: 1, maxTargets: 5, windowS: 3600, targets: { form: "keyed" }, counted: { counted: 1, rested: false, windowCount: 2, lifetimeCount: 9 } },
              { approval: OLDER, effect: "refund issued", targetCount: 1, maxTargets: null, windowS: null, targets: { form: "keyed" }, counted: null },
            ],
          },
          toolBindingReading: "within its bound",
          findings: [],
        },
      },
      recipients: [
        { obligation: "approval:refund", approval: TIED, recipient: "bound", destination: "sample-account-7", tenant: "sample-tenant" },
        { obligation: "approval:payments", approval: OLDER, recipient: "unbound", destination: null, tenant: null },
      ],
    },
  ],
  returned: 1,
  truncated: false,
  pageSize: 100,
  recordedCount: 1,
  matchingCount: 1,
  next: null,
};

const CITING: CitingChains = {
  effectOutcomeId: EFFECT,
  effectRecorded: true,
  matchingCount: 2,
  standingCount: 1,
  returned: 2,
  truncated: false,
  pageSize: 100,
  chains: [
    { uuid: "sample-chain-1", workflow: "refunds", effect: "refund issued", verdict: "proven", standing: true, recordedAt: "2026-11-02T10:05:00Z" },
    { uuid: "sample-chain-0", workflow: "refunds", effect: "refund issued", verdict: "unproven", standing: false, recordedAt: "2026-11-02T10:01:00Z" },
  ],
};

export const EFFECTS_SAMPLE = { deployment: "sample-deployment", page: PAGE, citing: CITING };
