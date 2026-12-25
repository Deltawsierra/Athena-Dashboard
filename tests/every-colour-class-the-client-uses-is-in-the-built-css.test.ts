/**
 * Every colour class the client writes is one the built CSS has.
 *
 * Tailwind says nothing of a class it does not know: it leaves it out, and the
 * element is drawn in whatever colour it inherits. `amber` and `violet` were
 * named in tailwind.config.ts as one colour each, which replaced Tailwind's own
 * scale of the same name, so `text-amber-400` and every other step of the two
 * drew nothing: the cautions were in the colour of plain text.
 *
 * Each colour class in client/src is handed to Tailwind with the app's own
 * config, and must come back with a rule. A settings module is not opened (the
 * repo's rule for its own scans); the build reads it as it reads the rest.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import postcss from "postcss";
import tailwindcss, { type Config } from "tailwindcss";
import loadConfig from "tailwindcss/loadConfig";
import resolveConfig from "tailwindcss/resolveConfig";
import palette from "tailwindcss/colors";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const config = loadConfig(join(ROOT, "tailwind.config.ts"));

/** The utilities whose value is a colour. */
const UTILITY =
  "text|bg|border(?:-[trblxyse])?|from|via|to|ring-offset|ring|fill|stroke|divide|outline|shadow|accent|caret|decoration|placeholder";
const CLASS = new RegExp(`(?<![\\w/.-])(?:${UTILITY})-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?:/(?:\\d+|\\[[0-9.]+%?\\]))?(?![\\w-])`, "g");

/** Every colour's name: the app's, and Tailwind's own (its deprecated names warn when read, and are left out). */
const NAMES = [
  ...Object.keys(resolveConfig(config).theme.colors),
  ...Object.entries(Object.getOwnPropertyDescriptors(palette)).filter(([, one]) => one.get === undefined).map(([name]) => name),
];
const isColour = (value: string) =>
  /^[a-z]+-(?:50|[1-9]\d0|950)$/.test(value) || NAMES.some((name) => value === name || value.startsWith(`${name}-`));

/** Each colour class in a source text, without its variants (`hover:`). A test id is not a class. */
function colourClasses(source: string): string[] {
  return Array.from(source.replace(/data-testid=(?:"[^"]*"|\{`[^`]*`\})/g, "").matchAll(CLASS)).filter((match) => isColour(match[1])).map((match) => match[0]);
}

/** The class names the built CSS has a rule for, of the ones it is handed. */
async function built(classes: string[]): Promise<Set<string>> {
  const only = { ...config, content: [{ raw: classes.join(" "), extension: "html" }] } as Config;
  const { root } = await postcss([tailwindcss(only)]).process("@tailwind utilities;", { from: undefined });
  const names = new Set<string>();
  root.walkRules((rule) => {
    for (const [, name] of rule.selector.matchAll(/\.((?:\\.|[\w-])+)/g)) names.add(name.replace(/\\(.)/g, "$1"));
  });
  return names;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (/settings/i.test(entry.name)) return [];
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe("the colour classes of the client", () => {
  const used = new Map<string, Set<string>>();
  beforeAll(() => {
    for (const file of sources(join(ROOT, "client", "src"))) {
      for (const one of colourClasses(readFileSync(file, "utf8"))) {
        if (!used.has(one)) used.set(one, new Set());
        used.get(one)!.add(relative(ROOT, file));
      }
    }
  });

  it("are read from a class list, a map and a variant, and nothing that is not a colour is", () => {
    expect(colourClasses('cn("text-sm hover:text-amber-400/90 border-b", { a: "bg-amber-500/[0.08] bg-gradient-to-r" }) // --accent-violet')).toEqual([
      "text-amber-400/90", "bg-amber-500/[0.08]",
    ]);
    expect(colourClasses('"border-l-gold-dim ring-offset-background text-emrald-400 text-muted-foreground"')).toEqual([
      "border-l-gold-dim", "ring-offset-background", "text-emrald-400", "text-muted-foreground",
    ]);
  });

  it("a class Tailwind does not know is found missing", async () => {
    const names = await built(["text-emrald-400", "text-gold-bright", "text-foreground"]);
    expect([...names]).toEqual(["text-foreground"]);
  });

  it("each has a rule in the built CSS", async () => {
    expect(used.size).toBeGreaterThan(100);
    const names = await built([...used.keys()]);
    const missing = [...used].filter(([one]) => !names.has(one)).map(([one, files]) => `${one} (${[...files].join(", ")})`);
    expect(missing, "a class with no rule draws nothing: add the colour to tailwind.config.ts or use one that is there").toEqual([]);
  });
});
