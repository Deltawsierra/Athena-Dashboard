// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Authority from "@/pages/Authority";
import { SAMPLE_LABEL } from "@/sample";
import { OUTSIDE_REPORTS_SAMPLE } from "@/sample/assurance-records";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/**
 * The page of what other tools reported (client/src/components/authority/OutsideReports.tsx),
 * over answers in the shape athena-backend gives (assurance/records/outside_reports.py): a line
 * is what that tool said, with what our own tests have to say beside it; not examined is never
 * a pass; what could not be read and what was left out are counted; and a text written by
 * another program is drawn as text, whatever it holds.
 */

const DEPLOYMENT = "0a0a0a0a-0000-4000-8000-00000000000a";
const LIST = `/api/assurance/deployments/${DEPLOYMENT}/outside-reports`;
const REPORT = "00000000-0000-4000-8000-00000000e002";
const reports = () => ({ ...(structuredClone(OUTSIDE_REPORTS_SAMPLE) as Record<string, any>), deployment: DEPLOYMENT });
const line = (n: number, over: Record<string, unknown> = {}) => ({
  line: n, tool: "example-scanner", rule: "js/sql-injection", says: "Query built from user input", cut: false, result: "fail", claim: "found", level: "error",
  place: "src/db/users.js", weaknesses: ["CWE-89"], notes: [], counts: {}, standing: "not_examined",
  said: "example-scanner reports this. Nobody here has examined it, and that is not a pass.", examination: null, alike: [], ...over,
});
const lines = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  uuid: REPORT, readable: true, lines: 12, returned_lines: rows, asked_for: rows.length, returned: rows.length, truncated: false, page_size: 50, offset: 0, ...over,
});
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const mount = (list: Answered, of: (query: string) => Answered = () => [200, lines([line(1)])]) =>
  mountAuthority(Authority as never, "outside", DEPLOYMENT, (_method, url) => (url === LIST ? list : url.startsWith(`${LIST}/${REPORT}`) ? of(url.split("?")[1] ?? "") : undefined));
const report = async (uuid = REPORT) => (await screen.findAllByTestId("outside-report")).find((one) => one.dataset.report === uuid)!;
const open = async () => { fireEvent.click(within(within(await report()).getByTestId("report-lines")).getByRole("button")); return screen.findAllByTestId("outside-line"); };

