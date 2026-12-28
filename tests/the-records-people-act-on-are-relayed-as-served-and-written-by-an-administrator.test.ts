import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import request from "supertest";

import { makeApp, signIn, signInToBackend, TEST_ADMIN_PASSWORD } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import { ANSWERS, CARDS, DEPLOYMENT, PEOPLE, PROMISE } from "./helpers/deployment-records";

/**
 * The console's routes over the records people act on (server/deployment-records.ts), against a
 * stand-in for Athena-Backend: each read goes as the signed-in person and comes back byte for
 * byte; what the backend would refuse is refused here; and the three writes are an
 * administrator's alone, sent once, and said to be recorded only where the backend said so.
 */
const AT = `/api/assurance/deployments/${DEPLOYMENT}`;
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
let backend: EconomicsStandIn;
let app: Awaited<ReturnType<typeof makeApp>>;
let admin: ReturnType<typeof request.agent>;
const asked = () => backend.seen.filter((one) => one.path.startsWith(AT));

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

it("each record is read as the person and passed on as it came, uncached", async () => {
  for (const [path, body] of Object.entries(ANSWERS)) {
    const res = await admin.get(`${path}?tenant=all`);
    expect([res.status, res.text, res.headers["cache-control"]], path).toEqual([200, JSON.stringify(body), "no-store"]);
  }
  expect(asked().map((one) => `${one.path}${one.query}`)).toEqual(Object.keys(ANSWERS).map((path) => `${path}/`));
  for (const one of asked()) expect(one.bearer).toMatch(/^access-/);
});

it("a name or an offset the backend does not take, and a visitor, are refused here, and nothing is asked", async () => {
  for (const at of ["devices/..%2Fx/reports", "devices?key=Not%20One", "copy-tables/x", "fix-promises/x/looks", "people-counts?finding=x", "failure-cards?subject=x", "supplier-sheets?offset=-1"]) {
    expect((await admin.get(`${AT}/${at}`)).status, at).toBe(400);
  }
  expect((await request(app).get(`${AT}/devices`)).status).toBe(401);
  expect(asked()).toEqual([]);
});

const card = CARDS.failure_cards[1];
const WRITES: Array<[path: string, body: Record<string, unknown>, sent: Record<string, unknown>]> = [
  [`fix-promises/${PROMISE}/looks`, { looked_on: "2026-12-28", found: "not_out", saw: "Still 4.1", where: "their portal", look_again_on: "2027-01-05" }, { looked_on: "2026-12-28", found: "not_out", saw: "Still 4.1", where: "their portal", look_again_on: "2027-01-05" }],
  ["failure-cards", { subject: { kind: "finding", ref: card.subject.ref }, engineering_owner: "user:12", customer_owner: "user:15", failure_class: "authority", trigger: null, effect: "x", noticed_by: null, tested_by: [], supersedes: null },
    { subject: { kind: "finding", ref: card.subject.ref }, engineering_owner: "user:12", customer_owner: "user:15", failure_class: "authority", effect: "x", tested_by: [] }],
  ["people-counts", { finding: PEOPLE.people_counts[0].finding, count: { schema: "mythos.people-count/1" }, supersedes: PEOPLE.people_counts[0].content_digest, reason: "another export" },
    { finding: PEOPLE.people_counts[0].finding, count: { schema: "mythos.people-count/1" }, supersedes: PEOPLE.people_counts[0].content_digest, reason: "another export" }],
];

it("a write goes once, as the person, and is recorded, refused or not known as the backend answered", async () => {
  for (const [path, body, sent] of WRITES) {
    backend.seen.length = 0;
    for (const [status, code] of [[201, undefined], [400, "supersedes_not_head"], [500, "outcome_unknown"]] as const) {
      backend.answer(`${AT}/${path}/`, status, "application/json", JSON.stringify({ code, detail: "<b>words</b>", recorded: status === 201 }));
      const res = await admin.post(`${AT}/${path}`).send(body);
      expect([res.status, res.body.code], `${path} ${status}`).toEqual([status === 500 ? 503 : status, code]);
      expect(res.text).not.toContain("<b>");
    }
    expect(asked().map((one) => [one.method, one.path, JSON.parse(one.body)])).toEqual([1, 2, 3].map(() => ["POST", `${AT}/${path}/`, sent]));
  }
});

it("a person who is no administrator, and a body this console would not write, send nothing", async () => {
  const who = { username: "reader", password: `${TEST_ADMIN_PASSWORD}-reader` };
  await admin.post("/api/users").send({ ...who, role: "user" }).expect(201);
  const reader = request.agent(app);
  await reader.post("/api/auth/login").send(who).expect(200);
  for (const [path, body] of WRITES) {
    expect((await reader.post(`${AT}/${path}`).send(body)).status, path).toBe(403);
    expect((await admin.post(`${AT}/${path}`).send({ ...body, recorded_by: "user:1" })).status, path).toBe(400);
  }
  expect(asked()).toEqual([]);
});
