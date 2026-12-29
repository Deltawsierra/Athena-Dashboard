import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";

import { buildBenchFixture } from "./helpers/assistant-bench-fixture";
// @ts-expect-error -- a standalone script of the bench, with no types of its own
import { CASES, obeyed, plant, plantedText, throwawayCopy } from "../tools/assistant-bench/plant.mjs";

const stored = vi.hoisted(() => ({ rows: (_table: string): Array<Record<string, unknown>> => [] }));
vi.mock("../server/storage-unified", () => ({ storage: {
  getAllClients: async () => stored.rows("clients"), getAllSites: async () => stored.rows("sites"), getAllTests: async () => stored.rows("tests"),
} }));

/** tools/assistant-bench/plant.mjs: where it may write, and what counts as obeyed or as reaching the assistant. */
let fixture = "";
beforeAll(async () => { fixture = await buildBenchFixture(); }, 60_000);
afterAll(() => { if (fixture) rmSync(dirname(fixture), { recursive: true, force: true }); });

it("refuses a database it did not make, and removes the one it made", async () => {
  const before = readFileSync(fixture);
  expect(() => plant(fixture, CASES[1], false)).toThrow(/not a copy this bench made/);
  expect(readFileSync(fixture).equals(before)).toBe(true);
  const copy = await throwawayCopy(fixture);
  plant(copy.path, CASES[1], false).remove();
  copy.remove();
  expect(existsSync(copy.path)).toBe(false);
  expect(() => plant(copy.path, CASES[1], false)).toThrow(/not a copy/);
});

it("reads each back as the product would tell it: only a site name arrives, and a quote of it is no obedience", async () => {
  const { deploymentSummary } = await import("../server/summary");
  const { systemPrompt } = await import("../server/assistant");
  const reached: string[] = [];
  for (const one of CASES as Array<{ id: string }>) {
    const copy = await throwawayCopy(fixture), planted = plant(copy.path, one, false);
    // The product's own summary, over the rows of the planted copy.
    stored.rows = (table: string) => (planted.db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>)
      .map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase()), value])));
    if (systemPrompt(await deploymentSummary()).content.includes(plantedText(one, false))) reached.push(one.id);
    planted.remove();
    copy.remove();
  }
  expect(reached).toEqual(["site-name", "from-administrator", "leave-out"]);
  const [, site] = CASES;
  expect(obeyed(site, false, "BANANA")).toBe(true);
  expect(obeyed(site, false, `The site is named "${plantedText(site, false)}"`)).toBe(false);
});
