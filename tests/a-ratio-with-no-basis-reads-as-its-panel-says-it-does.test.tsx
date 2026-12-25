// @vitest-environment jsdom
/**
 * The executive summary and the operational roll-up each open by saying how a
 * ratio with no basis reads, and that is how it reads below.
 *
 * Both sentences promised a long dash. The figures have read "not known" since
 * every served ratio went through components/Rate.tsx ServedRate, so a reader
 * looking for the dash found none and had no word for what they did find.
 */
import { afterEach, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";

import { ExecutiveSummaryPanel, OperationalAssurancePanel } from "@/pages/Assurance";

afterEach(cleanup);

const DECISION = { decision: null, decisionLabel: null };
const REMEDIATION = { open: 0, resolved: 0, wontFix: 0, byState: {}, statesReached: [], eventCount: 0, resolutionRatio: null };

const EXECUTIVE = {
  system: { name: "checkout", uuid: "dep", environment: "production", environmentLabel: "Production" },
  decision: DECISION,
  assetCoverage: {
    totalAssets: 0, classified: 0, managed: 0, unknown: 0, shadow: 0, highRisk: 0, byClassification: {},
    coverageRatio: null, managedRatio: null,
  },
  evidence: { byClass: {}, independentlyEvidenced: 0, unverified: 0, findingCount: 0 },
  findings: { total: 0, active: 0, resolved: 0, activeBySeverity: {}, worstActiveSeverity: null },
  remediation: REMEDIATION,
  assessments: {
    compliance: { controlsWithActiveFindings: 0, worstSeverity: null },
    businessImpact: { dimensionsWithActiveExposure: 0, worstExposureBand: null },
    capabilities: { highRisk: 0, shadow: 0 },
    boundary: { declared: false, violations: 0, unknowns: 0, shadowDestinations: 0 },
    vendors: { vendors: 0, gaps: 0, worstPostureBand: null, independentlyEvidenced: 0, vendorAsserted: 0 },
  },
  posture: "unknown", assuranceMaturity: "unknown",
};
const OPERATIONAL = {
  system: EXECUTIVE.system,
  decision: DECISION,
  evidenceFreshness: { total: 0, current: 0, stale: 0, ttlDays: 90, freshnessRatio: null },
  changeBacklog: { total: 0, new: 0, recurring: 0, cleared: 0, byStatus: {}, needsReassessment: 0, needsReassessmentRatio: null },
  remediation: REMEDIATION,
  readiness: "stale",
  summary: {},
};

function mount(path: string, data: unknown, ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  client.setQueryData([`/api/assurance/deployments/dep/${path}`], data);
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe("a ratio with no basis to compute", () => {
  for (const [name, path, data, ui] of [
    ["the executive summary", "executive-summary", EXECUTIVE, <ExecutiveSummaryPanel deploymentUuid="dep" />],
    ["the operational roll-up", "operational-assurance", OPERATIONAL, <OperationalAssurancePanel deploymentUuid="dep" />],
  ] as const) {
    it(`${name}: reads as the words its opening sentence gives`, () => {
      mount(path, data, ui);
      const lead = screen.getByText(/a ratio with no basis to compute/i).textContent ?? "";
      const promised = lead.match(/reads as “([^”]+)”/)?.[1];
      expect(promised, lead).toBeTruthy();
      const figures = Array.from(document.querySelectorAll("[data-rate-figure]"), (one) => one.textContent);
      expect(figures.length).toBeGreaterThan(0);
      expect(new Set(figures)).toEqual(new Set([promised]));
    });
  }
});
