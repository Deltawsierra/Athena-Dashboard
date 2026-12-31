// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import Assurance, { ClaimsPanel } from "@/pages/Assurance";
import Authority from "@/pages/Authority";
import Engagements from "@/pages/Engagements";
import Overview from "@/pages/Overview";
import Teams from "@/pages/Teams";
import ToolContractsScreen from "@/components/authority/ToolContracts";
import ScenarioPicker from "@/components/economics/ScenarioPicker";
import { getQueryFn } from "@/lib/queryClient";
import { UNREADABLE_ROWS_HEADER } from "@shared/unreadable-rows";

/**
 * A bare assurance list carries the count of its unreadable rows in a header
 * (tests/a-bad-row-of-a-bare-assurance-list-is-counted-in-its-header.test.ts).
 * Each screen that draws such a list says the count beside it, and an empty list
 * with rows that could not be read is never said to be none.
 */

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const DEP = "11111111-2222-4333-8444-555555555555";
const STATUS = { configured: true, reachable: true, authorized: true, url: "http://backend", detail: "" };
const DEPLOYMENT = {
  uuid: DEP, name: "Edge gateway", environment: "production", decision: "ready", decisionLabel: "Ready", engagementId: null, findingCount: 0,
};

/** The console's server: `bodies` by path, and the count each path's header carries. */
function serve(bodies: Record<string, unknown>, counts: Record<string, unknown> = {}) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    const known = Object.hasOwn(bodies, path);
    return new Response(JSON.stringify(known ? bodies[path] : { message: "not served" }), {
      status: known ? 200 : 404,
      headers: { "Content-Type": "application/json", ...(Object.hasOwn(counts, path) ? { [UNREADABLE_ROWS_HEADER]: JSON.stringify(counts[path]) } : {}) },
    });
  }));
}

function mount(ui: ReactElement, path = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, queryFn: getQueryFn({ on401: "throw" }) } } });
  const { hook } = memoryLocation({ path });
  render(<QueryClientProvider client={client}><Router hook={hook}>{ui}</Router></QueryClientProvider>);
}

const text = () => document.body.textContent ?? "";
const registries = (over: Record<string, unknown> = {}) => ({
  "/api/assurance/status": STATUS, "/api/assurance/deployments": [DEPLOYMENT], "/api/assurance/findings": [], "/api/assurance/unknowns": [],
  "/api/assurance/assets": [], "/api/assurance/providers": [], ...over,
});

