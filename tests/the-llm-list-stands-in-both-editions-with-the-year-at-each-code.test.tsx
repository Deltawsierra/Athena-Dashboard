// @vitest-environment jsdom
/**
 * The OWASP list for LLM applications stands in the compliance map in both editions, the newest
 * first: each code with its year, the sentence that the two count differently, and the types the
 * newer map does not know told from those it has no item for. Other codes are drawn as they were.
 */
import { afterEach, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

import { CompliancePanel } from "@/pages/Assurance";
import { queryClient } from "@/lib/queryClient";
import { EDITIONS_DIFFER } from "@shared/finding-standards";
import { lintMicrocopy } from "@shared/persona-lint";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });

const control = (controlId: string, name: string) => ({
  controlId, name, family: null, familyName: null, catalogued: true, activeFindingCount: 1, resolvedFindingCount: 0,
  worstSeverity: "high", findingTypes: ["excessive_agency"],
});
const framework = (key: string, name: string, controls: unknown[], more = {}) => ({
  key, name, controls, summary: { controlsTouched: controls.length, controlsWithActiveFindings: controls.length, worstSeverity: "high" }, ...more,
});

async function drawn(...frameworks: unknown[]) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    frameworks, unmapped: [], engineReferences: [{ taxonomy: "owasp-llm", id: "LLM06", shown: "LLM06 (edition not stated)", findingCount: 1, findingTypes: [] }],
    summary: {
      totalFindings: 1, activeFindings: 1, resolvedFindings: 0, mappedFindingTypes: 1, unmappedFindingTypes: 0, frameworks: 2,
      controlsTouched: 1, controlsWithActiveFindings: 1, worstSeverity: "high",
    },
  }), { status: 200, headers: { "Content-Type": "application/json" } })));
  render(<QueryClientProvider client={queryClient}><CompliancePanel deploymentUuid="d1" /></QueryClientProvider>);
  await screen.findByText("Engine references");
  return document.body.textContent ?? "";
}

it("draws both editions, each code with its year, and says that they count differently", async () => {
  const text = await drawn(
    framework("owasp_2021", "OWASP Top 10 2021", [control("A01:2021", "Broken Access Control")]),
    framework("owasp_llm_2026", "OWASP Top 10 for LLM Applications 2026", [control("LLM03", "Excessive Agency")], {
      assigned: "assigned by a rule, not checked by a person",
      withoutAnItem: [
        { findingType: "misinformation", reads: "not known", why: "nobody has decided yet", activeFindingCount: 1 },
        { findingType: "xss", reads: "fits none", why: "a weakness of a web application", activeFindingCount: 1 },
      ],
    }),
    framework("owasp_llm_2025", "OWASP Top 10 for LLM Applications 2025", [control("LLM06", "Excessive Agency")]),
  );
  expect(text.indexOf("LLM03 (2026)Excessive Agency")).toBeGreaterThan(-1);
  expect(text.indexOf("LLM06 (2025)Excessive Agency")).toBeGreaterThan(text.indexOf("LLM03 (2026)"));
  expect(text).toContain(EDITIONS_DIFFER);
  expect(text).toContain("misinformation: not known, nobody has decided yet.");
  expect(text).toContain("xss: fits none, a weakness of a web application.");
  expect(text).toContain("Each item here is assigned by a rule, not checked by a person.");
  expect(text).toContain("LLM06 (edition not stated)");
  expect(text).toContain("A01:2021Broken");
  expect(lintMicrocopy(EDITIONS_DIFFER)).toEqual([]);
});

it("says nothing of two editions where an older server serves one", async () => {
  const text = await drawn(framework("owasp_llm_2025", "OWASP Top 10 for LLM Applications 2025", [control("LLM06", "Excessive Agency")]));
  expect(text).toContain("LLM06 (2025)");
  expect(text).not.toContain(EDITIONS_DIFFER);
  expect(screen.queryByTestId("framework-without-an-item")).toBeNull();
});
