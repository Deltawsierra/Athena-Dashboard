// @vitest-environment jsdom
/**
 * SAFETY: the read of the chains that cite an effect, and the recipients drawn beside
 * it, are on no stop's path, and add no request, no wait and no poll to a screen that
 * holds a Stop.
 *
 *   - No screen that holds a Stop imports either, and none of them asks for the read:
 *     each is mounted here and every address it reads is looked at.
 *   - With the read taken and never answered, a running scan's Stop is enabled and asks
 *     the abort route at once, and the failsafe panel's pause, stand-down and terminate
 *     are enabled and a stand-down is drafted.
 *   - The control holds no timer, no poll and no write; one read at a time, cancelled when
 *     its card is closed (tests/the-chains-that-cite-an-effect-are-listed-on-a-press.test.tsx).
 *   - The recipients came with a read the screen already made: they add none.
 *
 * The server's half is held for every assurance read, this one among them, by
 * tests/every-relay-read-is-cut-at-its-deadline.test.ts and
 * tests/six-stalled-relay-reads-never-hold-back-a-stop.test.ts.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import fs from "fs";
import path from "path";

import AuthorityChainsScreen from "@/components/authority/AuthorityChains";
import AIControlPanel from "@/pages/AIControlPanel";
import AthenaScan from "@/pages/AthenaScan";
import Failsafe, { failsafeStateKey } from "@/pages/Failsafe";
import PentestScan from "@/pages/PentestScan";
import Tests from "@/pages/Tests";
import { CITING_ROUTE, DEP, EFFECT } from "./helpers/citing-chains";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  (Element.prototype as unknown as { hasPointerCapture?: unknown }).hasPointerCapture ??= () => false;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const at = new Date(1_700_000_000_000).toISOString();
const RUNNING = {
  id: "t-run", clientId: "c1", siteId: "s1", testType: "vulnerability-scan", severity: null, startedAt: at, completedAt: null,
  vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, executedBy: null, isSample: false,
  status: "running", summary: "s", findings: { runId: "run-9", target: "https://fleet.example/", results: [] },
};
const drafted = {
  command: {
    uuid: "new", action: "stand_down", engineId: "athena-1", status: "awaiting_signatures", nonce: "n", reason: "r", issuedAt: at, signers: [],
    requiredSignatures: 2, expiresAt: "2999-01-01T00:00:00.000Z", createdAt: null, updatedAt: null,
  },
  signingBytes: "AAAA",
  draft: { action: "stand_down", engine_id: "athena-1", nonce: "n", issued_at: at, expires_at: "2999-01-01T00:00:00.000Z", reason: "r" },
};
const effect = {
  uuid: "row-1", outcomeId: EFFECT, workflow: "refunds", status: "held", statusLabel: "Held", evidenceKind: "observed_effect", evidenceKindLabel: "Observed effect",
  observerEngine: null, basisInForce: null, signed: true, observedAt: null, recordedAt: null, effect: { served: "none" }, recipients: null,
};
const SEED: Array<[unknown[], unknown]> = [
  [[`/api/assurance/deployments/${DEP}/authority-chains`], {
    chains: [], returned: 0, truncated: false, pageSize: 100, recorded: 0, standing: 0, superseded: 0, verdictCensus: {}, approvalsInForce: {}, effects: [], effectCensus: {},
  }],
  [[`/api/assurance/deployments/${DEP}/chain-outcomes`, {}, 0], {
    outcomes: [effect], returned: 1, truncated: false, pageSize: 100, recordedCount: 1, matchingCount: 1, next: null,
  }],
  [["/api/engine/status"], { configured: true, reachable: true, authorized: true, url: "http://engine.test", detail: "" }],
  [["/api/clients"], [{ id: "c1", name: "Fleet", company: "Fleet", email: "f@f.test", status: "active" }]],
  [["/api/sites"], []],
  [["/api/tests"], [RUNNING]],
  [["/api/sample-data"], { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 }],
  [["/api/auth/check"], { authenticated: true, user: null }],
  [["/api/failsafe/status"], { configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" }],
  [[...failsafeStateKey("athena-1")], { engineId: "athena-1", engineState: "running", engineStateAvailable: true, awaitingSignatures: [], ready: [], recent: [] }],
  [["/api/failsafe/audit"], []],
];

/** The screens under one cache. Every address asked for is kept; the citing read is taken and never answered. */
function mount(ui: ReactElement) {
  const data = new Map(SEED.map(([key, value]) => [JSON.stringify(key), value]));
  const read: string[] = [];
  const sent: string[] = [];
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0, gcTime: Infinity, queryFn: ({ queryKey }) => {
      read.push(String(queryKey[0]));
      if (String(queryKey[0]).endsWith("/citing-chains")) return new Promise(() => {});
      const value = data.get(JSON.stringify(queryKey));
      return value === undefined ? Promise.reject(new Error(`unseeded ${JSON.stringify(queryKey)}`)) : Promise.resolve(value);
    } } },
  });
  for (const [key, value] of SEED) client.setQueryData(key, value);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    sent.push(`${init?.method ?? "GET"} ${url}`);
    const command = String(url).includes("/api/failsafe/commands");
    return new Response(JSON.stringify(command ? drafted : { stopped: true, runId: "run-9" }), { status: command ? 201 : 200, headers: { "Content-Type": "application/json" } });
  }));
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { read, sent };
}
const button = (id: string) => screen.getByTestId(id) as HTMLButtonElement;

