// @vitest-environment jsdom
/**
 * The page that lays our records beside the rules (client/src/pages/RuleMapPage.tsx).
 *
 * The notice that no lawyer has read it stands over the page, a part we hold nothing for
 * says so, what a record leaves out is on the page with no press, and a rule that changed
 * says that. No word, score or tick on it says that a rule is met.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import RuleMapPage from "@/pages/RuleMapPage";
import type { RuleMap } from "@shared/rule-map";
import { ruleMapOf } from "../server/rule-map";
import { NOTICE, part, rule, servedMap } from "./helpers/rule-maps";

afterEach(cleanup);

function show(answer: RuleMap | Error) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, queryFn: async () => { if (answer instanceof Error) throw answer; return answer; } } },
  });
  return render(<QueryClientProvider client={client}><RuleMapPage /></QueryClientProvider>);
}

describe("the rule map's page", () => {
  it("stands under the notice, and says what each record leaves out with no press", async () => {
    const { container } = show(ruleMapOf(servedMap()));
    expect((await screen.findByTestId("rule-map-notice")).textContent).toBe(NOTICE);
    const door = screen.getByTestId("rule-door-rule");
    expect(within(door).getByTestId("not-shown").textContent).toContain("Doors opened by hand.");
    expect(within(door).getByTestId("rule-coming").textContent).toContain("Proposed, not adopted: The doors get numbers.");
    expect(within(door).getByTestId("rule-period").textContent).toContain("No period is set.");
    expect(screen.getByTestId("rule-map-version").textContent).toContain("This file is not signed.");
    expect(container.textContent).not.toMatch(/%|\bpassed\b|\bcompliant\b|\bcertified\b|\bcovered\b/i);
  });

  it("a part we hold nothing for says so, and so does a rule we hold nothing for", async () => {
    show(ruleMapOf(servedMap()));
    const window = await screen.findByTestId("rule-window-rule");
    expect(within(window).getByTestId("nothing-of-ours").textContent).toBe("Nothing of ours.");
    expect(within(window).getByTestId("no-evidence").textContent).toContain("We hold no record");
    expect(within(window).queryByTestId("not-shown")).toBeNull();
  });

  it("says what kind of text a rule is and whom it binds, and that an older backend does not say it", async () => {
    show(ruleMapOf(servedMap({
      rules: [
        rule("door-rule", "The Door Rule", { kind: "guidance", kind_says: "Guidance: no regulation, and it binds only as said here", binds: "Nobody by itself." }),
        rule("window-rule", "The Window Rule"),
      ],
      rows: [part("door-rule", "D 1", { title: "Doors opened", read_at_source: "Not checked at its source on 2031-03-01." }), part("window-rule", "W 1")],
    })));
    const door = await screen.findByTestId("rule-door-rule");
    expect(within(door).getByTestId("rule-kind").textContent).toBe("Guidance: no regulation, and it binds only as said here. Whom it binds: Nobody by itself.");
    expect(door.textContent).toContain("D 1: Doors opened");
    expect(within(door).getByTestId("read-at-source").textContent).toBe("Not checked at its source on 2031-03-01.");
    const window = screen.getByTestId("rule-window-rule");
    expect(within(window).getByTestId("rule-kind").textContent).toContain("This server does not say yet what kind of text this is");
    expect(within(window).queryByTestId("read-at-source")).toBeNull();
    expect(() => ruleMapOf(servedMap({ rules: [rule("door-rule", "The Door Rule", { kind: "advice" })] }))).toThrow(/rules\[0\]\.kind/);
  });

  it("a rule that changed says so beside its name", async () => {
    show(ruleMapOf(servedMap({
      rules: [rule("door-rule", "The Door Rule", { state: "out_of_date", why: "OUT OF DATE. A reading found The Door Rule changed." }), rule("window-rule", "The Window Rule")],
    })));
    const door = await screen.findByTestId("rule-door-rule");
    expect(within(door).getByTestId("rule-state").textContent).toContain("Out of date OUT OF DATE. A reading found");
  });

  it("offers the two exports, each named a draft", async () => {
    show(ruleMapOf(servedMap()));
    expect((await screen.findByTestId("export-pdf")).getAttribute("href")).toBe("/api/assurance/rule-map/export?output=pdf");
    expect(screen.getByTestId("export-json").getAttribute("href")).toBe("/api/assurance/rule-map/export?output=json");
  });

  it("switched off, unreadable and unanswered each show a sentence and no rule", async () => {
    show({ state: "off", detail: "No map is recorded on this installation." });
    expect((await screen.findByTestId("rule-map-off")).textContent).toBe("No map is recorded on this installation.");
    cleanup();
    show({ state: "unreadable", code: "another_file", detail: "It is not the file named." });
    expect((await screen.findByTestId("rule-map-unreadable")).textContent).toContain("none of it is shown. It is not the file named.");
    cleanup();
    show(new Error("the backend is away"));
    expect(await screen.findByText(/the backend is away/)).toBeTruthy();
    expect(screen.queryByTestId("rule-map-notice")).toBeNull();
  });
});
