import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import ts from "typescript";
import { LENGTH, MOST_GROWTH, growthOf, type Cost } from "./helpers/pattern-growth";

/**
 * SAFETY: a pattern holds the event loop every Stop is answered on for as long
 * as it runs. So no pattern the server runs costs more than its text does: four
 * times the text may cost at most MOST_GROWTH times as much (a straight line
 * costs four). It is held to that whatever it is run over, because a request, a
 * header, and another service's answer are all somebody else's text.
 *
 * Every pattern in server/ and shared/ is found with the TypeScript parser, so a
 * new one is measured without being listed here (tests/helpers/pattern-growth.ts
 * makes the texts from the pattern). One built while the server runs cannot be
 * read from its source: it is listed below with what it makes, and a new one that
 * is not listed fails.
 *
 * Files named for settings are left out of the walk, as they are out of every
 * search of this repo.
 */

const ROOT = path.resolve(__dirname, "..");

/** Each pattern built from parts, by its file and the text it is built from, and one it makes. */
const BUILT: Record<string, { source: string; flags?: string }> = {
  "server/economics.ts `^[1-9][0-9]{0,${MAX_QUERY_DIGITS - 1}}$`": { source: "^[1-9][0-9]{0,8}$" },
  "server/password.ts `^[0-9a-f]{${SALT_BYTES * 2}}$`": { source: "^[0-9a-f]{32}$", flags: "i" },
  "server/password.ts `^[0-9a-f]{${KEY_LENGTH * 2}}$`": { source: "^[0-9a-f]{128}$", flags: "i" },
  "server/store-health.ts `^${STORE_NOT_ANSWERED}$`": { source: "^STORE_NOT_ANSWERED$" },
  "shared/persona-lint.ts `(?:^|[^\\\\w-])${phrase.replace(/[.*+?^${}()|[\\]\\\\]/g, \"\\\\$&\").replace(/ /g, \"\\\\s+\")}(?![\\\\w-])`": {
    source: "(?:^|[^\\w-])sit\\s+back\\s+and\\s+relax(?![\\w-])", flags: "i",
  },
};

interface Found { where: string; source: string | null; flags: string; built?: string }

