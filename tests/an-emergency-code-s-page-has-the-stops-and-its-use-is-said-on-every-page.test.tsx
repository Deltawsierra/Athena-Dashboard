// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import App from "@/App";
import AppShell from "@/components/AppShell";
import EmergencyAccountsPanel, { drillDue } from "@/components/EmergencyAccountsPanel";
import { queryClient } from "@/lib/queryClient";
import { _resetOwedPausesForTests } from "@/lib/owedPauses";

/**
 * The page side of an emergency account (server/emergency.ts): the code's field is
 * on the sign-in page, its session opens one page with the stops on it, and whoever
 * is signed in is told of its use.
 */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let sent: Array<{ method: string; url: string; body: unknown }>;
let answers: Record<string, () => Response>;

beforeEach(() => {
  sent = [];
  answers = { "GET /health": () => json({ status: "ok" }) };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    sent.push({ method, url: String(url), body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    return (answers[`${method} ${url}`] ?? (() => json({ message: "not answered in this test" }, 503)))();
  }));
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
});
afterEach(() => { cleanup(); _resetOwedPausesForTests(); queryClient.clear(); vi.unstubAllGlobals(); });

describe("an emergency code on the page", () => {
  it("opens, from the sign-in page, one page with the kill switch and the failsafe console on it, and the press goes", async () => {
    answers["GET /api/auth/check"] = () => json({ authenticated: false });
    answers["POST /api/auth/emergency"] = () => json({ emergency: { holder: "The night lead" } });
    answers["PATCH /api/ai-control"] = () => json({ killSwitchEnabled: true, stops: { sent: 1, accepted: 1 } });
    render(<App />);
    fireEvent.click(await screen.findByTestId("button-emergency-open"));
    fireEvent.change(screen.getByTestId("input-emergency-code"), { target: { value: " a-code " } });
    fireEvent.click(screen.getByTestId("button-emergency-signin"));
    expect((await screen.findByTestId("text-emergency-holder")).textContent).toContain("The night lead");
    expect(sent.find((one) => one.url === "/api/auth/emergency")?.body).toEqual({ code: "a-code", drill: false });
    // Whatever the page's reads are answered, its stops stay: every one but the press fails here.
    fireEvent.click(screen.getByRole("button", { name: /kill switch/i }));
    await screen.findByText(/The kill switch is engaged/);
    expect(screen.getByText("Failsafe console")).toBeTruthy();
  });

  it("opened again, the browser is shown the same page; and a code refused is said in the server's words", async () => {
    answers["GET /api/auth/check"] = () => json({ authenticated: true, emergency: { holder: "The night lead" } });
    const first = render(<App />);
    await screen.findByTestId("emergency-page");
    first.unmount();
    answers["GET /api/auth/check"] = () => json({ authenticated: false });
    answers["POST /api/auth/emergency"] = () => json({ message: "This code opens no emergency account" }, 401);
    render(<App />);
    fireEvent.click(await screen.findByTestId("button-emergency-open"));
    fireEvent.change(screen.getByTestId("input-emergency-code"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByTestId("button-emergency-signin"));
    expect((await screen.findByTestId("text-emergency-error")).textContent).toBe("This code opens no emergency account");
  });

  it("is said on every page to who is signed in, and an administrator acknowledges it", async () => {
    let used = [{ id: "e-1", holder: "The night lead", at: new Date().toISOString(), from: "10.0.0.7", drill: false }];
    answers["GET /api/emergency-notices"] = () => json(used);
    answers["POST /api/emergency-accounts/e-1/acknowledge"] = () => { used = []; return json({}); };
    const { hook } = memoryLocation({ path: "/tests" });
    render(<QueryClientProvider client={queryClient}><Router hook={hook}>
      <AppShell username="admin" isAdmin onLogout={() => undefined}><h1>a page</h1></AppShell>
    </Router></QueryClientProvider>);
    const notice = await screen.findByTestId("emergency-notices");
    expect(notice.textContent).toMatch(/Emergency code used: The night lead, .*, from 10\.0\.0\.7/);
    fireEvent.click(screen.getByTestId("button-acknowledge-e-1"));
    await waitFor(() => expect(screen.queryByTestId("emergency-notices")).toBeNull());
  });

  it("is made for a named person, shown once, and one alone or none is said to be too few", async () => {
    let rows: unknown[] = [];
    const row = { id: "e-1", holder: "The night lead", createdAt: new Date().toISOString(), lastUsedAt: null, lastDrillAt: null, revokedAt: null };
    answers["GET /api/emergency-accounts"] = () => json(rows);
    answers["POST /api/emergency-accounts"] = () => { rows = [row]; return json({ account: row, code: "the-code-itself" }, 201); };
    answers["DELETE /api/emergency-accounts/e-1"] = () => { rows = []; return json({ account: row, left: 0 }); };
    render(<QueryClientProvider client={queryClient}><EmergencyAccountsPanel /></QueryClientProvider>);
    expect((await screen.findByTestId("text-too-few-emergency-codes")).textContent).toContain("There is no emergency code");
    fireEvent.change(screen.getByTestId("input-emergency-holder"), { target: { value: "The night lead" } });
    fireEvent.click(screen.getByTestId("button-make-emergency-code"));
    expect((await screen.findByTestId("fresh-emergency-code")).textContent).toContain("the-code-itself");
    await waitFor(() => expect(screen.getByTestId("text-too-few-emergency-codes").textContent).toContain("rests on one person"));
    expect(screen.getByTestId("emergency-accounts").textContent).toContain("A drill is due");
    fireEvent.click(screen.getByTestId("button-withdraw-e-1"));
    expect((await screen.findByTestId("text-emergency-said")).textContent).toContain("No emergency code is left: make one.");
  });

  it("is due a drill when it never had one, or the last was over 90 days ago", () => {
    const day = 24 * 60 * 60 * 1000;
    expect(drillDue({ lastDrillAt: null })).toBe(true);
    expect(drillDue({ lastDrillAt: new Date(Date.now() - 91 * day).toISOString() })).toBe(true);
    expect(drillDue({ lastDrillAt: new Date(Date.now() - 5 * day).toISOString() })).toBe(false);
  });
});
