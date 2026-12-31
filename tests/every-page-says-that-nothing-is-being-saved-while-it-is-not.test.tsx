// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import AppShell from "@/components/AppShell";
import { STORE_NOTICE_TIMING } from "@/components/StoreNotice";
import { queryClient } from "@/lib/queryClient";
import { _resetOwedPausesForTests } from "@/lib/owedPauses";
import ChangePassword from "@/pages/ChangePassword";
import Login from "@/pages/Login";
import { storeHealthFrom } from "@shared/store-health";

/**
 * A server whose disk is full goes on, its Stops too, and keeps nothing it is
 * given (tests/a-store-that-cannot-write-refuses-nobody-a-stop-and-every-page-
 * says-so.test.ts). Every page says so, and the sign-in page: read from /health,
 * which needs neither a session nor the database.
 */

const SINCE = new Date().toISOString();
const store = (over: Record<string, unknown> = {}) => ({ status: "degraded", store: { saves: false, reads: true, why: "its disk is full", since: SINCE, ...over } });

/** What GET /health answers now; every other read fails, as it may while the store does. */
let answer: () => Response;
const says = (body: unknown, status = 200) => { answer = () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }); };

beforeEach(() => {
  Object.assign(STORE_NOTICE_TIMING, { everyMs: 30, deadlineMs: 2_000 });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url) === "/health" ? answer() : new Response("{}", { status: 503 }))));
});
afterEach(() => { cleanup(); _resetOwedPausesForTests(); queryClient.clear(); vi.unstubAllGlobals(); });

const user = { id: "u-1", username: "admin", role: "admin", email: null, isActive: true, mustChangePassword: true, createdAt: SINCE } as never;
const pages = {
  "a page": () => {
    const { hook } = memoryLocation({ path: "/tests" });
    return <Router hook={hook}><AppShell username="admin" isAdmin onLogout={() => undefined}><h1>a page</h1></AppShell></Router>;
  },
  "the page that sets a password": () => <ChangePassword user={user} admin onChanged={() => undefined} onLogout={() => undefined} />,
  "the sign-in page": () => <Login onAuthenticated={() => undefined} />,
};
const open = (page: keyof typeof pages) => render(<QueryClientProvider client={queryClient}>{pages[page]()}</QueryClientProvider>);
const said = () => screen.queryByTestId("store-notice")?.textContent ?? "";

describe("a server that can save nothing", () => {
  it.each(Object.keys(pages) as Array<keyof typeof pages>)("says so on %s: why, since when, what ends with it, and that every Stop is still sent", async (page) => {
    says(store());
    open(page);
    await waitFor(() => expect(said()).toContain("Nothing you change is being saved"));
    expect(said()).toContain(`its disk is full, since ${new Date(SINCE).toLocaleTimeString(undefined, { timeZoneName: "short" })}`);
    expect(said()).toMatch(/session ends with this server; a kill switch engaged now, and a pause still owed, are in its memory only until they can be stored/);
    expect(said()).toContain("Every Stop, every pause and the kill switch are still sent");
  });

  it("that cannot read its accounts either: the sign-in page says what still stops without this console, and who is signed in is told to stay", async () => {
    says(store({ reads: false }));
    open("the sign-in page");
    await waitFor(() => expect(said()).toContain("Nobody can sign in with a password until it can; an emergency code is still taken"));
    expect(said()).toContain("mythos-failsafe");
    expect(said()).toContain("the engine's own key");
    cleanup();
    open("a page");
    await waitFor(() => expect(said()).toContain("Keep it open and stay signed in"));
    expect(said()).toContain("Every Stop, every pause and the kill switch are still sent");
  });

  it("is said until it saves again, and through a read that failed, as last read", async () => {
    says(store());
    open("a page");
    await waitFor(() => expect(said()).toContain("Nothing you change is being saved"));
    says({}, 502);
    await waitFor(() => expect(said()).toContain("This is as last read"));
    expect(said()).toContain("Nothing you change is being saved");
    says({ status: "ok" });
    await waitFor(() => expect(said()).toBe(""));
  });

  it("nothing is said while it saves, nor made up from an answer that is neither", async () => {
    says({ status: "ok" });
    open("a page");
    await new Promise((later) => setTimeout(later, 80));
    expect(said()).toBe("");
    for (const odd of [null, "ok", {}, { status: "degraded" }, { status: "ok", store: {} }, store({ saves: "no" }), store({ since: 5 })]) {
      expect(storeHealthFrom(odd), JSON.stringify(odd)).toBe("unreadable");
    }
  });
});
