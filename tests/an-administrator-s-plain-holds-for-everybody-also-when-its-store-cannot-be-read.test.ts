/** Whether Athena may speak with character (server/athena-voice.ts): an administrator's no wins, and a store nobody can read is a no. */
import { expect, it, vi } from "vitest";
import { makeApp, signIn } from "./helpers";

it("is everybody's own choice until an administrator says no, and plain where the store cannot be read", async () => {
  const app = await makeApp(), admin = await signIn(app);
  const { storage } = await import("../server/storage-unified");
  const password = "tests-only-operator-7"; // pragma: allowlist secret
  await admin.post("/api/users").send({ username: "an-operator", password, role: "operator", email: "o@example.test" }).expect(201);
  const operator = await signIn(app, "an-operator", password);
  const stands = async () => (await operator.get("/api/athena-voice").expect(200)).body;

  expect(await stands()).toEqual({ allowed: true, because: null, changed: null });
  await operator.post("/api/athena-voice").send({ allowed: false }).expect(403);
  expect((await stands()).allowed).toBe(true);

  await admin.post("/api/athena-voice").send({ allowed: false }).expect(200);
  expect(await stands()).toMatchObject({ allowed: false, changed: { by: expect.any(String), why: null } });

  await admin.post("/api/athena-voice").send({ allowed: true }).expect(400);
  expect((await stands()).allowed).toBe(false);
  await admin.post("/api/athena-voice").send({ allowed: true, why: "the team asked for it" }).expect(200);
  expect(await stands()).toMatchObject({ allowed: true, changed: { why: "the team asked for it" } });

  const broken = vi.spyOn(storage, "getPermissionChanges").mockRejectedValue(new Error("the disk is gone"));
  expect(await stands()).toMatchObject({ allowed: false, changed: null });
  broken.mockRestore();
});
