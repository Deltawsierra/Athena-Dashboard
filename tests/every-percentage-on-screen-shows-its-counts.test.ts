/**
 * Every percentage the console draws shows the counts it is a share of, and
 * reads "not known" for a share of nothing (item 57: a screen may show only
 * what a record says, with how it knows).
 *
 * Two halves:
 *
 *   1. client/src/lib/rate.ts, which every share computed from counts goes
 *      through: its figure, its counts and its unknowns, and "not known" (never
 *      0%, never 100%) for a zero, missing or impossible denominator.
 *   2. An inventory over the client's source, read with the TypeScript compiler
 *      API (never a regex over source): every place that writes a percent sign
 *      after a computed value -- `${x}%`, `{x}%` in JSX, `x + "%"` -- is found,
 *      and fails unless it is
 *        - in client/src/lib/rate.ts, where the figure is made with its counts;
 *        - geometry: a bar's width, a ring's dash, a point's position, which
 *          draws a share and writes no figure (inside a `style` attribute or a
 *          property or attribute named for a length);
 *        - or on ALLOWED below, exact (file and the expression's own text),
 *          each with why it is no share of counts. An entry that no longer
 *          matches fails too, so it cannot outlive its reason.
 *
 * The client's own components (client/src/components/ui, the shadcn kit) are
 * out of scope: they draw no figure.
 */
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

import { NOT_KNOWN_RATE, UNKNOWN_NOT_REPORTED, percentOf, rateOf, servedPercent } from "@/lib/rate";

describe("a share from counts (lib/rate.ts)", () => {
  it("is drawn with its numerator, its denominator and its unknowns", () => {
    expect(rateOf({ numerator: 5, denominator: 12, unknown: 1 })).toEqual({
      known: true, percent: "42%", counts: "5 of 12", unknown: "1 not known",
    });
    expect(rateOf({ numerator: 0, denominator: 3, unknown: 0 })).toMatchObject({ known: true, percent: "0%", unknown: "0 not known" });
    expect(rateOf({ numerator: 3, denominator: 3, unknown: null })).toMatchObject({ percent: "100%", unknown: UNKNOWN_NOT_REPORTED });
  });

  it("is not known for a zero, missing or impossible denominator: never 0%, never 100%", () => {
    for (const counts of [
      { numerator: 0, denominator: 0, unknown: 0 },
      { numerator: null, denominator: 4, unknown: 0 },
      { numerator: 2, denominator: null, unknown: 0 },
      { numerator: 5, denominator: 4, unknown: 0 },
      { numerator: -1, denominator: 4, unknown: 0 },
      { numerator: 1.5, denominator: 4, unknown: 0 },
      { numerator: Number.NaN, denominator: 4, unknown: 0 },
    ]) {
      const reading = rateOf(counts);
      expect(reading.known, JSON.stringify(counts)).toBe(false);
      expect(reading.percent, JSON.stringify(counts)).toBe(NOT_KNOWN_RATE);
    }
    expect(rateOf({ numerator: 0, denominator: 0, unknown: 2 }).counts).toBe("0 of 0");
    expect(rateOf({ numerator: null, denominator: null, unknown: null }).counts).toBe(`${NOT_KNOWN_RATE} of ${NOT_KNOWN_RATE}`);
  });

  it("never rounds to a whole score it is not", () => {
    expect(percentOf(999, 1000)).toBe(">99%");
    expect(percentOf(1, 1000)).toBe("<1%");
    expect(percentOf(1000, 1000)).toBe("100%");
    expect(percentOf(0, 1000)).toBe("0%");
    expect(servedPercent(0.999)).toBe(">99%");
    expect(servedPercent(0.001)).toBe("<1%");
  });

  it("reads a served ratio that is no share as not known", () => {
    for (const ratio of [null, -0.1, 1.2, Number.NaN, Number.POSITIVE_INFINITY]) expect(servedPercent(ratio)).toBe(NOT_KNOWN_RATE);
    expect(servedPercent(0.5)).toBe("50%");
  });
});

/* ---- the inventory ---------------------------------------------------------------- */

const ROOT = resolve(import.meta.dirname, "..");
const CLIENT_SRC = join(ROOT, "client", "src");
const SANCTIONED = "client/src/lib/rate.ts";

/** Attributes and properties that place or size a mark: a share drawn, no figure written. */
const GEOMETRY = new Set([
  "style", "width", "height", "minWidth", "maxWidth", "left", "top", "right", "bottom",
  "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "offset", "strokeDasharray", "strokeDashoffset", "transform",
]);

/**
 * Each a percent sign after a value that is no share of counts, with why.
 * Exact: the file, and the expression's own source text.
 */
