import { afterAll, beforeAll, expect, it } from "vitest";
import request from "supertest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";

/** The console's server for counted orders (server/own-orders.ts): who may, what goes on, and what a refusal reads. */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const D = "00000000-0000-4000-8000-00000000d001", O = "00000000-0000-4000-8000-00000000a001";
const AT = `/api/assurance/deployments/${D}/outages/${O}/orders`;
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>, member: ReturnType<typeof request.agent>;

beforeAll(async () => {
  backend = await economicsStandIn([]);
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc", ATHENA_FAILSAFE_PASSWORD: "made-up-for-a-test" }); // pragma: allowlist secret
  const app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
  await admin.post("/api/users").send({ username: "member.one", password: "a-Long-made-up-1", role: "user" }); // pragma: allowlist secret
  member = request.agent(app);
  await member.post("/api/auth/login").send({ username: "member.one", password: "a-Long-made-up-1" }); // pragma: allowlist secret
}, 60_000);
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("sends an administrator's file once, larger than other bodies, and passes the backend's line on", async () => {
  // Larger than the 100 KiB every other body of this console is held to.
  const file = `time,route,count\n${"2026-12-01T09:00,fallback,6\n".repeat(6000)}`;
  const body = { said: { time_zone: "Europe/Berlin", why: "Counted.", supersedes: `sha256:${"0".repeat(64)}` }, file };
  const path = `/api/assurance/deployments/${D}/outages/${O}/orders/`;
  backend.answer(path, 201, "application/json", "{}");
  expect((await admin.post(AT).send(body)).status).toBe(201);
  const went = String(backend.seen.at(-1)!.body);
  expect(went).toContain('name="said"');
  expect(went).toContain(`name="file"; filename="orders.csv"\r\nContent-Type: text/csv\r\n\r\n${file}\r\n--`);
  const sent = backend.seen.length;
  expect((await member.post(AT).send({ ...body, file: "time,route,count\n" })).status).toBe(403);
  expect((await admin.post(AT).send({ ...body, file: "x".repeat(1024 * 1024 + 1) })).body.code).toBe("refused_here");
  expect(backend.seen).toHaveLength(sent);
  for (const [status, code, said] of [[400, "orders_malformed", "line 3: it has not one value for each column"], [409, "supersedes_not_head", "read it again"], [413, "report_too_large", "a file is at most 1048576 bytes"]] as const) {
    backend.answer(path, status, "application/json", JSON.stringify({ code, detail: `${code}: ${said}`, recorded: false }));
    const got = await admin.post(AT).send(body);
    expect([got.status, got.body.code, got.body.said]).toEqual([status, code, said]);
  }
});

it("states a new outage once as written, for an administrator, and answers its number", async () => {
  const path = `/api/assurance/deployments/${D}/outages/`, at = `/api/assurance/deployments/${D}/outages`;
  const body = { document: { system: "Orders", began_at: "2026-12-01T09:20:00+01:00", ended_at: null, source: "The log.", counts: [] } };
  backend.answer(path, 201, "application/json", JSON.stringify({ recorded: true, entry: D, outage: { outage: O } }));
  expect((await admin.post(at).send(body)).body).toEqual({ recorded: true, number: O });
  expect(JSON.parse(String(backend.seen.at(-1)!.body))).toEqual(body);
  const next = { ...body, outage: O, supersedes: `sha256:${"0".repeat(64)}`, why: "It ended." };
  expect((await admin.post(at).send(next)).status).toBe(201);
  expect(JSON.parse(String(backend.seen.at(-1)!.body))).toEqual(next);
  const sent = backend.seen.length;
  expect((await member.post(at).send(body)).status).toBe(403);
  expect((await admin.post(at).send({ ...body, outage: O })).body.code).toBe("refused_here");
  expect(backend.seen).toHaveLength(sent);
});
