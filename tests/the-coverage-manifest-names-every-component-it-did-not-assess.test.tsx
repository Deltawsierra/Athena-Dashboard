// @vitest-environment jsdom
/**
 * The coverage panel names the components behind its counts: the ones declared
 * and never observed, declared and never assessed, high risk and never
 * assessed, and every one never assessed.
 *
 * The server sends the four lists (server/assurance.ts
 * mapCoverageManifest). The panel drew "Expected 3 · Observed 2 · Assessed 1"
 * and not which component was missing, so a reader told of a gap could not see
 * what it was. A list with a row that could not be read is not said to be
 * empty: the panel's own unread-rows line covers it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";

import { CoverageManifestPanel } from "@/pages/Assurance";

afterEach(cleanup);

const row = (name: string, kindLabel: string, identifier = "") => ({ kind: "x", kindLabel, name, identifier });

const MANIFEST = {
  expected: 3, observed: 2, assessed: 1, verdict: "incomplete", complete: false, criticalGap: true, hasDeclaredBaseline: true,
  checks: {
    reported: false, complete: null, total: null, performed: null, notPerformed: [], degraded: [], unmeasured: [],
    limitations: {}, notes: [], reportedAt: null, summary: "",
  },
  neverObserved: [row("billing-gateway", "Gateway")],
  declaredButUnassessed: [row("claims-model", "Model", "model:claims-7b")],
  highRiskUnassessed: [row("payout-tool", "Tool", "tool:payout")],
  unassessed: [row("claims-model", "Model", "model:claims-7b"), row("payout-tool", "Tool", "tool:payout")],
  summary: "",
};

function mount(manifest: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  client.setQueryData(["/api/assurance/deployments/dep/coverage-manifest"], manifest);
  render(<QueryClientProvider client={client}><CoverageManifestPanel deploymentUuid="dep" /></QueryClientProvider>);
}

describe("the components a coverage manifest did not assess", () => {
  it("draws each list under its own words, each component by name, kind and identifier", () => {
    mount(MANIFEST);
    for (const [list, heading, names] of [
      ["neverObserved", "Declared, never observed", ["billing-gateway · Gateway"]],
      ["declaredButUnassessed", "Declared, never assessed", ["claims-model · Model"]],
      ["highRiskUnassessed", "High risk, never assessed", ["payout-tool · Tool"]],
      ["unassessed", "All components never assessed", ["claims-model · Model", "payout-tool · Tool"]],
    ] as const) {
      const drawn = screen.getByTestId(`coverage-entities-${list}`);
      expect(drawn.textContent, list).toContain(heading);
      const items = within(drawn).getAllByRole("listitem").map((item) => item.textContent ?? "");
      expect(items, list).toHaveLength(names.length);
      names.forEach((name, i) => expect(items[i], list).toContain(name));
    }
    expect(within(screen.getByTestId("coverage-entities-highRiskUnassessed")).getByText("tool:payout")).toBeTruthy();
  });

  it("says a component served with no name has none, rather than drawing an empty row", () => {
    mount({ ...MANIFEST, unassessed: [row("", "Agent")] });
    expect(within(screen.getByTestId("coverage-entities-unassessed")).getByRole("listitem").textContent).toContain("name not served");
  });

  it("draws no heading for a list with nothing in it, and claims nothing of it", () => {
    mount({ ...MANIFEST, neverObserved: [], declaredButUnassessed: [], highRiskUnassessed: [], unassessed: [] });
    expect(document.querySelectorAll("[data-testid^='coverage-entities-']")).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/everything was assessed|nothing missing/i);
  });
});