const ALLOWED: Array<{ file: string; text: string; why: string }> = [
  {
    file: "client/src/pages/AIHealth.tsx",
    text: "`${shown.toFixed(1)}%`",
    why: "a share the engine measured and served with its counts, drawn beside them on the same cell (\"x of y attack cases caught\")",
  },
  {
    file: "client/src/pages/CVEClassifier.tsx",
    text: "`${(value * 100).toFixed(1)}%`",
    why: "a model's score for a class and its no-information floor: a probability the engine returned, not a share of counts",
  },
  {
    file: "client/src/pages/CVEClassifier.tsx",
    text: "{weighted.toFixed(1)}%",
    why: "a mean of recorded accuracies weighted by training-set size, not a share of counts; how many records it weighs is said beside it",
  },
  {
    file: "client/src/pages/CVEClassifier.tsx",
    text: "{one.accuracy}%",
    why: "an accuracy an operator recorded for a model, stored as typed; nothing here counts it",
  },
  {
    file: "client/src/pages/Classifiers.tsx",
    text: "{classifier.accuracy}%",
    why: "an accuracy an operator recorded for a model, stored as typed; nothing here counts it",
  },
  {
    file: "client/src/components/MetricCard.tsx",
    text: "{trend.value}%",
    why: "a change a caller passes in, drawn by a component no screen renders today; a caller that draws a share of counts goes through Rate",
  },
  {
    file: "client/src/components/ProgressBar.tsx",
    text: "{percentage.toFixed(0)}%",
    why: "a progress bar no screen renders today; a caller that draws a share of counts goes through Rate",
  },
  {
    file: "client/src/components/economics/sections.tsx",
    text: "`${Math.min(100, Math.max(0, share * 100))}%`",
    why: "a bar's width returned for a style: geometry, no figure written",
  },
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return full === join(CLIENT_SRC, "components", "ui") ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [full] : [];
  });
}

const nameOf = (name: ts.PropertyName | ts.JsxAttributeName): string =>
  ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : name.getText();

/** Whether the node sits where a length goes: a style, or an attribute or property named for one. */
function isGeometry(node: ts.Node): boolean {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (ts.isJsxAttribute(at) && GEOMETRY.has(nameOf(at.name))) return true;
    if (ts.isPropertyAssignment(at) && GEOMETRY.has(nameOf(at.name))) return true;
    if (ts.isJsxElement(at) || ts.isJsxSelfClosingElement(at)) return false;
  }
  return false;
}

/** Every place in `file` that writes "%" after a computed value: the expression's node. */
function percentSites(file: string): ts.Node[] {
  const text = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isTemplateExpression(node) && node.templateSpans.some((span) => span.literal.text.startsWith("%"))) found.push(node);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken
      && ts.isStringLiteral(node.right) && node.right.text.startsWith("%")) found.push(node);
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const children = node.children;
      children.forEach((child, index) => {
        if (index > 0 && ts.isJsxText(child) && child.text.startsWith("%") && ts.isJsxExpression(children[index - 1])) {
          found.push(children[index - 1]);
        }
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The text an allow-list entry names: a JSX child is named with the "%" after it. */
function textOf(node: ts.Node): string {
  if (ts.isJsxExpression(node)) return `${node.getText()}%`;
  return node.getText();
}

describe("every percentage on screen comes with its counts", () => {
  const files = sourceFiles(CLIENT_SRC);
  const sites = files.flatMap((file) => {
    const where = relative(ROOT, file).split(sep).join("/");
    return percentSites(file).map((node) => ({
      file: where,
      line: node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1,
      text: textOf(node),
      geometry: isGeometry(node),
    }));
  });

  it("finds the percentages there are (the inventory is not empty)", () => {
    expect(sites.length).toBeGreaterThan(5);
    expect(sites.some((one) => one.file === SANCTIONED)).toBe(true);
  });

  it("draws none outside lib/rate.ts unless it is geometry or allowed with a reason", () => {
    const loose = sites.filter((one) => one.file !== SANCTIONED && !one.geometry
      && !ALLOWED.some((entry) => entry.file === one.file && entry.text === one.text));
    expect(loose.map((one) => `${one.file}:${one.line}: ${one.text}`)).toEqual([]);
  });

  it("keeps no allow-list entry that no longer matches, and none without a reason", () => {
    for (const entry of ALLOWED) {
      expect(entry.why.length, entry.text).toBeGreaterThan(20);
      expect(sites.some((one) => one.file === entry.file && one.text === entry.text), `${entry.file}: ${entry.text}`).toBe(true);
    }
  });
});
