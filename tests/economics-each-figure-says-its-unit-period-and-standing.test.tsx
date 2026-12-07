// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { cleanup, within } from "@testing-library/react";

import { STANDING_LABEL } from "@/components/economics/CurrentAgainstResidual";
import { lintMicrocopy } from "@shared/persona-lint";
import { AT6B, fixture, served, type Fixture } from "./helpers/economics-fixtures";
import { bytesOf, mountEconomics, shims, type Answer } from "./helpers/economics-render";

/**
 * Every economics figure Athena-Backend serves has, since #249 (item 53), a `unit`
 * (its currency, or null), a `period` ({start, end}, or null with the figure's
 * `why`) and a `standing`: measured, estimated or unknown
 * (assurance/economics/exposure_measures.py `served`, `STANDING_MEANS`). The ROI
 * view draws all three beside each figure's kind:
 *
 *   - an unknown standing is drawn as unknown, never as measured;
 *   - a period of null says none is established, the figure's own reason beside it;
 *   - a unit of null says it is not known;
 *   - a standing this console does not know is drawn as served, marked so;
 *   - a figure from a backend that serves none of the three is drawn as it was.
 *
 * The documents are the backend's own recorded answers (SYNTHETIC), with the three
 * fields put on each figure as #249 serves them.
 */

beforeAll(shims);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NEW = fixture(AT6B, "roi-policy");
const REASSURANCE = /\b(clean(?:ed|ly)?|resolve[ds]?|secured?|safe(?:ly)?|guaranteed)\b|!/i;

/** #249's three fields on every figure: an estimate for a modelled exposure or an estimated expense. */
function as249(measure: any) {
  const currency = measure.measure?.currency ?? "USD";
  return {
    ...measure,
    unit: currency,
    period: measure.measure === null ? null : measure.measure.period,
    standing: "estimated",
  };
}

function answerWith(change: (measures: any[]) => void): Answer {
  const roi = structuredClone(served(NEW, "roi")) as any;
  roi.measures = roi.measures.map(as249);
  change(roi.measures);
  return { ...bytesOf(NEW, "roi"), body: JSON.stringify(roi) };
}

async function view(loaded: Fixture, roi: Answer): Promise<HTMLElement> {
  const { container } = await mountEconomics(loaded, { report: bytesOf(loaded, "report"), events: bytesOf(loaded, "events"), roi });
  const found = container.querySelector('[data-figure-section="current-against-residual"]') as HTMLElement | null;
  if (found === null) throw new Error("the current-against-residual view is not rendered");
  return found;
}

const find = (measures: any[], section: string, label: string) => measures.find((m) => m.section === section && m.label === label);

describe("each figure's unit, period and standing", () => {
  it("is drawn beside its kind as #249 serves it", async () => {
    const el = await view(NEW, answerWith(() => {}));
    const reduction = within(el).getByTestId("roi-reduction");
    expect(reduction.querySelector('[data-kind="modeled_exposure"]')?.textContent).toBe("(modelled exposure)");
    expect(reduction.querySelector("[data-figure-unit]")?.textContent).toBe("in USD");
    expect(reduction.querySelector("[data-figure-period]")?.textContent).toBe("for 2026-10-06 to 2026-10-06");
    expect(reduction.querySelector("[data-figure-standing]")?.getAttribute("data-figure-standing")).toBe("estimated");
    expect(reduction.querySelector("[data-figure-standing-words]")?.textContent).toBe(STANDING_LABEL.estimated);
  });

  it("says a null period is none established, with the figure's own reason beside its kind", async () => {
    const el = await view(NEW, answerWith(() => {}));
    const row = within(el).getByTestId("roi-tail-p90");
    expect(row.querySelector("[data-not-a-measure]")).not.toBeNull();
    const periods = Array.from(row.querySelectorAll("[data-figure-period]")).map((one) => one.textContent);
    expect(periods).toContain("no period established");
  });

  it("draws an unknown standing as unknown, never as measured, and a null unit as not known", async () => {
    const el = await view(NEW, answerWith((measures) => {
      const one = find(measures, "headline", "expected_reduction");
      one.standing = "unknown";
      one.unit = null;
    }));
    const reduction = within(el).getByTestId("roi-reduction");
    const standing = reduction.querySelector("[data-figure-standing]");
    expect(standing?.getAttribute("data-figure-standing")).toBe("unknown");
    expect(standing?.textContent).toContain(STANDING_LABEL.unknown);
    expect(standing?.textContent).not.toMatch(/\bmeasured:/);
    expect(reduction.querySelector("[data-figure-unit]")?.textContent).toBe("unit not known");
  });

  it("draws measured as measured, and a standing it does not know as served, marked so", async () => {
    const el = await view(NEW, answerWith((measures) => {
      find(measures, "headline", "expected_reduction").standing = "measured";
      find(measures, "headline", "current_expected_annual_exposure").standing = "booked";
    }));
    expect(within(el).getByTestId("roi-reduction").querySelector("[data-figure-standing]")?.getAttribute("data-figure-standing")).toBe("measured");
    const words = Array.from(el.querySelectorAll("[data-figure-standing-words]")).map((one) => one.textContent);
    expect(words).toContain("standing not recognised here: booked");
    const current = el.querySelector('[data-testid="roi-figures"]')!;
    expect(Array.from(current.querySelectorAll("[data-figure-standing]")).map((one) => one.getAttribute("data-figure-standing"))).toContain("not-known");
  });

  it("says which part is not served where the backend serves only some, and a period it cannot read is unreadable", async () => {
    const el = await view(NEW, answerWith((measures) => {
      const one = find(measures, "headline", "expected_reduction");
      delete one.standing;
      one.period = { start: "2026-10-06" };
    }));
    const reduction = within(el).getByTestId("roi-reduction");
    expect(reduction.querySelector("[data-figure-standing-words]")?.textContent).toBe("standing not served");
    expect(reduction.querySelector("[data-figure-period]")?.textContent).toBe("period unreadable");
  });

  it("draws nothing new for a figure from a backend that serves none of the three", async () => {
    const el = await view(NEW, bytesOf(NEW, "roi"));
    expect(el.querySelectorAll("[data-figure-standing]")).toHaveLength(0);
  });

  it("writes no reassurance in its words", () => {
    for (const words of Object.values(STANDING_LABEL)) {
      expect(words).not.toMatch(REASSURANCE);
      expect(lintMicrocopy(words)).toEqual([]);
    }
  });
});
