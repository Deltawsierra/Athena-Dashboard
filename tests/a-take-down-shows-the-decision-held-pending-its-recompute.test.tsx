// @vitest-environment jsdom
/**
 * A claim's take-down (revoke, contradict) answers, since Athena-Backend #249, with
 * the decision it moved held pending its recompute. That is the normal answer, not
 * an error: the claims panel says "held at <decision>, pending its recompute", in
 * no failure tone, never shows the decision as it stood before the move, and reads
 * the decision again (the first publishing read recomputes it).
 *
 * Every other answer is said as what it is: a hold the backend could not make, and
 * an older backend's "not recomputed" (pending false), are failures; a recomputed
 * decision is said as recomputed; an answer with no decision fields is the move
 * alone; an answer whose fields do not fit together is not known.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ClaimsPanel } from "@/pages/Assurance";
import { queryClient } from "@/lib/queryClient";
import { decisionAfterMove, moveSaid } from "@/lib/claimMove";
import { lintMicrocopy } from "@shared/persona-lint";

const HELD_SENTENCE =
  "The take-down is committed and the decision is held at needs_more_evidence -- never ready, never better than it stood -- " +
  "pending its recompute, which the first read that publishes it makes.";
const REASSURANCE = /\b(secure|safe|clean|guaranteed)\b|!/i;

describe("what a move's answer says of the decision", () => {
  it("reads #249's take-down answer as held at its decision, pending its recompute, and not a failure", () => {
    const answer = { decisionRecomputed: false, decisionPendingRecompute: true, decision: "needs_more_evidence", decisionUnrecomputed: HELD_SENTENCE };
    expect(decisionAfterMove(answer)).toEqual({ kind: "held", decision: "needs_more_evidence", sentence: HELD_SENTENCE });
    const said = moveSaid(answer);
    expect(said.failure).toBe(false);
    expect(said.title).toBe("Claim moved; the decision is held pending its recompute");
    expect(said.description).toContain("Held at Requires additional evidence, pending its recompute.");
    expect(said.description).toContain("The decision is read again now");
    expect(said.description).not.toMatch(/could not|failed|error/i);
  });

  it("says a held decision the backend could not hold is a failure, and names no decision", () => {
    const said = moveSaid({ decisionRecomputed: false, decisionPendingRecompute: true, decision: null, decisionUnrecomputed: "could not be held (OperationalError)" });
    expect(decisionAfterMove({ decisionPendingRecompute: true, decision: null })).toEqual({ kind: "not_held", sentence: null });
    expect(said.failure).toBe(true);
    expect(said.title).toBe("Claim moved; the decision could not be held with it");
    expect(said.description).not.toMatch(/Held at/);
  });

  it("keeps an older backend's not-recomputed answer (pending false) a failure", () => {
    for (const pending of [false, undefined]) {
      const answer = { decisionRecomputed: false, decision: "needs_remediation", decisionUnrecomputed: "could not be recomputed (DatabaseError)", ...(pending === undefined ? {} : { decisionPendingRecompute: pending }) };
      expect(decisionAfterMove(answer).kind).toBe("not_recomputed");
      const said = moveSaid(answer);
      expect(said.failure).toBe(true);
      expect(said.title).toBe("Claim moved; the decision could not be recomputed");
    }
  });

  it("says a recomputed decision, the move alone where nothing is served, and not known where the fields do not fit", () => {
    expect(moveSaid({ decisionRecomputed: true, decision: "ready" })).toEqual({
      title: "Claim transitioned", description: "The decision was recomputed: Ready.", failure: false,
    });
    expect(moveSaid({})).toEqual({ title: "Claim transitioned", description: null, failure: false });
    expect(moveSaid(null)).toEqual({ title: "Claim transitioned", description: null, failure: false });
    for (const answer of [
      { decisionRecomputed: true, decisionPendingRecompute: true, decision: "ready" },
      { decisionRecomputed: null, decisionPendingRecompute: null, decision: null },
    ]) {
      expect(decisionAfterMove(answer).kind).toBe("not_known");
      expect(moveSaid(answer).failure).toBe(true);
      expect(moveSaid(answer).description).not.toMatch(/Ready|recomputed:/);
    }
  });

  it("writes no reassurance and passes the microcopy lint in every case", () => {
    for (const answer of [
      { decisionRecomputed: false, decisionPendingRecompute: true, decision: "needs_more_evidence", decisionUnrecomputed: HELD_SENTENCE },
      { decisionRecomputed: false, decisionPendingRecompute: true, decision: null },
      { decisionRecomputed: false, decision: null },
      { decisionRecomputed: true, decision: "ready" },
      { decisionRecomputed: null },
      {},
    ]) {
      const said = moveSaid(answer);
      const ours = [said.title, (said.description ?? "").replace(HELD_SENTENCE, "")].join(" ");
      expect(ours).not.toMatch(REASSURANCE);
      expect(lintMicrocopy(ours)).toEqual([]);
    }
  });
});

describe("the claims panel after a take-down", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    queryClient.clear();
  });

  const CLAIMS_URL = "/api/assurance/deployments/dep/assurance-claims";
  const RETESTS_URL = "/api/assurance/deployments/dep/retest-requirements";
  const DECISION_KEY = ["/api/assurance/deployments/dep/decision-support"];

  const claim = {
    uuid: "c1", deploymentUuid: "dep", assetUuid: null, assetName: null, claimType: "data_boundary", claimTypeLabel: "Data boundary",
    statement: "Customer data stays in-region.", fingerprint: "fp", systemFingerprint: "sys", policyVersion: "v1", environment: "prod",
    environmentLabel: "Production", status: "supported", statusLabel: "Supported", evidenceClass: "vendor_asserted",
    evidenceClassLabel: "Vendor asserted", confidence: 0.52, vendorAsserted: true, assessment: null, assessmentLabel: null,
    supportingSummary: "", contradictingSummary: "", invalidationConditions: [], supersededBy: null, humanOwner: null, receiptDigest: "",
    isStale: false, validFrom: null, validTo: null, verifiedAt: null, expiration: null, firstSeen: null, lastSeen: null, createdAt: null,
    updatedAt: null,
  };

  function backend(moveAnswer: unknown) {
    const asked: string[] = [];
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? "GET"} ${url}`);
      if (url === CLAIMS_URL) return Promise.resolve(json([claim]));
      if (url.startsWith(RETESTS_URL)) return Promise.resolve(json([]));
      if (url === "/api/assurance/claims/c1/transition") return Promise.resolve(json(moveAnswer));
      return Promise.resolve(json([]));
    });
    return asked;
  }

  async function revoke() {
    // The decision as read before the move: it must be read again, never shown as it stood.
    queryClient.setQueryData(DECISION_KEY, { decision: "ready" });
    render(
      <QueryClientProvider client={queryClient}>
        <ClaimsPanel deploymentUuid="dep" admin={true} />
      </QueryClientProvider>,
    );
    const li = await waitFor(() => screen.getByTestId("text-claim-strength").closest("li")!);
    fireEvent.click(within(li).getByRole("button", { expanded: false }));
    await act(async () => {
      fireEvent.change(within(li).getByRole("combobox", { name: "Move claim to" }), { target: { value: "revoked" } });
    });
    return screen.findByTestId("claim-move-decision");
  }

  it("says the decision is held at its decision, pending its recompute, in no failure tone, and reads the decision again", async () => {
    const asked = backend({
      status: "revoked", statusLabel: "Revoked", event: {},
      decisionRecomputed: false, decisionPendingRecompute: true, decision: "needs_more_evidence", decisionUnrecomputed: HELD_SENTENCE,
    });
    const note = await revoke();
    expect(asked).toContain("POST /api/assurance/claims/c1/transition");
    expect(note.getAttribute("data-failure")).toBe("false");
    expect(note.textContent).toContain("Held at Requires additional evidence, pending its recompute.");
    expect(note.textContent).not.toMatch(/\bReady\b/);
    expect(queryClient.getQueryState(DECISION_KEY)?.isInvalidated).toBe(true);
    await waitFor(() => expect(asked.filter((a) => a === `GET ${CLAIMS_URL}`).length).toBeGreaterThan(1));
  });

  it("says a hold the backend could not make as a failure", async () => {
    backend({ status: "revoked", statusLabel: "Revoked", event: {}, decisionRecomputed: false, decisionPendingRecompute: true, decision: null });
    const note = await revoke();
    expect(note.getAttribute("data-failure")).toBe("true");
    expect(note.textContent).toContain("the decision could not be held with it");
  });

  it("draws nothing about the decision for an answer that says nothing of it", async () => {
    backend({ status: "revoked", statusLabel: "Revoked", event: {} });
    queryClient.setQueryData(DECISION_KEY, { decision: "ready" });
    render(
      <QueryClientProvider client={queryClient}>
        <ClaimsPanel deploymentUuid="dep" admin={true} />
      </QueryClientProvider>,
    );
    const li = await waitFor(() => screen.getByTestId("text-claim-strength").closest("li")!);
    fireEvent.click(within(li).getByRole("button", { expanded: false }));
    await act(async () => {
      fireEvent.change(within(li).getByRole("combobox", { name: "Move claim to" }), { target: { value: "revoked" } });
    });
    await waitFor(() => expect(queryClient.getQueryState(DECISION_KEY)?.isInvalidated).toBe(true));
    expect(screen.queryByTestId("claim-move-decision")).toBeNull();
  });
});
