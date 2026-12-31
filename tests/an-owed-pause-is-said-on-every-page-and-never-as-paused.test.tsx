// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import AppShell from "@/components/AppShell";
import { queryClient } from "@/lib/queryClient";
import { OWED_TIMING, _resetOwedPausesForTests } from "@/lib/owedPauses";

/**
 * A deployment's pause the backend has not saved yet is sent again by this
 * server until it is in force (tests/an-owed-pause-is-sent-again-until-an-answer-
 * says-it-is-in-force.test.ts). Every page says so under its top bar -- not
 * paused yet, sending again, how often and since when -- and says "paused" of
 * none before an answer did.
 */

const DEP = "11111111-2222-4333-8444-555555555555";
// Pressed today, whenever this runs; and a day it was not.
const FIRST = new Date().toISOString();
const DAYS_AGO = "2026-01-02T10:20:03.000Z";
const at = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeZoneName: "short" });
const pause = (over: Record<string, unknown> = {}) => ({
  deploymentUuid: DEP, state: "owed", firstPressedAt: FIRST, presses: 1, timesSent: 4, lastSentAt: FIRST,
  lastAnswer: "Not paused. Another transaction holds this deployment's record.", decision: "ready", endedAt: null, ...over,
});

/** What GET /api/assurance/owed-pauses answers now. */
let answer: () => Response;
let reads = 0;
const says = (...pauses: unknown[]) => { answer = () => new Response(JSON.stringify({ readAt: FIRST, pauses }), { status: 200, headers: { "Content-Type": "application/json" } }); };

beforeEach(() => {
  Object.assign(OWED_TIMING, { owedMs: 30, otherwiseMs: 60, deadlineMs: 2_000 });
  reads = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (!String(url).endsWith("/api/assurance/owed-pauses")) return new Response("{}", { status: 503 });
    reads += 1;
    return answer();
  }));
});
afterEach(() => { cleanup(); _resetOwedPausesForTests(); queryClient.clear(); vi.unstubAllGlobals(); });

function open(path: string) {
  const { hook } = memoryLocation({ path });
  render(<Router hook={hook}><AppShell username="admin" isAdmin onLogout={() => undefined}><h1>a page</h1></AppShell></Router>);
}
const banner = () => screen.queryByTestId("owed-pauses");
const said = () => banner()?.textContent ?? "";

describe("a pause that is owed", () => {
  it.each(["/dashboard", "/tests", "/failsafe"])("is said on %s: not paused yet, how often it was sent, since when, and what the backend said", async (path) => {
    says(pause());
    open(path);
    await waitFor(() => expect(said()).toContain("Not paused yet, sending again:"));
    expect(said()).toContain(`Sent 4 times since ${at(FIRST)}.`);
    expect(said()).toContain("Another transaction holds this deployment's record");
    expect(said()).not.toMatch(/\bPaused\b/);
    expect(banner()!.querySelector("a")!.getAttribute("href")).toBe(`/assurance?deployment=${DEP}`);
    expect(said()).toContain(`deployment ${DEP}`);
  });

  it("in the server's memory only is said so, with why; and when it was stored, once it was", async () => {
    says(pause({ notStored: "database or disk is full", storedAt: null }));
    open("/dashboard");
    await waitFor(() => expect(said()).toContain("Held in this server's memory only (database or disk is full): a restart forgets it"));
    says(pause({ notStored: null, storedAt: FIRST }));
    await waitFor(() => expect(said()).toContain(`Stored at ${at(FIRST)}: a restart goes on sending it.`));
    expect(said()).not.toContain("memory only");
    says(pause());
    await waitFor(() => expect(screen.queryByTestId("text-owed-pause-stored")).toBeNull());
  });

  it("is named once a page has read the deployments, and its count goes up as it is sent", async () => {
    queryClient.setQueryData(["/api/assurance/deployments"], [{ uuid: DEP, name: "Edge gateway" }]);
    says(pause());
    open("/dashboard");
    await waitFor(() => expect(said()).toContain("Edge gateway"));
    says(pause({ timesSent: 5 }));
    await waitFor(() => expect(said()).toContain(`Sent 5 times since ${at(FIRST)}.`));
  });

  it("pressed on another day, as one a console before this was asked for may be, says the day too", async () => {
    says(pause({ firstPressedAt: DAYS_AGO }));
    open("/dashboard");
    await waitFor(() => expect(said()).toContain(`since ${new Date(DAYS_AGO).toLocaleString(undefined, { timeZoneName: "short" })}.`));
  });

  it("is said to be paused only once an answer said so, and then only for a while", async () => {
    says(pause());
    open("/dashboard");
    await waitFor(() => expect(said()).toContain("Not paused yet"));
    says(pause({ state: "paused", decision: "paused", endedAt: new Date().toISOString() }));
    await waitFor(() => expect(said()).toContain("Paused: the backend says it is in force"));
    expect(said()).not.toContain("Not paused");
    says(pause({ state: "paused", decision: "paused", endedAt: new Date(Date.now() - 61_000).toISOString() }));
    await waitFor(() => expect(banner()).toBeNull());
  });

  it.each([
    ["refused", "Not paused: the backend refused the pause, and it is sent no more"],
    ["not_in_force", "Not paused: the backend answered the pause and another decision is in force"],
    ["a state from a newer server", "Not known to be paused"],
  ])("ended %s, stays said, and not as paused", async (state, words) => {
    says(pause({ state, endedAt: new Date(Date.now() - 300_000).toISOString() }));
    open("/dashboard");
    await waitFor(() => expect(said()).toContain(words));
  });

  it("is still shown, as last read, when this server cannot be read; and is never dropped as if it were over", async () => {
    says(pause());
    open("/dashboard");
    await waitFor(() => expect(said()).toContain("Not paused yet"));
    answer = () => new Response("nope", { status: 502 });
    await waitFor(() => expect(screen.getByTestId("text-owed-pauses-unread").textContent).toContain("Whether each is still being sent is not known"));
    expect(said()).toContain("Not paused yet, sending again:");
    says(pause({ timesSent: 9 }));
    await waitFor(() => expect(screen.queryByTestId("text-owed-pauses-unread")).toBeNull());
    expect(said()).toContain("Sent 9 times");
  });
});

it("with none owed, a page says nothing of it, and goes on asking", async () => {
  says();
  open("/dashboard");
  await waitFor(() => expect(reads).toBeGreaterThan(2));
  expect(banner()).toBeNull();
});
