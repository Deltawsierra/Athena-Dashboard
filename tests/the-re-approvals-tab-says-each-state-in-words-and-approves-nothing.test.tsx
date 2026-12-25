// @vitest-environment jsdom
/**
 * The Re-approvals tab: the approvals a stop cancelled, as the action gate lists them,
 * each state in words of its own (client/src/components/authority/Reapprovals.tsx).
 *
 * It needs no deployment and no sign-in to Athena-Backend, so neither is asked for. It is
 * read on opening and on a press, never by a poll. It approves nothing. Someone who is not
 * an administrator is told so, and nothing is asked. None of the ways the list is not in
 * hand is ever drawn as none cancelled. The Failsafe console links to it and reads nothing
 * of it.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import fs from "fs";
import path from "path";

import { ReapprovalsView } from "@/components/authority/Reapprovals";
import { getQueryFn, queryClient as appQueryClient } from "@/lib/queryClient";
import Authority from "@/pages/Authority";
import Failsafe from "@/pages/Failsafe";
import { SAMPLE_LABEL } from "@/sample";
import type { Reapproval, Reapprovals } from "@shared/reapprovals";

const LIST = "/api/action-gate/reapprovals";
const entry = (over: Partial<Reapproval> = {}): Reapproval => ({
  approval: "sha256:1a2b", step: "approval:refund", approver: "alex", tool: { kind: "mcp_server", identifier: "payments" }, effectClass: "write",
  grantedFor: { action: "refund", resource: "claim 7", destination: "acct-7731" }, issuedAt: "2026-11-02T10:00:00.000Z", expiresAt: "2026-11-03T10:00:00.000Z", singleUse: true, status: "cancelled", ...over,
});
const UNKNOWN: Reapproval = { approval: null, step: null, approver: null, tool: null, effectClass: null, grantedFor: { action: null, resource: null, destination: null }, issuedAt: null, expiresAt: null, singleUse: null, status: "not known" };
const list = (entries: Reapproval[], over: Partial<Reapprovals> = {}): Reapprovals => ({ entries, total: entries.length, returned: entries.length, truncated: false, rowsKept: "ledger file", notKnown: 0, rowsUnreadable: null, readAt: "2026-11-02T10:06:00.000Z", ...over });
const NONE = "The gate lists no approval that a pause, stand-down or terminate cancelled.";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

/** The page over a server that answers the list so; every address it asked for. */
function mount(answer: () => [number, unknown], { role = "admin", page = "reapprovals" }: { role?: string; page?: "reapprovals" | "failsafe" } = {}) {
  const reads: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    reads.push(`${init?.method ?? "GET"} ${url}`);
    const [status, body] = String(url) === LIST ? answer()
      : String(url) === "/api/auth/check" ? [200, { authenticated: true, user: { id: "u1", username: "alex", role } }] as [number, unknown] : [503, { error: "not served here" }] as [number, unknown];
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }));
  const client = new QueryClient({ defaultOptions: { ...appQueryClient.getDefaultOptions(), queries: { ...appQueryClient.getDefaultOptions().queries, queryFn: getQueryFn({ on401: "throw" }) } } });
  const location = memoryLocation({ path: `/authority/reapprovals`, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={location.hook} searchHook={location.searchHook}>{page === "failsafe" ? <Failsafe /> : <Authority params={{ screen: "reapprovals" }} />}</Router>
    </QueryClientProvider>,
  );
  return { reads, listReads: () => reads.filter((one) => one.endsWith(LIST)).length };
}
/** What a card says beside a label. */
const fact = (card: HTMLElement, label: string) => within(card).getByText(label, { exact: true }).nextElementSibling?.textContent;
const view = (data: Reapprovals) => { render(<ReapprovalsView data={data} />); return screen.getByTestId("reapprovals"); };

