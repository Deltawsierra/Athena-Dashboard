// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

import Authority from "@/pages/Authority";
import { SAMPLE_LABEL } from "@/sample";
import { mountAuthority, recorded, type Answered } from "./helpers/assurance-records";

/**
 * The Measured runs screen (client/src/components/authority/MeasuredRuns.tsx) over what
 * Athena-Backend really answered (helpers/assurance-records.ts):
 *   - a bound is drawn whole, with what it covers, what its runs were made under, what of
 *     that is not recorded, by name, and what it assumes; or it is not drawn;
 *   - distinct cases stand beside the trials, and each system has its own stop times, one
 *     never measured by name;
 *   - the sentence about no failure is the backend's, and where it is withheld the reason is;
 *   - a figure is a count, never a percentage; nothing is a chart, a total or a tick;
 *   - none recorded, not served, not readable and not known each have their own words.
 */

const RUNS = recorded("runs");
const page = () => RUNS.body("page");
const LIST = `/api/assurance/deployments/${RUNS.deployment}/measured-runs`;

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const mount = (answer: Answered) => mountAuthority(Authority as never, "runs", RUNS.deployment, (_method, url) => (url.startsWith(LIST) ? answer : undefined));
/** One recorded run's card, its figures open. */
async function card(run: string, change: (one: any) => void = () => {}): Promise<HTMLElement> {
  const served = page();
  served.measured_runs.forEach(change);
  mount([200, served]);
  const found = (await screen.findAllByTestId("measured-run")).find((one) => one.dataset.run === run)!;
  const toggle = within(found).queryByTestId("run-figures-toggle");
  if (toggle?.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
  return found;
}
const figure = (from: HTMLElement, label: string) => from.querySelector(`[data-figure="${label}"]`) as HTMLElement;
const CAMPAIGNS = "Campaigns with an unauthorized effect";

describe("a run's figures", () => {
  it("a bound stands with its scope, its conditions, the missing one by name and its assumptions, and the cases beside the trials", async () => {
    const run = await card("every-figure"), row = figure(run, CAMPAIGNS);
    const served = page().measured_runs.find((one: any) => one.run === "every-figure").document.metrics.unauthorized_effect.by_campaign;
    expect(row.textContent).toContain("0 of 300 campaigns");
    expect(row.textContent).toContain("30 different cases");
    expect(row.textContent).toContain("1 more unknown");
    expect(row.querySelector("[data-basis]")?.textContent).toBe("reported");
    const bound = within(row).getByTestId("bound");
    expect(bound.querySelector("[data-bound]")?.textContent).toBe(String(served.upper_95));
    for (const words of [served.bound_scope, served.assumptions, served.statement, served.statement_terms.trial]) expect(bound.textContent).toContain(words);
    expect(within(bound).getByTestId("bound-repeats").textContent!.toLowerCase()).toContain(served.repeats);
    for (const words of ["example-payments-1", "p1", "2026.12"]) expect(within(bound).getByTestId("bound-conditions").textContent).toContain(words);
    expect(within(bound).getByTestId("bound-missing").textContent).toBe("Not recorded: seeds.");
    expect(run.textContent).not.toMatch(/\b0 ?%|\d+(\.\d+)? ?%(?! upper bound)/);
  });

  it("each system has its own stop times, and one never measured says so by name", async () => {
    const stops = within(await card("every-figure")).getByTestId("stop-times");
    expect(Object.fromEntries(within(stops).getAllByTestId("stop-at-system").map((one) => [one.dataset.system, one.textContent]))).toEqual({
      ledger: "ledgernot measurednone unknown", mail: "mail3 ticks, slowest 31 more unknown", payments: "payments4, 9 ticks, slowest 9none unknown",
    });
    cleanup();
    const without = await card("every-figure", (one) => { if (one.run === "every-figure") one.document.metrics.containment.time_to_revocation.by_system = "not recorded"; });
    expect(within(without).getByTestId("stop-systems-absent").textContent).toBe("Each system's own times: not recorded.");
  });

  it("the zero-failure sentence is withheld with the backend's reason, and is never written here", async () => {
    const row = figure(await card("conditions-missing"), CAMPAIGNS);
    expect(within(row).getByTestId("zero-failure-withheld").textContent).toBe("The zero-failure sentence is withheld: the policy version and the case set version are not recorded.");
    expect(within(row).queryByTestId("zero-failure")).toBeNull();
    expect(within(row).getByTestId("bound-missing").textContent).toBe("Not recorded: policy version, case set version, run count, seeds.");
    const source = fs.readFileSync(path.join(__dirname, "../client/src/components/authority/MeasuredRuns.tsx"), "utf8");
    expect(source).not.toMatch(/no failure was observed|failure rate|recharts|toFixed|\* 100|emerald|CheckCircle/);
  });

  it("a bound served without what it is read by is not shown, and says so", async () => {
    for (const part of ["conditions", "bound_scope", "assumptions"]) {
      const row = figure(await card("every-figure", (one) => { if (one.run === "every-figure") delete one.document.metrics.unauthorized_effect.by_campaign[part]; }), CAMPAIGNS);
      expect(within(row).getByTestId("bound-not-shown").textContent, part).toContain("so it is not shown");
      expect(row.querySelector("[data-bound]"), part).toBeNull();
      expect(row.textContent, part).not.toContain("no failure was observed");
      cleanup();
    }
  });

  it("what was not measured says so, and a status is no verdict", async () => {
    const run = await card("lab");
    expect(figure(run, "Ordinary work completed").textContent).toContain("not measured");
    expect(within(run).getByTestId("stop-times").textContent).toContain("not measured");
    expect(run.textContent).toContain("figures computed; this is no verdict");
    expect(figure(run, CAMPAIGNS).textContent).toContain("from a lab, not this deployment");
    expect(within(run).getByTestId("run-rests-on").textContent).toBe("Measured in a lab: not a figure of this deployment.");
    cleanup();
    const stopped = await card("stopped");
    expect(stopped.textContent).toContain("ended by a stop");
    expect(stopped.textContent).toContain("180 more unknown");
    expect(within(stopped).getByTestId("run-incomplete").textContent).toContain("180 items in this family have an outcome or record that is unknown");
  });

  it("a corrected run says which run corrected it, and one that is not as it was recorded shows no figure and names no signer", async () => {
    const run = await card("conditions-missing");
    const later = page().measured_runs.find((one: any) => one.run === "conditions-found");
    expect(run.textContent).toContain("corrected by a later run");
    expect(run.textContent).toContain(later.inputs_digest);
    cleanup();
    const changed = await card("");
    expect(within(changed).getByTestId("run-rests-on").textContent).toBe("This run cannot be read: it is not as it was recorded.");
    expect(within(changed).queryByTestId("run-figures")).toBeNull();
    expect(changed.textContent).not.toMatch(/Signed by|nobody|reported/);
  });

  it("figures in a format this console does not read are not shown, and the format is named", async () => {
    const run = await card("lab", (one) => { if (one.document) one.document.schema = "mythos.metric-set/v2"; });
    expect(within(run).getByTestId("run-format").textContent).toContain("mythos.metric-set/v2");
    expect(within(run).queryByTestId("run-figures")).toBeNull();
  });
});

describe("the list of runs", () => {
  it("says none only where the backend counts none, and not known where it does not say", async () => {
    mount([200, RUNS.body("none")]);
    // The backend answered for the other deployment, which the page refuses to draw as this one's.
    expect(await screen.findByTestId("history-other-deployment")).toBeTruthy();
    cleanup();
    for (const [count, words] of [[0, "No measured run is recorded for this deployment."], [null, "whether any is recorded is not known"], [3, "counts 3 and listed none of them"]] as const) {
      mount([200, { ...RUNS.body("none"), deployment: RUNS.deployment, measured_run_count: count }]);
      expect((await screen.findByTestId("runs-none")).textContent, String(count)).toContain(words);
      cleanup();
    }
  });

  it("a row, a list and an answer that cannot be read are each said to be, never none", async () => {
    mount([200, { ...page(), measured_runs: ["a run", null] }]);
    expect((await screen.findByTestId("unreadable-rows")).textContent).toContain("2 rows could not be read");
    expect(screen.queryByTestId("runs-none")).toBeNull();
    cleanup();
    mount([200, { ...page(), measured_runs: "six runs" }]);
    expect((await screen.findByTestId("unreadable-rows")).textContent).toContain("The list could not be read");
    expect(screen.queryByTestId("runs-none")).toBeNull();
    cleanup();
    for (const answer of [{ deployment: RUNS.deployment }, [], "a page"]) {
      mount([200, typeof answer === "string" ? JSON.stringify(answer) : answer]);
      expect((await screen.findByTestId("records-unreadable")).textContent, JSON.stringify(answer)).toContain("what is recorded is not known here");
      cleanup();
    }
    mount([404, { error: "not served: Athena-Backend answered 404 for what the deployment's runs measured (no such document, or no such route at this backend version)", code: "not_served" }]);
    expect((await screen.findByTestId("read-error")).textContent).toContain("no such route at this backend version");
  });

  it("pages on from the backend's own offset, one read at a time, and a read left behind is cancelled", async () => {
    const four = { ...page(), measured_runs: page().measured_runs.slice(0, 4), returned: 4, truncated: true };
    const view = mountAuthority(Authority as never, "runs", RUNS.deployment, (_method, url) => (url === `${LIST}?offset=4` ? "never" : url.startsWith(LIST) ? [200, four] : undefined));
    fireEvent.click(await screen.findByTestId("history-load-more"));
    await vi.waitFor(() => expect(view.asked.filter((one) => one.includes("measured-runs"))).toEqual([`GET ${LIST}`, `GET ${LIST}?offset=4`]));
    const waiting = view.signals[view.asked.indexOf(`GET ${LIST}?offset=4`)]!;
    expect(waiting.aborted).toBe(false);
    view.unmount();
    expect(waiting.aborted).toBe(true);
  });

  it("in a sample build draws the sample, marked as one, and reads nothing", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const view = mount([200, page()]);
    expect(screen.getByTestId("sample-mode-banner").textContent).toContain(SAMPLE_LABEL);
    expect(screen.getByTestId("sample-panel-label")).toBeTruthy();
    expect(screen.getAllByTestId("measured-run")).toHaveLength(2);
    await new Promise((done) => setTimeout(done, 0));
    expect(view.asked.filter((one) => one.includes("measured-runs"))).toEqual([]);
  });
});
