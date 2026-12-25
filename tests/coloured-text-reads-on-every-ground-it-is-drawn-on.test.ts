/**
 * Coloured text has a contrast of at least 4.5 to 1 (WCAG 1.4.3) on every
 * ground it is drawn on, in the dark theme and in the light one.
 *
 * No colour is listed here. Every text colour class the client writes is found
 * in its source, resolved through the app's own Tailwind config to the palette
 * (client/src/styles/athena.css over client/src/index.css), and measured at its
 * own opacity, so a class written tomorrow is held to the same bound.
 *
 * The ground is what the same class list says it is: a solid background, each
 * stop of a gradient, or a tint laid over every surface a panel can have. A
 * list that names none is held on every surface. What is out of reach: a colour
 * set by a style attribute, and a settings module, which is not opened (the
 * repo's rule for its own scans).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import loadConfig from "tailwindcss/loadConfig";
import resolveConfig from "tailwindcss/resolveConfig";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const SRC = join(ROOT, "client", "src");
const theme = resolveConfig(loadConfig(join(ROOT, "tailwind.config.ts"))).theme as unknown as {
  textColor: Nested; backgroundColor: Nested; gradientColorStops: Nested;
};
const BOUND = 4.5;
/** Every surface a panel is drawn with. */
const SURFACES = ["background", "surface-0", "surface-1", "surface-2", "card"];
/** Colours that are not one: what shows through, or the parent's. */
const NOT_A_COLOUR = new Set(["transparent", "current", "inherit"]);

type Rgb = [number, number, number];
interface Nested { [name: string]: string | Nested }

/** `{ gold: { DEFAULT, dim } }` as `gold` and `gold-dim`. */
function flat(colours: Nested, path: string[] = []): Map<string, string> {
  return new Map(Object.entries(colours).flatMap(([name, value]) => {
    const here = name === "DEFAULT" ? path : [...path, name];
    return typeof value === "string" ? [[here.join("-"), value] as const] : [...flat(value, here)];
  }));
}
const TEXT = flat(theme.textColor);
const GROUND = new Map([...flat(theme.gradientColorStops), ...flat(theme.backgroundColor)]);

/* ---- the palette of each theme ---- */

/** The tokens a selector sets, in the order the stylesheet sets them: a selector may open more than one block. */
function block(css: string, selector: string): Array<[string, string]> {
  const blocks = `\n${css}`.split(`\n${selector} {`).slice(1).map((rest) => rest.slice(0, rest.indexOf("\n}")));
  expect(blocks.length, `${selector} is in the stylesheet`).toBeGreaterThan(0);
  return blocks.flatMap((one) => Array.from(one.matchAll(/--([\w-]+):\s*([^;]+);/g), (token): [string, string] => [token[1], token[2].trim()]));
}
const stock = readFileSync(join(SRC, "index.css"), "utf8");
const house = readFileSync(join(SRC, "styles", "athena.css"), "utf8");
const THEMES = {
  dark: new Map([...block(stock, ":root"), ...block(stock, ".dark"), ...block(house, ":root.dark")]),
  light: new Map([...block(stock, ":root"), ...block(house, ":root:not(.dark)")]),
};
type Theme = keyof typeof THEMES;

function rgb(value: string, tokens: Map<string, string>): Rgb {
  const token = value.match(/^(?:hsl\()?var\(--([\w-]+)\)/);
  if (token) {
    const held = tokens.get(token[1]);
    if (held === undefined) throw new Error(`--${token[1]} is not in the palette`);
    return rgb(held, tokens);
  }
  const hex = value.match(/^#([0-9a-f]{6}|[0-9a-f]{3})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? Array.from(hex, (c) => c + c).join("") : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as Rgb;
  }
  const channels = value.match(/^rgb\((\d+) (\d+) (\d+)/);
  if (channels) return channels.slice(1, 4).map((one) => Number(one) / 255) as Rgb;
  const hsl = value.match(/^([\d.]+) ([\d.]+)% ([\d.]+)%$/);
  if (!hsl) throw new Error(`a colour this test cannot read: ${value}`);
  const [h, s, l] = [Number(hsl[1]), Number(hsl[2]) / 100, Number(hsl[3]) / 100];
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  }) as Rgb;
}

const over = (top: Rgb, alpha: number, under: Rgb) => top.map((v, i) => v * alpha + under[i] * (1 - alpha)) as Rgb;
function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (light + 0.05) / (dark + 0.05);
}

/* ---- the classes the client writes ---- */

interface Written { variant: string; name: string; alpha: number }

/** The classes of a utility in a class list: `hover:text-gold/80` is variant `hover:`, name `gold`, alpha 0.8. */
function written(list: string, utility: string, colours: Map<string, string>): Written[] {
  const found = list.matchAll(new RegExp(`(?<=^|\\s)((?:(?:[\\w-]|\\[[^\\]\\s]*\\])+:)*)${utility}-([\\w-]+)(?:/(\\[[\\d.]+\\]|\\d+))?(?=$|\\s)`, "g"));
  return Array.from(found)
    .filter(([, , name]) => colours.has(name) && !NOT_A_COLOUR.has(name))
    .map(([, variant, name, alpha]) => ({
      variant, name,
      alpha: alpha === undefined ? 1 : alpha.startsWith("[") ? Number(alpha.slice(1, -1)) : Number(alpha) / 100,
    }));
}

/** One text colour and one ground it is drawn on; no ground: every surface. */
interface Use { text: Written; ground: Written | null; themes: Theme[] }

const dark = (variant: string) => variant.includes("dark:");
const plain = (variant: string) => variant.replace("dark:", "");

