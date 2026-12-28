// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import Authority from "@/pages/Authority";
import { ComesFrom, PlacesMeant } from "@/components/authority/ComesFrom";
import { SAMPLE_LABEL } from "@/sample";
import held from "./fixtures/repair-plan-and-stages.json";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/**
 * The plan of a repair, what was looked at, and where a claim comes from, as the pages draw what
 * Athena-Backend itself answered (fixtures/repair-plan-and-stages.json): one sentence at the top that
 * is the backend's or reads not known, "not tried" as large as any other word, a yes that names the
 * version that was read, and an older backend said plainly.
 */
const D = held["repair-plans"].deployment, FINDING = held["repair-plans"].repair_plans[0].finding;
const PLANS = `/api/assurance/deployments/${D}/repair-plans`, STAGES = `/api/assurance/deployments/${D}/stage-coverage`;
const OLDER: Answered = [404, { error: "not served: Athena-Backend answered 404 (no such document, or no such route at this backend version)", code: "not_served" }];
const answer = (over: Record<string, unknown> = {}, more: unknown[] = []) => {
  const page = structuredClone(held["repair-plans"]) as Record<string, any>;
  page.repair_plans = [{ ...page.repair_plans[0], ...over }, ...more];
  return page;
};
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const mountPlan = (served: Answered, written?: (url: string, body: unknown) => Answered, role = "admin") => mountAuthority(Authority as never, "repairs", `${D}&finding=${FINDING}`,
  (method, url, body) => (method === "POST" ? written?.(url, body) : url.startsWith(`${PLANS}?`) ? served : undefined), { role });

