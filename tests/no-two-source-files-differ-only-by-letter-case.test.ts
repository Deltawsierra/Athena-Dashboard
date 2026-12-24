import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A file system that ignores letter case (Windows, the default on macOS) keeps
 * only one of two files whose paths differ only by case. The type check then
 * reads one file under both names and fails, and only on those machines. This
 * holds the rule where every machine runs it.
 */
const root = path.resolve(__dirname, "..");
const ROOTS = ["client", "server", "shared", "tests", "scripts"];
const SKIPPED = new Set(["node_modules", "dist", ".git"]);
const SOURCE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;

function sourceFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sourceFiles(full);
    return SOURCE.test(entry.name) ? [path.relative(root, full).split(path.sep).join("/")] : [];
  });
}

/** A source file is imported without its extension, so two that differ only there collide too. */
const importedAs = (file: string) => file.replace(SOURCE, "").toLowerCase();

export function clashes(files: string[]): string[][] {
  const byName = new Map<string, string[]>();
  for (const file of files) byName.set(importedAs(file), [...(byName.get(importedAs(file)) ?? []), file]);
  return [...byName.values()].filter((group) => new Set(group.map((file) => file.replace(SOURCE, ""))).size > 1);
}

describe("no two source files differ only by letter case", () => {
  it("finds a pair that differs only by letter case, with or without the same extension", () => {
    expect(clashes(["a/ReachMap.tsx", "a/reachMap.ts", "a/other.ts"])).toEqual([["a/ReachMap.tsx", "a/reachMap.ts"]]);
    expect(clashes(["a/Thing.ts", "a/thing.ts"])).toEqual([["a/Thing.ts", "a/thing.ts"]]);
    expect(clashes(["a/thing.ts", "a/thing.test.ts", "b/thing.ts"])).toEqual([]);
  });

  it("holds for every source file in the repository", () => {
    const files = ROOTS.flatMap((dir) => sourceFiles(path.join(root, dir)));
    expect(files.length).toBeGreaterThan(100);
    expect(clashes(files)).toEqual([]);
  });
});
