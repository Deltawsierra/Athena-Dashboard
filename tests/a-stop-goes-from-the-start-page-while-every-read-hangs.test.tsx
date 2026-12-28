// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import App from "@/App";

// The decorative layers want a GPU and a layout engine jsdom does not have; the app is what is under test.
vi.mock("@/components/three/AmbientField", () => ({ default: () => null }));
vi.mock("@/components/MagneticCursor", () => ({ default: () => null }));
vi.mock("@/components/CursorGlow", () => ({ default: () => null }));
vi.mock("@/components/SmoothScroll", () => ({ default: ({ children }: { children: unknown }) => children }));

/**
 * SAFETY: from the start page the stops are one click away and leave while every read hangs. The way there
 * stands first in the menu, in the top bar of a narrow window and beside the page's first question, and is
 * drawn before anything was read. Leaving the start page lets go of every read it had open, so none of them
 * keeps one of the browser's few connections from a stop.
 */
const USER = { id: "u1", username: "admin", role: "admin", email: null, isActive: true, mustChangePassword: false, createdAt: "2026-01-01T00:00:00Z" };
const OF_THE_START_PAGE = ["/api/ai-control", "/api/stop-list", "/api/clients", "/api/sites", "/api/tests", "/api/assurance/deployments", "/api/findings/summary", "/api/engine/runs"];

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

it("the stops are one click from the start page, and leave while every read hangs", async () => {
  /** Every read that was asked for and neither answered nor let go of. */
  const open: string[] = [];
  const sent: string[] = [];
  vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    if (url === "/api/auth/check") return Promise.resolve(new Response(JSON.stringify({ authenticated: true, user: USER }), { headers: { "Content-Type": "application/json" } }));
    if (method !== "GET") { sent.push(`${method} ${url}`); return new Promise(() => undefined); }
    open.push(url);
    return new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => { open.splice(open.indexOf(url), 1); reject(new DOMException("let go", "AbortError")); });
    });
  }));
  window.history.replaceState(null, "", "/dashboard");
  render(<App />);

  const first = await screen.findByTestId("start-stopped");
  await waitFor(() => expect(OF_THE_START_PAGE.filter((one) => !open.includes(one))).toEqual([]));
  expect(first.textContent).toContain("reading whether it is engaged");
  expect(first.textContent).not.toMatch(/not engaged|none of/);
  for (const link of [within(screen.getByTestId("nav-pinned")).getAllByRole("link")[0], screen.getByTestId("link-top-stops"), screen.getByTestId("link-start-stops")]) {
    expect(link.getAttribute("href")).toBe("/stops");
  }

  fireEvent.click(screen.getByTestId("link-start-stops"));
  fireEvent.click(await screen.findByTestId("button-stop-all-three"));
  for (const stop of ["POST /api/replicas/stop-all", "POST /api/achilles/stop-all", "PATCH /api/ai-control"]) expect(sent).toContain(stop);
  // The Stops page reads its own list; nothing else of the start page is still open.
  await waitFor(() => expect(OF_THE_START_PAGE.filter((one) => one !== "/api/stop-list" && open.includes(one))).toEqual([]));
  expect(open.filter((one) => one === "/api/stop-list")).toHaveLength(1);
});
