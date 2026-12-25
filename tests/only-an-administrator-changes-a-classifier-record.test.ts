import { beforeAll, describe, expect, it } from "vitest";
import type { Express } from "express";
import request from "supertest";

import { makeApp, signIn } from "./helpers";

/**
 * A classifier record is a statement the install shows to everyone in it: a
 * name, a type and an accuracy, entered by hand. Create, edit and delete took
 * it from any signed-in account, and the 0 to 100 bound on the accuracy was
 * the browser's number box alone, so a request sent without the page stored
 * any whole number. Now the server decides both: only an administrator's
 * account changes a record, and an accuracy outside 0 to 100 is refused on
 * create and on edit. Reading the records stays every signed-in account's.
 */

const RECORD = { name: "Phishing detector", type: "threat", accuracy: 91, description: "entered by hand" };

let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let member: ReturnType<typeof request.agent>;

beforeAll(async () => {
  app = await makeApp();
  admin = await signIn(app);
  const account = { username: "classifier-reader", password: "a-reader-of-the-records" }; // pragma: allowlist secret
  expect((await admin.post("/api/users").send({ ...account, role: "user" })).status).toBe(201);
  member = request.agent(app);
  expect((await member.post("/api/auth/login").send(account)).status).toBe(200);
});

const stored = async () => (await admin.get("/api/classifiers")).body as Array<Record<string, unknown>>;

describe("a classifier record is an administrator's to change", () => {
  it("a member's create is refused and stores nothing", async () => {
    const before = await stored();
    expect((await member.post("/api/classifiers").send(RECORD)).status).toBe(403);
    expect(await stored()).toEqual(before);
  });

  it("a member's edit and delete are refused, and the record stands as it was", async () => {
    const made = (await admin.post("/api/classifiers").send(RECORD)).body as { id: string };
    expect((await member.patch(`/api/classifiers/${made.id}`).send({ accuracy: 100 })).status).toBe(403);
    expect((await member.delete(`/api/classifiers/${made.id}`)).status).toBe(403);
    const kept = await member.get(`/api/classifiers/${made.id}`);
    expect(kept.status, "a member still reads the records").toBe(200);
    expect(kept.body).toMatchObject(RECORD);
  });

  it("an administrator creates, edits and deletes one", async () => {
    const made = await admin.post("/api/classifiers").send(RECORD);
    expect(made.status).toBe(201);
    const edited = await admin.patch(`/api/classifiers/${made.body.id}`).send({ accuracy: 88 });
    expect(edited.status).toBe(200);
    expect(edited.body.accuracy).toBe(88);
    expect((await admin.delete(`/api/classifiers/${made.body.id}`)).status).toBe(200);
  });
});

describe("a classifier's accuracy is a whole percentage", () => {
  it.each([-1, 101, 1_000_000, 90.5])("%s is refused on create and on edit, and nothing is stored", async (accuracy) => {
    const made = (await admin.post("/api/classifiers").send(RECORD)).body as { id: string };
    const before = await stored();
    expect((await admin.post("/api/classifiers").send({ ...RECORD, accuracy })).status).toBe(400);
    expect((await admin.patch(`/api/classifiers/${made.id}`).send({ accuracy })).status).toBe(400);
    expect(await stored()).toEqual(before);
  });

  it.each([0, 100])("%s, an end of the range, is taken", async (accuracy) => {
    const made = await admin.post("/api/classifiers").send({ ...RECORD, accuracy });
    expect(made.status).toBe(201);
    expect(made.body.accuracy).toBe(accuracy);
  });
});
