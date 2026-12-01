// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";

import { ClaimsPanel } from "@/pages/Assurance";
import { claimGone, standingReasonWords, standingView } from "@/lib/claimStanding";
import { lintMicrocopy } from "@shared/persona-lint";
import { HOSTILE, standing } from "./helpers/repair-and-standing";

/**
 * A claim's standing on the deployment's claims list (athena-backend #248;
 * lib/claimStanding.ts, ClaimsPanel in pages/Assurance.tsx):
 *
 *   - withdrawn and superseded claims are drawn as that, with why (a route changed,
 *     it rests on a corrected claim, a person revoked it), show no strength, and are
 *     in no count on the page;
 *   - narrowed says what it still holds for;
 *   - a claim with no standing served (absent, or null) is drawn as before with
 *     "standing not served", never as current;
 *   - a standing this console does not know is not known, with the word;
 *   - every reason the backend served is drawn as text; the page's own words lint clean.
 */

afterEach(cleanup);

const KEY = "/api/assurance/deployments/dep/assurance-claims";
const RETESTS_KEY = ["/api/assurance/deployments/dep/retest-requirements", {}];

function claim(uuid: string, over: Record<string, unknown> = {}) {
  return {
    uuid, deploymentUuid: "dep", assetUuid: null, assetName: null, claimType: "data_boundary", claimTypeLabel: `Data boundary (${uuid})`,
    statement: "Customer data stays in-region.", fingerprint: `fp-${uuid}`, systemFingerprint: "sys", policyVersion: "v1",
    environment: "prod", environmentLabel: "Production", status: "supported", statusLabel: "Supported",
    evidenceClass: "observed", evidenceClassLabel: "Observed", confidence: 0.88, vendorAsserted: false, assessment: null,
    assessmentLabel: null, supportingSummary: "", contradictingSummary: "", invalidationConditions: [], supersededBy: null,
    humanOwner: null, receiptDigest: "", isStale: false, validFrom: null, validTo: null, verifiedAt: null, expiration: null,
    firstSeen: null, lastSeen: null, createdAt: null, updatedAt: null,
    ...over,
  };
}

function mount(rows: Array<{ uuid: string }>) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
      queryFn: async ({ queryKey }) => { throw new Error(`unexpected fetch for ${String(queryKey[0])}`); } } },
  });
  client.setQueryData([KEY], rows);
  client.setQueryData(RETESTS_KEY, []);
  render(<QueryClientProvider client={client}><ClaimsPanel deploymentUuid="dep" admin={false} /></QueryClientProvider>);
}

/** The claim row holding `uuid`. */
function row(uuid: string): HTMLElement {
  const label = screen.getByText(`Data boundary (${uuid})`);
  return label.closest("li") as HTMLElement;
}
const said = (uuid: string, id: string) => within(row(uuid)).queryByTestId(id)?.textContent ?? null;