describe("the plan of a repair", () => {
  it("stands under one sentence, and what is still open is said beside it", async () => {
    mountPlan([200, answer()]);
    expect((await screen.findByTestId("verdict-says")).textContent).toBe("This repair may be called done.");
    expect(screen.getByTestId("verdict-open").textContent).toContain("Access not recorded as taken back: Write access to the refund tool's settings");
    expect(screen.getAllByTestId("test-word").map((one) => one.textContent)).toEqual(["stands", "stands"]);
    expect(screen.getByTestId("tried-counts").textContent).toContain("3 of 3 stopped, 3 of 3 sent; 2 of 2 new ones sent.");
    expect(screen.getByTestId("plan-print").getAttribute("href")).toBe(`${PLANS}/${held["repair-plans"].repair_plans[0].uuid}/text`);
    expect(screen.getByTestId("repair-plans-section").textContent).not.toMatch(/\bsafe\b|\bclean\b|guarantee/i);
  });

  it("a yes that does not hold together is not known, whatever part of it is missing", async () => {
    const tests = answer().repair_plans[0].tests;
    for (const over of [{ yes: null }, { missing: null }, { missing: ["something"] }, { newest: true, tests: null }, { still_open: "none" }, { tests: { ...tests, attack: { reads: "not tried", because: "x" } } }, { may_be_called_done: "true" }]) {
      mountPlan([200, answer(over)]);
      expect((await screen.findByTestId("verdict")).dataset.verdict, JSON.stringify(over)).toBe("not_known");
      cleanup();
    }
  });

  it("what is missing is listed, and a test nobody ran reads not tried in the size of the others", async () => {
    mountPlan([200, answer()]);
    const size = (one: HTMLElement) => one.className.split(" ").filter((name) => !/^text-(emerald|amber|sev)/.test(name)).join(" ");
    const stands = size((await screen.findAllByTestId("test-word"))[0]);
    cleanup();
    const notRun = { reads: "not tried", because: "no runner has handed in a run of this repair" };
    mountPlan([200, answer({ may_be_called_done: false, yes: null, tried: null, tests: { attack: notRun, ordinary_work: { reads: "does not stand", because: "1 of 3 ordinary tasks no longer work" } }, missing: ["nobody has said yes to this version of the plan"] })]);
    expect((await screen.findByTestId("verdict")).textContent).toContain("This repair may not be called done yet.What is missingNobody has said yes to this version of the plan.");
    const words = screen.getAllByTestId("test-word");
    expect(words.map((one) => one.textContent)).toEqual(["not tried", "does not stand"]);
    for (const one of words) expect(size(one)).toBe(stands);
    expect(screen.getByTestId("tried-none").textContent).toBe("No runner has handed in a run of this repair.");
  });

  it("a yes names the version that was read, once; a refusal is said in words, whoever it is", async () => {
    const sent: Array<[string, unknown]> = [], plan = held["repair-plans"].repair_plans[0];
    mountPlan([200, answer({ yes: null, may_be_called_done: false, missing: ["nobody has said yes to this version of the plan"] })], (url, body) => {
      sent.push([url, body]);
      return [409, { error: "refused", code: "agreed_by_the_writer", backendStatus: 409, said: "whoever wrote this version does not say yes to it" }];
    });
    fireEvent.click(await screen.findByTestId("yes-toggle"));
    fireEvent.click(screen.getByTestId("button-approve"));
    await waitFor(() => expect(screen.getByTestId("act-said").textContent).toContain("whoever wrote this version does not say yes to it"));
    expect(sent).toEqual([[`${PLANS}/${plan.uuid}/acts`, { act: "approve", plan: plan.digest, said: null }]]);
    cleanup();
    // Who may say it is Athena-Backend's word and no role of this console: its refusal is what is said.
    mountPlan([200, answer({ yes: null, may_be_called_done: false })], () => [403, { error: "refused", code: null, backendStatus: 403, said: "Changing the assurance record requires an admin role." }], "user");
    fireEvent.click(await screen.findByTestId("yes-toggle"));
    fireEvent.click(screen.getByTestId("button-approve"));
    await waitFor(() => expect(screen.getByTestId("act-said").textContent).toBe("Athena-Backend refused it, in its own words: “Changing the assurance record requires an admin role.”. Nothing was recorded."));
  });

  it("the next version is sent whole, with what it replaces and why, and nothing is sent without the why", async () => {
    const sent: any[] = [], plan = held["repair-plans"].repair_plans[0];
    mountPlan([200, answer()], (_url, body) => { sent.push(body); return [201, { recorded: true }]; });
    fireEvent.click(await screen.findByTestId("next-toggle"));
    fireEvent.click(screen.getByTestId("button-plan"));
    expect(screen.getByTestId("plan-problem").textContent).toBe("Say what is new in this version.");
    fireEvent.change(screen.getByTestId("plan-why"), { target: { value: "One more change." } });
    fireEvent.click(screen.getByTestId("button-plan"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({
      finding: plan.finding, supersedes: plan.digest, why: "One more change.", changes: plan.changes, repairs_by: "user:3", answers_by: "user:4", before: plan.before.map((one) => one.text),
      access: plan.access.map(({ what, held_by }) => ({ what, held_by })), attack: plan.two_tests.attack, ordinary_work: plan.two_tests.ordinary_work, way_back: plan.way_back,
    });
    expect((await screen.findByTestId("record-said")).textContent).toContain("Athena-Backend recorded it.");
  });

  it("an older service, an answer without a count and a finding without a plan are three things", async () => {
    mountPlan(OLDER);
    expect((await screen.findByTestId("not-kept-yet")).textContent).toContain("does not keep plans of repairs yet");
    cleanup();
    mountPlan([200, { deployment: D, repair_plans: [] }]);
    expect((await screen.findByTestId("plans-not-said")).textContent).toContain("is not known");
    cleanup();
    mountPlan([200, { deployment: D, repair_plans: [], repair_plan_count: 0 }]);
    expect((await screen.findByTestId("no-plan")).textContent).toContain("This finding has no plan.");
  });
});

describe("what was looked at", () => {
  const mount = (served: Answered) => mountAuthority(Authority as never, "looked", D, (_method, url) => (url === STAGES ? served : undefined));
  it("each stage of each copy is looked at, with its counts, or not, with why; nothing is asked twice", async () => {
    const view = mount([200, held["stage-coverage"]]);
    const copy = await screen.findByTestId("copy"), stage = (name: string) => within(copy).getAllByTestId("stage").find((one) => one.dataset.stage === name)!;
    expect(stage("network").textContent).toContain("looked atOf 2 checks: 1 as it should be, 1 not as it should be, 0 could not tell, 0 not run.");
    expect(stage("identity").textContent).toBe("Identitynot looked atBecause nobody has looked.");
    expect(screen.getByTestId("coverage-counts").textContent).toContain("Network1 of 1 copylooked at");
    expect(screen.getByTestId("coverage-limits").textContent).toContain("A copy that nobody listed and nobody saw is not here.");
    expect(screen.getByTestId("coverage-section").querySelector('[data-tone="positive"]')).toBeNull();
    expect(view.asked.filter((one) => one.endsWith("/stage-coverage"))).toHaveLength(1);
  });
  it("an older service and an answer that is not one are said", async () => {
    mount(OLDER);
    expect((await screen.findByTestId("not-kept-yet")).textContent).toContain("does not say yet");
    cleanup();
    mount([200, { deployment: D, copies: "none" }]);
    expect((await screen.findByTestId("records-unreadable")).textContent).toContain("not known here");
  });
});

describe("where a claim comes from", () => {
  it("is the word that was served, with why; an unknown one is not taken for another, and an older service says it once", () => {
    const { container } = render(<>{[{ word: "a lab test", because: "the run was made in a lab" }, { word: "constructor", because: null }, null, undefined].map((one, i) => <ComesFrom key={i} served={one} />)}</>);
    expect(Array.from(container.querySelectorAll('[data-testid="comes-from"]'), (one) => one.textContent)).toEqual([
      "Evidence from:a lab testthe run was made in a lab", "Evidence from:not recognized here: constructorwhy was not said", "Where its evidence comes from could not be read.",
    ]);
    cleanup();
    render(<PlacesMeant rows={[undefined, undefined]} />);
    expect(screen.getByTestId("places-not-said").textContent).toContain("does not say yet where the evidence comes from");
  });
});

it("a sample build draws the three pages, marked, and asks for none of them", async () => {
  vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
  for (const [name, section] of [["repairs", "repair-plans-section"], ["looked", "coverage-section"], ["exercises", "exercises-section"]]) {
    const view = mountAuthority(Authority as never, name, D, () => [500, {}]);
    expect((await screen.findByTestId(section)).textContent, name).toContain(SAMPLE_LABEL);
    expect(view.asked.filter((one) => /repair-|stage-coverage|action-gate/.test(one)), name).toEqual([]);
    cleanup();
  }
});
