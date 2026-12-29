// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll } from "vitest";
import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";

import RepairStanding from "@/components/RepairStanding";
import Risks from "@/pages/Risks";
import { REPAIR_STATE_WORDS, VERIFIED_RESTS_ON, olderDisplaysDisagree } from "@/lib/repair";
import { lintMicrocopy } from "@shared/persona-lint";
import type { FindingRepair } from "@shared/repair-and-standing";
import { summarizeFindings } from "../server/findings-summary";
import { HOSTILE, property, repair } from "./helpers/repair-and-standing";

/**
 * A finding's repair, shown as what it is (athena-backend #248; components/RepairStanding.tsx,
 * lib/repair.ts):
 *
 *   - the six states in plain words, per property; the finding's own state is the
 *     backend's, never recomputed here (a finding served "open" over two verified
 *     properties reads open);
 *   - "verified within scope" only where the backend says so (its state AND its
 *     `verified`), and beside it what it rests on: the attack's retest failed AND the
 *     legitimate-work control succeeded;
 *   - a compensating control is labelled as that and never drawn as a fix, whatever
 *     state it carries;
 *   - `inconclusive` is its own word, never a mark (no icon, no positive tone);
 *   - `not applicable` shows its recorded reason;
 *   - two properties, two rows;
 *   - a state this page does not know is drawn as not known, with the word;
 *   - the closure gate's verdict and the retest checks stay; where they and the
 *     repair state disagree, both are drawn as disagreeing, neither picked;
 *   - every text the backend serves (a property's name, a reason, who recorded it)
 *     is drawn as text; the page's own words lint clean.
 */

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(cleanup);

const OPEN = { status: "open", closureStanding: null };

function draw(r: FindingRepair | null | undefined, old = OPEN) {
  return render(<RepairStanding repair={r} old={old} />);
}
const text = (id: string) => screen.getByTestId(id).textContent ?? "";

