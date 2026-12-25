// @vitest-environment jsdom
/**
 * A change to an unknown's disposition reads again every assurance view
 * computed from it, not only the list of unknowns.
 *
 * The page asked again for `/api/assurance/unknowns` alone, so a panel already
 * on screen, computed from the same record, went on showing the reading from
 * before the change until something else refreshed it. Every other change on
 * the page refreshes them (`invalidateAssuranceComputed`), the deployments list
 * and its decision with them.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import Assurance, { OperationalAssurancePanel } from "@/pages/Assurance";
import { queryClient } from "@/lib/queryClient";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  queryClient.clear();
});

const PANEL = "/api/assurance/deployments/dep/operational-assurance";
const OPERATIONAL = {
  system: { name: "Claims assistant", uuid: "dep", environment: "production", environmentLabel: "Production" },
  decision: { decision: "needs_more_evidence", decisionLabel: "Requires additional evidence" },
  evidenceFreshness: { total: 0, current: 0, stale: 0, ttlDays: 90, freshnessRatio: null },
  changeBacklog: { total: 0, new: 0, recurring: 0, cleared: 0, byStatus: {}, needsReassessment: 0, needsReassessmentRatio: null },
  remediation: { open: 0, resolved: 0, wontFix: 0, byState: {}, statesReached: [], eventCount: 0, resolutionRatio: null },
  readiness: "stale",
  summary: {
    totalFindings: 0, currentEvidence: 0, staleEvidence: 0, freshnessRatio: null, needsReassessment: 0,
    needsReassessmentRatio: null, openRemediation: 0, resolvedRemediation: 0, decision: "needs_more_evidence", readiness: "stale",
  },
};
const unknown = (status: string) => ({
  uuid: "u-1", deploymentUuid: "dep", question: "Where are prompts stored?", whyItMatters: "", evidenceNeeded: "",
  deploymentImpact: "high", impactLabel: "High", status, statusLabel: status, source: "scan", reviewBy: null,
});

describe("a change to an unknown's disposition", () => {
  it("asks again for the computed panels on screen and for the deployments list", async () => {
    const asked: string[] = [];
    let status = "open";
    const answers: Record<string, () => unknown> = {
      "/api/assurance/status": () => ({ configured: true, reachable: true, authorized: true, url: null, detail: "" }),
      "/api/assurance/deployments": () => [{
        uuid: "dep", name: "Claims assistant", environment: "production", decision: "needs_more_evidence",
        decisionLabel: "Requires additional evidence", findingCount: 0, updatedAt: null,
      }],
      "/api/assurance/findings": () => [],
      "/api/assurance/unknowns": () => [unknown(status)],
      "/api/assurance/assets": () => [],
      "/api/assurance/providers": () => [],
      "/api/users/assignable": () => [],
      [PANEL]: () => OPERATIONAL,
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      asked.push(`${method} ${url}`);
      if (method === "PATCH") {
        status = (JSON.parse(String(init?.body)) as { status: string }).status;
        return new Response(JSON.stringify(unknown(status)), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const answer = answers[String(url)];
      return new Response(JSON.stringify(answer ? answer() : { message: "not served here" }), {
        status: answer ? 200 : 404, headers: { "Content-Type": "application/json" },
      });
    }));
    const reads = (url: string) => asked.filter((one) => one === `GET ${url}`).length;

    render(
      <QueryClientProvider client={queryClient}>
        <OperationalAssurancePanel deploymentUuid="dep" />
        <Assurance admin />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /list/i }));
    const control = await screen.findByLabelText("Disposition") as HTMLSelectElement;
    await waitFor(() => expect(reads(PANEL)).toBe(1));
    const listReads = reads("/api/assurance/deployments");

    await act(async () => { fireEvent.change(control, { target: { value: "resolved" } }); });
    await waitFor(() => expect(asked).toContain("PATCH /api/assurance/unknowns/u-1"));
    await waitFor(() => expect(reads("/api/assurance/unknowns")).toBe(2));
    await waitFor(() => expect(reads(PANEL), "the computed panel is read again").toBe(2));
    expect(reads("/api/assurance/deployments")).toBe(listReads + 1);
  });
});
