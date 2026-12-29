// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import App from "@/App";
import { lackingIn } from "@/lib/answerShape";
import { queryClient } from "@/lib/queryClient";

/**
 * SAFETY: an answer that lacks a part, a list or everything crashes no page: the part is said as not read, and every
 * control that stops something on the page is there and sends its stop.
 */
const USER = { id: "u1", username: "admin", role: "admin", email: null, isActive: true, mustChangePassword: false, createdAt: "2026-01-01T00:00:00Z" };
const SETTINGS: Record<string, unknown> = { id: "s", systemStatus: "active", killSwitchEnabled: false, overrideMode: false, activeSystems: ["penetration-testing"], maxConcurrentTests: 5, autoShutdownThreshold: 90, lastModifiedBy: null, lastModifiedAt: "2026-01-01T00:00:00Z" };
const without = (part: string) => Object.fromEntries(Object.entries(SETTINGS).filter(([key]) => key !== part));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let answers: Record<string, () => Response>, sent: string[];
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
beforeEach(() => {
  answers = {}; sent = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET", path = url.split("?")[0];
    if (path === "/api/auth/check") return json({ authenticated: true, user: USER });
    if (method !== "GET") { sent.push(`${method} ${path} ${String(init?.body ?? "")}`); return json({}); }
    return answers[path]?.() ?? json({ message: "not in this test" }, 503);
  }));
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });
const open = (path: string) => { window.history.replaceState(null, "", path); render(<App />); };

describe("AI Control", () => {
  it.each<[string, () => Response]>([
    ["nothing", () => json({})], ["null", () => json(null)], ["a list", () => json([])], ["a 500", () => json({ message: "Internal Server Error" }, 500)],
    ...Object.keys(SETTINGS).map((part): [string, () => Response] => [`all but ${part}`, () => json(without(part))]),
  ])("answered with %s, keeps its kill switch and sends it", async (_, answer) => {
    answers["/api/ai-control"] = answer;
    open("/ai-control");
    await waitFor(() => expect(screen.getByTestId("text-status").textContent).not.toBe(""));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/ai-control", expect.anything()));
    fireEvent.click(await screen.findByTestId("button-kill-switch"));
    fireEvent.click(await screen.findByTestId("button-confirm-kill-switch"));
    await waitFor(() => expect(sent.filter((one) => one.startsWith("PATCH /api/ai-control") && one.includes('"killSwitchEnabled":true'))).toHaveLength(1));
    expect(screen.queryByTestId("crash-stops")).toBeNull();
  });

  it("says of each part that is not there that it could not be read, and draws no switch as off that nobody read", async () => {
    answers["/api/ai-control"] = () => json({ id: "s" });
    open("/ai-control");
    await waitFor(() => expect(screen.getByTestId("text-status").textContent).toBe("Could not be read"));
    expect(screen.getByTestId("text-kill-switch-unknown").textContent).toContain("does not say whether it is engaged");
    expect(screen.getByTestId("text-systems-not-read")).toBeTruthy();
    expect(screen.getByTestId("text-limit-not-read")).toBeTruthy();
    expect((screen.getByTestId("switch-penetration-testing") as HTMLButtonElement).disabled).toBe(true);
  });
});

it.each([["{}", () => json({})], ["null", () => json(null)], ["a 500", () => json({}, 500)], ["no list of what is ready", () => json({ engineId: "engine-1", awaitingSignatures: [], recent: [] })]])(
  "Failsafe, its state answered with %s, still drafts a pause, a stand-down and a terminate", async (_, answer) => {
    answers["/api/failsafe/status"] = () => json({ configured: true, reachable: true, authorized: true, detail: "ok", defaultEngineId: "engine-1" });
    answers["/api/failsafe/state"] = answer;
    open("/failsafe");
    for (const stop of ["pause", "stand_down", "terminate"]) await waitFor(() => expect((screen.getByTestId(`button-draft-${stop}`) as HTMLButtonElement).disabled).toBe(false));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).startsWith("/api/failsafe/state"))).toBe(true));
    expect(screen.queryByTestId("crash-stops")).toBeNull();
  });

it("a running scan whose row lacks its kind and its start keeps its Stop on the page of the tests", async () => {
  answers["/api/tests"] = () => json([{ id: "t1", clientId: null, status: "running", findings: { runId: "run-1", results: [] } }]);
  for (const list of ["clients", "sites"]) answers[`/api/${list}`] = () => json([]);
  open("/tests");
  fireEvent.click(await screen.findByTestId("button-stop-t1"));
  await waitFor(() => expect(sent.some((one) => one.startsWith("POST /api/scans/t1/abort"))).toBe(true));
});

it("a page whose list came as something else says it could not be read, and the stop in the bar stays", async () => {
  for (const list of ["clients", "tests", "sites"]) answers[`/api/${list}`] = () => json({});
  open("/clients");
  await waitFor(() => expect(document.querySelector("main")!.textContent).toContain("this server's answer lacks what this page is drawn from"));
  expect(screen.getByTestId("link-top-stops").getAttribute("href")).toBe("/stops");
  expect(lackingIn("/api/findings/summary", { open: {}, byMonth: [], byEnvironment: [], byClient: [] })).toBe('this server\'s answer lacks "topOpen"');
  expect(lackingIn("/api/something/else", null)).toBeNull();
});