describe("a bare list's unreadable rows are said on the screen that draws it", () => {
  it("Assurance names each registry that has some, above what is drawn from them", async () => {
    serve(registries(), { "/api/assurance/findings": { findings: 2 }, "/api/assurance/assets": { assets: 1 } });
    mount(<Assurance />);
    await waitFor(() => expect(text()).toContain("2 rows could not be read: findings"));
    expect(text()).toContain("1 row could not be read: assets");
    expect(text()).not.toMatch(/could not be read: (deployments|unknowns|providers)/);
  });

  it("Assurance never reads deployments it could not read as none recorded", async () => {
    serve(registries({ "/api/assurance/deployments": [] }), { "/api/assurance/deployments": { deployments: "not a list" } });
    mount(<Assurance />);
    await waitFor(() => expect(text()).toContain("The list could not be read: deployments"));
    expect(text()).toContain("No deployment could be read.");
    expect(text()).not.toMatch(/No deployments recorded yet/);
  });

  it("a deployment's claims: counted, and none that could be read is not none derived", async () => {
    const claims = `/api/assurance/deployments/${DEP}/assurance-claims`;
    serve({ [claims]: [], [`/api/assurance/deployments/${DEP}/retest-requirements`]: [] }, { [claims]: { claims: 3 } });
    mount(<ClaimsPanel deploymentUuid={DEP} admin={false} />);
    await waitFor(() => expect(text()).toContain("3 rows could not be read: claims"));
    expect(text()).not.toMatch(/No assurance claims derived yet/);
  });

  it("Authority's deployment picker", async () => {
    serve(registries(), { "/api/assurance/deployments": { deployments: 1 } });
    mount(<Authority />, "/authority");
    await waitFor(() => expect(text()).toContain("1 row could not be read: deployments"));
  });

  it("the economics deployment choice, which never says none is under assurance then", async () => {
    serve({ "/api/assurance/deployments": [] }, { "/api/assurance/deployments": { deployments: 2 } });
    mount(<ScenarioPicker deployment="" scenario={null} />);
    await waitFor(() => expect(text()).toContain("2 rows could not be read: deployments"));
    expect(text()).toContain("No deployment could be read");
    expect(text()).not.toContain("No deployment is under assurance");
  });

  it("the tool registrations", async () => {
    serve({ "/api/assurance/assets": [], [`/api/assurance/deployments/${DEP}/approved-workflows`]: { approved: [] } }, { "/api/assurance/assets": { assets: 1 } });
    mount(<ToolContractsScreen deployment={DEP} />);
    await waitFor(() => expect(text()).toContain("1 row could not be read: the deployment's assets"));
  });

  it("the Overview's figures say a deployment they do not count", async () => {
    serve({ "/api/assurance/deployments": [DEPLOYMENT], "/api/clients": [], "/api/sites": [], "/api/tests": [] }, { "/api/assurance/deployments": { deployments: 1 } });
    mount(<Overview />);
    await waitFor(() => expect(text()).toMatch(/of 1 deployment · 1 ready · some deployments could not be read, and are not counted/));
  });

  it("the approval workflow never reads findings it could not read as none", async () => {
    serve({ "/api/assurance/findings": [], "/api/users": [], "/api/api-keys": [] }, { "/api/assurance/findings": { findings: 4 } });
    mount(<Teams />);
    await waitFor(() => expect(text()).toContain("4 rows could not be read: findings"));
    expect(text()).not.toMatch(/No findings identified yet|No findings to approve/);
  });

  it("the Engagements record, whose answer carries the count in its body", async () => {
    serve({
      "/api/record/engagements": { readAt: new Date().toISOString(), engagements: [], scans: [], scansUnread: null, deployments: [], deploymentsUnread: null, unreadable: { deployments: 2 } },
    });
    mount(<Engagements />);
    await waitFor(() => expect(text()).toContain("2 rows could not be read: deployments"));
  });

  describe("the Engagements record's own lists", () => {
    const engagement = {
      id: 7, name: "Autumn test", clientName: null, scopeSummary: null, status: "running", testingWindowStart: null, testingWindowEnd: null,
      scopeHosts: [], client: null,
    };
    const record = (over: Record<string, unknown> = {}) => ({
      "/api/record/engagements": {
        readAt: new Date().toISOString(), engagements: [engagement], scans: [], scansUnread: null, deployments: [], deploymentsUnread: null, ...over,
      },
      "/api/record/adopt": {
        at: new Date().toISOString(), throttled: false, listed: 0, adopted: [], alreadyRecorded: 0, awaitingRun: 0, unlinked: 0, remaining: 0,
        detailUnread: [], writeFailed: null, endedFromRecord: 0, unreadable: 0,
      },
      "/api/assurance/contracts/engagements": { served: true, engagements: { 7: { covered: false, says: "No recorded contract covers it.", until: null, named: 0, not_named: [] } } },
    });

    it("say how many rows of each could not be read, and draw no figure from the rest as if it were the whole", async () => {
      serve(record({ unreadable: { engagements: 1, scans: 3, deployments: 2 } }));
      mount(<Engagements />);
      await waitFor(() => expect(text()).toContain("1 row could not be read: engagements"));
      expect(text()).toContain("3 rows could not be read: scans");
      expect(screen.getByTestId("stat-engagements").textContent).toContain("1 more could not be read");
      for (const tile of ["stat-record-scans", "stat-record-running"]) expect(screen.getByTestId(tile).textContent, tile).toContain("3 more could not be read");
      expect(screen.getByTestId("stat-record-deployments").textContent).toContain("2 more could not be read");
      // Under the engagement: none that could be read, not none.
      expect(text()).not.toMatch(/No scans recorded for this engagement|No deployments ingested under this engagement/);
      expect(screen.getByTestId("text-engagement-scan-counts").textContent).toBe("No scan that could be read is under this engagement.");
      expect(screen.getByTestId("text-no-deployments").textContent).toBe("No deployment that could be read is under this engagement.");
    });

    it("a deployments answer that was no list draws no count", async () => {
      serve(record({ unreadable: { deployments: "not a list" } }));
      mount(<Engagements />);
      await waitFor(() => expect(screen.getByTestId("stat-record-deployments").textContent).toContain("—"));
      expect(screen.getByTestId("stat-record-deployments").textContent).toContain("The record's deployments could not be read");
    });

    it("with no engagement that could be read, is not said to list none", async () => {
      serve(record({ engagements: [], unreadable: { engagements: 2 } }));
      mount(<Engagements />);
      await waitFor(() => expect(screen.getByTestId("panel-no-engagements").textContent).toBe("No engagement in the record could be read."));
    });

    it("every row read: the figures alone, and none said as none", async () => {
      serve(record());
      mount(<Engagements />);
      await waitFor(() => expect(text()).toContain("No scans recorded for this engagement."));
      await waitFor(() => expect(screen.getByTestId("text-adoption-outcome").textContent).toBe("Every scan the record lists has its row in this dashboard."));
      // Once every answer is in, so that the order they came in does not decide.
      await waitFor(() => expect(screen.getByTestId("engagement-contract").textContent).toContain("No recorded contract covers it."));
      expect(text()).not.toMatch(/could not be read/);
    });

    it("the sync never says every scan has its row when some could not be read", async () => {
      const bodies = record();
      serve({ ...bodies, "/api/record/adopt": { ...bodies["/api/record/adopt"], unreadable: 2 } });
      mount(<Engagements />);
      await waitFor(() => expect(screen.getByTestId("text-adoption-outcome").textContent).toBe(
        "No scan was adopted this sync. 2 rows of the record's scans list could not be read: whether each has a row here is not known.",
      ));
    });

    it("an answer that does not say how many is unread, not none", async () => {
      const bodies = record();
      serve({ ...bodies, "/api/record/adopt": { ...bodies["/api/record/adopt"], unreadable: undefined } });
      mount(<Engagements />);
      await waitFor(() => expect(screen.getByTestId("text-adoption-outcome").textContent).toContain("The adoption sync could not be read"));
    });
  });

  it("says nothing once a read finds every row readable", async () => {
    serve(registries());
    mount(<Assurance />);
    await waitFor(() => expect(text()).toContain("Edge gateway"));
    expect(screen.queryByTestId("unreadable-rows")).toBeNull();
  });
});
