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
import { NO_SIGN_IN } from "@shared/scan-permissions";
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

describe("what the engine keeps to", () => {
  const off = { what: "What it does.", asks: "Something may then happen.", at_start: false, changed: { at: "2026-12-30T10:00:00Z", by: "admin-1", why: "" }, locked: null, may_turn_off: true, may_turn_on: false, version: 2, id: "sign_in", title: "Sign in to the tested system", on: false, normal: false, own: false, differs: false, said: "Off for this scan", of_the_engine: true };
  const signed = { revision: 2, signed_at: "2026-12-30T10:00:00Z", due: false, signs_in: true };
  const holds = { revision: 1, reason: "read", in_force_since: "2026-12-30T09:00:00Z", read: "ok", not_read_since: null, off_since: {}, applied: { sign_in: { on: true } } };
  const panel = (engine: object) => ({ ...servedPanel(true), permissions: [off], signed, engine });

  it("waits for the engine until the engine says so, and says when it does not answer", async () => {
    served = panel(holds);
    show(<ScanPermissionsPanel scan={SCAN} />);
    expect((await screen.findByTestId("engine-sign_in")).textContent).toBe("Saved. Waiting for the engine.");
    queryClient.setQueryData([`/api/assurance/scan-permissions/scans/${SCAN}`], panel({ ...holds, revision: 2, off_since: { sign_in: "2026-12-30T10:00:04Z" }, applied: { sign_in: { on: false } } }));
    await waitFor(() => expect(screen.getByTestId("engine-sign_in").textContent).toMatch(/^In force since /));
    queryClient.setQueryData([`/api/assurance/scan-permissions/scans/${SCAN}`], panel({ unread: true }));
    await waitFor(() => expect(screen.getByTestId("engine-sign_in").textContent).toContain("not known"));
  });

  it("says what was not tested, and that such a scan did not look at everything", async () => {
    served = { ...servedPanel(false), not_tested: [{ check: "sign_in", permission: "sign_in", title: "Sign in to the tested system", said: "What is behind the sign-in was not tested to the end.", asked: true, at: "2026-12-30T10:00:04Z" }] };
    show(<ScanPermissionsPanel scan={SCAN} />);
    const said = (await screen.findByTestId("not-tested")).textContent;
    expect(said).toContain("What is behind the sign-in was not tested to the end.");
    expect(said).toContain("does not mean that nothing is there");
  });

  it("shows no switch for what nobody can turn on, and says why", async () => {
    served = { served: true, ...servedPage() };
    show(<PermissionsPageScreen />);
    expect((await screen.findByTestId("cannot-wrong_passwords")).textContent).toContain("Off for everybody. It needs the customer's contract");
    expect(screen.queryByTestId("switch-wrong_passwords")).toBeNull();
    expect(screen.queryByTestId("lock-wrong_passwords")).toBeNull();
  });
});

describe("the start form", () => {
  it("asks for the test account only where this scan signs in, and forgets it with the switch", async () => {
    served = { served: true, ...servedPage() };
    const typed = vi.fn();
    show(<StartPermissions emailTyped={false} value={{}} onChange={vi.fn()} signIn={NO_SIGN_IN} onSignIn={typed} />);
    fireEvent.click(await screen.findByTestId("show-start-normal"));
    expect(screen.queryByTestId("sign-in-fields")).toBeNull();
    cleanup();
    show(<StartPermissions emailTyped={false} value={{ sign_in: { on: true, why: "The shop" } }} onChange={vi.fn()} signIn={NO_SIGN_IN} onSignIn={typed} />);
    expect(await screen.findByTestId("sign-in-password")).toHaveProperty("type", "password");
    fireEvent.change(screen.getByTestId("sign-in-user"), { target: { value: "tester" } });
    expect(typed).toHaveBeenLastCalledWith({ ...NO_SIGN_IN, user: "tester" });
    fireEvent.click(screen.getByTestId("switch-start-sign_in"));
    expect(typed).toHaveBeenLastCalledWith(NO_SIGN_IN);
  });

  it("takes a typed address as this scan's yes, lets it be turned off, and asks why for what is off by default", async () => {
    served = { served: true, ...servedPage() };
    const change = vi.fn();
    show(<StartPermissions emailTyped value={{}} onChange={change} signIn={NO_SIGN_IN} onSignIn={vi.fn()} />);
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
