// @vitest-environment jsdom
/**
 * A remediation move served with no actor reads "actor not recorded", never
 * "system".
 *
 * Athena-Backend writes a move only for a signed-in person (assurance/
 * remediation.py), and keeps the move when that person's account is removed:
 * the actor is then null, which its model calls "no longer attributable"
 * (RemediationEvent.actor, SET_NULL). Nothing moves a finding by itself, so
 * "system" named an actor there never was.
 */
import { afterEach, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

import { RemediationDetailView } from "@/pages/Assurance";

afterEach(cleanup);

function moves(events: unknown[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  client.setQueryData(["/api/assurance/findings/f-1/remediation"], { state: "triaged", stateLabel: "Triaged", assignee: null, events });
  render(<QueryClientProvider client={client}><RemediationDetailView findingUuid="f-1" /></QueryClientProvider>);
  return screen.getAllByRole("listitem").map((item) => item.textContent ?? "");
}

describe("the remediation history", () => {
  it("says a move's actor is not recorded where none is served, and names the person where one is", () => {
    const [newest, oldest] = moves([
      { fromState: null, toState: "new", actor: null, note: "", createdAt: null },
      { fromState: "new", toState: "triaged", actor: "alex", note: "", createdAt: null },
    ]);
    expect(newest).toContain("· alex");
    expect(newest).not.toContain("not recorded");
    expect(oldest).toContain("actor not recorded");
    expect(oldest).not.toMatch(/system/i);
  });
});
