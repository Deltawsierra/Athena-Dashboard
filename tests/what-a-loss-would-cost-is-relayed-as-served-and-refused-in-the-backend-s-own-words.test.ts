import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import request from "supertest";

import { makeApp, signIn, signInToBackend, TEST_ADMIN_PASSWORD } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import { ANSWERS, AT, DESK, NO_ROUTE, REFUSALS, SCENARIO } from "./helpers/economics-exposure";

/**
 * The console's routes over what people state about losses (server/economics-stated.ts), against a
 * stand-in for Athena-Backend: each read comes back byte for byte; an amount goes on as the text
 * that was typed; a refusal comes back in the backend's own words; and who writes is its to say.
 */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
let backend: EconomicsStandIn;
let app: Awaited<ReturnType<typeof makeApp>>;
let admin: ReturnType<typeof request.agent>;
const asked = () => backend.seen.filter((one) => one.path.includes("/economics/"));

beforeAll(async () => {
  backend = await economicsStandIn(Object.entries(ANSWERS).map(([path, body]) => ({ name: path, method: "GET", path: `${path}/`, status: 200, content_type: "application/json", body: JSON.stringify(body) }) as never));
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
}, 60_000);
beforeEach(() => { backend.seen.length = 0; });
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("each part is read as the person and passed on as it came, and a backend without a route is said as one", async () => {
  for (const [path, body] of Object.entries(ANSWERS)) {
    const res = await admin.get(`${path}?tenant=all`);
    expect([res.status, res.text, res.headers["cache-control"]], path).toEqual([200, JSON.stringify(body), "no-store"]);
  }
  expect(asked().map((one) => `${one.path}${one.query}`)).toEqual(Object.keys(ANSWERS).map((path) => `${path}/`));
  for (const one of asked()) expect(one.bearer).toMatch(/^access-/);
  backend.answer(`${AT}/forecasts/`, 404, "text/html", "<h1>Not Found</h1>");
  const old = await admin.get(`${AT}/forecasts`);
  expect([old.status, old.body.code]).toEqual([404, NO_ROUTE.code]);
  expect(old.body.error).toContain("no such route at this backend version");
  expect((await request(app).get(`${AT}/losses`)).status).toBe(401);
  expect((await admin.get(`${AT}/scenarios/x/occurrence`)).status).toBe(400);
});

const number = "6305c338-93ae-4c8e-8d25-151d887a1629";
const line = { chance: "0.05", amount: "1500000.10", currency: "USD", measure: "before_insurance", why: "the board", from: "2027-01-01", scenario: SCENARIO };
const source = { kind: "invoice", said: "17" };
const WRITES: Array<[path: string, body: Record<string, unknown>]> = [
  [`${AT}/tolerance`, line], [`${AT}/tolerance/${number}/confirm`, {}], [`${AT}/losses/${number}/confirm`, {}], [`${AT}/forecasts/complete/${number}/confirm`, {}],
  [`${AT}/losses`, { kind: "legal", what: "letters", happened_on: "2026-05-01", state: "final", costs: [{ for: "letters", currency: "USD", source, exact: "41200.10" }], recovered: "unknown" }],
  [`${AT}/forecasts`, { scenario: SCENARIO, period: { from: "2027-01-01", length: "year" } }], [`${AT}/forecasts/${number}/complete`, { why: "the accounts are closed" }],
  [`${DESK}/sources/example-status/licence-reviews`, { state: "reviewed_allowed", words: "free to read", extract_limit: 200, reason: "read on Monday" }], [`${DESK}/sources/example-status/switch`, { on: false, reason: "not needed" }],
];

it("a write goes once with its amounts as typed, and comes back recorded with its number, refused in the backend's words, or not known", async () => {
  for (const [path, body] of WRITES) {
    backend.seen.length = 0;
    const answers: Array<[number, Record<string, unknown>, number, Record<string, unknown>]> = [
      [201, { uuid: number }, 201, { recorded: true, number }],
      [403, REFUSALS.second_person, 403, { code: "stated_second_person_required", said: "it is confirmed by a signed-in person other than the one who entered it" }],
      [503, { code: "economics_busy", detail: "The database was busy and nothing was recorded; send it again." }, 503, { code: "economics_busy", said: "The database was busy and nothing was recorded; send it again." }],
      [500, { detail: "a traceback" }, 503, { code: "outcome_unknown" }],
    ];
    for (const [status, answer, shown, holds] of answers) {
      backend.answer(`${path}/`, status, "application/json", JSON.stringify(answer));
      const res = await admin.post(path).send(body);
      expect(res.status, `${path} ${status}`).toBe(shown);
      expect(res.body, `${path} ${status}`).toMatchObject(holds);
      expect(res.text).not.toContain("traceback");
    }
    expect(asked().map((one) => [one.method, one.path, JSON.parse(one.body)])).toEqual(answers.map(() => ["POST", `${path}/`, body]));
  }
});

it("an amount that is a number, and a body this console would not write, send nothing; the desk's acts take an administrator", async () => {
  expect((await admin.post(`${AT}/tolerance`).send({ ...line, amount: 1500000.1 })).status).toBe(400);
  for (const [path, body] of WRITES) expect((await admin.post(path).send({ ...body, author: "user:1" })).status, path).toBe(400);
  const who = { username: "finance", password: `${TEST_ADMIN_PASSWORD}-finance` };
  await admin.post("/api/users").send({ ...who, role: "user" }).expect(201);
  const finance = request.agent(app);
  await finance.post("/api/auth/login").send(who).expect(200);
  for (const [path, body] of WRITES.slice(-2)) expect((await finance.post(path).send(body)).status, path).toBe(403);
  expect(asked()).toEqual([]);
  // Who may state a line is Athena-Backend's to say, and it is asked as that person.
  backend.answer(`${AT}/tolerance/`, 403, "application/json", JSON.stringify({ detail: "Lines are written by an admin or an analyst." }));
  expect((await finance.post(`${AT}/tolerance`).send(line)).body).toMatchObject({ backendStatus: 403, said: "Lines are written by an admin or an analyst." });
  expect(asked().map((one) => one.bearer.startsWith("access-"))).toEqual([true]);
});