describe("a finding's repair", () => {
  it.each(Object.keys(REPAIR_STATE_WORDS).filter((s) => s !== "verified_within_scope" && s !== "not_applicable"))(
    "draws %s in its plain words, and never as verified",
    (state) => {
      draw(repair({ state, verified: false, properties: [] }));
      expect(text("repair-standing-state")).toBe(REPAIR_STATE_WORDS[state]);
      expect(screen.queryByTestId("repair-standing-rests-on")).toBeNull();
      expect(text("repair-standing")).not.toMatch(/Verified within scope/);
    },
  );

  it("says verified within scope where the backend says so, with what it rests on beside it", () => {
    draw(repair());
    expect(text("repair-standing-state")).toBe("Verified within scope");
    expect(text("repair-standing-rests-on")).toBe(`It rests on: ${VERIFIED_RESTS_ON}, on every property below.`);
    expect(text("repair-standing-property-0-rests-on")).toBe(`It rests on: ${VERIFIED_RESTS_ON}.`);
    expect(VERIFIED_RESTS_ON).toMatch(/the attack's retest failed .* and the legitimate-work control succeeded/);
  });

  it("says what a mapped verification rests on: the closure gate's verified closure", () => {
    draw(repair({ basis: "mapped", properties: [] }));
    expect(text("repair-standing-rests-on")).toMatch(/^It rests on: the closure gate's verified closure/);
    expect(text("repair-standing-basis")).toMatch(/no repair verification is recorded/);
  });

  it("never says verified where the state and the backend's own flag disagree: it draws both", () => {
    draw(repair({ verified: false }));
    expect(text("repair-standing-state")).not.toMatch(/^Verified within scope/);
    expect(screen.queryByTestId("repair-standing-rests-on")).toBeNull();
    const said = screen.getByTestId("repair-standing-self-disagree");
    expect(within(said).getByTestId("repair-standing-self-disagree-side-0").textContent).toMatch(/Verified within scope/);
    expect(within(said).getByTestId("repair-standing-self-disagree-side-1").textContent).toMatch(/not verified/);
    cleanup();
    draw(repair({ verified: null }));
    expect(screen.queryByTestId("repair-standing-rests-on")).toBeNull();
    expect(screen.getByTestId("repair-standing-self-disagree-side-1").textContent).toMatch(/not served/);
    cleanup();
    draw(repair({ state: "incomplete", verified: true }));
    expect(text("repair-standing-state")).toBe(REPAIR_STATE_WORDS.incomplete);
    expect(screen.getByTestId("repair-standing-self-disagree")).toBeTruthy();
  });

  it("never draws a property as verified when its record does not hold both halves", () => {
    draw(repair({ properties: [property({ legitimateControl: "missing" })] }));
    expect(screen.queryByTestId("repair-standing-property-0-rests-on")).toBeNull();
    expect(text("repair-standing-property-0-state")).not.toMatch(/^Verified within scope/);
    expect(text("repair-standing-property-0-disagree")).toMatch(/missing \(no control was run\)/);
  });

  it("labels a compensating control as that, and never draws it as a fix", () => {
    draw(repair({
      state: "contained", verified: false,
      properties: [
        property({ kind: "compensating_control", compensatingControl: true, state: "contained" }),
        // Whatever state it carries, a compensating control is never drawn as verified.
        property({ kind: "compensating_control", compensatingControl: true, state: "verified_within_scope" }),
        property({ kind: "root_fix", compensatingControl: true, state: "verified_within_scope" }),
      ],
    }));
    for (const index of [0, 1, 2]) {
      expect(text(`repair-standing-property-${index}`)).toMatch(/Compensating control: it limits the attack and is not a fix/);
      expect(screen.queryByTestId(`repair-standing-property-${index}-rests-on`)).toBeNull();
      expect(screen.getByTestId(`repair-standing-property-${index}-state`).className).not.toMatch(/emerald/);
    }
    expect(text("repair-standing-property-0-state")).toBe(REPAIR_STATE_WORDS.contained);
    expect(screen.getByTestId("repair-standing-property-1-disagree")).toBeTruthy();
  });

  it("draws inconclusive as its own word, never a mark and never in the positive tone", () => {
    draw(repair({
      state: "repaired_pending_verification", verified: false,
      properties: [property({ state: "repaired_pending_verification", attackRetest: "inconclusive", legitimateControl: "succeeded" })],
      retest: { engineRunId: "run-9", verdict: "inconclusive", result: "inconclusive", closes: false, collectedAt: null },
    }));
    const row = screen.getByTestId("repair-standing-property-0");
    expect(text("repair-standing-property-0-record")).toMatch(/The attack's retest: inconclusive\./);
    expect(row.querySelector("svg")).toBeNull();
    expect(row.innerHTML).not.toMatch(/emerald/);
    expect(text("repair-standing-retest")).toBe("Latest engine retest check (run run-9): inconclusive. What it came to: not said by the engine then. It closes nothing.");
    expect(screen.getByTestId("repair-standing").querySelector("svg")).toBeNull();
  });

  it("shows a not-applicable property's recorded reason, and says so when none was served", () => {
    draw(repair({ properties: [
      property({ state: "not_applicable", kind: "not_applicable", reason: "the endpoint was removed", attackRetest: "not_run", legitimateControl: "missing" }),
      property({ state: "not_applicable", kind: "not_applicable", reason: null }),
    ] }));
    expect(text("repair-standing-property-0-reason")).toBe("Why: the endpoint was removed");
    expect(text("repair-standing-property-1-reason")).toBe("Why: no reason served");
    expect(screen.queryByTestId("repair-standing-property-0-record")).toBeNull();
  });

  it("shows two properties as two rows, and the finding's own state as served, never recomputed", () => {
    draw(repair({ state: "open", verified: false, properties: [property(), property({ property: "data.exfil", ref: "rv-2" })] }));
    expect(screen.getByTestId("repair-standing-properties").children).toHaveLength(2);
    expect(text("repair-standing-property-0-name")).toBe("auth.bypass");
    expect(text("repair-standing-property-1-name")).toBe("data.exfil");
    // Both properties read verified, and the finding reads what the backend served.
    expect(text("repair-standing-state")).toBe(REPAIR_STATE_WORDS.open);
    expect(screen.queryByTestId("repair-standing-rests-on")).toBeNull();
  });

  it("draws a state it does not know as not known, with the word as served", () => {
    draw(repair({ state: "fully_mended", verified: false, properties: [property({ state: "mostly_done" })] }));
    expect(text("repair-standing-state")).toBe(`Repair state not known: "fully_mended" is not a state this console knows`);
    expect(screen.getByTestId("repair-standing").getAttribute("data-known")).toBe("no");
    expect(text("repair-standing-property-0-state")).toMatch(/not known: "mostly_done"/);
    cleanup();
    draw(repair({ state: null, verified: null, properties: [] }));
    expect(text("repair-standing-state")).toBe("Repair state not served");
  });

  it("draws nothing for a repair the backend did not serve, and says one it could not read is not known", () => {
    const { container } = draw(undefined);
    expect(container.textContent).toBe("");
    cleanup();
    draw(null);
    expect(text("repair-standing")).toMatch(/not readable here; its state is not known/);
  });

  it("says how many property records could not be read", () => {
    draw(repair({ unreadable: { properties: 2 } }));
    expect(text("repair-standing-unreadable")).toBe("2 of its property records could not be read.");
  });

  it("draws every text the backend served as text", () => {
    const { container } = draw(repair({ properties: [
      property({ property: HOSTILE, recordedBy: HOSTILE }),
      property({ property: HOSTILE, state: "not_applicable", kind: "not_applicable", reason: HOSTILE }),
    ] }));
    expect(container.querySelector("img, script, iframe")).toBeNull();
    expect(text("repair-standing-property-0-name")).toBe(HOSTILE);
    expect(text("repair-standing-property-0-recorded")).toContain(HOSTILE);
    expect(text("repair-standing-property-1-reason")).toBe(`Why: ${HOSTILE}`);
    // The bidi override and the zero-width space are drawn marked (lib/hiddenChars.ts).
    expect(container.querySelectorAll("[data-hidden-char]").length).toBeGreaterThanOrEqual(6);
  });

  it("says nothing the copy rules refuse, in any state", () => {
    const states = [...Object.keys(REPAIR_STATE_WORDS), "fully_mended", null];
    for (const state of states) {
      for (const attackRetest of ["failed", "succeeded", "inconclusive", "not_run", "odd", null]) {
        const { container } = draw(repair({
          state, verified: state === "verified_within_scope",
          properties: [property({ state, attackRetest }), property({ kind: "compensating_control", state: "contained" })],
        }), { status: "closed", closureStanding: "verified_closed" });
        const said = container.textContent ?? "";
        expect(lintMicrocopy(said), `${state} ${attackRetest}: ${said}`).toEqual([]);
        cleanup();
      }
    }
  });
});

describe("the repair beside the finding's older displays", () => {
  it("says where the closure gate and the repair state disagree, with both sides", () => {
    draw(repair({ state: "incomplete", verified: false }), { status: "closed", closureStanding: "verified_closed" });
    const said = screen.getByTestId("repair-standing-disagree");
    expect(said.hasAttribute("data-disagreement")).toBe(true);
    const sides = Array.from(said.querySelectorAll("li")).map((li) => li.textContent);
    expect(sides).toEqual([
      "The closure gate: verified closed",
      "The finding's status: closed",
      `The repair record: ${REPAIR_STATE_WORDS.incomplete}`,
    ]);
  });

  it("says where a verified repair stands beside a gate that holds the closure back", () => {
    expect(olderDisplaysDisagree({ status: "closed", closureStanding: "not_closable" }, repair())?.[0].says).toMatch(/does not carry a closure/);
    expect(olderDisplaysDisagree({ status: "closed", closureStanding: "closed_without_retest" }, repair())?.[0].says).toBe("closed without a retest");
  });

  it("says nothing where they agree", () => {
    expect(olderDisplaysDisagree({ status: "closed", closureStanding: "verified_closed" }, repair())).toBeNull();
    expect(olderDisplaysDisagree({ status: "open", closureStanding: null }, repair({ state: "open", verified: false }))).toBeNull();
    expect(olderDisplaysDisagree({ status: "closed", closureStanding: "closable" }, repair({ state: "repaired_pending_verification", verified: false }))).toBeNull();
  });
});

describe("the Risks page's Backend record", () => {
  const now = new Date().toISOString();
  const CLIENT = { id: "c1", name: "Acme", company: "Acme", status: "active", lastTestDate: null, notes: null };
  const finding = (uuid: string, over: Record<string, unknown>) => ({
    uuid, title: "Prompt injection via tool output", severity: "high", status: "closed", statusLabel: "Closed", findingType: "prompt_injection",
    deploymentUuid: "d1", scanUuid: "s1", engineRunId: "run-77", test: null,
    retestChecks: [{ engineRunId: "eng-1", verdict: "closed", engineCheckedAt: "2026-10-23T09:00:00+00:00", collectedAt: null }],
    ...over,
  });

  function mount(ui: ReactElement, findings: unknown[]) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
      queryFn: async ({ queryKey }) => { throw new Error(`unexpected ${JSON.stringify(queryKey)}`); } } } });
    for (const [k, v] of [
      [["/api/clients"], [CLIENT]], [["/api/tests"], []], [["/api/sites"], []], [["/api/users/assignable"], []],
      [["/api/assurance/deployments"], []],
      [["/api/findings/summary"], summarizeFindings({ clients: [CLIENT], sites: [], findings: [] as never })],
      [["/api/findings", { clientId: "c1" }], { findings: [], counts: { open: 0, acknowledged: 0, accepted: 0, fixed: 0 } }],
      [["/api/sample-data"], { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 }],
      [["/api/auth/check"], { authenticated: true, user: null }],
      [["/api/record/clients/c1/findings"], { clientId: "c1", engagementId: 7, readAt: now, deployments: [{ uuid: "d1", name: "Acme shop" }], findings }],
    ] as Array<[unknown[], unknown]>) client.setQueryData(k, v);
    return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  }

  it("shows each finding's repair beside its status and its retest checks, which stay", () => {
    mount(<Risks />, [
      finding("bf1", { repair: repair({ state: "incomplete", verified: false, properties: [property({ attackRetest: "succeeded", state: "incomplete" })] }) }),
      finding("bf2", {}),
    ]);
    const first = screen.getByTestId("record-finding-bf1");
    expect(within(first).getByTestId("record-finding-repair-bf1-state").textContent).toBe(REPAIR_STATE_WORDS.incomplete);
    // The older displays stay: the status pill and the retest checks.
    expect(first.textContent).toContain("Closed");
    expect(within(first).getByTestId("record-finding-retest-checks-bf1")).toBeTruthy();
    // Closed, and the repair record says incomplete: both are drawn.
    const said = within(first).getByTestId("record-finding-repair-bf1-disagree");
    expect(said.textContent).toContain("The finding's status: closed");
    expect(said.textContent).toContain(`The repair record: ${REPAIR_STATE_WORDS.incomplete}`);
    // A finding from an older backend: its repair is said not served, never a state.
    expect(within(screen.getByTestId("record-finding-bf2")).getByTestId("cell-record-finding-repair-bf2").textContent).toBe("not served");
  });
});
