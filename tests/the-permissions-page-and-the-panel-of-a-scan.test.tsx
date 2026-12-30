// @vitest-environment jsdom
/**
 * The Permissions page and the panel of one scan: off is one press, on asks once and needs a reason, a lock holds, what
 * differs stands out, and a person who may not change anything is shown it all the same.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { ScanPermissionsPanel, StartPermissions } from "@/components/ScanPermissions";
import { queryClient } from "@/lib/queryClient";
import PermissionsPageScreen from "@/pages/Permissions";
import { servedPage, servedPanel } from "./helpers/scan-permissions";

let served: unknown;
let sent: { url: string; body: Record<string, unknown> }[] = [];
let answer: { status: number; body: unknown } | null = null;

beforeEach(() => {
  [sent, answer] = [[], null];
  queryClient.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      sent.push({ url, body: JSON.parse(String(init.body)) as Record<string, unknown> });
      if (answer !== null) return new Response(JSON.stringify(answer.body), { status: answer.status });
    }
    return new Response(JSON.stringify(served), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = (what: JSX.Element) => render(<QueryClientProvider client={queryClient}>{what}</QueryClientProvider>);
const SCAN = "0d9a4c1e-1111-4222-8333-444455556666";

describe("the Permissions page", () => {
  it("turns off with one press, and on only with a reason", async () => {
    served = { served: true, ...servedPage() };
    show(<PermissionsPageScreen />);
    fireEvent.click(await screen.findByTestId("switch-start_penetration_tests"));
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ version: 0, on: false }));
    await waitFor(() => expect(screen.getByTestId("switch-email_report")).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByTestId("switch-email_report"));
    expect(sent).toHaveLength(1);
    expect(screen.getByTestId("button-turn-on")).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByTestId("input-why"), { target: { value: "Every customer asked" } });
    answer = { status: 409, body: { error: "Somebody changed this meanwhile.", code: "changed_meanwhile" } };
    fireEvent.click(screen.getByTestId("button-turn-on"));
    expect((await screen.findByTestId("permission-refused")).textContent).toContain("changed this meanwhile");
    expect(sent.at(-1)).toEqual({ url: expect.stringContaining("/scan-permissions/defaults/email_report"), body: { version: 0, on: true, why: "Every customer asked" } });
  });

  it("holds a locked one, says who differs, and lets a reader change nothing", async () => {
    const reader = servedPage({
      email_report: { locked: true, version: 2, stored: true, changed: { at: "2026-12-12T10:00:00Z", by: "admin-1", why: "Not in this contract" } },
      open_tickets: { scans: { count: 2, named: [] } },
    });
    served = { served: true, ...reader, you: { may_change_defaults: false, may_turn_off_in_a_scan: false } };
    show(<PermissionsPageScreen />);
    expect((await screen.findByTestId("permission-email_report")).textContent).toContain("Locked off. admin-1");
    expect(screen.getByTestId("differs-open_tickets").textContent).toBe("2 scans differ");
    for (const each of screen.getAllByRole("switch")) expect(each).toHaveProperty("disabled", true);
    expect(screen.queryByTestId("unlock-email_report")).toBeNull();
    expect(screen.getByTestId("only-admins")).toBeTruthy();
  });

  it("says where the assistant's text goes, sends a yes for exactly that, and what is still kept by this console", async () => {
    const goes = "The text of the alerts leaves your network for models.example.test.";
    served = { served: true, ...servedPage({
      assistant_reads_alerts: { assistant: { goes, bound_to: "b1", before: ["Northwind"], off_here: null }, customers: { count: 1, named: [{ uuid: SCAN, name: "Northwind", on: true, version: 1, since: null }] } },
      assistant_told_results: { assistant: { goes: null, bound_to: null, before: [], off_here: null } },
    }) };
    show(<PermissionsPageScreen />);
    expect((await screen.findByTestId("goes-assistant_reads_alerts")).textContent).toBe(`Once it is on: ${goes}`);
    // With no assistant set there is nothing to turn on, and nothing single to turn it on for.
    expect(screen.getByTestId("switch-assistant_told_results")).toHaveProperty("disabled", true);
    expect(screen.queryByTestId("who-may-assistant_told_results")).toBeNull();
    fireEvent.click(screen.getByTestId("switch-assistant_reads_alerts"));
    expect(screen.getByTestId("ask-why").textContent).toContain("for all customers?");
    fireEvent.change(screen.getByTestId("input-why"), { target: { value: "They asked" } });
    fireEvent.click(screen.getByTestId("button-turn-on"));
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ version: 0, on: true, why: "They asked", bound_to: "b1" }));
    fireEvent.click(screen.getByTestId("differs-assistant_reads_alerts"));
    fireEvent.click(await screen.findByText("Back to normal"));
    await waitFor(() => expect(sent.at(-1)).toEqual({ url: expect.stringContaining(`/customers/${SCAN}/assistant_reads_alerts`), body: { version: 1, on: null } }));
    expect(screen.getByTestId("before-assistant_reads_alerts").textContent).toContain("On since before the update");
    // What moved here is not set elsewhere.
    expect(screen.getByTestId("set-elsewhere").textContent).toContain("The gateway");
    expect(screen.getByTestId("set-elsewhere").textContent).not.toMatch(/ssistant/);
  });

  it("says plainly that an older backend serves none", async () => {
    served = { served: false };
    show(<PermissionsPageScreen />);
    expect((await screen.findByTestId("permissions-not-served")).textContent).toContain("newer version");
  });
});

describe("the panel of a scan", () => {
  it("shows what differs with one press back, folds the rest away, and says what a running scan cannot do", async () => {
    served = servedPanel(true);
    show(<ScanPermissionsPanel scan={SCAN} />);
    expect((await screen.findByTestId("differ-count")).textContent).toBe("1 differs from normal");
    expect(screen.queryByTestId("scan-permission-open_tickets")).toBeNull();
    fireEvent.click(screen.getByTestId("show-normal"));
    expect(screen.getByTestId("switch-scan-open_tickets")).toHaveProperty("disabled", true);
    expect(screen.getByTestId("scan-permissions").textContent).toContain("counts from the next one");
    expect(screen.getByTestId("scan-permissions").textContent).toContain("does not stop the scan");
    fireEvent.click(screen.getByTestId("back-email_report"));
    await waitFor(() => expect(sent.at(-1)?.body).toEqual({ on: null, version: 1 }));
  });

  it("says what was not done, never as nothing found", async () => {
    served = { ...servedPanel(false), not_done: [{ permission: "email_report", said: "The report was not emailed.", why: "Locked off for every scan", at: "2026-12-30T10:00:00Z" }] };
    show(<ScanPermissionsPanel scan={SCAN} />);
    expect((await screen.findByTestId("not-done")).textContent).toContain("The report was not emailed. Locked off for every scan");
  });
});

describe("the start form", () => {
  it("takes a typed address as this scan's yes, lets it be turned off, and asks why for what is off by default", async () => {
    served = { served: true, ...servedPage() };
    const change = vi.fn();
    show(<StartPermissions emailTyped value={{}} onChange={change} />);
    expect((await screen.findByTestId("start-permission-email_report")).textContent).toContain("an address is typed");
    fireEvent.click(screen.getByTestId("switch-start-email_report"));
    expect(change).toHaveBeenLastCalledWith({ email_report: { on: false } });
    fireEvent.click(screen.getByTestId("show-start-normal"));
    expect(screen.queryByTestId("start-permission-start_vulnerability_scans")).toBeNull();
    expect(screen.queryByTestId("start-permission-assistant_reads_alerts")).toBeNull();
    fireEvent.click(screen.getByTestId("switch-start-open_tickets"));
    fireEvent.change(screen.getByTestId("input-why"), { target: { value: "They asked" } });
    fireEvent.click(screen.getByTestId("button-turn-on"));
    expect(change).toHaveBeenLastCalledWith({ open_tickets: { on: true, why: "They asked" } });
  });
});