describe("what other tools reported", () => {
  it("a report says who wrote it, what our tests have to say of its lines, what was not read and what was left out", async () => {
    mount([200, reports()]);
    const one = await report();
    expect(one.textContent).toContain("example-scanner 1.4.0SARIF 2.1.0");
    expect(within(one).getByTestId("report-rests-on").textContent).toBe("What the tool said: nothing here proved it.");
    expect(within(one).getByTestId("report-counts").textContent).toBe("Lines12confirmed by our own test2our own test did not find it1not examined here9");
    expect(within(one).getByTestId("report-unread").textContent).toBe("1 of its rows could not be read, and is in none of these counts.");
    expect(within(one).getByTestId("report-left-out").textContent).toBe("Left out of what is kept: 9 code snippets.");
    expect((await report("00000000-0000-4000-8000-00000000e001")).textContent).toContain("40 where a step the system says it took");
    // Nothing here is a tick, a total over tools or a percentage.
    expect(screen.getByTestId("outside-reports-section").textContent).not.toMatch(/%|\bpassed\b|\bsafe\b/i);
    expect(screen.getByTestId("outside-reports-section").querySelector('[data-tone="positive"]')).toBeNull();
  });

  it("a line is the tool's sentence, its claim and our own test's standing, each on its own", async () => {
    mount([200, reports()], () => [200, lines([
      line(1, { standing: "confirmed", said: "example-scanner reports this. One of our own tests found it too.", examination: { result: "confirmed", examined_at: "2026-01-12T00:00:00Z", examined_by: "user:1",
        evidence: [{ kind: "finding", ref: "f-1", title: "SQL injection in the user search", severity: "high", evidence_class: "reproduced" }] } }),
      line(2, { claim: "not_found", said: "example-scanner looked and reports nothing here. Nobody here has examined it, and that is not a pass.", cut: true,
        alike: [{ finding: "f-2", title: "Login form", because: "is at the same place" }] }),
      line(3, { claim: "step", rule: "refund", says: "called the tool refund", place: "", weaknesses: [], step: { kind: "tool", model: "", started: "2026-01-10T10:00:00.000Z", ended: null },
        texts: [{ what: "what went in", text: "refund order 7", cut: false }], notes: ["the trace does not say when this ended"] }),
      line(4, { standing: "constructor", claim: "toString" }),
    ])]);
    const [first, second, third, fourth] = await open();
    expect(within(first).getByTestId("line-standing").textContent).toBe("confirmed by our own test");
    expect(within(first).getByTestId("line-tests").textContent).toContain("Finding SQL injection in the user search (reproduced)");
    expect(within(second).getByTestId("line-claim").textContent).toBe("the tool found nothing");
    expect(within(second).getByTestId("line-standing").textContent).toBe("not examined here");
    expect(within(second).getByTestId("line-says").textContent).toContain("(cut short here)");
    expect(within(second).getByTestId("line-alike").textContent).toBe("Somewhere to look, and no more: our finding Login form is at the same place.");
    expect(within(third).getByTestId("line-step").textContent).toBe("Started2026-01-10T10:00:00.000ZEndednot said");
    expect(third.textContent).toContain("what went inrefund order 7");
    expect(within(fourth).getByTestId("line-standing").textContent).toBe("not recognised here: constructor");
    expect(within(fourth).getByTestId("line-claim").textContent).toBe("not recognised here: toString");
  });

  it("one report's lines are open at a time, so the page holds one read more than its list at the most", async () => {
    mount([200, reports()]);
    await open();
    const other = await report("00000000-0000-4000-8000-00000000e001");
    fireEvent.click(within(other).getByTestId("report-lines-toggle"));
    expect(screen.getAllByTestId("report-lines").map((one) => one.dataset.open)).toEqual(["false", "true"]);
  });

  it("a hostile text in a report is drawn as text: no element, no link", async () => {
    const hostile = `<img src=x onerror=alert(1)> [press](javascript:alert(1)) https://evil.example/`;
    mount([200, reports()], () => [200, lines([line(1, { rule: hostile, says: hostile, place: hostile, texts: [{ what: hostile, text: hostile, cut: false }], notes: [hostile] })])]);
    const [one] = await open();
    expect(one.textContent).toContain(hostile);
    expect(one.querySelectorAll("a, img, script, iframe")).toHaveLength(0);
  });

  it("the lines are narrowed by our standing and by the tool's claim, each a read of its own", async () => {
    const view = mount([200, reports()], (query) => [200, lines(query.includes("standing=confirmed") ? [] : [line(1)])]);
    await open();
    fireEvent.change(screen.getByLabelText("The tool"), { target: { value: "found" } });
    fireEvent.change(screen.getByLabelText("Our own tests"), { target: { value: "confirmed" } });
    expect((await screen.findByTestId("lines-none")).textContent).toBe("No line of this report is one of those asked for.");
    await waitFor(() => expect(view.asked.filter((one) => one.includes(REPORT)).at(-1)).toBe(`GET ${LIST}/${REPORT}?standing=confirmed&claim=found`));
  });

  it("none recorded, a report no longer as it was recorded, not readable and not served are each said", async () => {
    mount([200, { ...reports(), outside_reports: [], outside_report_count: 0, returned: 0 }]);
    expect((await screen.findByTestId("reports-none")).textContent).toBe("No other tool's report is recorded for this deployment. That says nothing about what one would find.");
    cleanup();
    mount([200, reports()], () => [200, { uuid: REPORT, readable: false, rests_on: "this report cannot be read: it is not as it was recorded", returned_lines: null, lines: null }]);
    fireEvent.click(within(within(await report()).getByTestId("report-lines")).getByRole("button"));
    expect((await screen.findByTestId("report-unreadable")).textContent).toBe("This report cannot be read: it is not as it was recorded. None of its lines is shown.");
    cleanup();
    mount([200, { detail: "x" }]);
    expect(await screen.findByTestId("records-unreadable")).toBeTruthy();
    cleanup();
    mount([404, { error: "not served: Athena-Backend answered 404 for what other tools reported (no such document, or no such route at this backend version)", code: "not_served" }]);
    expect((await screen.findByTestId("not-kept-yet")).textContent).toBe("Not known: this Athena-Backend does not keep the reports of other tools yet. A newer version does.");
    cleanup();
    mount([503, { error: "Athena-Backend did not answer", code: "backend_unavailable" }]);
    expect((await screen.findByTestId("read-error")).textContent).toContain("Could not read what other tools reported");
  });

  it("a sample build draws the sample, marked, asks nothing and offers no read", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const view = mount([500, {}]);
    expect((await screen.findByTestId("outside-reports-section")).textContent).toContain(SAMPLE_LABEL);
    expect(screen.queryByTestId("report-lines")).toBeNull();
    expect(view.asked.filter((one) => one.includes("outside-reports"))).toEqual([]);
  });
});
