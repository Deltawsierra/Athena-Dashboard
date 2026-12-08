// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";

import { DecisionSupportPanel, RevalidationPlanPanel } from "@/pages/Assurance";
import { ReleaseGateView } from "@/components/authority/ReleaseGate";
import { holdingStandingWords } from "@/components/DecisionClaimStanding";
import type { DecisionSupport } from "@/components/authority/types";
import { lintMicrocopy } from "@shared/persona-lint";
import { HOSTILE } from "./helpers/repair-and-standing";

/**
 * What Athena-Backend serves since #250 (master 5f42643), read from its code:
 *
 *   - assurance/decision.py `_standing_brief`: a contradicted, stale or unknown claim
 *     on the decision carries `standing` (withdrawn, narrowed or superseded) where it
 *     does not stand plain current, and nothing where it does;
 *   - assurance/revalidation.py: the plan's summary carries `withdrawn_not_counted`
 *     only where there are any.
 *
 * Each claim that holds the decision says its standing as served; one served with no
 * standing says "standing not served" and is never drawn as current; a word this
 * console does not know is drawn as itself. The plan's count is drawn where served,
 * said where it cannot be read, and nothing (never 0) where it is absent.
 */

afterEach(cleanup);

const brief = (uuid: string, over: Record<string, unknown> = {}) => ({ uuid, claimType: "data_boundary", status: "contradicted", statement: `claim ${uuid}`, ...over });

function decision(claims: Record<string, unknown>) {
  return {
    decision: "needs_remediation", decisionLabel: "Needs remediation", revision: 2, fromFindings: "ready", claimCap: "needs_remediation",
    coverageCap: null, acceptedRiskCap: null, policyVersion: null, composition: null, paused: false, note: "Held by claims.",
    claims: {
      hasClaims: true, retestPending: false, contradicted: [], stale: [], unknown: [], supporting: [],
      supersededToolContracts: [], authorityChainsBroken: [], authorityChainsUnproven: [], authorityChainsMissing: [], effectClassesUnknown: [],
      ...claims,
    },
  };
}

function plan(summary: Record<string, unknown>) {
  return {
    deploymentUuid: "dep-1", systemFingerprint: "f".repeat(64), recomputeAction: "POST", required: [], outstandingUnknowns: [], stillCurrent: [],
    note: "No claim needs revalidation.", summary: { required: 0, stillCurrent: 2, outstandingUnknowns: 0, ...summary },
  };
}

function mount(key: string, answer: unknown, node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity,
    queryFn: async ({ queryKey }) => { throw new Error(`unexpected ${String(queryKey[0])}`); } } } });
  client.setQueryData([key], answer);
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

const marks = (testId: string) =>
  within(screen.getByTestId(testId)).getAllByTestId("decision-claim-standing").map((one) => [one.getAttribute("data-standing"), one.textContent]);

describe("the decision-support panel", () => {
  it("says each holding claim's standing as served, and 'standing not served' where none was", () => {
    mount("/api/assurance/deployments/dep-1/decision-support", decision({
      contradicted: [brief("c-1", { standing: "withdrawn" }), brief("c-2")],
      stale: [brief("c-3", { status: "stale", standing: "superseded" })],
      unknown: [brief("c-4", { status: "unknown", standing: "narrowed" }), brief("c-5", { status: "unknown", standing: HOSTILE })],
    }), <DecisionSupportPanel deploymentUuid="dep-1" />);
    expect(marks("decision-claims-contradicted")).toEqual([
      ["withdrawn", "· withdrawn: it supports nothing, and the backend counts it in no support for this decision"],
      ["", "· standing not served"],
    ]);
    expect(marks("decision-claims-stale")).toEqual([["superseded", "· superseded: a newer version replaces it, and it supports nothing"]]);
    expect(marks("decision-claims-unknown")).toEqual([
      ["narrowed", "· narrowed: it holds for only part of what it ran on"],
      [HOSTILE, `· standing not known: "${HOSTILE}"`],
    ]);
    expect(screen.getByTestId("decision-claims-unknown").querySelector("img, script")).toBeNull();
  });
});

describe("the release gate", () => {
  it("says each counted claim's standing, with no caveat on the count", () => {
    render(<ReleaseGateView data={decision({
      contradicted: [brief("c-1", { standing: "withdrawn" })],
      stale: [brief("c-2", { status: "stale" })],
      unknown: [brief("c-3", { status: "unknown", standing: "narrowed" })],
      withdrawnNotCounted: 1,
    }) as unknown as DecisionSupport} />);
    expect(marks("claims-contradicted")).toEqual([
      ["withdrawn", "· withdrawn: it supports nothing, and the backend counts it in no support for this decision"],
    ]);
    expect(marks("claims-stale")).toEqual([
      ["", "· standing not served"],
      ["narrowed", "· narrowed: it holds for only part of what it ran on"],
    ]);
    expect(screen.queryByTestId("claims-contradicted-caveat")).toBeNull();
    expect(screen.queryByTestId("claims-stale-caveat")).toBeNull();
  });
});

describe("the revalidation plan", () => {
  const show = (summary: Record<string, unknown>) =>
    mount("/api/assurance/deployments/dep-1/revalidation-plan", plan(summary), <RevalidationPlanPanel deploymentUuid="dep-1" />);

  it("shows the withdrawn count where served", () => {
    show({ withdrawnNotCounted: 1 });
    expect(screen.getByTestId("revalidation-withdrawn-not-counted").textContent).toBe(
      "1 claim version supported or verified on its row is left out of still current as withdrawn: what it ran on no longer serves, or it rests on a claim corrected since.",
    );
    cleanup();
    show({ withdrawnNotCounted: 3 });
    expect(screen.getByTestId("revalidation-withdrawn-not-counted").textContent).toBe(
      "3 claim versions supported or verified on their rows are left out of still current as withdrawn: what they ran on no longer serves, or they rest on a claim corrected since.",
    );
  });

  it("says a count it cannot read is not known, never 0", () => {
    show({ withdrawnNotCounted: null });
    expect(screen.getByTestId("revalidation-withdrawn-not-counted").textContent).toBe(
      "A count of claims left out of still current as withdrawn was served in a shape this console cannot read: how many there are is not known.",
    );
  });

  it("draws nothing, and no 0, where the plan served no count", () => {
    const { container } = show({});
    expect(screen.queryByTestId("revalidation-withdrawn-not-counted")).toBeNull();
    expect(container.textContent).not.toMatch(/withdrawn/);
  });
});

describe("the words", () => {
  it("say nothing the copy rules refuse", () => {
    for (const standing of [undefined, "withdrawn", "superseded", "narrowed", "current", "odd"]) {
      expect(lintMicrocopy(holdingStandingWords(standing)), String(standing)).toEqual([]);
    }
    for (const count of [1, 2, null]) {
      mount("/api/assurance/deployments/dep-1/revalidation-plan", plan({ withdrawnNotCounted: count }), <RevalidationPlanPanel deploymentUuid="dep-1" />);
      const text = screen.getByTestId("revalidation-withdrawn-not-counted").textContent ?? "";
      expect(lintMicrocopy(text), text).toEqual([]);
      cleanup();
    }
  });
});