describe("while the read of the chains that cite an effect is taken and never answered", () => {
  async function held() {
    const mounted = mount(<><AuthorityChainsScreen deployment={DEP} /><Tests /><Failsafe /></>);
    fireEvent.click(await screen.findByTestId("button-citing-chains"));
    await waitFor(() => expect(mounted.read).toContain(CITING_ROUTE(DEP, EFFECT)));
    expect(within(screen.getByTestId("citing-chains-section")).getByTestId("read-loading")).toBeTruthy();
    return mounted;
  }

  it("a running scan's Stop is enabled and asks the abort route at once", async () => {
    const { sent } = await held();
    expect(button("button-stop-t-run").disabled).toBe(false);
    fireEvent.click(button("button-stop-t-run"));
    await waitFor(() => expect(sent).toEqual(["POST /api/scans/t-run/abort"]), { timeout: 1_000 });
    expect(screen.getByTestId("read-loading"), "the read is hanging still").toBeTruthy();
  });

  it("the failsafe panel's pause, stand-down and terminate are enabled, and a stand-down is drafted", async () => {
    const { sent } = await held();
    for (const action of ["pause", "stand_down", "terminate"]) expect(button(`button-draft-${action}`).disabled, action).toBe(false);
    fireEvent.click(button("button-draft-stand_down"));
    fireEvent.change(screen.getByTestId("input-reason"), { target: { value: "going wrong" } });
    fireEvent.click(button("button-confirm-draft"));
    await waitFor(() => expect(sent).toContain("POST /api/failsafe/commands"), { timeout: 1_000 });
  });
});

describe("no screen that holds a Stop asks for it, and the control holds nothing that runs by itself", () => {
  const ROOT = path.resolve(__dirname, "..");
  const source = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

  for (const [name, Screen] of [["Tests", Tests], ["Athena", AthenaScan], ["Penetration testing", PentestScan], ["Failsafe", Failsafe], ["AI control", AIControlPanel]] as const) {
    it(`${name}: reads no chain outcome and no citing chain`, async () => {
      const { read } = mount(<Screen />);
      // What the screen asks for on opening has been asked for: at least one read, and none of these.
      await waitFor(() => expect(read.length).toBeGreaterThan(0));
      expect(read.filter((url) => /chain-outcomes|citing-chains/.test(url))).toEqual([]);
    });
  }

  it("no file that holds a Stop imports the control or its shapes", () => {
    for (const file of [
      "client/src/pages/Failsafe.tsx", "client/src/pages/AIControlPanel.tsx", "client/src/pages/Tests.tsx", "client/src/pages/AthenaScan.tsx",
      "client/src/pages/PentestScan.tsx", "client/src/components/RunningScans.tsx", "client/src/components/NoStopPanel.tsx",
      "client/src/components/RetestPanel.tsx", "client/src/components/AppShell.tsx", "client/src/components/authority/parts.tsx",
    ]) {
      expect(source(file), file).not.toMatch(/CitingChains|citing-chains/);
    }
  });

  it("the control is one cache read with no timer, no poll and no write, and the relay holds no timer or queue", () => {
    const control = source("client/src/components/authority/CitingChains.tsx");
    expect(control.match(/useQuery</g) ?? []).toHaveLength(1);
    for (const one of ["refetchInterval", "setInterval", "setTimeout", "useMutation", "apiRequest", " fetch(", "invalidateQueries", "cancelWhenLeft", "useEffect"]) {
      expect(control.includes(one), one).toBe(false);
    }
    const relay = source("server/citing-chains.ts");
    for (const one of ["setInterval", "setTimeout", "storage", "stop:", "abortRun", "idempotency"]) expect(relay.includes(one), one).toBe(false);
  });
});
