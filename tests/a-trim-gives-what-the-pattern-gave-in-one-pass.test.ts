import { describe, expect, it } from "vitest";
import { withoutBlanksAround, withoutTrailing, withoutTrailingSlashes } from "@shared/trim";

/**
 * shared/trim.ts steps back from the end of a text and stops at the first
 * character it keeps. What it gives is, character for character, what the
 * patterns it stands in for gave.
 */

/** Every text of up to `length` characters from `alphabet`. */
function* texts(alphabet: string[], length: number): Generator<string> {
  yield "";
  if (length === 0) return;
  for (const rest of texts(alphabet, length - 1)) for (const one of alphabet) if (rest.length === length - 1) yield rest + one;
  yield* texts(alphabet, length - 1);
}

describe("the trims", () => {
  it("withoutTrailingSlashes gives what /\\/+$/ gave", () => {
    for (const text of texts(["/", "a", "\n"], 6)) expect(withoutTrailingSlashes(text), JSON.stringify(text)).toBe(text.replace(/\/+$/, ""));
    expect(withoutTrailingSlashes("https://engine.example//")).toBe("https://engine.example");
    expect(withoutTrailingSlashes("///")).toBe("");
  });

  it("withoutBlanksAround takes spaces and tabs from both ends, and no other white space", () => {
    for (const text of texts([" ", "\t", "a", "\u00a0"], 5)) {
      expect(withoutBlanksAround(text), JSON.stringify(text)).toBe(text.replace(/^[ \t]+|[ \t]+$/g, ""));
    }
  });

  it("withoutTrailing takes the characters its rule names", () => {
    const blankOrDot = (one: string) => /[\s.]/.test(one);
    for (const text of texts([" ", ".", "a", "\u2003"], 5)) expect(withoutTrailing(text, blankOrDot), JSON.stringify(text)).toBe(text.replace(/[\s.]+$/, ""));
  });
});
