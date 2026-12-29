import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import held from "./fixtures/repair-plan-and-stages.json";

/**
 * The console's server between a page and the plan of a repair (server/repairs.ts): each read as the
 * person and as served, a page to print only as plain text, and the two writes sent once as the
 * person, whose right to them is Athena-Backend's to say.
 */
const D = held["repair-plans"].deployment, OF = `/api/assurance/deployments/${D}`, plan = held["repair-plans"].repair_plans[0];
const TEXT = `${OF}/repair-plans/${plan.uuid}/text`, ACTS = `${OF}/repair-plans/${plan.uuid}/acts`;
const NEXT = {
  finding: plan.finding, supersedes: plan.digest, why: "One more change.", changes: plan.changes, repairs_by: "user:3", answers_by: "user:4",
  before: [], access: [], attack: plan.two_tests.attack, ordinary_work: plan.two_tests.ordinary_work, way_back: plan.way_back,
};
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));

let backend: EconomicsStandIn;
let app: Awaited<ReturnType<typeof makeApp>>;
let admin: ReturnType<typeof request.agent>;
const seen = () => backend.seen.filter((one) => /repair-|stage-coverage/.test(one.path)).map((one) => `${one.method} ${one.path}${one.query}`);

beforeAll(async () => {
  const get = (path: string, body: string, content_type = "application/json") => ({ name: path, method: "GET", path: `${path}/`, status: 200, content_type, body });
  backend = await economicsStandIn([
    ...(["repair-plans", "repair-tries", "stage-coverage"] as const).map((name) => get(`${OF}/${name}`, JSON.stringify(held[name]))), get(TEXT, "Repair plan: <script>x</script>\n", "text/plain; charset=utf-8"),
  ] as never);
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
}, 60_000);
beforeEach(() => { backend.seen.length = 0; });
afterEach(() => { vi.restoreAllMocks(); });
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

describe("the plan of a repair and what was looked at", () => {
  it("are read as the person and passed on as served, with their own filters alone", async () => {
    for (const [at, name] of [[`repair-plans?finding=${plan.finding}&tenant=all`, "repair-plans"], ["repair-tries?offset=0", "repair-tries"], ["stage-coverage", "stage-coverage"]] as const) {
      const res = await admin.get(`${OF}/${at}`);
      expect([res.status, res.text]).toEqual([200, JSON.stringify(held[name])]);
    }
    expect(seen()).toEqual([`GET ${OF}/repair-plans/?finding=${plan.finding}`, `GET ${OF}/repair-tries/?offset=0`, `GET ${OF}/stage-coverage/`]);
    for (const one of backend.seen.filter((each) => each.path.includes("/repair-"))) expect(one.bearer).toMatch(/^access-/);
    for (const wrong of ["repair-plans?finding=x", "repair-plans?offset=-1", "repair-plans/not-a-uuid/text"]) expect((await admin.get(`${OF}/${wrong}`)).status, wrong).toBe(400);
  });

  it("a page to print is passed on as plain text and as nothing else", async () => {
    const page = await admin.get(TEXT);
    expect([page.status, page.headers["content-type"], page.headers["x-content-type-options"], page.text]).toEqual([200, "text/plain; charset=utf-8", "nosniff", "Repair plan: <script>x</script>\n"]);
    backend.answer(`${TEXT}/`, 200, "text/html", "<script>x</script>");
    const refused = await admin.get(TEXT);
    expect([refused.status, refused.body.code]).toEqual([502, "backend_not_text"]);
  });

  it("a version and a yes are each sent once, as the person, in the form the backend takes; a refusal comes back in its words", async () => {
    backend.answer(`${OF}/repair-plans/`, 201, "application/json", JSON.stringify({ recorded: true, repair_plan: { uuid: plan.uuid } }));
    const wrote = await admin.post(`${OF}/repair-plans`).send(NEXT);
    expect([wrote.status, wrote.body.recorded]).toEqual([201, true]);
    backend.answer(`${ACTS}/`, 409, "application/json", JSON.stringify({ code: "agreed_by_the_writer", detail: "agreed_by_the_writer: whoever wrote this version does not say yes to it" }));
    const yes = await admin.post(ACTS).send({ act: "approve", plan: plan.digest, said: null });
    expect([yes.status, yes.body.code, yes.body.said]).toEqual([409, "agreed_by_the_writer", "whoever wrote this version does not say yes to it"]);
    expect(seen()).toEqual([`POST ${OF}/repair-plans/`, `POST ${ACTS}/`]);
    for (const body of [{ ...NEXT, why: null }, { ...NEXT, changes: [] }, { ...NEXT, extra: 1 }, { ...NEXT, repairs_by: "dana" }]) expect((await admin.post(`${OF}/repair-plans`).send(body)).body.code).toBe("refused_here");
    for (const body of [{ act: "approve", item: 1, plan: plan.digest, said: null }, { act: "holds", plan: plan.digest, said: null }, { act: "approve", plan: "x", said: null }]) expect((await admin.post(ACTS).send(body)).body.code).toBe("refused_here");
    // No role of this console decides it: a member's yes goes under their own sign-in, and Athena-Backend's answer is what they get.
    const reader = request.agent(app);
    await admin.post("/api/users").send({ username: "reader.one", password: "a-Long-made-up-1", role: "user" }); // pragma: allowlist secret
    await reader.post("/api/auth/login").send({ username: "reader.one", password: "a-Long-made-up-1" }); // pragma: allowlist secret
    backend.answer(`${ACTS}/`, 403, "application/json", JSON.stringify({ detail: "Changing the assurance record requires an admin role." }));
    const theirs = await reader.post(ACTS).send({ act: "approve", plan: plan.digest, said: null });
    expect([theirs.status, theirs.body.said]).toEqual([403, "Changing the assurance record requires an admin role."]);
    expect(new Set(backend.seen.filter((one) => one.path === `${ACTS}/`).map((one) => one.bearer)).size).toBe(2);
    expect((await request(app).post(ACTS).send({ act: "approve", plan: plan.digest, said: null })).status).toBe(401);
    expect(seen()).toHaveLength(3);
  });
});
