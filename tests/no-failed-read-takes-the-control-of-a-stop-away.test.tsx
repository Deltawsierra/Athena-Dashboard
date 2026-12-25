// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import type { ReactElement } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { SessionUnread } from "@/App";
import NoStopPanel from "@/components/NoStopPanel";
import RetestPanel from "@/components/RetestPanel";
import RunningScans from "@/components/RunningScans";
import { OWED_TIMING, _resetOwedPausesForTests } from "@/lib/owedPauses";
import { queryClient } from "@/lib/queryClient";
import AIControlPanel from "@/pages/AIControlPanel";
import Assurance, { ClaimsPanel } from "@/pages/Assurance";
import Failsafe, { failsafeStateKey } from "@/pages/Failsafe";
import Teams from "@/pages/Teams";
import Tests from "@/pages/Tests";
import { checkAuth } from "@/utils/auth";

/**
 * SAFETY: a control of a stop -- a Pause, a Stop, a stand-down, a terminate, a revoke, the
 * kill switch -- is offered whenever the page knows which thing it acts on. What the page
 * could not read is said beside it and takes nothing away. On the Assurance page every
 * deployment's Pause was gone when any one of five reads failed.
 *
 * Each control is held here to every read its page makes, one at a time: a read that fails
 * from the start, one that fails when it is made again, and one that never answers. The
 * control is still there, and pressing it sends the stop.
 */

const ONE = "11111111-2222-4333-8444-555555555555", TWO = "22222222-2222-4333-8444-555555555555";
const AT = new Date(Date.now() - 600_000).toISOString();

/** What this console's server answers, by path; the reads that fail, and those that never answer. */
let served: Record<string, unknown> = {};
let failing: Set<string> = new Set();
let hanging: Set<string> = new Set();
let sent: Array<{ line: string; body: unknown }> = [];
/** What this server refuses, by path, and with what. */
let refusing: Record<string, [status: number, body: unknown]> = {};
/** A write that is taken and never answered. */
let heldWrites: Set<string> = new Set();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const never = () => new Promise<Response>(() => undefined);

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  Object.assign(OWED_TIMING, { owedMs: 10_000, otherwiseMs: 10_000, deadlineMs: 10_000 });
  served = { "/api/auth/check": { authenticated: true, user: { id: "u1", username: "alex", role: "admin" } }, "/api/assurance/owed-pauses": { readAt: AT, pauses: [] } };
  failing = new Set(); hanging = new Set(); heldWrites = new Set(); refusing = {}; sent = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    const at = String(url).replace(/^https?:\/\/[^/]+/, "").split("?")[0], method = init?.method ?? "GET";
    if (method !== "GET") {
      sent.push({ line: `${method} ${at}`, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      if (refusing[at] !== undefined) return Promise.resolve(json(...refusing[at]));
      return heldWrites.has(at) ? never() : Promise.resolve(json(200, { stopped: true, runId: "run-7", decision: "paused", decisionLabel: "Deployment paused", killSwitchEnabled: true }));
    }
    if (hanging.has(at)) return never();
    if (failing.has(at)) return Promise.resolve(json(500, { error: "the store did not answer" }));
    return Promise.resolve(Object.hasOwn(served, at) ? json(200, served[at]) : json(404, { message: "not served here" }));
  }));
});
afterEach(() => { cleanup(); _resetOwedPausesForTests(); queryClient.clear(); vi.unstubAllGlobals(); });

function mount(page: ReactElement, path = "/") {
  const { hook, searchHook } = memoryLocation({ path });
  return render(<QueryClientProvider client={queryClient}><Router hook={hook} searchHook={searchHook}>{page}</Router></QueryClientProvider>);
}
/** Every read of the page made again, as a poll or a change makes it. */
async function again() {
  await act(async () => { await Promise.race([queryClient.invalidateQueries(), new Promise((done) => setTimeout(done, 200))]); });
  // Until the page knows that each read in `failing` failed: a control found before that says nothing.
  await waitFor(() => {
    const reads = queryClient.getQueryCache().getAll().filter((one) => failing.has(String(one.queryKey[0])) && one.getObserversCount() > 0);
    expect(reads.map((one) => one.state.status)).toEqual(reads.map(() => "error"));
  });
  await act(async () => undefined);
}
const press = (control: HTMLElement) => { expect((control as HTMLButtonElement).disabled ?? false, "the control is not disabled").toBe(false); fireEvent.click(control); };
const lines = () => sent.map((one) => one.line);

