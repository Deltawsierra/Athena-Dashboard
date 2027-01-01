// @vitest-environment jsdom
/**
 * Where a finding falls in three published lists (components/FindingStandards.tsx, and
 * server/assurance.ts findingStandards, which reads what Athena-Backend serves).
 *
 * The item stands with its title and edition, its code with the year and with who assigned it. "Fits none of these"
 * and "Not mapped yet" are different answers. What was not served, or cannot be read, is
 * said and never drawn as an item, and the counts are of findings.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import FindingStandardsLines, { FindingStandardCounts } from "@/components/FindingStandards";
import { findingStandards } from "../server/assurance";
import { BY_A_RULE, CHECKED, NOT_SERVED, READING_WORDS } from "@shared/finding-standards";
import { lintMicrocopy } from "@shared/persona-lint";

afterEach(cleanup);

const tag = (id: string, title: string, over = {}) => ({ id, title, label: `${id} (2026)`, checked: false, ...over });
const list = (over: Record<string, unknown> = {}) => ({
  family: "owasp-agentic", title: "OWASP Top 10 for Agentic Applications", edition: "2026", standing: "final",
  reads: "mapped", why: "the titles alone suggest it", tags: [tag("ASI01", "Agent Goal Hijack")], ...over,
});
const served = (...lists: unknown[]) => findingStandards({ says: "This shows where a finding falls.", lists });
const drawn = (raw: Parameters<typeof FindingStandardsLines>[0]["standards"]) =>
  render(<FindingStandardsLines standards={raw} />).container.textContent ?? "";

describe("where a finding falls", () => {
  it("names item, title and edition, and that a rule assigned it", () => {
    const text = drawn(served(list({ family: "owasp-llm", title: "OWASP Top 10 for LLM Applications", tags: [tag("LLM06", "Unbounded Consumption")] }), list(), list({ family: "nist-cyber-ai", title: "Cyber AI Profile", standing: "draft", tags: [tag("securing-ai", "Securing AI System Components (Secure)")] })));
    expect(text).toContain("OWASP Top 10 for Agentic Applications, 2026:ASI01 (2026) Agent Goal Hijack (assigned by a rule, not checked by a person)");
    expect(text).toContain("LLM06 (2026) Unbounded Consumption");
    expect(text).toContain("Cyber AI Profile, a draft:Securing AI System Components (Secure) (assigned by a rule");
    // The words of this console; an item's title is the publisher's.
    for (const words of [BY_A_RULE, CHECKED, NOT_SERVED, ...Object.values(READING_WORDS)]) expect(lintMicrocopy(words), words).toEqual([]);
    cleanup();
    expect(drawn(served(list({ tags: [tag("ASI01", "Agent Goal Hijack", { checked: true })] })))).not.toContain("not checked");
  });

  it("tells an item the list does not have from one nobody has chosen yet", () => {
    expect(drawn(served(list({ reads: "fits none", tags: [], why: "a weakness of a web application" })))).toContain("Fits none of these: a weakness of a web application");
    cleanup();
    const text = drawn(served(list({ reads: "not mapped yet", tags: [], why: null })));
    expect(text).toContain("Not mapped yet");
    expect(text).not.toContain("Fits none");
  });

  it("draws no item from what was not served or cannot be read", () => {
    expect(drawn(undefined)).toContain("This server does not say yet");
    cleanup();
    expect(drawn(findingStandards("nonsense"))).toContain("cannot read");
    cleanup();
    expect(drawn(served(list({ tags: [{ id: "ASI01" }] })))).toContain("Not known");
    cleanup();
    expect(drawn(served(list({ reads: "a word of tomorrow", tags: [] })))).toContain("Not known");
  });

  it("counts findings by item, with those under none beside them", () => {
    const { container } = render(<FindingStandardCounts findings={[
      { standards: served(list()) }, { standards: served(list()) }, { standards: served(list({ reads: "fits none", tags: [] })) }, {},
    ]} />);
    expect(screen.getAllByRole("listitem").map((one) => one.textContent)).toEqual(["ASI01 (2026) Agent Goal Hijack 2", "Fits none of these 1", "Not said 1"]);
    expect(container.textContent).toContain("4 findings by item of OWASP Top 10 for Agentic Applications, 2026");
    cleanup();
    expect(render(<FindingStandardCounts findings={[{}]} />).container.textContent).toBe("");
  });
});