/** Every pattern in a file's source: each written as one, each given to RegExp, and anything else handed to match, matchAll or search. */
function patternsIn(code: string, file: string): Found[] {
  const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const found: Found[] = [];
  const named = new Set<string>();
  const bind = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer
      && (ts.isRegularExpressionLiteral(node.initializer) || (ts.isNewExpression(node.initializer) && node.initializer.expression.getText(tree) === "RegExp"))) {
      named.add(node.name.text);
    }
    ts.forEachChild(node, bind);
  };
  bind(tree);
  const visit = (node: ts.Node): void => {
    const where = `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`;
    if (ts.isRegularExpressionLiteral(node)) {
      const end = node.text.lastIndexOf("/");
      found.push({ where, source: node.text.slice(1, end), flags: node.text.slice(end + 1) });
    } else if ((ts.isNewExpression(node) || ts.isCallExpression(node)) && node.expression.getText(tree) === "RegExp") {
      const [source, flags] = Array.from(node.arguments ?? []);
      const plain = source !== undefined && ts.isStringLiteralLike(source) && (flags === undefined || ts.isStringLiteralLike(flags));
      found.push({
        where, source: plain ? source.text : null, flags: plain && flags ? (flags as ts.StringLiteralLike).text : "",
        ...(plain ? {} : { built: `${file} ${source?.getText(tree) ?? "(nothing)"}` }),
      });
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
      && ["match", "matchAll", "search"].includes(node.expression.name.text) && node.arguments.length === 1) {
      const given = node.arguments[0];
      if (!ts.isRegularExpressionLiteral(given) && !(ts.isIdentifier(given) && named.has(given.text))) {
        found.push({ where, source: null, flags: "", built: `${file} ${given.getText(tree)}` });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (/settings/i.test(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.(ts|tsx|mjs|cjs|js)$/.test(entry.name) ? [full] : [];
  });
}

/** Every pattern found whose cost outgrows its text, said with where it is. */
function outgrown(found: Found[]): string[] {
  const seen = new Map<string, number>();
  return found.flatMap((one) => {
    const listed = one.built === undefined ? undefined : BUILT[one.built];
    if (one.source === null && listed === undefined) return [`${one.where} builds a pattern that is not listed in this file: ${one.built}`];
    const source = one.source ?? listed!.source;
    const flags = one.source === null ? listed!.flags ?? "" : one.flags;
    const key = `${flags}/${source}`;
    if (!seen.has(key)) seen.set(key, growthOf(source, flags).growth);
    const growth = seen.get(key)!;
    return growth > MOST_GROWTH ? [`${one.where} /${source}/${flags} costs ${growth === Infinity ? "without end" : `${growth.toFixed(1)} times as much`} for four times the text`] : [];
  });
}

/** One way in, sixty names, and the rest of the line: the long list hides nothing. */
const LONG_LIST = `start\\((?:${Array.from({ length: 60 }, (_, i) => `name${i}`).join("|")}|a.*\\bend)`;

describe("no pattern the server runs costs more than its text", () => {
  it.each([
    ["a trim of the end", "\\/+$", ""],
    ["a trim of both ends", "^[ \\t]+|[ \\t]+$", "g"],
    ["the rest of a line after a word that can come again", "start.*end", ""],
    ["two runs that can share one gap", "key\\s*,?\\s*=", ""],
    ["a run with no edge in front of what must follow it", "[a-z0-9.-]+:\\/\\/", "i"],
    ["one repeat that can read the same letters two ways", "^(?:a|aa)*!", ""],
    ["one of them deep in a long list", LONG_LIST, ""],
  ])("%s, planted, is caught", (_what, source, flags) => {
    const [found] = outgrown(patternsIn(`const planted = new RegExp(${JSON.stringify(source)}, ${JSON.stringify(flags)});`, "server/planted.ts"));
    expect(found).toMatch(/^server\/planted\.ts:1 .* for four times the text$/);
  }, 60_000);

  it("one written as a pattern, handed over in place, is caught the same way", () => {
    expect(outgrown(patternsIn('app.use((req) => {\n  return req.path.replace(/\\/+$/, "");\n});', "server/planted.ts"))).toHaveLength(1);
    expect(outgrown(patternsIn('app.use((req) => {\n  return req.path.replace(/\\/+$/, "");\n});', "server/planted.ts"))[0]).toMatch(/^server\/planted\.ts:2 /);
  }, 60_000);

  it("one built from parts, or handed to match from elsewhere, is not passed over unseen", () => {
    expect(outgrown(patternsIn("new RegExp(`^${name}$`).test(x)", "server/planted.ts"))).toEqual([
      "server/planted.ts:1 builds a pattern that is not listed in this file: server/planted.ts `^${name}$`"]);
    expect(outgrown(patternsIn("const rows = text.match(given);", "server/planted.ts"))).toHaveLength(1);
    expect(outgrown(patternsIn("const WORD = /^[a-z]+$/; text.match(WORD);", "server/planted.ts"))).toEqual([]);
  });

  it.each([
    ["an anchored run", "^[0-9a-f]{64}$", "i"],
    ["a run taken whole", "\\s+", "g"],
    ["base64", "^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$", ""],
    ["a path with one part open", "^\\/api\\/(scans|retests)\\/[^/]+\\/abort$", "i"],
  ])("%s holds", (_what, source, flags) => {
    expect(growthOf(source, flags).growth).toBeLessThanOrEqual(MOST_GROWTH);
  }, 60_000);

  it("a machine busy through one round of readings is not a finding, and a slow pattern is one however busy it is", () => {
    // What a reading costs, and 60 ms more while something else runs: through every reading of the first texts.
    const read = (cost: (times: number) => number): Cost => {
      let readings = 0;
      return (_pattern, text) => { readings += 1; return cost(text.length / LENGTH) + (readings <= 5 ? 60 : 0); };
    };
    expect(growthOf("[\\u0000-\\u001f]", "g", read((times) => 2 * times)).growth).toBeCloseTo(4, 1);
    expect(growthOf("\\/+$", "", read((times) => 2 * times * times)).growth).toBeGreaterThan(15);
    expect(growthOf("\\/+$", "", () => Infinity).growth).toBe(Infinity);
  });

  it("a pattern that can match nothing is read to the end of its text, a character past the plane's edge among it", () => {
    for (const [source, flags] of [["x*", ""], ["(?=a)", ""], ["\\u{1f600}*", "u"], ["$", "m"]]) {
      expect(growthOf(source, flags).growth, source).toBeLessThanOrEqual(MOST_GROWTH);
    }
  }, 60_000);

  it("every pattern in server/ and shared/ holds", () => {
    const found = ["server", "shared"].flatMap((dir) => sources(path.join(ROOT, dir))).flatMap((full) =>
      patternsIn(fs.readFileSync(full, "utf8"), path.relative(ROOT, full).split(path.sep).join("/")));
    // The walk found them: the stop judgement's own patterns are among them.
    expect(found.filter((one) => one.where.startsWith("server/auth.ts:")).length).toBeGreaterThan(5);
    expect(found.length).toBeGreaterThan(60);
    expect(outgrown(found)).toEqual([]);
    const built = found.flatMap((one) => (one.built === undefined ? [] : [one.built]));
    expect(Object.keys(BUILT).filter((one) => !built.includes(one)), "listed, and no longer built").toEqual([]);
  }, 300_000);
});
