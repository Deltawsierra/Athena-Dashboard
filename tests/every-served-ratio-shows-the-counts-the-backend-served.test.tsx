// @vitest-environment jsdom
/**
 * Every assurance ratio Athena-Backend serves has, since #249, a `<name>_basis`
 * beside it: `{numerator, denominator, unknown, why}` (assurance/roi.py
 * `ratio_basis`). The console drew each ratio with "its counts are not served". Now:
 *
 *   - the counts are drawn beside the backend's figure ("3 of 4"), never used to
 *     recompute it;
 *   - `unknown` is drawn where it is not 0 (and "not known" where it is not a count,
 *     never 0);
 *   - `why` is drawn where the ratio is null;
 *   - a basis not served (an older backend) still says "its counts are not served",
 *     and one served in a shape that cannot be read says "its counts could not be read".
 *
 * shared/ratio-basis.ts reads the basis; server/assurance.ts carries it on the
 * executive summary and the operational roll-up, only where served.
 */
import { afterEach, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

import { ServedRate } from "@/components/Rate";
import { COUNTS_NOT_SERVED, COUNTS_UNREADABLE, NOT_KNOWN_RATE, servedBasisWords } from "@/lib/rate";
import { OperationalAssurancePanel } from "@/pages/Assurance";
import { ratioBasisOf, basisBeside } from "@shared/ratio-basis";

afterEach(cleanup);

const NO_FINDINGS = "no_findings: the deployment has no findings, so there is nothing to divide by";

describe("a served basis, read (shared/ratio-basis.ts)", () => {
  it("carries each count only where it is a count, never as 0", () => {
    expect(ratioBasisOf({ numerator: 3, denominator: 4, unknown: 1, why: null })).toEqual({ numerator: 3, denominator: 4, unknown: 1, why: null });
    expect(ratioBasisOf({ numerator: "3", denominator: -1, unknown: 1.5, why: "" })).toEqual({ numerator: null, denominator: null, unknown: null, why: null });
    for (const raw of [null, "3 of 4", 7, [3, 4]]) expect(ratioBasisOf(raw)).toBeNull();
  });

  it("is beside its ratio only where served", () => {
    expect(basisBeside({}, "x_basis", "xBasis")).toEqual({});
    expect(basisBeside({ x_basis: null }, "x_basis", "xBasis")).toEqual({ xBasis: null });
  });
});

describe("a served ratio, drawn with its served counts", () => {
  it("draws the backend's figure with its counts, and no unknown where it is 0", () => {
    render(<ServedRate ratio={0.75} of="assets classified" basis={{ numerator: 3, denominator: 4, unknown: 0, why: null }} testId="s" />);
    const rate = screen.getByTestId("s");
    expect(rate.querySelector("[data-rate-figure]")?.textContent).toBe("75%");
    expect(rate.querySelector("[data-rate-counts]")?.textContent).toBe("(3 of 4)");
    expect(rate.getAttribute("data-rate-basis")).toBe("served");
    expect(rate.textContent).not.toContain(COUNTS_NOT_SERVED);
    expect(rate.getAttribute("aria-label")).toBe("75% assets classified, as the backend served it; 3 of 4");
  });

  it("draws how many are not known where that is not 0, and never recomputes the figure from the counts", () => {
    render(<ServedRate ratio={0.5} of="resolved in workflow" basis={{ numerator: 3, denominator: 4, unknown: 2, why: null }} testId="s" />);
    const rate = screen.getByTestId("s");
    expect(rate.querySelector("[data-rate-figure]")?.textContent).toBe("50%");
    expect(rate.querySelector("[data-rate-counts]")?.textContent).toBe("(3 of 4 · 2 not known)");
  });

  it("draws why a null ratio is null, and reads it not known, never 0%", () => {
    render(<ServedRate ratio={null} of="resolved in workflow" basis={{ numerator: 0, denominator: 0, unknown: 0, why: NO_FINDINGS }} testId="s" />);
    const rate = screen.getByTestId("s");
    expect(rate.querySelector("[data-rate-figure]")?.textContent).toBe(NOT_KNOWN_RATE);
    expect(rate.textContent).not.toMatch(/\d%/);
    expect(rate.querySelector("[data-rate-counts]")?.textContent).toBe(`(0 of 0 · ${NO_FINDINGS})`);
  });

  it("says a count it cannot read is not known, never 0", () => {
    expect(servedBasisWords(0.5, { numerator: null, denominator: 4, unknown: null, why: null })).toEqual({
      counts: `${NOT_KNOWN_RATE} of 4`, unknown: "count of unknowns not known", why: null,
    });
    // The why is the null ratio's; beside a figure it is not drawn.
    expect(servedBasisWords(0.5, { numerator: 2, denominator: 4, unknown: 0, why: NO_FINDINGS }).why).toBeNull();
  });

  it("still says the counts are not served by a backend that serves none, and says an unreadable basis is unreadable", () => {
    render(<ServedRate ratio={0.5} of="assets classified" testId="old" />);
    expect(screen.getByTestId("old").textContent).toContain(COUNTS_NOT_SERVED);
    expect(screen.getByTestId("old").getAttribute("data-rate-basis")).toBe("not-served");
    render(<ServedRate ratio={0.5} of="assets classified" basis={null} testId="bad" />);
    expect(screen.getByTestId("bad").textContent).toContain(COUNTS_UNREADABLE);
    expect(screen.getByTestId("bad").textContent).not.toMatch(/\b0 of\b/);
  });
});

describe("the operational roll-up draws each ratio with the counts served beside it", () => {
  it("evidence freshness and the change backlog", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(["/api/assurance/deployments/dep/operational-assurance"], {
      system: { name: "s", uuid: "dep", environment: "prod", environmentLabel: "Production" },
      decision: { decision: null, decisionLabel: null },
      evidenceFreshness: {
        total: 4, current: 3, stale: 1, ttlDays: 30, freshnessRatio: 0.75,
        freshnessRatioBasis: { numerator: 3, denominator: 4, unknown: 1, why: null },
      },
      changeBacklog: {
        total: 0, new: 0, recurring: 0, cleared: 0, byStatus: {}, needsReassessment: 0, needsReassessmentRatio: null,
        needsReassessmentRatioBasis: { numerator: 0, denominator: 0, unknown: 0, why: NO_FINDINGS },
      },
      remediation: { open: 0, resolved: 0, wontFix: 0, byState: {}, statesReached: [], eventCount: 0, resolutionRatio: null },
      readiness: "stale",
      summary: {
        totalFindings: 4, currentEvidence: 3, staleEvidence: 1, freshnessRatio: 0.75, needsReassessment: 0,
        needsReassessmentRatio: null, openRemediation: 0, resolvedRemediation: 0, decision: null, readiness: "stale",
      },
    });
    render(
      <QueryClientProvider client={client}>
        <OperationalAssurancePanel deploymentUuid="dep" />
      </QueryClientProvider>,
    );
    const rates = Array.from(document.querySelectorAll('[data-rate="served"]'));
    const said = rates.map((r) => r.querySelector("[data-rate-counts]")?.textContent);
    expect(said).toContain("(3 of 4 · 1 not known)");
    expect(said).toContain(`(0 of 0 · ${NO_FINDINGS})`);
    // The remediation ratio carries no basis in this answer: it says so.
    expect(said).toContain(`(${COUNTS_NOT_SERVED})`);
  });
});