/** The three ways a read is not in hand, over a page that is up: each leaves the control where it was. */
async function eachWay(reads: string[], page: () => ReactElement, control: () => Promise<HTMLElement>, stop: string, { neverRead = reads }: { neverRead?: string[] } = {}) {
  for (const read of reads) {
    for (const way of ["fails when it is made again", ...(neverRead.includes(read) ? ["fails from the start", "never answers"] : [])]) {
      failing = new Set(way === "fails from the start" ? [read] : []);
      hanging = new Set(way === "never answers" ? [read] : []);
      sent = [];
      mount(page());
      if (way === "fails when it is made again") {
        await control();
        failing = new Set([read]);
        await again();
      }
      const found = await control().catch((cause) => { throw new Error(`${read} ${way}: the control is gone (${String(cause).split("\n")[0]})`); });
      press(found);
      await waitFor(() => expect(lines(), `${read} ${way}`).toContain(stop));
      cleanup(); queryClient.clear(); _resetOwedPausesForTests();
    }
  }
}

const DEPLOYMENTS = [ONE, TWO].map((uuid, n) => ({
  uuid, name: ["Edge gateway", "Refund agent"][n], environment: "production", decision: "ready", decisionLabel: "Ready", findingCount: 0, openUnknownCount: 0,
}));
const STATUS = { configured: true, reachable: true, authorized: true, url: "http://backend", detail: "" };
const REGISTRIES = ["findings", "unknowns", "assets", "providers"].map((name) => `/api/assurance/${name}`);
const assurance = () => {
  Object.assign(served, { "/api/assurance/status": STATUS, "/api/assurance/deployments": DEPLOYMENTS, "/api/users/assignable": [] });
  for (const one of REGISTRIES) served[one] = [];
};
/** The Pause of the deployment named, wherever the page draws it. */
const pauseOf = async (name: string) => within(await screen.findByLabelText(`Pause of ${name}`)).getByTestId("button-pause-deployment");
const PAUSES_TWO = `POST /api/assurance/deployments/${TWO}/recompute`;

