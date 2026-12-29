/**
 * Every sentence of the pages, the shared words and the server's own answers is read for
 * the wordings no scan, retest or finding may be told in: the core's list
 * (mythos_core.scan_verdict PROMISES) and a few of this console's own. What says something
 * else stands in the short closed list below, and each entry must still be in use. It
 * catches these wordings and no others.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

const PROMISES = [
  "passed", "clean", "secure", "safe", "protected", "hardened", "all clear", "healthy", "compliant", "resolved", "remediated", "fixed",
  "ready for deployment", "proceed with deployment", "suitable for deployment", "no material weaknesses", "no material security weaknesses",
  "left untested",
  // This console's own.
  "verified fix(?:es)?", "prove it", "proved it", "was gone", "not an absence of one",
];
const STRAY = new RegExp(`\\b(?:${PROMISES.join("|")})\\b`, "i");

/** The same letters, saying something else. */
const NOT_A_RESULT = [
  // Set and not moving: a list, a forecast, an input of a sum.
  "fixed list", ", fixed in", ". fixed by", "a forecast is fixed", "no forecast is fixed", "once fixed", "fixed (",
  // Found out by name.
  "resolved assets", "destinations resolved", "vendors resolved", "principals resolved", "providers resolved",
  // What a person did with a record, said as theirs.
  "marked resolved", "resolved in workflow", "resolved-in-workflow", "include resolved",
  // Said to be what it is not.
  "never \"all clear\"", "never 'all clear'", "never \"compliant\"", "never 'compliant'", "does not say that the stage is safe",
  "not the same -- as fixed", "does not prove it", "nothing here proved it",
  // Other things: a time, a cookie's flag, the direction of a doubt.
  "this end has passed", "passed its", "set the secure (", "the safe direction",
];
/** What the persona lint refuses, and the older sentence that is told in other words. */
const NAMES_THEM = ["shared/persona-lint.ts", "shared/scan-verdict.ts"];

function filesIn(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((one) => {
    const at = path.join(dir, one.name);
    // Files of settings are left out: they tell no result, and this test has no need to open them.
    if (/settings/i.test(one.name)) return [];
    return one.isDirectory() ? filesIn(at) : /\.tsx?$/.test(one.name) ? [at] : [];
  });
}

/** Every text a file can print: what stands in the markup, and each string with a space or a capital in it. */
function printed(file: string): string[] {
  const texts: string[] = [];
  const visit = (node: ts.Node): void => {
    const template = ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
    if (ts.isJsxText(node)) texts.push(node.text);
    else if (template || ts.isStringLiteralLike(node)) {
      const styled = ts.isJsxAttribute(node.parent) && /class/i.test(node.parent.name.getText());
      if (!styled && /[A-Z\s]/.test(node.text)) texts.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return texts.map((one) => one.replace(/\s+/g, " ").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").toLowerCase());
}

/** Utility classes that stand in a string of their own: "fixed inset-0". */
const isStyle = (text: string): boolean => /(?:^|\s)(?:flex|absolute|relative|inset-|z-\d|px-|w-|h-)/.test(text);

it("no sentence tells a result in a word that says more than was seen", () => {
  const stray: string[] = [], used = new Set<string>();
  for (const file of ["client/src", "shared", "server"].flatMap(filesIn)) {
    if (NAMES_THEM.includes(file)) continue;
    for (const text of printed(file)) {
      if (isStyle(text)) continue;
      let rest = text;
      for (const one of NOT_A_RESULT) {
        if (!rest.includes(one)) continue;
        used.add(one);
        rest = rest.replaceAll(one, " ");
      }
      const said = STRAY.exec(rest);
      if (said) stray.push(`${file}: "${said[0]}" in ${text.trim().slice(0, 110)}`);
    }
  }
  expect(stray, "say what was seen, in the words of shared/scan-verdict.ts").toEqual([]);
  expect(NOT_A_RESULT.filter((one) => !used.has(one)), "an exception no longer matches anything").toEqual([]);
});
