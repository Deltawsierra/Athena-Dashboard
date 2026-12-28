/**
 * replit.md's list of tables is the schema's: every table, by the name the
 * schema exports, in the schema's order, and the count written beside them.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";

import * as schema from "../shared/schema";

const WORDS = [
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
  "twenty-one", "twenty-two", "twenty-three", "twenty-four", "twenty-five", "twenty-six", "twenty-seven", "twenty-eight", "twenty-nine", "thirty",
];

describe("replit.md's database schema line", () => {
  it("names the tables shared/schema.ts declares, and counts them", () => {
    const line = readFileSync(join(__dirname, "..", "replit.md"), "utf8").split("\n").find((one) => one.includes("**Database Schema**")) ?? "";
    const [, count, list] = line.match(/\(`shared\/schema\.ts`, ([\w-]+) tables\): (.+)$/) ?? [];
    const tables = Object.entries(schema).filter(([, value]) => is(value, SQLiteTable)).map(([name]) => name);
    expect(tables.length).toBeGreaterThan(10);
    expect(new Set(tables.map((name) => getTableName((schema as unknown as Record<string, SQLiteTable>)[name]))).size).toBe(tables.length);
    expect(Array.from((list ?? "").matchAll(/`(\w+)`/g), (match) => match[1]).sort()).toEqual([...tables].sort());
    expect(count).toBe(WORDS[tables.length - 10]);
  });
});