describe("a claim's standing", () => {
  it("draws a withdrawn claim as withdrawn, with why, and with no strength", () => {
    mount([
      claim("w1", { standing: standing({ standing: "withdrawn", reasons: ["route_changed:asset-1", "route_changed:asset-2"], narrowedTo: [] }) }),
      claim("w2", { standing: standing({ standing: "withdrawn", reasons: ["rests_on:claim-7"], restsOn: ["claim-7"] }) }),
      claim("w3", { status: "revoked", statusLabel: "Revoked", standing: standing({ standing: "withdrawn", reasons: ["revoked"] }) }),
    ]);
    expect(said("w1", "text-claim-standing")).toBe("Withdrawn: it supports nothing and is counted nowhere");
    expect(said("w1", "text-claim-standing-why")).toBe(
      "Why: the route of asset-1, which it ran on, has changedWhy: the route of asset-2, which it ran on, has changed",
    );
    expect(said("w2", "text-claim-standing-why")).toBe("Why: it rests on claim-7, which is corrected or withdrawn since");
    expect(said("w3", "text-claim-standing-why")).toBe("Why: a person revoked it");
    // Its status still reads supported; its strength is not shown.
    expect(said("w1", "text-claim-strength-value")).toBe("strength —");
    expect(within(row("w1")).getByTestId("text-claim-strength").getAttribute("title")).toBe("No strength: this claim is withdrawn, and supports nothing.");
  });

  it("draws a superseded claim as superseded, with no strength", () => {
    mount([claim("s1", { standing: standing({ standing: "superseded", reasons: ["superseded"] }) })]);
    expect(said("s1", "text-claim-standing")).toMatch(/^Superseded: a newer version replaces it; it supports nothing/);
    expect(said("s1", "text-claim-standing-why")).toBe("Why: a newer version of it replaces it");
    expect(said("s1", "text-claim-strength-value")).toBe("strength —");
  });

  it("says what a narrowed claim still holds for", () => {
    mount([
      claim("n1", { standing: standing({ standing: "narrowed", reasons: ["route_changed:asset-2", "not_run_on:asset-3"], narrowedTo: ["asset-1"] }) }),
      claim("n2", { standing: standing({ standing: "narrowed", reasons: ["rests_on_narrowed:claim-4"], narrowedTo: null }) }),
    ]);
    expect(said("n1", "text-claim-standing")).toBe("Narrowed");
    expect(said("n1", "text-claim-standing-holds-for")).toBe("It still holds for: asset-1.");
    expect(said("n1", "text-claim-standing-why")).toBe(
      "Why: the route of asset-2, which it ran on, has changedWhy: asset-3 now serves, and it never ran on it",
    );
    expect(said("n2", "text-claim-standing-holds-for")).toBe("What it still holds for is not served.");
    expect(said("n2", "text-claim-standing-why")).toBe("Why: it rests on claim-4, which is narrowed");
    // A narrowed claim still counts and keeps its strength.
    expect(said("n1", "text-claim-strength-value")).toBe("strength 0.88");
  });

  it("draws a claim with no standing served as before, with 'standing not served', never as current", () => {
    mount([claim("old"), claim("nul", { standing: null }), claim("cur", { standing: standing() })]);
    for (const uuid of ["old", "nul"]) {
      expect(said(uuid, "text-claim-standing")).toBe("Standing not served");
      expect(row(uuid).textContent).not.toMatch(/current/i);
      expect(said(uuid, "text-claim-strength-value")).toBe("strength 0.88");
    }
    expect(said("cur", "text-claim-standing")).toBe("Standing: current");
  });

  it("draws a standing it does not know as not known, with the word", () => {
    mount([claim("u1", { standing: standing({ standing: "dormant" }) }), claim("u2", { standing: standing({ standing: null }) })]);
    expect(said("u1", "text-claim-standing")).toBe(`Standing not known: "dormant" is not one this console knows`);
    expect(said("u2", "text-claim-standing")).toMatch(/^Standing not known/);
    expect(claimGone(standing({ standing: "dormant" }))).toBe(false);
  });

  it("says a reason it does not know as served, and an unreadable provenance as not readable", () => {
    expect(standingReasonWords("frozen_by:ops")).toBe(`"frozen_by:ops"`);
    expect(standingReasonWords("rests_on_cycle")).toBe("what it rests on cannot be read (cycle)");
  });

  it("draws every reason and asset name the backend served as text", () => {
    mount([claim("h1", { standing: standing({ standing: "narrowed", reasons: [`route_changed:${HOSTILE}`, HOSTILE], narrowedTo: [HOSTILE] }) })]);
    const li = row("h1");
    expect(li.querySelector("img, script, iframe")).toBeNull();
    expect(said("h1", "text-claim-standing-holds-for")).toBe(`It still holds for: ${HOSTILE}.`);
    expect(said("h1", "text-claim-standing-why")).toContain(HOSTILE);
    expect(li.querySelectorAll("[data-hidden-char]").length).toBeGreaterThanOrEqual(6);
  });

  it("says nothing the copy rules refuse, for any standing", () => {
    const reasons = ["route_changed:a", "not_run_on:b", "rests_on:c", "rests_on_narrowed:d", "rests_on_cycle", "revoked", "superseded", "odd"];
    for (const one of ["current", "narrowed", "withdrawn", "superseded", "dormant", null]) {
      for (const narrowedTo of [null, [], ["asset-1"]]) {
        const view = standingView(standing({ standing: one, reasons, narrowedTo }));
        for (const text of [view.words, view.holdsFor ?? "", ...view.why]) expect(lintMicrocopy(text), text).toEqual([]);
      }
    }
    expect(lintMicrocopy(standingView(undefined).words)).toEqual([]);
  });
});
