// @vitest-environment jsdom
/**
 * The Penetration Testing page asks for a login only where this scan signs in, sends it with that start and forgets it:
 * credentials typed for a start that would not carry them could go nowhere.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import PentestScan from "@/pages/PentestScan";
import { servedPage } from "./helpers/scan-permissions";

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
  [["/api/assurance/scan-permissions"], { served: true, ...servedPage() }],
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
  it("offers no field for a login while the scan does not sign in", () => {
    mount();
    expect(screen.queryByTestId("sign-in-fields")).toBeNull();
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

  it("sends the account with the start of a scan that signs in, and forgets it", async () => {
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
    fireEvent.click(screen.getByTestId("show-start-normal"));
    fireEvent.click(screen.getByTestId("switch-start-sign_in"));
    fireEvent.change(screen.getByTestId("input-why"), { target: { value: "The shop is behind a login" } });
    fireEvent.click(screen.getByTestId("button-turn-on"));
    for (const [field, value] of [["page", "https://acme.test/login"], ["user", "tester"], ["password", "a made-up word"], ["shown", "Sign out"]]) {
      fireEvent.change(screen.getByTestId(`sign-in-${field}`), { target: { value } });
    }
    fireEvent.click(screen.getByTestId("button-start-scan"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      permissions: { sign_in: { on: true, why: "The shop is behind a login" } },
      auth: { enabled: true, login_url: "https://acme.test/login", authenticated_marker: "Sign out", identities: [{ name: "test account", login_fields: { username: "tester", password: "a made-up word" } }] }, // pragma: allowlist secret
    });
    await waitFor(() => expect(screen.getByTestId("sign-in-password")).toHaveProperty("value", ""));
  });
});
