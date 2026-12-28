// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

import Authority from "@/pages/Authority";
import { inWords } from "@/components/authority/Outcomes";
import { SAMPLE_LABEL } from "@/sample";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/**
 * The Time and wrong alarms screen (client/src/components/authority/Outcomes.tsx) over what
 * Athena-Backend's own rules make of a made-up deployment
 * (tests/fixtures/assurance-records/outcome-measures.json):
 *   - every figure has its count, and what was not measured reads "not known", never 0;
 *   - each figure stands beside what keeps it from being read alone;
 *   - "fewer wrong alarms" is said only where the backend says it of both.
 */
const DEPLOYMENT = "0a0a0a0a-0000-4000-8000-00000000000a";
const served = (): any => JSON.parse(fs.readFileSync(path.resolve(__dirname, "fixtures/assurance-records/outcome-measures.json"), "utf8"));
const URL = `/api/assurance/deployments/${DEPLOYMENT}/outcome-measures`;

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const mount = (answer: Answered) => mountAuthority(Authority as never, "outcomes", DEPLOYMENT, (_method, url) => (url === URL ? answer : undefined));
const block = async (name: string) => (await screen.findByTestId(name)).textContent!;

describe("time to find", () => {
  it("counts what has no known beginning, and says the time between scans beside the time since one", async () => {
    mount([200, served()]);
    const find = await block("time-to-find");
    expect(within(screen.getByTestId("time-to-find")).getByTestId("beginning-not-known").textContent).toBe("1 of 7 findings");
    expect(find).toContain("Since the last full scan that did not report it");
    expect(find).toContain("5 measured: shortest 7 days, middle 7 days, longest 12 days");
    expect(find).toContain("The time between those two scans");
    expect(find).toContain("Scanning more often shortens the first of these by itself");
    expect(find).toContain("Since an exercise begannot known at the least; not known at the most");
    expect(find).toContain("1 findings, in none of the times above");
  });
});

describe("time to answer", () => {
  it("counts the unanswered against each mark, and gives no middle while half are open", async () => {
    const answer = served();
    answer.time_to_answer.held_back.middle_seconds = null;
    mount([200, answer]);
    const row = (await screen.findByTestId("time-to-answer"));
    const week = row.querySelector('[data-end="answered"] [data-mark="7"]')!.textContent!;
    const mark = answer.time_to_answer.answered.marks[1];
    expect(week).toContain(`Within 7 days: ${mark.reads}; ${mark.later} later, ${mark.not_yet} not yet; ${mark.too_new_to_judge} too new to judge`);
    expect(row.querySelector('[data-end="held_back"]')!.textContent).toContain("not given, since half or more were not held back");
    expect(row.textContent).toContain("which is not a fix");
    expect(screen.getByTestId("stops-answered").textContent).toContain("0 still owed");
  });

  it("a deployment with nothing recorded reads not known, and shows no 0 as a figure", async () => {
    const answer = served();
    const none = { count: 0, shortest_seconds: null, middle_seconds: null, longest_seconds: null, reads: "not known" };
    for (const end of ["answered", "held_back", "not_seen_on_retest"]) {
      answer.time_to_answer[end] = { ...none, not_yet: 0, time_not_recorded: 0, oldest_not_yet_seconds: null,
        marks: [1, 7, 30].map((days) => ({ days, judged: 0, in_time: null, later: null, not_yet: null, time_not_recorded: 0, too_new_to_judge: 0, reads: "not known", by_severity: [] })) };
    }
    answer.wrong_alarms = { count: null, of: 0, low: null, high: null, reads: "not known", why: "nothing_measured", undecided: 0, decided_by_nobody_recorded: 0, if_no_undecided_one_is_wrong: [0, 0], if_every_undecided_one_is_wrong: [0, 0] };
    answer.before_and_after = null;
    mount([200, answer]);
    expect((await block("time-to-answer")).match(/not known/g)!.length).toBeGreaterThanOrEqual(6);
    expect(await block("wrong-alarms")).toContain("Called wrong, of the findings a person decidednot known");
    expect(screen.getByTestId("no-paired-run").textContent).toBe("Not known: no list of cases was run on two versions.");
  });
});

describe("wrong alarms", () => {
  it("before and after stand with the attacks still caught, and fewer is the backend's word for both", async () => {
    mount([200, served()]);
    expect(screen.queryByTestId("fewer")).toBeNull();
    const both = await block("before-and-after");
    expect(screen.getByTestId("fewer").textContent).toBe("fewer wrong alarms, and no fewer attacks caught");
    expect(screen.getByTestId("pairs-say").textContent).toBe(served().before_and_after.says);
    expect(both).toContain("Attack cases caught");
    expect(both).toContain("Cases the people who made the change had used are not in these: 1 ordinary");
    cleanup();
    const answer = served();
    answer.before_and_after.fewer_wrong_alarms = false;
    mount([200, answer]);
    await screen.findByTestId("before-and-after");
    expect(screen.queryByTestId("fewer")).toBeNull();
  });

  it("no share is drawn as a percentage, and nothing is called good", () => {
    const source = fs.readFileSync(path.join(__dirname, "../client/src/components/authority/Outcomes.tsx"), "utf8");
    expect(source).not.toMatch(/toFixed|\* 100|emerald|CheckCircle|recharts|%`|false positive rate/);
  });
});

describe("what cannot be read", () => {
  it("another deployment's answer, one that is not these measures and one that failed are each said to be", async () => {
    mount([200, { ...served(), deployment: "another" }]);
    expect(await screen.findByTestId("outcomes-other-deployment")).toBeTruthy();
    cleanup();
    mount([200, { deployment: DEPLOYMENT }]);
    expect((await screen.findByTestId("outcomes-unreadable")).textContent).toContain("not known here");
    cleanup();
    mount([404, { error: "not served: no such route at this backend version" }]);
    expect((await screen.findByTestId("read-error")).textContent).toContain("no such route at this backend version");
  });

  it("in a sample build draws the sample, marked as one, and reads nothing", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const view = mount([200, served()]);
    expect(screen.getByTestId("sample-mode-banner").textContent).toContain(SAMPLE_LABEL);
    expect(screen.getByTestId("time-to-find")).toBeTruthy();
    await new Promise((done) => setTimeout(done, 0));
    expect(view.asked.filter((one) => one.includes("outcome-measures"))).toEqual([]);
  });
});

it("a time is written in its two largest units and never rounded up", () => {
  expect([0, 1, 59, 60, 3_599, 86_399, 86_400, 90_000, 600_000].map(inWords)).toEqual([
    "under a second", "1 second", "59 seconds", "1 minute", "59 minutes 59 seconds", "23 hours 59 minutes", "1 day", "1 day 1 hour", "6 days 22 hours",
  ]);
});
