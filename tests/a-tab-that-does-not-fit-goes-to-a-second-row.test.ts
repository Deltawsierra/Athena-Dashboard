/** The strip of tabs scrolls without a bar, so on anything wider than a phone a tab that does not fit goes to a second row. */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("a strip of tabs wraps from 640 pixels on", () => {
  const css = readFileSync(join(resolve(import.meta.dirname, ".."), "client", "src", "styles", "house.css"), "utf8");
  expect(css).toMatch(/@media \(min-width: 640px\) \{ \.tabs \{ flex-wrap: wrap; overflow-x: visible; \} \}/);
});