describe("a deployment's Pause", () => {
  it("is offered whatever read of its page is not in hand, and pauses that deployment", async () => {
    assurance();
    await eachWay(["/api/assurance/status", "/api/assurance/deployments", ...REGISTRIES, "/api/users/assignable", "/api/assurance/owed-pauses"],
      () => <Assurance admin />, () => pauseOf("Refund agent"), PAUSES_TWO,
      { neverRead: [...REGISTRIES, "/api/users/assignable", "/api/assurance/owed-pauses"] });
    expect(sent.find((one) => one.line === PAUSES_TWO)?.body).toEqual({ paused: true });
  }, 60_000);

  it("says what could not be read, and shows no finding count of a deployment whose findings were not read", async () => {
    assurance();
    failing = new Set(["/api/assurance/findings"]);
    mount(<Assurance admin />);
    await pauseOf("Refund agent");
    expect(screen.getByTestId("assurance-registry-failed").textContent).toContain("Could not load the findings");
    expect(document.body.textContent).not.toMatch(/0 findings|0 open gaps/);
  });

  it("is on a collapsed card and in the List view as on an open card", async () => {
    assurance();
    mount(<Assurance admin />);
    // The second card starts collapsed.
    press(await pauseOf("Refund agent"));
    await waitFor(() => expect(lines()).toContain(PAUSES_TWO));
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    sent = [];
    press(await pauseOf("Edge gateway"));
    await waitFor(() => expect(lines()).toContain(`POST /api/assurance/deployments/${ONE}/recompute`));
  });

  it.each([
    ["the status cannot be read", () => failing.add("/api/assurance/status")],
    ["the status never answers", () => hanging.add("/api/assurance/status")],
    ["the backend does not take this person's sign-in", () => { served["/api/assurance/status"] = { ...STATUS, authorized: false, code: "backend_sign_in_required" }; }],
    ["the list of deployments cannot be read", () => failing.add("/api/assurance/deployments")],
    ["the list of deployments never answers", () => hanging.add("/api/assurance/deployments")],
  ])("is offered by the deployment's id while %s, beside the kill switch", async (_when, lose) => {
    assurance();
    lose();
    mount(<Assurance admin />);
    fireEvent.change(await screen.findByTestId("input-pause-by-id"), { target: { value: ` ${TWO.toUpperCase()} ` } });
    press(within(screen.getByTestId("pause-by-id")).getByTestId("button-pause-deployment"));
    await waitFor(() => expect(lines()).toContain(PAUSES_TWO));
    expect(screen.getAllByTestId("link-kill-switch")[0].getAttribute("href")).toBe("/ai-control");
  });

  it.each([
    [404, "No Deployment matches the given query.", /^Not paused: No Deployment matches the given query\. Press again to send it again\.$/],
    [403, "Admin role required", /^Not paused: Admin role required\. Press again to send it again\.$/],
  ])("by an id the server refuses with %i is said as not paused, with the reason", async (status, message, words) => {
    assurance();
    failing.add("/api/assurance/deployments");
    refusing[PAUSES_TWO.slice("POST ".length)] = [status, { message }];
    mount(<Assurance admin />);
    fireEvent.change(await screen.findByTestId("input-pause-by-id"), { target: { value: TWO } });
    press(within(screen.getByTestId("pause-by-id")).getByTestId("button-pause-deployment"));
    expect((await screen.findByTestId("pause-failed")).textContent).toMatch(words);
    expect(screen.queryByTestId("pause-sent")).toBeNull();
    expect(screen.queryByTestId("pause-held")).toBeNull();
  });

  it("by an id that is none says so and sends nothing; and only an administrator is offered one", async () => {
    assurance();
    failing.add("/api/assurance/deployments");
    const view = mount(<Assurance admin />);
    fireEvent.change(await screen.findByTestId("input-pause-by-id"), { target: { value: "../users" } });
    expect(within(screen.getByTestId("pause-by-id")).queryByTestId("button-pause-deployment")).toBeNull();
    expect(screen.getByTestId("pause-by-id").textContent).toContain("is not a deployment's id");
    view.unmount();
    mount(<Assurance />);
    await screen.findByTestId("assurance-registry-failed");
    expect(screen.queryByTestId("input-pause-by-id")).toBeNull();
    expect(document.body.textContent).toContain("An administrator can pause it");
  });
});

describe("a claim's revoke", () => {
  const CLAIMS = `/api/assurance/deployments/${ONE}/assurance-claims`;
  const claim = (uuid: string) => ({
    uuid, claimType: "x", claimTypeLabel: "X", subject: "s", statement: `claim ${uuid}`, status: "supported", statusLabel: "Supported", confidence: null, evidenceClass: "", evidenceClassLabel: "",
    version: 1, scope: {}, limitations: [], invalidationConditions: [], evidence: [], evidenceCount: 0, current: true, standing: null, createdAt: AT, updatedAt: AT,
  });
  const moveOf = async (uuid: string) => {
    const row = (await screen.findByText(`claim ${uuid}`)).closest("li") as HTMLElement;
    if (within(row).queryByLabelText("Move claim to") === null) fireEvent.click(within(row).getAllByRole("button")[0]);
    return await within(row).findByLabelText("Move claim to") as HTMLSelectElement;
  };

  it("stays while the claims or their retests cannot be read again, and while another claim's move is unanswered", async () => {
    served[CLAIMS] = [claim("c1"), claim("c2")];
    served[`/api/assurance/deployments/${ONE}/retest-requirements`] = [];
    for (const read of [CLAIMS, `/api/assurance/deployments/${ONE}/retest-requirements`]) {
      failing = new Set(); sent = [];
      mount(<ClaimsPanel deploymentUuid={ONE} admin />);
      await moveOf("c2");
      failing = new Set([read]);
      await again();
      fireEvent.change(await moveOf("c2"), { target: { value: "revoked" } });
      await waitFor(() => expect(sent, read).toContainEqual({ line: "POST /api/assurance/claims/c2/transition", body: { toStatus: "revoked" } }));
      if (read === CLAIMS) expect(document.body.textContent).toContain("Could not load the assurance claims");
      cleanup(); queryClient.clear();
    }
    failing = new Set(); sent = [];
    heldWrites = new Set(["/api/assurance/claims/c1/transition"]);
    mount(<ClaimsPanel deploymentUuid={ONE} admin />);
    fireEvent.change(await moveOf("c1"), { target: { value: "revoked" } });
    const other = await moveOf("c2");
    expect(other.disabled).toBe(false);
    fireEvent.change(other, { target: { value: "revoked" } });
    await waitFor(() => expect(lines()).toEqual(["POST /api/assurance/claims/c1/transition", "POST /api/assurance/claims/c2/transition"]));
  });
});

