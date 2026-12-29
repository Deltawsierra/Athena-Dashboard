// @vitest-environment jsdom
/**
 * Where two served records disagree, the screen says they disagree and shows
 * both; it does not pick one (item 57; components/Disagreement.tsx).
 *
 * The disagreements the console is served today:
 *   - the retest panel: the engine's verdict on a retest, and Athena-Backend's
 *     record of the same check (RetestCheckRecordView.check.verdict), one
 *     "closed" and the other "still_open". The headline was the engine's word
 *     alone; it is now "The records disagree", with both, and the meaning of
 *     neither verdict is drawn as the answer.
 *   - the Risks page's Backend record: the retest checks recorded against one
 *     finding, some closed and some still open. They were listed one by one
 *     under a collapsed count; the disagreement is now said beside the count,
 *     with how many say each and the latest time each was checked.
 * And where the records agree, nothing is said of a disagreement.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";

import RetestPanel from "@/components/RetestPanel";
import Risks from "@/pages/Risks";
import { verdictsOpposed, verdictsSplit } from "@/components/Disagreement";
import { queryClient } from "@/lib/queryClient";
import type { RetestCheckRecordView, RetestCheckView } from "@shared/backend-record";
import { summarizeFindings } from "../server/findings-summary";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });

describe("which verdicts disagree", () => {
  it("closed and still open are opposed; an unknown or missing word is no side", () => {
    expect(verdictsOpposed("closed", "still_open")).toBe(true);
    expect(verdictsOpposed("still_open", "closed")).toBe(true);
    expect(verdictsOpposed("closed", "closed")).toBe(false);
    expect(verdictsOpposed("closed", "inconclusive")).toBe(false);
    expect(verdictsOpposed("closed", null)).toBe(false);
    expect(verdictsSplit(["closed", "inconclusive", "still_open"])).toBe(true);
    expect(verdictsSplit(["closed", "closed", null])).toBe(false);
  });
});

const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
const twin = {
  id: 7, runId: "scan-run", target: "https://offline.invalid/", findingType: "xss", severity: "high", tier: null,
  confidence: null, endpoint: "https://offline.invalid/search", detail: null, capturedAt: null,
};
const CHECKED_AT = "2026-10-23T04:30:00+00:00";
const CHECK: RetestCheckView = {
  engineRunId: "eng-1", scanRecordId: "702", twinId: 7, twinRunId: "scan-run", verdict: "closed", verdictKnown: true,
  detail: "xss was not reported", state: "completed", stoppedAfterRecording: false, engineCheckedAt: CHECKED_AT,
  collectedAt: "2026-10-23T04:31:00.000Z", collectedBy: "admin",
};
const recorded = (check: RetestCheckView): RetestCheckRecordView => ({
  state: "recorded", recorded: true, detail: "", reason: null, status: 201, findingUuid: "bf1", checkId: check.engineRunId, check,
  lastAnswer: "recorded", lastAskedAt: null, lastReadError: null, startedAt: "2026-10-23T04:30:30.000Z",
  deadlineAt: "2026-10-23T05:30:30.000Z", endedAt: "2026-10-23T04:31:00.000Z", twinRunId: "scan-run", backendScanId: "s1",
} as RetestCheckRecordView);
const verdictView = (verdict: string, backend: RetestCheckRecordView) => ({
  answer: "verdict", phase: "verdict", engineRunId: "eng-1", testId: "t1", twinId: 7, state: "completed", reason: null, error: null,
  stoppable: false, detail: "The retest finished with a verdict.",
  result: {
    twinId: 7, verdict, detail: "the engine's sentence", target: "https://offline.invalid/", findingType: "xss",
    inventoryDigest: null, runId: "702", engineRunId: "eng-1", checkedAt: CHECKED_AT, stoppedAfterRecording: null, backend,
  },
});

function panelOver(answer: unknown) {
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/api/tests/t1/decisions")) return ok({ decisions: [twin], truncated: false, detail: "" });
    if (u.endsWith("/api/tests/t1/retests")) {
      return ok({ retests: [{ answer: "status", phase: "running", engineRunId: "eng-1", testId: "t1", twinId: 7, state: "running",
        reason: null, error: null, stoppable: true, detail: "running" }] });
    }
    if (u.includes("/api/retests/eng-1") && !init?.method) return ok(answer);
    return ok({});
  }));
  render(<QueryClientProvider client={queryClient}><RetestPanel testId="t1" /></QueryClientProvider>);
}

describe("the retest panel", () => {
  it("says the engine's verdict and the backend's record of the same check disagree, and shows both", async () => {
    panelOver(verdictView("closed", recorded({ ...CHECK, verdict: "still_open" })));
    const headline = await screen.findByTestId("text-verdict-7");
    expect(headline.textContent).toBe("The records disagree");
    expect(headline.textContent).not.toBe("Closed");
    expect(screen.getByTestId("verdict-disagreement-7-side-0").textContent).toBe(`the engine's answer to this retest: Not reported again on retest (${CHECKED_AT})`);
    expect(screen.getByTestId("verdict-disagreement-7-side-1").textContent).toBe(
      "Athena-Backend's record of the check: Still open (2026-10-23T04:31:00.000Z)",
    );
    // Neither verdict's meaning is drawn as the answer.
    expect(screen.getByTestId("verdict-7").textContent).not.toMatch(/did not find it|found it again/);
  });

  it("says nothing of a disagreement where they agree", async () => {
    panelOver(verdictView("closed", recorded(CHECK)));
    const headline = await screen.findByTestId("text-verdict-7");
    expect(headline.textContent).toBe("Not reported again on retest");
    expect(screen.queryByTestId("verdict-disagreement-7")).toBeNull();
  });
});

describe("the Risks page's Backend record", () => {
  const now = new Date().toISOString();
  const CLIENT = { id: "c1", name: "Acme", company: "Acme", status: "active", lastTestDate: null, notes: null };
  const ledgerFinding = {
    id: "f1", clientId: "c1", siteId: null, type: "sql_injection", severity: "high", message: "SQL error f1", status: "open",
    firstSeenAt: now, lastSeenAt: now, target: "https://app.example", endpoint: "https://app.example/f1", ownerId: null,
    source: "dashboard-direct", sightings: [], checks: [],
  };
  const summary = summarizeFindings({ clients: [CLIENT], sites: [], findings: [ledgerFinding] as never });
  const finding = (uuid: string, retestChecks: RetestCheckView[]) => ({
    uuid, title: "Prompt injection via tool output", severity: "high", status: "open", statusLabel: "Open", findingType: "prompt_injection",
    deploymentUuid: "d1", scanUuid: "s1", engineRunId: "run-77", test: null, retestChecks,
  });
  const LATER = "2026-10-24T09:00:00+00:00";

  function mountSeeded(ui: ReactElement, findings: unknown[]) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
      queryFn: async ({ queryKey }) => { throw new Error(`unexpected ${JSON.stringify(queryKey)}`); } } } });
    for (const [k, v] of [
      [["/api/clients"], [CLIENT]], [["/api/tests"], []], [["/api/sites"], []], [["/api/users/assignable"], []],
      [["/api/assurance/deployments"], []],
      [["/api/findings/summary"], summary],
      [["/api/findings", { clientId: "c1" }], { findings: [ledgerFinding], counts: { open: 1, acknowledged: 0, accepted: 0, fixed: 0 } }],
      [["/api/sample-data"], { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 }],
      [["/api/auth/check"], { authenticated: true, user: null }],
      [["/api/record/clients/c1/findings"], { clientId: "c1", engagementId: 7, readAt: now, deployments: [{ uuid: "d1", name: "Acme shop" }], findings }],
    ] as Array<[unknown[], unknown]>) client.setQueryData(k, v);
    return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  }

  it("says a finding's recorded checks disagree, outside the collapsed list, with how many say each", () => {
    mountSeeded(<Risks />, [
      finding("bf1", [CHECK, { ...CHECK, engineRunId: "eng-2", verdict: "still_open", engineCheckedAt: LATER }, { ...CHECK, engineRunId: "eng-3" }]),
      finding("bf2", [CHECK, { ...CHECK, engineRunId: "eng-4", verdict: "inconclusive" }]),
    ]);
    const first = screen.getByTestId("record-finding-bf1");
    const said = within(first).getByTestId("record-finding-retest-checks-disagree-bf1");
    expect(said.closest("details")).toBeNull();
    expect(within(said).getByTestId("record-finding-retest-checks-disagree-bf1-side-0").textContent).toBe(`2 recorded checks: not reported again (the engine's verdict closed) (${CHECKED_AT})`);
    expect(within(said).getByTestId("record-finding-retest-checks-disagree-bf1-side-1").textContent).toBe(`1 recorded check: still open (${LATER})`);
    expect(within(screen.getByTestId("record-finding-bf2")).queryByTestId("record-finding-retest-checks-disagree-bf2")).toBeNull();
  });
});