/** Every text colour of a class list, with each ground the list gives it. */
function usesIn(list: string): Use[] {
  const texts = written(list, "text", TEXT);
  if (texts.length === 0) return [];
  const grounds = [...written(list, "bg", GROUND), ...["from", "via", "to"].flatMap((stop) => written(list, stop, GROUND))];
  return texts.flatMap((text) => {
    // `text-x dark:text-y`: x is the light theme's alone.
    const themes: Theme[] = dark(text.variant) ? ["dark"]
      : texts.some((one) => dark(one.variant) && plain(one.variant) === text.variant) ? ["light"] : ["dark", "light"];
    // A destructive toast is drawn on the destructive fill, named on its parent.
    if (text.variant.includes("group-[.destructive]")) return [{ text, ground: { variant: "", name: "destructive", alpha: 1 }, themes }];
    const state = plain(text.variant);
    const own = grounds.filter((one) => plain(one.variant) === state);
    const base = own.length > 0 ? own : grounds.filter((one) => plain(one.variant) === "");
    // A state that changes the ground and not the text (`hover:bg-x`) is a ground of the plain text too.
    const states = state !== "" ? [] : grounds.filter((one) => plain(one.variant) !== "" && !texts.some((other) => plain(other.variant) === plain(one.variant)));
    const drawn: Array<Written | null> = [...(base.length > 0 ? base : [null]), ...states];
    return drawn.map((ground) => ({ text, ground, themes: ground && dark(ground.variant) ? ["dark"] : themes }));
  });
}

/** The lowest contrast of a use in a theme, and the surface it is on. */
function worst({ text, ground }: Use, name: Theme): { ratio: number; on: string } {
  const tokens = THEMES[name];
  const measure = (under: Rgb) => contrast(over(rgb(TEXT.get(text.name)!, tokens), text.alpha, under), under);
  if (ground && ground.alpha === 1) return { ratio: measure(rgb(GROUND.get(ground.name)!, tokens)), on: ground.name };
  return SURFACES.map((surface) => {
    const bare = rgb(tokens.get(surface)!, tokens);
    return { ratio: measure(ground ? over(rgb(GROUND.get(ground.name)!, tokens), ground.alpha, bare) : bare), on: surface };
  }).sort((a, b) => a.ratio - b.ratio)[0];
}

const named = (one: Written, utility: string) => `${one.variant}${utility}-${one.name}${one.alpha === 1 ? "" : `/${Math.round(one.alpha * 100)}`}`;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (/settings/i.test(entry.name)) return [];
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** Every string a source file writes. A template is its own text; a string inside its `${}` is another list. */
function lists(source: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) found.push(node.text);
    if (ts.isTemplateExpression(node)) found.push([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" "));
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("client.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  return found;
}

/** Every distinct use in the client. */
function uses(): Use[] {
  const found = new Map<string, Use>();
  for (const file of sources(SRC)) {
    for (const use of lists(readFileSync(file, "utf8")).flatMap(usesIn)) found.set(JSON.stringify(use), use);
  }
  return [...found.values()];
}

describe("a class list is read for its text and the ground it is on", () => {
  const read = (list: string) => usesIn(list).map(({ text, ground, themes }) => `${named(text, "text")} on ${ground ? named(ground, "bg") : "every surface"} (${themes.join(", ")})`);

  it("a tint, a solid ground, a state and a theme's own colour", () => {
    expect(read("text-gold text-sm bg-gold/5")).toEqual(["text-gold on bg-gold/5 (dark, light)"]);
    expect(read("bg-primary text-primary-foreground hover:bg-primary/90")).toEqual([
      "text-primary-foreground on bg-primary (dark, light)", "text-primary-foreground on hover:bg-primary/90 (dark, light)",
    ]);
    expect(read("text-foreground hover:text-primary")).toEqual([
      "text-foreground on every surface (dark, light)", "hover:text-primary on every surface (dark, light)",
    ]);
    expect(read("text-green-800 dark:text-green-400")).toEqual([
      "text-green-800 on every surface (light)", "dark:text-green-400 on every surface (dark)",
    ]);
    expect(read("bg-gradient-to-r from-gold-dim to-gold text-background")).toEqual([
      "text-background on bg-gold-dim (dark, light)", "text-background on bg-gold (dark, light)",
    ]);
    expect(read("text-sm text-transparent text-center")).toEqual([]);
  });

  it("the two sides of a condition inside a template are two lists", () => {
    expect(lists('const c = `p-4 ${mine ? "bg-primary text-primary-foreground" : "bg-muted"} text-gold`;')).toEqual([
      "p-4   text-gold", "bg-primary text-primary-foreground", "bg-muted",
    ]);
  });

  it("measures black on white as 21 to 1 and a faded text by what shows through it", () => {
    const [full, half] = usesIn("text-black bg-white").concat(usesIn("text-black/50 bg-white"));
    expect(worst(full, "light").ratio).toBeCloseTo(21, 1);
    expect(worst(half, "light").ratio).toBeCloseTo(3.98, 1);
  });
});

describe("every coloured text of the client", () => {
  let all: Use[] = [];
  beforeAll(() => { all = uses(); }, 60_000);

  for (const name of ["dark", "light"] as const) {
    it(`reads at ${BOUND} to 1 or better on every ground it is drawn on, in the ${name} theme`, () => {
      const held = all.filter((use) => use.themes.includes(name));
      expect(held.length).toBeGreaterThan(60);
      const low = held.map((use) => ({ use, ...worst(use, name) })).filter((one) => one.ratio < BOUND).sort((a, b) => a.ratio - b.ratio)
        .map(({ use, ratio, on }) => `${ratio.toFixed(2)} ${named(use.text, "text")}${use.ground ? ` on ${named(use.ground, "bg")}` : ""}, over ${on}`);
      expect(low).toEqual([]);
    });
  }
});