const BASE = { clientId: "c1", siteId: "s1", testType: "vulnerability-scan", severity: null, startedAt: AT, completedAt: null, summary: "", vulnerabilitiesFound: 0, criticalCount: 0,
  highCount: 0, mediumCount: 0, lowCount: 0, executedBy: null, isSample: false };
const RUNNING = { ...BASE, id: "t-run", status: "running", findings: { runId: "run-7", target: "https://acme.example/", results: [] } };
const scans = () => Object.assign(served, {
  "/api/tests": [RUNNING], "/api/clients": [{ id: "c1", name: "Acme" }], "/api/sites": [{ id: "s1", clientId: "c1", name: "Checkout", url: "https://acme.example" }],
  "/api/engine/runs": { configured: true, readAt: new Date().toISOString(), runs: [{ runId: "re-1", stopId: "re-1", target: "https://acme.example/", state: "running", kind: "retest" }] },
});

describe("the Stop of a scan and of a retest", () => {
  it("each stay in the list of running scans while any read of it is not in hand", async () => {
    scans();
    const page = () => <RunningScans exclude={null} />;
    await eachWay(["/api/tests", "/api/clients", "/api/engine/runs"], page, () => screen.findByTestId("button-stop-scan-t-run"), "POST /api/scans/t-run/abort", { neverRead: ["/api/clients", "/api/engine/runs"] });
    await eachWay(["/api/engine/runs", "/api/tests", "/api/clients"], page, () => screen.findByTestId("button-stop-retest-run-re-1"), "POST /api/retests/re-1/abort", { neverRead: ["/api/tests", "/api/clients"] });
    failing = new Set();
    mount(page());
    await screen.findByTestId("button-stop-scan-t-run");
    failing = new Set(["/api/tests", "/api/engine/runs"]);
    await again();
    expect(screen.getByTestId("text-running-scans-unread").textContent).toContain("as last read");
    expect(screen.getByTestId("text-running-retests-unread").textContent).toContain("as last read");
  }, 60_000);

  it("a scan's stays on its row of the Tests page", async () => {
    scans();
    await eachWay(["/api/tests", "/api/clients", "/api/sites"], () => <Tests />, () => screen.findByTestId("button-stop-t-run"), "POST /api/scans/t-run/abort", { neverRead: ["/api/clients", "/api/sites"] });
  }, 60_000);

  it("a retest's stays under its scan while the engine's decisions, the open retests or the retest itself cannot be read", async () => {
    const status = { answer: "status", phase: "running", engineRunId: "re-1", twinId: 7, state: "running", reason: null, error: null, stoppable: true, detail: "The engine is running it." };
    Object.assign(served, {
      "/api/tests/t-run/decisions": { decisions: [{ id: 7, findingType: "xss", severity: "high", endpoint: null, target: "https://acme.example/", detail: "" }], truncated: false, detail: "" },
      "/api/tests/t-run/retests": { retests: [status] }, "/api/retests/re-1": status,
    });
    await eachWay(["/api/tests/t-run/decisions", "/api/tests/t-run/retests", "/api/retests/re-1", "/api/auth/check"], () => <RetestPanel testId="t-run" />,
      () => screen.findByTestId("button-stop-retest-7"), "POST /api/retests/re-1/abort", { neverRead: ["/api/tests/t-run/decisions", "/api/retests/re-1", "/api/auth/check"] });
  }, 60_000);
});