describe("the approvals a stop cancelled", () => {
  it("each entry names its step, approver, tool, what it was granted for, its times and where it stands", () => {
    const [card] = within(view(list([entry()]))).getAllByTestId("reapproval");
    expect(card.textContent).toContain("approval:refund");
    expect(card.textContent).toContain("cancelled by a stop");
    expect(Object.fromEntries(["Approver", "Tool", "Effect class", "Single use", "Issued", "Expires", "Granted for action", "Granted for resource", "Granted for destination", "Approval"]
      .map((label) => [label, fact(card, label)]))).toEqual({
      Approver: "alex", Tool: "MCP server payments", "Effect class": "write", "Single use": "yes", Issued: "2026-11-02T10:00:00.000Z", Expires: "2026-11-03T10:00:00.000Z",
      "Granted for action": "refund", "Granted for resource": "claim 7", "Granted for destination": "acct-7731", Approval: "sha256:1a2b",
    });
  });

  it("an entry not known is listed, says so, and is counted at the top; a word not known here is said as served", () => {
    const four = list([entry(), UNKNOWN, entry({ status: "parked" }), entry({ status: null })], { notKnown: 1 });
    expect(within(view(four)).getByTestId("reapprovals-not-known").textContent).toBe("1 entry is not known: the gate could not read it in full.");
    cleanup();
    // The gate counts them over all it has: more than are on the screen, which is then said.
    const bounded = (entries: Reapproval[]) => within(view(list(entries, { total: 700, truncated: true, notKnown: 12 }))).getByTestId("reapprovals-not-known").textContent;
    expect(bounded([entry(), UNKNOWN])).toBe("12 entries are not known: the gate could not read them in full. 1 of them is shown here.");
    cleanup();
    expect(bounded([entry()])).toBe("12 entries are not known: the gate could not read them in full. None of them is shown here.");
    cleanup();
    expect(within(view(four)).getAllByTestId("reapproval").map((one) => one.textContent)).toEqual([
      expect.stringContaining("cancelled by a stop"), expect.stringContaining("not known: the gate could not read this entry in full"),
      expect.stringContaining("not recognised here: parked"), expect.stringContaining("where it stands was not said"),
    ]);
  });

  it("a field that could not be read is said to be, apart from one the gate does not give", () => {
    const [card] = within(view(list([entry({ approver: null, expiresAt: null, unreadableFields: ["expiresAt"] })]))).getAllByTestId("reapproval");
    expect([fact(card, "Approver"), fact(card, "Expires")]).toEqual(["not said", "could not be read"]);
    cleanup();
    const tools = [
      entry({ tool: null }), entry({ tool: null, unreadableFields: ["tool"] }), entry({ tool: { kind: null, identifier: "pay" } }),
      entry({ tool: { kind: null, identifier: "pay" }, unreadableFields: ["tool.kind"] }), entry({ tool: { kind: "skill", identifier: null } }), entry({ tool: { kind: "robot", identifier: "arm" } }), entry({ tool: { kind: "tool", identifier: "pay" } }),
    ];
    expect(within(view(list(tools))).getAllByTestId("reapproval").map((one) => fact(one, "Tool"))).toEqual([
      "not said", "could not be read", "kind not said, pay", "could not be read, pay", "Agent skill, name not said", "robot arm", "pay",
    ]);
  });

  it("none is said only when the gate read its rows and counts none", () => {
    expect(within(view(list([]))).getByTestId("reapprovals-none").textContent).toBe(NONE);
    cleanup();
    expect(view(list([], { total: 3 })).textContent).toContain("The gate counts 3 and listed none of them: which they are is not known.");
    cleanup();
    // No total, whatever it says it returned: not known, never none.
    for (const returned of [0, null]) {
      const shown = view(list([], { total: null, returned }));
      expect(shown.textContent, String(returned)).toContain("did not say how many it counts, so which approvals a stop cancelled is not known");
      expect(shown.textContent).not.toContain(NONE);
      cleanup();
    }
    cleanup();
    for (const over of [{ rowsUnreadable: "the rows could not be read (OSError)", notKnown: null, total: null, returned: 0 }, { unreadable: { entries: 2 } }] as Array<Partial<Reapprovals>>) {
      const shown = view(list([], over));
      expect(within(shown).queryByTestId("reapprovals-none"), JSON.stringify(over)).toBeNull();
      expect(shown.textContent).toMatch(/could not be read|could not read its approval rows: which approvals a stop cancelled is not known/);
      cleanup();
    }
  });

  it("a bounded list says how many there are, and where the gate keeps them says what is not listed", () => {
    expect(view(list([entry()], { truncated: true, total: 700, returned: 500, rowsKept: "ledger file" })).textContent).toMatch(/Showing the newest 500 of 700\..*outlasts a restart/);
    cleanup();
    expect(view(list([entry()], { truncated: true, total: null, rowsKept: "memory since start" })).textContent).toMatch(/of more: how many was not said\..*cancelled before the gate last started is not listed/);
    cleanup();
    expect(view(list([entry()], { rowsKept: null })).textContent).toContain("The gate did not say whether what it lists outlasts a restart.");
    cleanup();
    expect(view(list([entry()], { rowsKept: "a drawer" })).textContent).toContain("Where the gate keeps these is not recognised here: a drawer.");
  });
});

