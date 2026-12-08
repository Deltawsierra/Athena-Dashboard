// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";

import { DecisionSupportPanel } from "@/pages/Assurance";
import { ReleaseGateView } from "@/components/authority/ReleaseGate";
import type { DecisionSupport } from "@/components/authority/types";
import { lintMicrocopy } from "@shared/persona-lint";
import { HOSTILE } from "./helpers/repair-and-standing";

/**
 * The decision's note and its claims as served since athena-backend #248
 * (components/DecisionClaimStanding.tsx; the Assurance page's decision-support panel
 * and the Authority release gate):
 *
 *   - the note is the backend's sentence, drawn as served;
 *   - a supporting claim the backend marked narrowed is marked narrowed;
 *   - the withdrawn count is shown where served, and said where it cannot be read;
 *   - no number on either view includes a withdrawn claim this console could tell
 *     apart: the decision panel computes no count of claims, and where the release
 *     gate counts the claims the backend lists (contradicted, stale, unknown), each
 *     of them says its standing as served since #250, or that none was served
 *     (this replaced the count's caveat that it may include a withdrawn one);
 *   - a decision with no withdrawn claim draws what it drew before.
 */

afterEach(cleanup);

const brief = (uuid: string, over: Record<string, unknown> = {}) => ({ uuid, claimType: "data_boundary", status: "supported", statement: `claim ${uuid}`, ...over });

const NOTE = "Ready, and supported by no current assurance claim: 1 current claim version(s) left out as withdrawn, none counted.";

function decision(claims: Record<string, unknown>, note = NOTE) {
  return {
    decision: "ready", decisionLabel: "Ready", revision: 4, fromFindings: "ready", claimCap: null, coverageCap: null,
    acceptedRiskCap: null, policyVersion: null, composition: null, paused: false, note,
    claims: {
      hasClaims: true, retestPending: false, contradicted: [], stale: [], unknown: [], supporting: [],
      supersededToolContracts: [], authorityChainsBroken: [], authorityChainsUnproven: [], authorityChainsMissing: [], effectClassesUnknown: [],
      ...claims,
    },
  };
}

function panel(answer: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity,
    queryFn: async ({ queryKey }) => { throw new Error(`unexpected ${String(queryKey[0])}`); } } } });
  client.setQueryData(["/api/assurance/deployments/dep-1/decision-support"], answer);
  return render(<QueryClientProvider client={client}><DecisionSupportPanel deploymentUuid="dep-1" /></QueryClientProvider>);
}

describe("the decision-support panel", () => {
  it("draws the note as served, marks a narrowed supporting claim, and shows the withdrawn count", () => {
    panel(decision({
      supporting: [brief("c-1"), brief("c-2", { standing: "narrowed" })],
      withdrawnNotCounted: 2,
    }));
    expect(screen.getByTestId("decision-support-note").textContent).toBe(NOTE);
    const supporting = screen.getByTestId("decision-claims-supporting");
    const rows = Array.from(supporting.querySelectorAll("li"));
    expect(rows[0].textContent).toBe("data_boundary — claim c-1");
    expect(within(rows[1]).getByTestId("decision-supporting-standing").textContent).toBe("· narrowed: it holds for only part of what it ran on");
    expect(screen.getByTestId("decision-withdrawn-not-counted").textContent).toBe(
      "2 current claim versions left out as withdrawn: they support nothing, and the backend counts them in no support for this decision.",
    );
  });

  it("says a withdrawn count it cannot read is not known, never 0", () => {
    panel(decision({ withdrawnNotCounted: null }));
    expect(screen.getByTestId("decision-withdrawn-not-counted").textContent).toMatch(/how many there are is not known/);
  });

  it("draws a standing word it does not know as not known, with the word", () => {
    panel(decision({ supporting: [brief("c-1", { standing: HOSTILE })] }));
    const mark = screen.getByTestId("decision-supporting-standing");
    expect(mark.textContent).toBe(`· standing not known: "${HOSTILE}"`);
    expect(mark.querySelector("img, script")).toBeNull();
  });

  it("draws no number of its own: every digit on it is in the backend's note or its withdrawn count", () => {
    const { container } = panel(decision({ supporting: [brief("a"), brief("b", { standing: "narrowed" })], withdrawnNotCounted: 3 }, "Ready."));
    const digits = (container.textContent ?? "").match(/\d+/g) ?? [];
    expect(digits).toEqual(["3"]);
  });

  it("draws what it drew before where the backend served neither", () => {
    panel(decision({ supporting: [brief("c-1")] }, "Ready, and supported by 1 current assurance claim(s)."));
    expect(screen.queryByTestId("decision-withdrawn-not-counted")).toBeNull();
    expect(screen.queryByTestId("decision-supporting-standing")).toBeNull();
  });
});

describe("the release gate", () => {
  const gate = (claims: Record<string, unknown>) => render(<ReleaseGateView data={decision(claims) as unknown as DecisionSupport} />);

  it("shows the withdrawn count, and each claim it counts says its standing or that none was served", () => {
    gate({
      contradicted: [brief("c-1", { status: "contradicted", standing: "withdrawn" })],
      stale: [brief("c-2", { status: "stale" })],
      withdrawnNotCounted: 1,
    });
    expect(screen.getByTestId("decision-note").textContent).toBe(NOTE);
    expect(screen.getByTestId("decision-withdrawn-not-counted").textContent).toBe(
      "1 current claim version left out as withdrawn: it supports nothing, and the backend counts it in no support for this decision.",
    );
    expect(within(screen.getByTestId("claims-contradicted")).getByTestId("decision-claim-standing").textContent).toBe(
      "· withdrawn: it supports nothing, and the backend counts it in no support for this decision",
    );
    expect(within(screen.getByTestId("claims-stale")).getByTestId("decision-claim-standing").textContent).toBe("· standing not served");
    expect(screen.queryByTestId("claims-contradicted-caveat")).toBeNull();
    expect(screen.queryByTestId("claims-stale-caveat")).toBeNull();
  });

  it("says nothing more where the backend served no withdrawn count", () => {
    gate({ contradicted: [brief("c-1", { status: "contradicted" })] });
    expect(screen.queryByTestId("decision-withdrawn-not-counted")).toBeNull();
    expect(screen.getByTestId("decision-claim-standing").textContent).toBe("· standing not served");
  });

  it("says a withdrawn count it cannot read is not known, and still marks each claim", () => {
    gate({ contradicted: [brief("c-1", { status: "contradicted" })], withdrawnNotCounted: null });
    expect(screen.getByTestId("decision-withdrawn-not-counted").textContent).toMatch(/how many there are is not known/);
    expect(screen.getByTestId("decision-claim-standing").textContent).toBe("· standing not served");
  });
});

describe("the words", () => {
  it("say nothing the copy rules refuse", () => {
    for (const count of [0, 1, 2, null]) {
      panel(decision({ supporting: [brief("a", { standing: "narrowed" }), brief("b", { standing: "odd" })], withdrawnNotCounted: count }, ""));
      const texts = [screen.getByTestId("decision-withdrawn-not-counted").textContent ?? "",
        ...screen.getAllByTestId("decision-supporting-standing").map((one) => one.textContent ?? "")];
      for (const text of texts) expect(lintMicrocopy(text), text).toEqual([]);
      cleanup();
    }
  });
});