describe("an API key's Revoke", () => {
  it("stays while the members, the findings or the keys cannot be read, and while another key's is unanswered", async () => {
    const key = (id: string) => ({ id, name: `key ${id}`, prefix: `ath_${id}`, createdAt: AT, lastUsedAt: null, revokedAt: null });
    Object.assign(served, { "/api/users": [{ id: "u1", username: "alex", role: "admin", isActive: true, email: null }], "/api/assurance/findings": [], "/api/api-keys": [key("k1"), key("k2")] });
    const revokeOf = async (id: string) => {
      if (screen.queryByText("API Keys") === null) fireEvent.click(await screen.findByRole("button", { name: "Access & Permissions" }));
      return within((await screen.findByText(`key ${id}`)).closest("li") as HTMLElement).getByTitle("Revoke this key");
    };
    await eachWay(["/api/users", "/api/assurance/findings", "/api/api-keys"], () => <Teams />, () => revokeOf("k2"), "DELETE /api/api-keys/k2", { neverRead: ["/api/users", "/api/assurance/findings"] });
    failing = new Set(); hanging = new Set(); sent = [];
    heldWrites = new Set(["/api/api-keys/k1"]);
    mount(<Teams />);
    press(await revokeOf("k1"));
    press(await revokeOf("k2"));
    press(await revokeOf("k1"));
    await waitFor(() => expect(lines()).toEqual(["DELETE /api/api-keys/k1", "DELETE /api/api-keys/k2", "DELETE /api/api-keys/k1"]));
  }, 60_000);
});

