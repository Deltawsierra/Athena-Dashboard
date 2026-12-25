// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import fs from "fs";
import path from "path";

import Authority from "@/pages/Authority";
import Failsafe, { failsafeStateKey } from "@/pages/Failsafe";
import Tests from "@/pages/Tests";

/**
 * SAFETY: the reach map's reads (the edges in force at an instant, an edge's recorded
 * changes, a recorded chain) are on no stop's path. The Stop control and the failsafe
 * panel never wait on them, and a reach read that hangs, fails or answers nonsense
 * never delays or disables them:
 *
 *   - with the reach read hung, failed or answered with something that is not a map,
 *     a running scan's Stop is enabled and asks the abort route at once, and the
 *     failsafe panel's pause, stand-down and terminate are enabled and a stand-down is
 *     drafted; what became of the reach read is said on the reach map alone;
 *   - the reach map sends nothing (no mutation, no request of its own), and no screen
 *     that holds a Stop imports it or its shapes.
 *
 * No clock is read: the tests wait on the requests themselves.
 */

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  (Element.prototype as unknown as { hasPointerCapture?: unknown }).hasPointerCapture ??= () => false;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DEP = "dep-1";
const STATUS = { configured: true, reachable: true, authorized: true, url: "https://backend.invalid", detail: "ok" };
const DEPLOYMENTS = [{ uuid: DEP, name: "harbor-desk", environment: "production", decision: null, decisionLabel: "" }];
const at = new Date(1_700_000_000_000).toISOString();
const RUNNING = {
  id: "t-run", clientId: "c1", siteId: "s1", testType: "vulnerability-scan", severity: null, startedAt: at, completedAt: null,
  vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, executedBy: null, isSample: false,
  status: "running", summary: "https://acme.example/ engine run run-7", findings: { runId: "run-7", target: "https://acme.example/", results: [] },
};
const command = (over: Record<string, unknown> = {}) => ({
  uuid: "cmd-sd", action: "stand_down", engineId: "athena-1", status: "awaiting_signatures", nonce: "n", reason: "r",
  issuedAt: at, signers: ["alice"], requiredSignatures: 2, expiresAt: "2999-01-01T00:00:00.000Z", createdAt: null, updatedAt: null, ...over,
});
const drafted = (cmd: ReturnType<typeof command>) => ({
  command: cmd, signingBytes: "AAAA",
  draft: { action: cmd.action, engine_id: "athena-1", nonce: "n", issued_at: cmd.issuedAt, expires_at: cmd.expiresAt, reason: "r" },
});

const seed = (): Array<[unknown[], unknown]> => [
  [["/api/assurance/status"], STATUS],
  [["/api/assurance/deployments"], DEPLOYMENTS],
  [[`/api/assurance/deployments/${DEP}/authority-chains`], { chains: [], returned: 0, truncated: false }],
  [["/api/engine/status"], { configured: true, reachable: true, authorized: true, url: "http://engine.test", detail: "" }],
  [["/api/clients"], [{ id: "c1", name: "Acme", company: "Acme", email: "a@a.test", status: "active" }]],
  [["/api/sites"], [{ id: "s1", clientId: "c1", name: "Checkout", url: "https://acme.example" }]],
  [["/api/tests"], [RUNNING]],
  [["/api/sample-data"], { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 }],
  [["/api/auth/check"], { authenticated: true, user: null }],
  [["/api/failsafe/status"], { configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" }],
  [[...failsafeStateKey("athena-1")], { engineId: "athena-1", engineState: "running", engineStateAvailable: true, awaitingSignatures: [command()], ready: [], recent: [] }],
  [["/api/failsafe/audit"], []],
  [["/api/failsafe/commands", "cmd-sd"], drafted(command())],
];

type Mode = "hangs" | "fails" | "answers a number" | "answers a list";
const NONSENSE: Partial<Record<Mode, unknown>> = { "answers a number": 7, "answers a list": ["edge 1", null] };
const SAID: Record<Mode, string> = {
  hangs: "reach-map-loading", fails: "reach-map-failed", "answers a number": "reach-map-not-said", "answers a list": "reach-map-not-said",
};

function mount(mode: Mode) {
  const state = { reachReads: 0, reachSettled: 0 };
  const data = new Map(seed().map(([key, value]) => [JSON.stringify(key), value]));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
      queryFn: async ({ queryKey, signal }) => {
        if (String(queryKey[0]).includes("/edge-history")) {
          state.reachReads += 1;
          if (mode === "hangs") {
            return new Promise((_resolve, reject) => {
              signal.addEventListener("abort", () => { state.reachSettled += 1; reject(new DOMException("aborted", "AbortError")); });
            });
          }
          state.reachSettled += 1;
          if (mode === "fails") throw new Error("the Athena control plane answered 500");
          return NONSENSE[mode];
        }
        const value = data.get(JSON.stringify(queryKey));
        if (value === undefined) throw new Error(`unseeded ${JSON.stringify(queryKey)}`);
        return value;
      } } },
  });
  for (const [key, value] of seed()) client.setQueryData(key, value);
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    posts.push(`${init?.method ?? "GET"} ${url}`);
    const body = String(url).includes("/api/failsafe/commands") ? drafted(command({ uuid: "new" })) : { stopped: true, runId: "run-7" };
    return new Response(JSON.stringify(body), { status: String(url).includes("/api/failsafe/commands") ? 201 : 200, headers: { "Content-Type": "application/json" } });
  }));
  const location = memoryLocation({ path: `/authority/reach?deployment=${DEP}`, record: true });
  render(
    <QueryClientProvider client={client}>
      <div data-testid="screen-reach">
        <Router hook={location.hook} searchHook={location.searchHook}>
          <Authority params={{ screen: "reach" }} />
        </Router>
      </div>
      <div data-testid="screen-tests"><Tests /></div>
      <div data-testid="screen-failsafe"><Failsafe /></div>
    </QueryClientProvider>,
  );
  return { state, posts };
}
const button = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
const said = (mode: Mode) => within(screen.getByTestId("reach-before")).getByTestId(SAID[mode]);

