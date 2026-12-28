import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Express } from "express";

import { makeApp, signIn, TEST_ADMIN_PASSWORD } from "./helpers";
import { AROUND, BUILT, COMPANY, DAY, KEYS, PLANTED, REPLICA_ENV, replicaStandIn, type ReplicaStandIn } from "./helpers/replica-stand-in";

/**
 * The relay of what stands around a replica (server/replicas.ts): the way through a company goes to
 * an administrator by its own route and stands in no other answer, a blind copy's counts leave this
 * server for nobody even where the service sent them, and a paper arrives as it was made or not at all.
 */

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

it("only the referee reads the way, nobody reads a blind day's counts, and no paper changes on its way", async () => {
  const { storage } = await import("../server/storage-unified");
  await storage.createUser({ username: "member", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
  const [admin, member] = [await signIn(app), await signIn(app, "member")];
  const company = `/api/replicas/companies/${COMPANY}`;

  // Who may not build begins nothing, and who is no administrator opens nothing.
  for (const path of ["/api/replicas/companies", `${company}/walk`, `/api/replicas/${BUILT}/days`]) expect((await member.post(path).send({})).status, path).toBe(403);
  expect((await member.post(`${company}/key`).send({ why: "curious" })).status).toBe(403);
  expect((await admin.post(`${company}/key`).send({ why: " " })).status).toBe(400);
  expect(service.seen.filter((one) => [KEYS.referee, KEYS.build].includes(one.key ?? ""))).toEqual([]);

  // The copy is blind, and this stand-in sends its counts, its record and the way all the same.
  Object.assign(service, { blind: true, dayOver: true });
  const walk = await admin.post(`${company}/walk`);
  const day = await admin.get(`/api/replicas/${BUILT}/days/${DAY}`);
  expect([walk.status, day.body.day.counts, day.body.day.why_no_counts]).toEqual([202, null, AROUND.day_blind.day.why_no_counts]);
  const others = [walk, day, await admin.get(company), await admin.get("/api/replicas/companies"), await admin.get(`/api/replicas/jobs/${AROUND.walk.id}`), await admin.get(`/api/replicas/${BUILT}`), await admin.get("/api/logs")];
  expect(others.map((one) => one.status)).toEqual([202, 200, 200, 200, 200, 200, 200]);
  const told = others.map((one) => one.text).join("\n");
  for (const secret of [PLANTED, AROUND.company_key.key.way[0].name, AROUND.day_open.day.counts[0].says, ...Object.values(KEYS)]) expect(told).not.toContain(secret);

  const opened = await admin.post(`${company}/key`).send({ why: "the test is over" });
  expect([opened.status, opened.body.key.way.length, opened.headers["cache-control"]]).toEqual([200, 3, "no-store"]);
  expect(service.seen.at(-1)).toMatchObject({ key: KEYS.referee, body: { why: "the test is over" } });

  // A tenant is told of no yardstick, not even that there are some.
  expect((await admin.get("/api/replicas/yardsticks")).body).toEqual({ results: null });
  // A house key's numbers are for the house's own eyes: an administrator reads them, a member does not.
  service.house = true;
  expect((await admin.get("/api/replicas/yardsticks")).body.results).toHaveLength(AROUND.yardsticks.results.length);
  expect((await member.get("/api/replicas/yardsticks")).body).toEqual({ results: null });

  const paper = `/api/replicas/${BUILT}/papers/proof-pack.md`;
  const saved = await admin.get(paper);
  expect([saved.status, saved.headers["content-disposition"], saved.headers["x-content-digest"]])
    .toEqual([200, 'attachment; filename="replica-01234567-proof-pack.md"', `sha256:${createHash("sha256").update(saved.text).digest("hex")}`]);
  service.version = 2;
  expect((await admin.get(paper)).status, "changed on its way").toBe(502);
  expect((await admin.get(`/api/replicas/${BUILT}/papers/..%2Fkey`)).status).toBe(404);

  service.older = true;
  const older = [await admin.get("/api/replicas/companies"), await admin.get(company), await admin.post(`/api/replicas/${BUILT}/days`).send({}), await admin.get(`/api/replicas/${BUILT}/papers`), await admin.get("/api/replicas/yardsticks")];
  expect(older.map((one) => [one.status, one.body.code])).toEqual(older.map(() => [501, "older_service"]));
});