describe("the kill switch and the Failsafe console", () => {
  it("the switch is offered whatever becomes of the settings' read", async () => {
    served["/api/ai-control"] = { killSwitchEnabled: false, systemStatus: "active", activeSystems: [], maxConcurrentTests: 5 };
    const confirm = async () => {
      const first = screen.queryByTestId("button-kill-switch");
      if (first !== null) fireEvent.click(first);
      return screen.findByTestId("button-confirm-kill-switch");
    };
    await eachWay(["/api/ai-control"], () => <AIControlPanel />, confirm, "PATCH /api/ai-control");
  });

  it("a stop is drafted again, and its signature sent again, while the first press is unanswered", async () => {
    const command = { uuid: "cmd-1", action: "pause", engineId: "athena-1", status: "awaiting_signatures", nonce: "n", reason: "r", issuedAt: AT, expiresAt: new Date(Date.now() + 600_000).toISOString(),
      signers: [], requiredSignatures: 1, createdAt: AT, updatedAt: AT };
    Object.assign(served, {
      "/api/failsafe/status": { configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" },
      [String(failsafeStateKey("athena-1")[0])]: { engineId: "athena-1", engineState: "running", engineStateAvailable: true, ready: [], recent: [], awaitingSignatures: [command] },
      "/api/failsafe/audit": [], "/api/failsafe/commands/cmd-1": { command, draft: { action: "pause" }, signingBytes: "00" },
    });
    heldWrites = new Set(["/api/failsafe/commands", "/api/failsafe/commands/cmd-1/signatures"]);
    mount(<Failsafe />);
    fireEvent.click(await screen.findByTestId("button-open-cmd-1"));
    fireEvent.change(await screen.findByTestId("input-signature"), { target: { value: '{"key_id": "alice", "sig": "00"}' } });
    press(screen.getByTestId("button-submit-signature"));
    await waitFor(() => expect(lines()).toHaveLength(1));
    press(screen.getByTestId("button-submit-signature"));
    await waitFor(() => expect(lines()).toEqual(["POST /api/failsafe/commands/cmd-1/signatures", "POST /api/failsafe/commands/cmd-1/signatures"]));
    cleanup(); sent = [];
    mount(<Failsafe />);
    for (const _press of [1, 2]) {
      await waitFor(() => expect((screen.getByTestId("button-draft-pause") as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(screen.getByTestId("button-draft-pause"));
      press(await screen.findByTestId("button-confirm-draft"));
      await waitFor(() => expect(lines()).toHaveLength(_press));
    }
    expect(lines()).toEqual(["POST /api/failsafe/commands", "POST /api/failsafe/commands"]);
  });

  it("a start that is not in force yet is withdrawn although it cannot be read again, or the last press is unanswered", async () => {
    const command = { uuid: "cmd-2", action: "resume", engineId: "athena-1", status: "awaiting_signatures", nonce: "n", reason: "r", issuedAt: AT, expiresAt: new Date(Date.now() + 600_000).toISOString(),
      signers: [], requiredSignatures: 1, createdAt: AT, updatedAt: AT };
    Object.assign(served, {
      "/api/failsafe/status": { configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" },
      [String(failsafeStateKey("athena-1")[0])]: { engineId: "athena-1", engineState: "paused", engineStateAvailable: true, ready: [], recent: [], awaitingSignatures: [command] },
      "/api/failsafe/audit": [], "/api/failsafe/commands/cmd-2": { command, draft: { action: "resume" }, signingBytes: "00" },
    });
    mount(<Failsafe />);
    fireEvent.click(await screen.findByTestId("button-open-cmd-2"));
    heldWrites = new Set(["/api/failsafe/commands/cmd-2/cancel"]);
    press(await screen.findByTestId("button-cancel-command"));
    await waitFor(() => expect(lines()).toHaveLength(1));
    press(screen.getByTestId("button-cancel-command"));
    await waitFor(() => expect(lines()).toHaveLength(2));
    failing = new Set(["/api/failsafe/commands/cmd-2"]);
    await again();
    press(within(screen.getByTestId("cancel-as-last-read")).getByTestId("button-cancel-command"));
    await waitFor(() => expect(lines()).toEqual(Array(3).fill("POST /api/failsafe/commands/cmd-2/cancel")));
  });

  it.each([["fails", () => failing.add("/api/auth/check"), /this server answered HTTP 500/], ["never answers", () => hanging.add("/api/auth/check"), /did not answer in 5 s/]])(
    "a session's check that %s at start-up leaves the kill switch above the sign-in, and one that says signed out does not", async (_how, lose, why) => {
      lose();
      const state = await checkAuth();
      expect(state).toMatchObject({ authenticated: false, user: null });
      expect(state.unread).toMatch(why);
      const checked = vi.fn();
      mount(<SessionUnread why={state.unread!} onAgain={checked} />);
      expect(screen.getByTestId("session-unread").textContent).toMatch(/Whether you are signed in could not be read/);
      press(screen.getByTestId("button-change-password-kill-switch"));
      await waitFor(() => expect(sent).toEqual([{ line: "PATCH /api/ai-control", body: { killSwitchEnabled: true } }]));
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(checked).toHaveBeenCalledTimes(1);
      vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(json(401, { message: "signed out" }))));
      expect(await checkAuth()).toEqual({ authenticated: false, user: null });
      // The page draws it exactly there.
      expect(fs.readFileSync(path.resolve(__dirname, "../client/src/App.tsx"), "utf8")).toMatch(/\{unread !== null && <SessionUnread why=\{unread\}/);
    }, 20_000);

  it.each([
    [401, { message: "Authentication required" }, "Refused: the kill switch was not engaged, and no stop was sent. This server says: Authentication required. Nobody is signed in on this browser: sign in as an administrator, then press it again."],
    [403, { message: "Admin role required" }, "Refused: the kill switch was not engaged, and no stop was sent. This server says: Admin role required. It takes this press from an administrator only."],
    [503, { message: "The store does not answer." }, "The kill switch was not engaged (status 503). This server says: The store does not answer. Press it again."],
    [502, {}, "The kill switch was not engaged (status 502). Press it again."],
  ])("a press the server answers %i is said as that, with its reason, and never as sent", async (status, body, words) => {
    refusing["/api/ai-control"] = [status, body];
    mount(<SessionUnread why="this server answered HTTP 500" onAgain={() => undefined} />);
    press(screen.getByTestId("button-change-password-kill-switch"));
    expect((await screen.findByTestId("text-change-password-kill-switch")).textContent).toBe(words);
  });

  it("where no Stop reaches a scan, a role that could not be read hides neither of the ways that do", async () => {
    failing.add("/api/auth/check");
    mount(<NoStopPanel testId="t" />);
    expect((await screen.findByTestId("link-failsafe-console")).getAttribute("href")).toBe("/failsafe");
    expect(screen.getByTestId("link-kill-switch").getAttribute("href")).toBe("/ai-control");
    expect(screen.getByTestId("panel-no-stop-t").textContent).toContain("could not be read");
  });
});
