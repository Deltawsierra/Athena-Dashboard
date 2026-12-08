// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render, within } from "@testing-library/react";

import { ObservedEffectsView } from "@/components/authority/ObservedEffects";
import { APPROVAL_MISMATCH_WORDS, approvalMismatchWords, type ChainOutcomes } from "@shared/observed-effect";
import { lintMicrocopy } from "@shared/persona-lint";
import { standIn } from "./helpers/bad-rows";
import { APPROVAL_WINDOWED, ROUTE, outcomeRow, v5 } from "./helpers/observed-effects";
import { HOSTILE } from "./helpers/repair-and-standing";

/**
 * The Mythos-Core format wave's six approval mismatch codes (tool_changed,
 * adapter_changed, effect_class_changed, wrong_deployment_identity, wrong_destination,
 * unbound_approval), at Athena-Backend's pin 13d721c. Athena-Backend lists none of them
 * today (its requirements.txt note on the pin: it checks no approval), and this console
 * listed no older approval mismatch code: the one place it draws an approval's code is
 * an observed effect's finding. There, each of the six says what it means in plain
 * words beside the code as served; any other code (the backend's own
 * binding_bound_over_approval, or a word this console does not know) is drawn as
 * itself, never folded into one of the six. Every row goes through this console's real
 * route.
 */

const DEP = "dep-effects-mismatch";
const CODES = ["tool_changed", "adapter_changed", "effect_class_changed", "wrong_deployment_identity", "wrong_destination", "unbound_approval"];
const OTHERS = ["binding_bound_over_approval", "tool_changed_twice", "Tool_Changed", HOSTILE];
const finding = (code: string) => ({ code, approval: APPROVAL_WINDOWED, binding_max_targets: 3, approval_max_targets: 25, detail: `the backend's sentence for ${code}` });

let data: ChainOutcomes;

beforeAll(async () => {
  const rows = [...CODES, ...OTHERS].map((code, i) => outcomeRow(`code-${i}`, v5({ findings: [finding(code)] })));
  const backend = await standIn();
  try {
    backend.serve({
      [`/api/assurance/deployments/${DEP}/chain-outcomes/`]: {
        outcomes: rows, returned: rows.length, truncated: false, page_size: 100, recorded_count: rows.length,
      },
    });
    const res = await backend.user.get(ROUTE(DEP));
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    data = res.body as ChainOutcomes;
  } finally {
    await backend.close();
  }
}, 120_000);
afterEach(cleanup);

const card = (id: string) => {
  const found = document.querySelector(`[data-testid="observed-effect"][data-outcome="${id}"]`);
  if (!(found instanceof HTMLElement)) throw new Error(`no observed effect ${id}`);
  return found;
};
const text = (element: Element | null) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("an approval mismatch code", () => {
  it("is one of exactly six, each with its own words", () => {
    expect(Object.keys(APPROVAL_MISMATCH_WORDS)).toEqual(CODES);
    expect(new Set(Object.values(APPROVAL_MISMATCH_WORDS)).size).toBe(6);
  });

  CODES.forEach((code, i) => {
    it(`${code}: drawn as served, with its plain words beside it`, () => {
      render(<ObservedEffectsView data={data} />);
      const line = within(card(`code-${i}`)).getByTestId("approval-finding");
      expect(line.getAttribute("data-code")).toBe(code);
      expect(text(within(line).getByTestId("finding-code-words"))).toBe(`(${APPROVAL_MISMATCH_WORDS[code]})`);
      expect(text(line)).toBe(`${code} (${APPROVAL_MISMATCH_WORDS[code]}): the backend's sentence for ${code}`);
    });
  });

  OTHERS.forEach((code, j) => {
    it(`a code that is not one of the six is drawn as itself, with no words of another: ${JSON.stringify(code).slice(0, 40)}`, () => {
      const { container } = render(<ObservedEffectsView data={data} />);
      const line = within(card(`code-${CODES.length + j}`)).getByTestId("approval-finding");
      expect(line.getAttribute("data-code")).toBe(code);
      expect(within(line).queryByTestId("finding-code-words")).toBeNull();
      expect(approvalMismatchWords(code)).toBeNull();
      for (const words of Object.values(APPROVAL_MISMATCH_WORDS)) expect(text(line)).not.toContain(words);
      expect(container.querySelector("img, script")).toBeNull();
    });
  });

  it("says nothing the copy rules refuse", () => {
    for (const words of Object.values(APPROVAL_MISMATCH_WORDS)) expect(lintMicrocopy(words), words).toEqual([]);
  });
});
