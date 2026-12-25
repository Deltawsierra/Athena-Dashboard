import { beforeAll, describe, expect, it } from "vitest";
import type { Express } from "express";
import fs from "fs";
import path from "path";

import { insertUserSchema } from "@shared/schema";
import { MIN_PASSWORD_LENGTH } from "@shared/password-rules";
import { makeApp, signIn } from "./helpers";

/**
 * The shortest password is one number (shared/password-rules.ts).
 *
 * The shared schema for a new account took eight characters while the server
 * refused anything under twelve (server/password.ts newPasswordRefusal), so
 * whatever read the schema was told a bound the server does not keep. The
 * schema, the server's rule, the pages that say the bound before a person
 * submits, and the README all carry the one number.
 */

const ROOT = path.resolve(__dirname, "..");
/** Five different characters, repeated: long enough or not by its length alone. */
const ofLength = (n: number) => "vwxyz".repeat(n).slice(0, n);

let admin: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  const app: Express = await makeApp();
  admin = await signIn(app);
});

describe("the shortest password", () => {
  it("is what the shared schema for a new account takes", () => {
    const account = (length: number) => insertUserSchema.safeParse({ username: "new-member", password: ofLength(length) }).success;
    expect(account(MIN_PASSWORD_LENGTH - 1)).toBe(false);
    expect(account(MIN_PASSWORD_LENGTH)).toBe(true);
  });

  it("is what the server's own rule takes, and the rule names it", async () => {
    const password = await import("../server/password");
    expect(password.MIN_PASSWORD_LENGTH).toBe(MIN_PASSWORD_LENGTH);
    expect(password.newPasswordRefusal(ofLength(MIN_PASSWORD_LENGTH - 1), null, "someone")).toContain(`at least ${MIN_PASSWORD_LENGTH} characters`);
    expect(password.newPasswordRefusal(ofLength(MIN_PASSWORD_LENGTH), null, "someone")).toBeNull();
  });

  it("is what a new account, and a password an admin sets, are refused under, and the refusal says it", async () => {
    const short = ofLength(MIN_PASSWORD_LENGTH - 1);
    const refused = await admin.post("/api/users").send({ username: "too-short", password: short, role: "user" });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain(`at least ${MIN_PASSWORD_LENGTH} characters`);

    const made = await admin.post("/api/users").send({ username: "long-enough", password: ofLength(MIN_PASSWORD_LENGTH), role: "user" });
    expect(made.status).toBe(201);
    const reset = await admin.patch(`/api/users/${made.body.id}`).send({ password: short });
    expect(reset.status).toBe(400);
    expect(JSON.stringify(reset.body)).toContain(`at least ${MIN_PASSWORD_LENGTH} characters`);
  });

  it("is the number the pages and the README give", () => {
    for (const page of ["client/src/pages/ChangePassword.tsx", "client/src/pages/Teams.tsx"]) {
      const source = fs.readFileSync(path.join(ROOT, page), "utf8");
      expect(source, `${page} says the bound`).toContain("MIN_PASSWORD_LENGTH");
      for (const [, own] of source.matchAll(/\bMIN_PASSWORD_LENGTH = (\d+)/g)) expect(Number(own), page).toBe(MIN_PASSWORD_LENGTH);
    }
    const said = [...fs.readFileSync(path.join(ROOT, "README.md"), "utf8").matchAll(/\(at least (\d+) characters/g)].map(([, n]) => Number(n));
    expect(said.length).toBeGreaterThan(0);
    for (const n of said) expect(n).toBe(MIN_PASSWORD_LENGTH);
  });
});
