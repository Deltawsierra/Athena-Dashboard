// @vitest-environment jsdom
/**
 * A share is drawn with the counts it is a share of (components/Rate.tsx), and
 * a share of nothing reads "not known", never 0% or 100%. A ratio the backend
 * serves without its counts (ServedRate) says so beside it. The inventory that
 * every percentage goes through these is tests/every-percentage-on-screen-shows-its-counts.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import Rate, { ServedRate } from "@/components/Rate";
import { COUNTS_NOT_SERVED, NOT_KNOWN_RATE } from "@/lib/rate";

afterEach(cleanup);

describe("Rate", () => {
  it("shows the figure, the numerator, the denominator and the unknowns", () => {
    render(<Rate counts={{ numerator: 3, denominator: 4, unknown: 1 }} of="sites scanned" testId="r" />);
    const rate = screen.getByTestId("r");
    expect(rate.querySelector("[data-rate-figure]")?.textContent).toBe("75%");
    expect(rate.querySelector("[data-rate-counts]")?.textContent).toBe("3 of 4 sites scanned · 1 not known");
    expect(rate.getAttribute("data-rate")).toBe("known");
  });

  it("keeps the counts in its accessible label when it is compact", () => {
    render(<Rate counts={{ numerator: 3, denominator: 4, unknown: 0 }} of="sites scanned" compact testId="r" />);
    const rate = screen.getByTestId("r");
    expect(rate.querySelector("[data-rate-counts]")).toBeNull();
    expect(rate.getAttribute("aria-label")).toBe("75%: 3 of 4 sites scanned; 0 not known");
    expect(rate.getAttribute("title")).toBe(rate.getAttribute("aria-label"));
  });

  it("reads a share of nothing as not known, with its counts, never 0% or 100%", () => {
    render(<Rate counts={{ numerator: 0, denominator: 0, unknown: 2 }} of="requirements tested" testId="r" />);
    const rate = screen.getByTestId("r");
    expect(rate.querySelector("[data-rate-figure]")?.textContent).toBe(NOT_KNOWN_RATE);
    expect(rate.textContent).not.toMatch(/\d%/);
    expect(rate.querySelector("[data-rate-counts]")?.textContent).toBe("0 of 0 requirements tested · 2 not known");
    expect(rate.getAttribute("data-rate")).toBe("not-known");
  });
});

describe("ServedRate", () => {
  it("draws the backend's ratio and says its counts are not served", () => {
    render(<ServedRate ratio={0.5} of="assets classified" testId="s" />);
    const rate = screen.getByTestId("s");
    expect(rate.querySelector("[data-rate-figure]")?.textContent).toBe("50%");
    expect(rate.textContent).toContain(COUNTS_NOT_SERVED);
  });

  it("reads a null ratio as not known, never 0%", () => {
    render(<ServedRate ratio={null} of="assets classified" testId="s" />);
    expect(screen.getByTestId("s").querySelector("[data-rate-figure]")?.textContent).toBe(NOT_KNOWN_RATE);
  });
});
