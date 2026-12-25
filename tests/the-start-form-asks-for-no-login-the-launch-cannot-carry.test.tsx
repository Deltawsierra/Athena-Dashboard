// @vitest-environment jsdom
/**
 * The Penetration Testing page asks for no login: a scan started from it runs
 * signed out, and the page says so.
 *
 * Every start goes through Athena-Backend, whose launch carries no login block,
 * so the server refuses each start with authenticated scanning on (409,
 * `auth_not_carried_by_backend`, held by tests/scans.test.ts) and sends nothing.
 * The page still drew the switch and a form for usernames, passwords and
 * session cookies: credentials typed for a start that could only be refused.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import PentestScan from "@/pages/PentestScan";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  (Element.prototype as any).hasPointerCapture ??= () => false;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const SEED: Array<[unknown[], unknown]> = [
  [["/api/engine/status"], { configured: true, reachable: true, authorized: true, url: "http://engine.test", detail: "" }],
  [["/api/clients"], [{ id: "c1", name: "Acme", company: "Acme", email: "a@a.test", status: "active" }]],
  [["/api/sites"], []],
  [["/api/tests"], []],
  [["/api/sample-data"], { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 }],
  [["/api/auth/check"], { authenticated: true, user: null }],
];

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, queryFn: () => new Promise(() => {}) } },
  });
  for (const [key, value] of SEED) client.setQueryData(key, value);
  render(<QueryClientProvider client={client}><PentestScan /></QueryClientProvider>);
}

describe("the start form and a target's login", () => {
  it("offers no switch and no field for a login, and says the scan runs signed out", () => {
    mount();
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    const said = screen.getByTestId("text-auth-not-available").textContent ?? "";
    expect(said).toMatch(/not available/i);
    expect(said).toMatch(/signed out/);
    expect(said).toMatch(/Athena-Backend/);
  });

  it("starts a scan with no login block in the request", async () => {
    mount();
    const sent: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/scans" && init?.method === "POST") sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ test: { id: "t1" }, runId: "run-1", state: "running" }), {
        status: 201, headers: { "Content-Type": "application/json" },
      });
    }));
    fireEvent.change(document.querySelectorAll("select")[0], { target: { value: "c1" } });
    fireEvent.change(screen.getByTestId("input-target"), { target: { value: "https://acme.test" } });
    fireEvent.click(screen.getByTestId("checkbox-consent"));
    fireEvent.click(screen.getByTestId("button-start-scan"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ clientId: "c1", target: "https://acme.test", consent: true });
    expect("auth" in sent[0]).toBe(false);
  });
});