describe("a reach map read that hangs, fails or answers nonsense never delays or disables a stop control", () => {
  for (const mode of ["hangs", "fails", "answers a number", "answers a list"] as const) {
    it(`while the reach read ${mode}: a running scan's Stop is enabled and asks the abort route at once`, async () => {
      const { state, posts } = mount(mode);
      await waitFor(() => expect(said(mode)).toBeTruthy());
      expect(state.reachReads).toBeGreaterThan(0);
      expect(button("button-stop-t-run").disabled).toBe(false);
      fireEvent.click(button("button-stop-t-run"));
      await waitFor(() => expect(posts).toEqual(["POST /api/scans/t-run/abort"]), { timeout: 1_000 });
      if (mode === "hangs") expect(state.reachSettled).toBe(0);
    });

    it(`while the reach read ${mode}: the failsafe panel's pause, stand-down and terminate are enabled, and a stand-down is drafted`, async () => {
      const { state, posts } = mount(mode);
      await waitFor(() => expect(said(mode)).toBeTruthy());
      for (const action of ["pause", "stand_down", "terminate"]) {
        expect(button(`button-draft-${action}`).disabled, `${action} must stay operable`).toBe(false);
      }
      expect(screen.getByTestId("button-open-cmd-sd")).toBeTruthy();
      fireEvent.click(button("button-draft-stand_down"));
      fireEvent.change(screen.getByTestId("input-reason"), { target: { value: "going wrong" } });
      expect(button("button-confirm-draft").disabled).toBe(false);
      fireEvent.click(button("button-confirm-draft"));
      await waitFor(() => expect(posts).toContain("POST /api/failsafe/commands"), { timeout: 1_000 });
      if (mode === "hangs") expect(state.reachSettled).toBe(0);
    });

    it(`while the reach read ${mode}: what became of it is said on the reach map and nowhere else`, async () => {
      mount(mode);
      await waitFor(() => expect(said(mode)).toBeTruthy());
      expect(screen.queryByTestId("reach-drawing")).toBeNull();
      for (const other of ["screen-tests", "screen-failsafe"]) {
        expect(screen.getByTestId(other).textContent, other).not.toMatch(/reach|could not be read/i);
      }
    });
  }
});

describe("the reach map holds no stop and no write, and no stop control reads it", () => {
  const ROOT = path.resolve(__dirname, "..");
  const source = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
  const imports = (file: string) => Array.from(source(file).matchAll(/from\s+"([^"]+)"/g)).map((match) => match[1]);

  it("the reach map sends nothing: no mutation and no request of its own, only the cache's reads", () => {
    for (const file of ["client/src/components/authority/ReachMap.tsx", "client/src/components/authority/reachMapModel.ts"]) {
      const code = source(file);
      for (const sends of ["useMutation", "apiRequest", "apiFetch", "fetch(", "XMLHttpRequest", "sendBeacon", "setQueryData", "invalidateQueries", "refetchInterval"]) {
        expect(code.includes(sends), `${file} uses ${sends}`).toBe(false);
      }
    }
  });

  it("the server's reach reads are GETs only and are never sent as a stop", () => {
    const code = source("server/reach-history.ts");
    expect(code.match(/app\.(post|put|patch|delete)\(/g) ?? []).toEqual([]);
    expect(code.includes("stop:")).toBe(false);
    expect(code.includes("select_for_update")).toBe(false);
  });

  it("no screen that holds a Stop imports the reach map or its shapes", () => {
    const holdsAStop = [
      "client/src/pages/Failsafe.tsx", "client/src/pages/AIControlPanel.tsx", "client/src/pages/Tests.tsx", "client/src/pages/AthenaScan.tsx",
      "client/src/pages/PentestScan.tsx", "client/src/components/RunningScans.tsx", "client/src/components/NoStopPanel.tsx",
      "client/src/components/RetestPanel.tsx", "client/src/components/AppShell.tsx", "client/src/components/authority/parts.tsx",
    ];
    for (const file of holdsAStop) {
      expect(imports(file).filter((one) => /ReachMap|reachMap|reach-history/.test(one)), file).toEqual([]);
    }
  });
});
