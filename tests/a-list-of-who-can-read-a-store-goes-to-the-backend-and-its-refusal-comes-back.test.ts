import { afterAll, beforeAll, expect, it, vi } from "vitest";
import request from "supertest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";

/** The console's server for lists of who can read a store (server/trace-stores.ts). */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const D = "00000000-0000-4000-8000-00000000d001";
const AT = `/api/assurance/deployments/${D}/trace-stores`, THERE = `/api/assurance/deployments/${D}/trace-stores/`;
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

it("sends an administrator's list once as the backend's form, and leaves a pasted key out of its answer, its output and its log", async () => {
  const key = ["sk", "live", "0000111122223333"].join("-"); // pragma: allowlist secret
  const written = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
  // Larger than the 100 KiB every other body of this console is held to.
  const file = `kind,id\nservice_key,${key}\n${"person,somebody\n".repeat(8000)}`;
  const body = { said: { store: "a-store", product: "langfuse", logs: key }, file };
  backend.answer(THERE, 400, "application/json", JSON.stringify({ code: "looks_like_a_secret", detail: "looks_like_a_secret: row 1: id looks like a key", recorded: false }));
  const got = await admin.post(AT).send(body);
  expect([got.status, got.body.code, got.body.said]).toEqual([400, "looks_like_a_secret", "row 1: id looks like a key"]);
  const went = String(backend.seen.at(-1)!.body);
  expect(went).toContain('name="said"');
  expect(went).toContain(`name="file"; filename="who.csv"\r\nContent-Type: text/csv\r\n\r\n${file}\r\n--`);
  const log = await admin.get("/api/logs");
  expect(log.status).toBe(200);
  for (const where of [got.text, log.text, JSON.stringify(written.flatMap((spy) => spy.mock.calls))]) expect(where).not.toContain(key);
  const sent = backend.seen.length;
  expect((await member.post(AT).send(body)).status).toBe(403);
  expect((await member.post(`/api/assurance/deployments/${D}/trace-store-findings`)).status).toBe(403);
  expect(backend.seen).toHaveLength(sent);
});

it("passes on what making the findings made, whole", async () => {
  const gone = Array.from({ length: 12 }, (_, i) => ({ finding: D, title: `A link to what the AI was asked opens without signing in: store-${i}` }));
  const made = { recorded: true, created: 3, updated: 0, settled_by_a_person: 0, no_longer_shown: gone };
  backend.answer(`/api/assurance/deployments/${D}/trace-store-findings/`, 200, "application/json", JSON.stringify(made));
  const got = await admin.post(`/api/assurance/deployments/${D}/trace-store-findings`);
  expect([got.status, got.body.answer]).toEqual([201, made]);
});
