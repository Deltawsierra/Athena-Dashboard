/**
 * Every sentence of the console that claims something about the product is a line of the claims file, word for word.
 *
 * tests/fixtures/claims-outward.json holds the ids and the exact sentences that may be said outside. It is a draft:
 * nobody has signed it. It is written by Mythos-Core (`python -m mythos_core.claims_file outward`) and never by hand,
 * so its digest stands below. The console never reads it, and no page shows an id.
 *
 * WHICH SENTENCES CLAIM. Everything in four places: the page's description (client/index.html), the line at the
 * sign-in, the line under the owl in the menu, and what Economic Exposure says of itself. Beside them, each sentence
 * of a page or of a word list that says of a product, by name, that it does something (CLAIMS). A sentence about a
 * record, a run or an answer is none. The list of verbs catches what it names and no more.
 *
 * NOT READ: a file of a stop or of the kill switch. Its words wait on no claims file.
 *
 * WHAT TO DO ABOUT A HIT. Say it in the words of a line the file holds. A new sentence is a new line there first.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { SLOGAN, SLOGAN_SAID } from "@shared/slogan";

const ROOT = resolve(import.meta.dirname, "..");
const DIGEST = "sha256:d5c335c16ea8ef8db0878306aa3b0f2db3a5c35c384aedeb9356374688ab0405";
const RAW = readFileSync(join(ROOT, "tests", "fixtures", "claims-outward.json"));
const FILE = JSON.parse(RAW.toString("utf8")) as {
  standing: string;
  lines: { id: string; sentences: string[] }[];
  forbidden: { id: string; text: string }[];
};
const ID_OF = new Map(FILE.lines.flatMap((line) => line.sentences.map((said) => [said, line.id] as const)));

const CLAIMS = new RegExp(
  "\\b(?:Athena|Achilles|Minotaur|Hermes|SPINE|Economic Exposure|Mythos(?: AI Security)?)(?: (?:also|always|never|then|now))? "
  + "(?:blocks|catches|checks|covers|defends|detects|ensures|finds|fixes|guarantees|guards|keeps|maps|measures|monitors|prevents|"
  + "protects|proves|repairs|scans|secures|stops|tests|tries|verifies|watches|writes)\\b",
);
const OF_A_STOP = /stop|failsafe|kill-?switch/i;
/** Sentences that are no claim although they read like one. Each is exact, and goes when it stops matching. */
const NO_CLAIM = [
  { said: "Athena protects as before; it is being watched.", why: "which of its two ways of working is on for the system shown" },
];

/**
 * What the owner decided on 30 December 2026 and the draft does not hold yet: its next one from Mythos-Core has these
 * two in the place of athena.keeps-watch and athena.console. Each goes from here when the file has it.
 */
const DECIDED = [
  SLOGAN_SAID,
  "The console of Athena: checks an AI system before release, checks it again later, and shows what was found, repaired and stopped.",
];
/** Nobody stays in a customer's system between two scans, so no page says that Athena keeps watch. */
const SAYS_IT_STAYS = /\bkeeps watch\b|\bstood guard\b|\bwatches (?:it|your|over)\b|\baround the clock\b/i;

interface Said { file: string; text: string }

const plain = (text: string) => text.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const sentences = (text: string) => plain(text).split(/(?<=[.!?])\s+/).filter(Boolean);
/** The slogan stands on a page as its constant. */
const SAID_AS: Record<string, string> = { "SLOGAN[0]": SLOGAN[0], "SLOGAN[1]": SLOGAN[1], SLOGAN_SAID };
/** What a reader sees of an element, its inner elements' words included. */
const wordsIn = (node: ts.Node): string => (ts.isJsxText(node) ? node.text : ts.isJsxElement(node) ? node.children.map(wordsIn).join("") : SAID_AS[ts.isJsxExpression(node) ? node.expression?.getText() ?? "" : ""] ?? "");

function attribute(tag: ts.JsxOpeningLikeElement, name: string): string | undefined {
  for (const one of tag.attributes.properties) {
    if (ts.isJsxAttribute(one) && one.name.getText() === name && one.initializer && ts.isStringLiteral(one.initializer)) return one.initializer.text;
  }
  return undefined;
}

