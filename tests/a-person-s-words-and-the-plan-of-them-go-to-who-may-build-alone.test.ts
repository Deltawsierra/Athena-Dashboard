import { afterAll, beforeAll, expect, it } from "vitest";
import type { Express } from "express";

import { makeApp, signIn, TEST_ADMIN_PASSWORD } from "./helpers";
import { BUILT, KEYS, PROMPT, READ_BY_A_MODEL, REPLICA_ENV, replicaStandIn, type ReplicaStandIn } from "./helpers/replica-stand-in";

/** The prompt box's relay (server/replicas.ts): who may, what a yes is, and what an older service is said to be. */

let service: ReplicaStandIn;
let app: Express;
beforeAll(async () => {
  service = await replicaStandIn();
  Object.assign(process.env, REPLICA_ENV, { ATHENA_REPLICA_URL: service.url });
  app = await makeApp();
});
afterAll(async () => {
  await service.close();
  for (const name of [...Object.keys(REPLICA_ENV), "ATHENA_REPLICA_URL"]) delete process.env[name];
});

it("only who may build reads, plans, builds and takes away, and an older service is named as one", async () => {
  const { storage } = await import("../server/storage-unified");
  await storage.createUser({ username: "member", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
  const [admin, member] = [await signIn(app), await signIn(app, "member")];
  const { form } = PROMPT.read;

  for (const path of ["prompt/read", "prompt/plan", "prompt/build", "outside"]) expect((await member.post(`/api/replicas/${path}`).send({ text: "a shop", form })).status, path).toBe(403);
  expect((await member.delete(`/api/replicas/${BUILT}`)).status).toBe(403);
  expect(service.seen.filter((one) => one.key === KEYS.build), "nothing of it was sent").toEqual([]);
  // What a model read can name a weakness, as the words can.
  const asked = `/api/replicas/jobs/${READ_BY_A_MODEL}`;
  expect([(await member.get(asked)).body.result, (await admin.get(asked)).body.result?.reading.form]).toEqual([null, form]);

  const { plan } = (await admin.post("/api/replicas/prompt/plan").send({ form, seed: 5 })).body;
  expect((await admin.post("/api/replicas/prompt/build").send({ form, seed: 6, yes: plan.digest })).status, "the yes to another plan").toBe(409);
  const built = await admin.post("/api/replicas/prompt/build").send({ form, seed: 5, yes: plan.digest });
  expect([built.status, built.body.id, "key" in built.body]).toEqual([202, BUILT, false]);
  expect(JSON.stringify((await admin.get("/api/logs")).body)).not.toContain(plan.weakness.id);

  service.older = true;
  const older = [await admin.post("/api/replicas/prompt/read").send({ text: "a shop" }), await admin.delete(`/api/replicas/${BUILT}`)];
  for (const one of older) expect([one.status, one.body.code]).toEqual([501, "older_service"]);
});
