// @vitest-environment jsdom
/**
 * The Risks screen's ripple-effects card is a fixed list written into the page
 * (Risks.tsx RIPPLE): it is not drawn from any finding, scan or target. It sat
 * beside the sharpest real finding under the heading "Likely Ripple Effects",
 * which reads as a judgement about this estate, with only a faint
 * "Illustrative" under it -- and it said the same beside an all-clear.
 *
 * It is labelled as what it is: general guidance on what a serious finding can
 * lead to, not an observation about any finding or target on this screen, and
 * not from scan data. The list itself is unchanged.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

import Risks from "@/pages/Risks";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(cleanup);

const CLIENTS = [{ id: "c1", name: "Payments API", status: "active", lastTestDate: null }];
const FINDING = {
  id: "f1", type: "sqli", severity: "critical", message: "SQL injection in login", target: "https://r5.example/",
  endpoint: "/login", status: "open", ownerId: null,
};

function mount(findings: typeof FINDING[]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, queryFn: async () => new Promise(() => {}) } },
  });
  for (const [key, value] of [
    [["/api/clients"], CLIENTS],
    [["/api/tests"], []],
    [["/api/users/assignable"], []],
    [["/api/findings", { clientId: "c1" }], { findings, counts: { open: findings.length } }],
    [["/api/findings/summary"], {
      clients: 1, open: { total: findings.length, critical: findings.length, high: 0, medium: 0, low: 0, unrated: 0, info: 0 },
      byEnvironment: [], byMonth: [], topOpen: [],
      byClient: [{ clientId: "c1", open: findings.length, critical: findings.length, high: 0, latestSeriousSeenAt: null, untrackedScan: null }],
    }],
  ] as Array<[unknown[], unknown]>) qc.setQueryData(key, value);
  render(<QueryClientProvider client={qc}><Risks /></QueryClientProvider>);
}

const text = (element: Element | null) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
/** The card that holds the fixed list, found by one of its lines (not by a test id, so main is read the same way). */
const rippleCard = () => {
  const card = screen.getByText("Reputational damage and customer churn").closest("ul")?.parentElement ?? null;
  expect(card).not.toBeNull();
  return card!;
};
/** The card's lines above its list: its heading and its label. */
const above = () => Array.from(rippleCard().querySelectorAll(":scope > p")).map(text);

describe("the ripple-effects card beside a real finding", () => {
  it("is titled as possible, not likely, and labelled general guidance about no finding or target here", () => {
    mount([FINDING]);
    // The real finding is on the screen beside it.
    expect(document.body.textContent).toMatch(/SQL injection in login/);
    expect(above()).toEqual([
      "Possible Ripple Effects",
      "General guidance on what a serious finding can lead to. Not an observation about any finding or target on this screen, and not from scan data.",
    ]);
    expect(text(rippleCard())).not.toMatch(/Likely/i);
  });

  it("says the same beside an empty register: it is never about the findings on screen", () => {
    mount([]);
    expect(above()[1]).toMatch(/^General guidance on what a serious finding can lead to\. Not an observation about any finding or target/);
    expect(text(rippleCard())).not.toMatch(/Likely/i);
  });
});