/** Every string of a source file, and what stands in the places that always claim. */
function read(file: string, source: string): { all: Said[]; places: Said[] } {
  const all: Said[] = [], places: Said[] = [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) all.push({ file, text: node.text });
    else if (ts.isTemplateExpression(node)) for (const part of [node.head, ...node.templateSpans.map((span) => span.literal)]) all.push({ file, text: part.text });
    if (ts.isJsxElement(node) && ["gate-lead", "creed"].includes(attribute(node.openingElement, "className") ?? "")) places.push({ file, text: wordsIn(node) });
    if (ts.isJsxSelfClosingElement(node) && attribute(node, "title") === "Economic Exposure") places.push({ file, text: attribute(node, "description") ?? "" });
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { all, places };
}

function sourceFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [relative(ROOT, join(ROOT, path)).split(sep).join("/")] : [];
  });
}

/** The sentences that claim, and what is wrong with each: no line has its words, or forbidden wording stands in it. */
function wrong(all: Said[], places: Said[]): string[] {
  const exempt = new Set([...NO_CLAIM.map((one) => one.said), ...DECIDED]);
  const claimed = [...places, ...all.flatMap(({ file, text }) => sentences(text).filter((one) => CLAIMS.test(one)).map((one) => ({ file, text: one })))];
  return [
    ...claimed.map((one) => ({ ...one, text: plain(one.text) })).filter((one) => !ID_OF.has(one.text) && !exempt.has(one.text)).map((one) => `${one.file}: no line: ${one.text}`),
    ...all.flatMap(({ file, text }) => FILE.forbidden.filter((entry) => plain(text).toLowerCase().includes(entry.text)).map((entry) => `${file}: ${entry.id}`)),
  ];
}

describe("every public sentence names its claim", () => {
  const files = [...sourceFiles("client/src"), ...sourceFiles("shared")].filter((file) => !OF_A_STOP.test(file));
  const swept = files.map((file) => read(file, readFileSync(join(ROOT, file), "utf8")));
  const all = swept.flatMap((one) => one.all);
  const description = /<meta name="description" content="([^"]*)"/.exec(readFileSync(join(ROOT, "client", "index.html"), "utf8"))?.[1] ?? "";
  const places = [{ file: "client/index.html", text: description }, ...swept.flatMap((one) => one.places)];

  it("reads the draft Mythos-Core wrote, and no other", () => {
    expect(`sha256:${createHash("sha256").update(RAW).digest("hex")}`).toBe(DIGEST);
    expect(FILE.standing).toBe("draft, not signed");
  });

  it("finds each sentence that claims in the words of a line", () => {
    expect(places).toHaveLength(4);
    expect(wrong(all, places)).toEqual([]);
    const said = new Set(all.flatMap((one) => sentences(one.text)));
    expect(NO_CLAIM.filter((one) => !said.has(one.said))).toEqual([]);
    expect(DECIDED.filter((one) => ID_OF.has(one) || !places.some((place) => place.text === one))).toEqual([]);
  });

  it("says on no page that Athena stays and keeps watch", () => {
    expect([...all, ...places].filter((one) => SAYS_IT_STAYS.test(one.text))).toEqual([]);
    expect(places.filter((one) => one.text === SLOGAN_SAID).map((one) => one.file)).toEqual(["client/src/components/AppShell.tsx", "client/src/pages/Login.tsx"]);
  });

  it("names a new claim, a changed word and a forbidden phrase", () => {
    const probe = read("probe.tsx", [
      "const A = () => <p>Athena finds every weakness. The run ended.</p>;",
      'const B = () => <h1 className="gate-lead">Keeps watch <em>over all AI.</em></h1>;',
      'const C = "The console never blocks.";',
    ].join("\n"));
    expect(wrong(probe.all, probe.places)).toEqual([
      "probe.tsx: no line: Keeps watch over all AI.",
      "probe.tsx: no line: Athena finds every weakness.",
      "probe.tsx: forbid.never-blocks",
    ]);
  });

  it("shows no id of a line on a page", () => {
    const ids = FILE.lines.map((line) => line.id);
    expect(all.filter((one) => ids.some((id) => one.text.includes(id)))).toEqual([]);
  });
});
