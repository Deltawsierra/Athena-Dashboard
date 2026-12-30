import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";

import { NOT_SERVED } from "../server/bank-words";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { servedWords } from "./helpers/bank-words";

/**
 * The relay of a bank's words (server/bank-words.ts), against a stand-in Athena-Backend:
 * administrators only, the list whole or not at all, and an older backend said in one sentence.
 */

let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let server: Server;
let answer: { status: number; body: unknown; type?: string };

beforeAll(async () => {
  const http = await import("http");
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      if (url.startsWith("/api/token/")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ access: "access-for-admin", refresh: "refresh-for-admin", revoked: true }));
      }
      const said = url === "/api/assurance/sector-words/" ? answer : { status: 404, body: "<h1>Not Found</h1>", type: "text/html" };
      res.writeHead(said.status, { "Content-Type": said.type ?? "application/json" });
      return res.end(typeof said.body === "string" ? said.body : JSON.stringify(said.body));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ATHENA_FAILSAFE_USER = "svc-dashboard";
  process.env.ATHENA_FAILSAFE_PASSWORD = "stand-in-only"; // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
}, 120_000);
afterAll(async () => {
  for (const key of ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"]) delete process.env[key];
  await new Promise<void>((done) => server.close(() => done()));
});

describe("the relay of a bank's words", () => {
  it("answers an administrator the whole list, and nobody else", async () => {
    answer = { status: 200, body: servedWords() };
    const read = await admin.get("/api/assurance/bank-words");
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.files[0].words[1]).toMatchObject({ term: "Model risk management", meaning: null });
    expect(read.body.files[0].publications.map((one: { opened: boolean }) => one.opened)).toEqual([false, true]);

    const password = "a-Long-enough-1-for-a-member"; // pragma: allowlist secret
    const made = await admin.post("/api/users").send({ username: "words-member", password, role: "user" });
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const member = await signIn(app, "words-member", password);
    expect((await member.get("/api/assurance/bank-words")).status).toBe(403);
  });

  it("shows none of a list with one field it cannot read", async () => {
    const served = servedWords();
    served.files[0].publications[1].read_as = "heard_of";
    answer = { status: 200, body: served };
    const read = await admin.get("/api/assurance/bank-words");
    expect(read.status).toBe(503);
    expect(read.body.files).toBeUndefined();
  });

  it("says an older backend and a refused file in one sentence", async () => {
    answer = { status: 404, body: "<h1>Not Found</h1>", type: "text/html" };
    expect((await admin.get("/api/assurance/bank-words")).body).toEqual({ state: "not_shown", detail: NOT_SERVED });
    answer = { status: 503, body: { code: "words_not_read", detail: "The file was not read." } };
    expect((await admin.get("/api/assurance/bank-words")).body).toEqual({ state: "not_shown", detail: "The file was not read." });
  });
});