describe("the Re-approvals tab", () => {
  it("is read once on opening, with no deployment and no backend sign-in asked for, and again only on a press", async () => {
    let answers = 0;
    const { reads, listReads } = mount(() => { answers += 1; return [200, list(answers === 1 ? [entry()] : [])]; });
    expect(await screen.findByTestId("reapproval")).toBeTruthy();
    expect(listReads()).toBe(1);
    expect(reads.filter((one) => one.includes("/api/assurance/"))).toEqual([]);
    expect(screen.queryByTestId("authority-deployment")).toBeNull();
    expect(screen.getByTestId("authority-tab-reapprovals").getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByTestId("button-reapprovals-again"));
    expect((await screen.findByTestId("reapprovals-none")).textContent).toBe(NONE);
    expect(listReads()).toBe(2);
  });

  it("always says that it approves nothing, and offers no way to", async () => {
    mount(() => [200, list([entry()])]);
    await screen.findByTestId("reapproval");
    expect(screen.getByTestId("reapprovals-what-it-is").textContent).toBe(
      "This list approves nothing. Each approver signs again, one at a time, outside this console. A cancelled approval stays listed after it is signed again, " +
      "until it expires, is spent or is revoked. An approval nobody had presented to the gate before the stop is cancelled too, and is not listed.",
    );
    expect(within(screen.getByTestId("reapprovals-section")).getAllByRole("button").map((one) => one.textContent)).toEqual(["Read again"]);
  });

  it("each way the list is not in hand has its own words, and none reads as none cancelled", async () => {
    const said: string[] = [];
    for (const [status, code] of [[503, "action_gate_not_configured"], [502, "action_gate_refused_key"], [502, "action_gate_list_not_served"], [504, "action_gate_no_answer"], [504, "action_gate_late"], [502, "action_gate_answer_too_long"]] as const) {
      mount(() => [status, { error: "the server's words", code }]);
      const words = (await screen.findByTestId("reapprovals-unread")).textContent!;
      expect(words, code).toMatch(code === "action_gate_not_configured" ? /cannot be read/ : /is not known here/);
      expect(screen.queryByTestId("reapprovals-none"), code).toBeNull();
      said.push(words);
      cleanup();
    }
    expect(new Set(said).size).toBe(6);
    // A gate that was late is up, as far as is known: the reader is told to ask again, not that it cannot be reached.
    expect(said[4]).toBe("The gate did not answer in time: read it again. Until it answers, which approvals a stop cancelled is not known here.");
    expect(said[3]).toContain("could not be reached");
    // What a gate with no reviewer role answers: it knows no key of that role (401), or this one is of another (403).
    expect(said[1]).toContain("not one the gate knows, or not of its reviewer role");
    mount(() => [502, { error: "The gate answered 500, which is not its list.", code: "action_gate_answer_unreadable" }]);
    expect((await screen.findByTestId("read-error")).textContent).toContain("The gate answered 500");
    cleanup();
    mount(() => [200, { total: 0 }]);
    expect((await screen.findByTestId("reapprovals-unread")).textContent).toContain("could not be read");
  });

  it("someone who is not an administrator is told so, and nothing is asked of the gate", async () => {
    const { listReads } = mount(() => [200, list([])], { role: "user" });
    expect((await screen.findByTestId("reapprovals-admin-only")).textContent).toBe("Only an administrator reads this list.");
    expect(listReads()).toBe(0);
  });

  it("in a sample build draws the sample, one entry not known, marked as sample, and reads nothing", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const { reads } = mount(() => [200, list([])]);
    expect(screen.getByTestId("sample-mode-banner").textContent).toContain(SAMPLE_LABEL);
    expect(within(screen.getByTestId("reapprovals-section")).getByTestId("sample-panel-label")).toBeTruthy();
    expect(screen.getAllByTestId("reapproval").map((one) => one.getAttribute("data-status"))).toEqual(["cancelled", "cancelled", "not known"]);
    await new Promise((done) => setTimeout(done, 0));
    expect(reads).toEqual([]);
  });
});

describe("the Failsafe console and this list", () => {
  it("links to it, and reads nothing of it", async () => {
    const { listReads } = mount(() => [200, list([])], { page: "failsafe" });
    expect((await screen.findByTestId("link-reapprovals")).getAttribute("href")).toBe("/authority/reapprovals");
    await waitFor(() => expect(screen.getByTestId("text-stops-stay-live")).toBeTruthy());
    expect(listReads()).toBe(0);
  });

  it("no screen that holds a Stop reads it, and the tab holds no timer, no poll and no write", () => {
    const source = (file: string) => fs.readFileSync(path.join(__dirname, "..", "client/src", file), "utf8");
    for (const file of ["pages/Failsafe.tsx", "pages/AIControlPanel.tsx", "pages/Tests.tsx", "pages/AthenaScan.tsx", "pages/PentestScan.tsx", "components/RunningScans.tsx", "components/NoStopPanel.tsx",
      "components/RetestPanel.tsx", "components/AppShell.tsx"]) expect(source(file), file).not.toMatch(/api\/action-gate|authority\/Reapprovals/);
    const tab = source("components/authority/Reapprovals.tsx");
    for (const one of ["refetchInterval", "setInterval", "setTimeout", "useMutation", "apiRequest", " fetch(", "invalidateQueries", "useEffect"]) expect(tab.includes(one), one).toBe(false);
  });
});
