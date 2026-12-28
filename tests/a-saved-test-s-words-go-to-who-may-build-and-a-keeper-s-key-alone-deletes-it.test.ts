import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Express } from "express";

import { makeApp, signIn, TEST_ADMIN_PASSWORD } from "./helpers";
import { KEYS, REPLICA_ENV } from "./helpers/replica-stand-in";

/** SAFETY: who reads what of a saved test, and who deletes one (server/saved-tests.ts). */

const ID = "5a".repeat(16), KEEPER = "stand-in-key-of-the-keeper", WORDS = "a shop where customers see each other's orders", PLANTED = "the-planted-one";
const TEST = { id: ID, name: "A shop", build: { form: { answers: {} }, sample: "shop-python", weakness: PLANTED, seed: 7, blind: false, words: WORDS }, test: { kind: "day", steps: null }, versions: [], hidden: [] };
let older = false;
let seen: Array<{ method?: string; path?: string; key: unknown }> = [];
const service = http.createServer((req, res) => {
  seen.push({ method: req.method, path: req.url, key: req.headers["x-minotaur-key"] });
  req.resume();
  const gone = req.method === "DELETE";
  res.writeHead(older ? 404 : 200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(older ? { error: "no replica or job of that id" } : gone ? { id: ID, deleted: true, versions: 1, results: 2, replicas_left: [] } : TEST));
});

let app: Express;
beforeEach(async () => {
  older = false;
  seen = [];
  await new Promise<void>((ready) => service.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, REPLICA_ENV, { ATHENA_REPLICA_URL: `http://127.0.0.1:${(service.address() as AddressInfo).port}`, ATHENA_REPLICA_KEEPER_KEY: KEEPER });
  vi.resetModules();
  app = await makeApp();
});
afterEach(async () => {
  service.closeAllConnections();
  await new Promise<void>((done) => service.close(() => done()));
  for (const name of [...Object.keys(REPLICA_ENV), "ATHENA_REPLICA_URL", "ATHENA_REPLICA_KEEPER_KEY"]) delete process.env[name];
});

it("the words and the weakness go to who may build alone, an administrator alone deletes, and an older service is said to be one", async () => {
  const { storage } = await import("../server/storage-unified");
  await storage.createUser({ username: "member", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
  const [admin, member] = [await signIn(app), await signIn(app, "member")];
  const at = `/api/replicas/saved/${ID}`;

  const whole = await admin.get(at);
  expect([whole.status, whole.body.build.words, whole.body.withheld, whole.body.why_not_delete]).toEqual([200, WORDS, false, null]);
  const cut = await member.get(at);
  expect([cut.status, cut.body.name, cut.body.withheld]).toEqual([200, "A shop", true]);
  for (const secret of [WORDS, PLANTED]) expect(cut.text).not.toContain(secret);

  const before = seen.length;
  const refused = [await member.get(`${at}/page`), await member.get(`${at}/file`), await member.post(`${at}/run`).send({}), await member.delete(at).send({ why: "x" })];
  expect(refused.map((one) => one.status)).toEqual([403, 403, 403, 403]);
  expect(seen.length, "none of them reached the service").toBe(before);

  expect((await admin.delete(at).send({ why: "it is over" })).status).toBe(200);
  expect(seen.filter((one) => one.key === KEEPER)).toEqual([{ method: "DELETE", path: `/replicas/saved/${ID}`, key: KEEPER }]);
  expect(seen.some((one) => one.key === KEYS.referee || one.key === KEYS.stop)).toBe(false);

  older = true;
  const old = await admin.get("/api/replicas/saved");
  expect([old.status, old.body.error]).toEqual([501, expect.stringContaining("older version")]);
});
