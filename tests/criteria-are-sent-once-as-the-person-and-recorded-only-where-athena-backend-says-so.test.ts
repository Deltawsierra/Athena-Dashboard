import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

import { criterionServed, type Criterion } from "@shared/acceptance-criteria";
import { makeApp, signIn, signInToBackend, TEST_ADMIN_PASSWORD } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import { recorded } from "./helpers/assurance-records";

/**
 * The criteria and the fixed lists through this console's server (server/assurance-records.ts),
 * over a stand-in that answers what Athena-Backend itself answered: the reads as its bytes and
 * as the person; the two writes sent once, as the person, in the form it takes, and said to be
 * recorded only where it answered that they were.
 */
const CRITERIA = recorded("criteria"), LISTS = recorded("lists");
const OF = `/api/assurance/deployments/${CRITERIA.deployment}`;
const written = CRITERIA.body("page-written").fixed_lists[0];
const ITEMS: Criterion[] = written.reading.items.map((one: { id: string; text: string; asks: string }) => criterionServed(one.id, one.text, one.asks));
const AGREE = `${OF}/fixed-lists/${written.uuid}/agreement`;
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));

let backend: EconomicsStandIn;
let admin: ReturnType<typeof request.agent>;
let app: Awaited<ReturnType<typeof makeApp>>;
let storage: typeof import("../server/storage-unified").storage;
const asked = () => backend.seen.filter((one) => /fixed-lists/.test(one.path));
const answers = (at: string, status: number, body: unknown) => backend.answer(at, status, "application/json", JSON.stringify(body));

beforeAll(async () => {
  backend = await economicsStandIn([...CRITERIA.exchanges, ...LISTS.exchanges].filter((one) => one.method === "GET"));
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  app = await makeApp();
  ({ storage } = await import("../server/storage-unified"));
  admin = await signIn(app);
  await signInToBackend(admin);
}, 60_000);
beforeEach(() => { backend.seen.length = 0; });
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

describe("the lists", () => {
  it("are passed on byte for byte, as the person, by purpose, and one version with what it reads", async () => {
    const page = await admin.get(`/api/assurance/deployments/${LISTS.deployment}/fixed-lists?purpose=checklist`);
    expect([page.status, page.text]).toEqual([200, LISTS.named("checklist").body]);
    const second = CRITERIA.body("answers-second").list.uuid;
    const one = await admin.get(`${OF}/fixed-lists/${second}/answers`);
    expect([one.status, one.text]).toEqual([200, CRITERIA.named("answers-second").body]);
    expect(asked().map((seen) => `${seen.method} ${seen.path}${seen.query}`)).toEqual([
      `GET /api/assurance/deployments/${LISTS.deployment}/fixed-lists/?purpose=checklist`, `GET ${OF}/fixed-lists/${second}/answers/`,
    ]);
    for (const seen of asked()) expect(seen.bearer).toMatch(/^access-/);
  });

  it("a purpose, an offset or a list the backend does not take is refused here", async () => {
    for (const at of [`${OF}/fixed-lists?purpose=all`, `${OF}/fixed-lists?purpose=checklist&purpose=checklist`, `${OF}/fixed-lists?offset=-1`, `${OF}/fixed-lists/not-a-uuid/answers`]) {
      expect((await admin.get(at)).status, at).toBe(400);
    }
    expect(asked()).toEqual([]);
  });
});

describe("criteria written here", () => {
  it("are sent once, in the form Athena-Backend took them in, and logged here", async () => {
    answers(`${OF}/fixed-lists/`, 201, { recorded: true });
    const res = await admin.post(`${OF}/acceptance-criteria`).send({ key: "pilot", items: ITEMS, supersedes: null });
    expect([res.status, res.body]).toEqual([201, { recorded: true }]);
    const sent = asked().filter((one) => one.method === "POST");
    expect(sent.map((one) => [one.path, JSON.parse(one.body)])).toEqual([[`${OF}/fixed-lists/`, (CRITERIA.named("written") as unknown as { sent: unknown }).sent]]);
    expect(sent[0].bearer).toMatch(/^access-/);
    await vi.waitFor(async () => expect((await storage.getAllActivityLogs(50)).some((one) => one.action === "acceptance_criteria_written")).toBe(true));
  });

  it("that Athena-Backend would refuse are refused here with why, and nothing is sent", async () => {
    for (const [change, why] of [[{ limit: "0" }, /no number of cases gives a bound of 0/], [{ id: "Not One" }, /its short name/], [{ text: "two\nlines" }, /one line/], [{ figure: "anything" }, /names no figure/], [{ minItems: 0 }, /fewest cases/]] as const) {
      const res = await admin.post(`${OF}/acceptance-criteria`).send({ key: "pilot", items: [{ ...ITEMS[0], ...change }], supersedes: null });
      expect([res.status, res.body.code]).toEqual([400, "refused_here"]);
      expect(res.body.error).toMatch(why);
    }
    for (const body of [{}, { key: "pilot", items: [], supersedes: null }, { key: "pilot", items: ITEMS, supersedes: "x" }, { key: "pilot", items: ITEMS, supersedes: null, release: "PASS" }]) {
      expect((await admin.post(`${OF}/acceptance-criteria`).send(body)).status).toBe(400);
    }
    expect(asked()).toEqual([]);
  });

  it("an agreement names the version by its digest; each answer is said for what it is", async () => {
    const agree = () => admin.post(AGREE).send({ criteria: written.content_digest });
    const at = `${OF}/fixed-lists/${written.uuid}/answers/`;
    for (const name of ["agreed", "refused-to-the-writer", "refused-agreed-already", "refused-superseded"]) {
      const real = CRITERIA.named(name) as unknown as { status: number; body: string; sent: unknown };
      answers(at, real.status, JSON.parse(real.body));
      backend.seen.length = 0;
      const res = await agree(), code = JSON.parse(real.body).code;
      expect([res.status, res.body.code, res.body.recorded], name).toEqual([real.status, code, real.status === 201 ? true : undefined]);
      expect(asked().map((one) => JSON.parse(one.body)), name).toEqual([real.sent]);
    }
    for (const [status, body] of [[500, { detail: "Server Error" }], [200, { recorded: true }]] as const) {
      answers(at, status, body);
      const res = await agree();
      expect([res.status, res.body.code, res.body.backendStatus]).toEqual([503, "outcome_unknown", status]);
    }
    expect((await admin.post(AGREE).send({ criteria: "sha256:x" })).status).toBe(400);
  });

  it("are an administrator's: nobody else sends either, and one who is not signed in is told so", async () => {
    await admin.post("/api/users").send({ username: "reader", password: `${TEST_ADMIN_PASSWORD}-reader`, role: "user" });
    const reader = await signIn(app, "reader", `${TEST_ADMIN_PASSWORD}-reader`);
    for (const [at, body] of [[`${OF}/acceptance-criteria`, { key: "pilot", items: ITEMS, supersedes: null }], [AGREE, { criteria: written.content_digest }]] as const) {
      expect((await reader.post(at).send(body)).status).toBe(403);
      expect((await request(app).post(at).send(body)).status).toBe(401);
    }
    expect(asked()).toEqual([]);
  });

  it("a line that cannot be written here does not make a recorded agreement a failure", async () => {
    answers(`${OF}/fixed-lists/${written.uuid}/answers/`, 201, { recorded: true });
    vi.spyOn(storage, "createActivityLog").mockRejectedValue(new Error("disk full"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await admin.post(AGREE).send({ criteria: written.content_digest })).status).toBe(201);
    vi.restoreAllMocks();
  });
});
