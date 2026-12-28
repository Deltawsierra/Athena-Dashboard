// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { STOP_LIST_TIMING } from "@/components/StopList";
import { queryClient } from "@/lib/queryClient";
import { _resetOwedPausesForTests } from "@/lib/owedPauses";
import ChangePassword from "@/pages/ChangePassword";
import Emergency from "@/pages/Emergency";
import Stops from "@/pages/Stops";

/** The page of stops, and the two pages of a session that holds little else (components/StopList.tsx). */
const NOW = new Date().toISOString();
const LIST = {
  scans: [{ testId: "t-1", runId: "run-1", target: "https://shop.example/", status: "running", startedAt: NOW }],
  retests: [{ runId: "rt-1", startedAt: NOW }],
  deployments: [{ uuid: "11111111-1111-4111-8111-111111111111", name: "Order desk", environment: "production", seenAt: NOW }],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let list: () => Response;
let sent: string[];

beforeEach(() => {
  STOP_LIST_TIMING.everyMs = 40;
  list = () => json(LIST);
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") sent.push(`${init.method} ${url} ${init.body ?? ""}`.trim());
    if (url === "/api/stop-list") return list();
    if (/\/abort$/.test(url)) return json({ stopped: true });
    if (/\/recompute$/.test(url)) return json({ decision: "paused", decisionLabel: "Deployment paused" });
    return json({ message: "not answered in this test" }, 503);
  }));
});
afterEach(() => { cleanup(); _resetOwedPausesForTests(); queryClient.clear(); vi.unstubAllGlobals(); });

const user = { id: "u-1", username: "admin", role: "admin", email: null, isActive: true, mustChangePassword: true, createdAt: NOW } as never;
const pages = {
  "the page of stops": () => <Stops admin />,
  "the emergency page": () => <Emergency holder="The night lead" onLogout={() => undefined} />,
  "the page that sets a password": () => <ChangePassword user={user} admin onChanged={() => undefined} onLogout={() => undefined} />,
};
const open = (page: keyof typeof pages) => {
  const { hook } = memoryLocation({ path: "/stops" });
  return render(<QueryClientProvider client={queryClient}><Router hook={hook}>{pages[page]()}</Router></QueryClientProvider>);
};

describe("the stops", () => {
  it.each(Object.keys(pages) as Array<keyof typeof pages>)("are on %s: each scan, each retest, each deployment, and one by its id", async (page) => {
    open(page);
    fireEvent.click(await screen.findByTestId("button-stop-scan-t-1"));
    fireEvent.click(screen.getByTestId("button-stop-retest-rt-1"));
    fireEvent.click(screen.getByTestId("stop-list-deployment-11111111-1111-4111-8111-111111111111").querySelector("[data-testid=button-pause-deployment]")!);
    expect(sent).toEqual([
      "POST /api/scans/t-1/abort", "POST /api/retests/rt-1/abort",
      'POST /api/assurance/deployments/11111111-1111-4111-8111-111111111111/recompute {"paused":true}',
    ]);
    await screen.findByTestId("pause-held");
    fireEvent.click(screen.getByTestId("button-gateway-off"));
    expect(sent.at(-1)).toBe("POST /api/assurance/gateway/watch {}");
    // Only the ordinary page lifts one.
    expect(screen.queryByTestId("button-lift-pause") !== null).toBe(page === "the page of stops");
    expect(screen.getByTestId("input-pause-by-id")).toBeTruthy();
  });

  it("stay when the next read fails, are said to be as last read, and are pressed as often as a person presses", async () => {
    open("the page of stops");
    const stop = await screen.findByTestId("button-stop-scan-t-1");
    list = () => json({}, 503);
    await waitFor(() => expect(screen.getByTestId("text-stop-list-unread").textContent).toContain("Each Stop is sent all the same"));
    fireEvent.click(stop);
    fireEvent.click(screen.getByTestId("button-stop-scan-t-1"));
    expect(sent.filter((one) => one.endsWith("/abort"))).toHaveLength(2);
  });

  it("never read as none: a first read that fails, and a server that has not read its scans, are each said", async () => {
    list = () => json({}, 503);
    open("the page of stops");
    expect((await screen.findByTestId("text-stop-list-unread")).textContent).toContain("could not be read");
    expect(screen.queryByTestId("text-nothing-running")).toBeNull();
    list = () => json({ ...LIST, scans: null, retests: [] });
    expect((await screen.findByTestId("text-scans-not-known")).textContent).toContain("is not known");
    expect(screen.queryByTestId("text-nothing-running")).toBeNull();
  });
});
