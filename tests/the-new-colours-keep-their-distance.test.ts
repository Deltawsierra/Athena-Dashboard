import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * What the contrast of text does not say (that is coloured-text-reads-on-every-ground-it-is-drawn-on.test.ts): in
 * both themes the signs, the edges of controls, the rings of the watch and a chart's series are seen on the ground
 * they are drawn on (3 to 1, WCAG 1.4.11), and no colour with a hue comes near the red of the stop, which stands for
 * one thing alone. Read from the palette itself (client/src/styles/athena.css), so a colour changed there is held.
 */
const css = readFileSync(join(__dirname, "..", "client", "src", "styles", "athena.css"), "utf8");
type Rgb = [number, number, number];
function palette(selector: string): Map<string, Rgb> {
  const body = css.slice(css.indexOf(`\n${selector} {`)).split("\n}")[0];
  return new Map(Array.from(body.matchAll(/--([\w-]+): ([\d.]+) ([\d.]+)% ([\d.]+)%;/g), ([, name, h, s, l]) => {
    const [hue, sat, light] = [Number(h), Number(s) / 100, Number(l) / 100], a = sat * Math.min(light, 1 - light);
    return [name, [0, 8, 4].map((n) => { const k = (n + hue / 30) % 12; return light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }) as Rgb] as const;
  }));
}
const linear = (colour: Rgb) => colour.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as Rgb;
const luminance = (colour: Rgb) => { const [r, g, b] = linear(colour); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: Rgb, b: Rgb) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
/** OKLab (Ottosson 2020), times 100. */
function lab(colour: Rgb): Rgb {
  const [r, g, b] = linear(colour);
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [21.04542553 * l + 79.3617785 * m - 0.40720468 * s, 197.79984951 * l - 242.85922050 * m + 45.05937099 * s, 2.59040371 * l + 78.27717662 * m - 80.86757660 * s];
}
const apart = (a: Rgb, b: Rgb) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

describe.each([["dark", ":root.dark"], ["light", ":root:not(.dark)"]])("the %s theme", (_name, selector) => {
  const all = palette(selector), of = (name: string) => { const one = all.get(name); if (!one) throw new Error(`--${name} is not in the palette`); return one; };
  const under = (pairs: Array<[string, string, number]>) => pairs.map(([a, b, least]) => ({ pair: `${a} on ${b}`, is: contrast(of(a), of(b)), least })).filter(({ is, least }) => is < least).map(({ pair, is }) => `${is.toFixed(2)} ${pair}`);

  it("draws every sign, edge, ring and series so that it is seen", () => {
    expect(all.size).toBeGreaterThan(40);
    expect(under([
      ...["ok", "look", "bad", "unk", "trail", "ring", "input", "gold"].flatMap((one) => ["background", "card"].map((ground): [string, string, number] => [one, ground, 3])),
      ...["trail", "look", "bad", "unk"].map((one): [string, string, number] => [one, "face", 3]),
      ...[1, 2, 3, 4, 5].map((n): [string, string, number] => [`chart-${n}`, "card", 3]),
      ["leaf", "surface-2", 4.5], ["foreground", "face", 4.5], ["muted-foreground", "face", 4.5], ["foreground", "chosen", 4.5], ["rail-ink", "surface-0", 4.5],
      ["destructive", "background", 3], ["destructive-foreground", "destructive", 4.5],
    ])).toEqual([]);
  });

  it("keeps every colour with a hue 15 or more from the red of the stop", () => {
    const near = Array.from(all).filter(([name, colour]) => name !== "destructive" && Math.hypot(lab(colour)[1], lab(colour)[2]) > 3)
      .map(([name, colour]) => ({ name, by: apart(colour, of("destructive")) })).filter(({ by }) => by < 15);
    expect(near).toEqual([]);
  });
});
