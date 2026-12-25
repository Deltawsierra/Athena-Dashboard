/**
 * What a reader loses when a page is narrower than its author's: a name cut with an
 * ellipsis and nowhere to read the rest, and a table that stands beside a side column
 * where the two do not both fit, so its last columns are past the edge.
 *
 * Read from the source, so it costs a second. It is two rules, not a measurement of a
 * drawn page: a word that overflows for another reason is not caught here.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "client", "src");
const SOURCES = (function under(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    // A settings module is not opened (the repo's rule for its own scans).
    if (/settings/i.test(entry.name)) return [];
    const full = join(dir, entry.name);
    return entry.isDirectory() ? under(full) : /\.tsx$/.test(entry.name) ? [full] : [];
  });
})(SRC).map((full) => ({ file: full.slice(SRC.length + 1).split("\\").join("/"), text: readFileSync(full, "utf8") }));

/** The elements cut with an ellipsis that give no `title`, each as its file and its opening tag. */
function cutWithNoWholeAtHand(file: string, text: string): string[] {
  const parsed = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attribute = (name: string) => node.attributes.properties.find((one) => ts.isJsxAttribute(one) && one.name.getText(parsed) === name);
      const classes = attribute("className")?.getText(parsed) ?? "";
      if (/(?<=["'`\s])(truncate|line-clamp-\d)(?=["'`\s])/.test(classes) && !attribute("title")) found.push(`${file}: ${node.getText(parsed).replace(/\s+/g, " ")}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return found;
}

/** Cut, with the whole of it at hand another way. */
const WHOLE_AT_HAND: Array<{ element: string; why: string }> = [
  { element: 'components/AppShell.tsx: <span className="truncate">', why: "a fixed word of the menu, which fits" },
  { element: 'components/RetestPanel.tsx: <div className="truncate text-sm">', why: "a TargetUrl, whose copy button gives the whole" },
  { element: 'components/TargetUrl.tsx: <span className="min-w-0 truncate" data-testid="text-target-url">', why: "the copy button beside it gives the whole; an address that is not http is said to be" },
  { element: 'pages/Teams.tsx: <code className="min-w-0 flex-1 truncate rounded-md border border-border/60 bg-surface-0/60 px-2 py-1.5 font-mono text-[12px] text-foreground">', why: "the Copy button beside it gives the whole" },
];

describe("a name cut with an ellipsis", () => {
  it("is never cut without the whole of it at hand", () => {
    const found = Array.from(new Set(SOURCES.flatMap(({ file, text }) => cutWithNoWholeAtHand(file, text))));
    expect(found.filter((one) => !WHOLE_AT_HAND.some(({ element }) => element === one))).toEqual([]);
    expect(WHOLE_AT_HAND.filter(({ element }) => !found.includes(element))).toEqual([]);
  });

  it("the rule catches one, and passes one that gives its title", () => {
    expect(cutWithNoWholeAtHand("x.tsx", '<p className="block truncate text-sm">{name}</p>')).toHaveLength(1);
    expect(cutWithNoWholeAtHand("x.tsx", '<p className={cn("line-clamp-2", tone)}>{name}</p>')).toHaveLength(1);
    expect(cutWithNoWholeAtHand("x.tsx", '<p className="truncate" title={name}>{name}</p>')).toEqual([]);
    expect(cutWithNoWholeAtHand("x.tsx", '<p data-truncated="true" className="break-words">{name}</p>')).toEqual([]);
  });
});

/** What a page's content does not have of the window: the menu (AppShell `w-64`) and the page's own padding (`md:px-8`, twice). */
const NOT_THE_PAGES = 256 + 64;
/** The gap between the two columns (`gap-5`), and the card's border on each side of its table. */
const BETWEEN = 20 + 2;

/** Each page's side column that stands beside a table, and the window it starts at: `minimum` is where both fit. */
function sideColumns(text: string): Array<{ from: string; minimum: number }> {
  const tables = Array.from(text.matchAll(/<table className="[^"]*\bmin-w-\[(\d+)px\]/g), (one) => Number(one[1]));
  if (tables.length === 0) return [];
  return Array.from(text.matchAll(/([\w-]+(?:\[\d+px\])?):grid-cols-\[minmax\(0,1fr\)_(\d+)px\]/g), ([, from, side]) => ({
    from, minimum: Math.max(...tables) + Number(side) + BETWEEN + NOT_THE_PAGES,
  }));
}

describe("a side column beside a table", () => {
  it("stands there only from the window where both fit", () => {
    const pages = SOURCES.map(({ file, text }) => ({ file, columns: sideColumns(text) })).filter(({ columns }) => columns.length > 0);
    expect(pages.map(({ file }) => file).sort()).toEqual(["pages/Compliance.tsx", "pages/Deployments.tsx", "pages/Evidence.tsx", "pages/Risks.tsx", "pages/Teams.tsx"]);
    const early = pages.flatMap(({ file, columns }) => columns
      .filter(({ from, minimum }) => !(Number(/^min-\[(\d+)px\]$/.exec(from)?.[1] ?? 0) >= minimum))
      .map(({ from, minimum }) => `${file}: from ${from}, and both fit from ${minimum}px`));
    expect(early).toEqual([]);
  });

  it("the menu and the padding are as wide as this counts them", () => {
    const text = (file: string) => SOURCES.find((one) => one.file === file)!.text;
    expect(text("components/AppShell.tsx")).toMatch(/<aside className="[^"]*\bw-64\b/);
    for (const page of ["Compliance", "Deployments", "Evidence", "Risks", "Teams"]) expect(text(`pages/${page}.tsx`), page).toMatch(/max-w-\[1600px\] px-4 py-6 md:px-8/);
  });
});
