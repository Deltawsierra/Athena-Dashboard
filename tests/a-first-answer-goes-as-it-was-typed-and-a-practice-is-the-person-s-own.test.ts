import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { storage } from "../server/storage-unified";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";

/**
 * The console's routes of a first answer and of the values from outside, against a stand-in with
 * answers recorded from the real routes on made-up data: a read comes back byte for byte, an answer
 * goes once and as it was typed, a round is given back by its own number, a refusal comes in the
 * backend's words, and this console keeps no line of a practice.
 */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
interface Held { path: string; status: number; body: any } // eslint-disable-line @typescript-eslint/no-explicit-any
const held = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "economics-first-answer.json"), "utf8")) as Record<string, Held>;
const READS = ["places", "guided", "answered", "outside", "practice", "starting"];
const here = (name: string) => held[name].path.replace(/\/$/, "");
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>;
const seen = () => backend.seen.filter((one) => one.path.includes("/economics/"));
const answer = (name: string) => backend.answer(held[name].path, held[name].status, "application/json", JSON.stringify(held[name].body));

beforeAll(async () => {
  backend = await economicsStandIn(READS.map((name) => ({ name, method: "GET", path: held[name].path, status: 200, content_type: "application/json", body: JSON.stringify(held[name].body) }) as never));
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  admin = await signIn(await makeApp());
  await signInToBackend(admin);
}, 60_000);
beforeEach(() => { backend.seen.length = 0; });
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("each read is asked as the person and passed on as it came, and what a newer value would change records nothing", async () => {
  for (const name of READS) {
    const res = await admin.get(`${here(name)}?tenant=all`);
    expect([res.status, res.text], name).toEqual([200, JSON.stringify(held[name].body)]);
    expect([seen().at(-1)!.path, seen().at(-1)!.query], name).toEqual([held[name].path, ""]);
    expect(seen().at(-1)!.bearer).toMatch(/^access-/);
  }
  answer("worth");
  expect((await admin.post(here("worth")).send({ figure: "pay.loss", seed: 7, policy: "standard_100k" })).text).toBe(JSON.stringify(held.worth.body));
});

it("a round is begun, answered, confirmed and run: each goes once and as it was typed", async () => {
  const begun = held.begun.body, round = here("answered");
  answer("begun");
  const start = { pack: begun.pack, template: begun.template, currency: "USD", title: begun.title, place: begun.place };
  expect((await admin.post(here("guided")).send(start)).body, "its own number, and not that of a part in it").toEqual({ recorded: true, number: begun.round });
  expect(JSON.parse(seen().at(-1)!.body)).toEqual(start);

  answer("answer-1");
  const typed = { question: "frequency", low: "0.1", high: "2", likeliest: "0.5", surprised_outside: true };
  expect((await admin.post(`${round}/answers`).send(typed)).status).toBe(201);
  expect(JSON.parse(seen().at(-1)!.body)).toEqual(typed);
  answer("narrow");
  expect((await admin.post(`${round}/answers`).send({ ...typed, surprised_outside: false })).body).toMatchObject({ code: "guided_range_too_narrow", said: expect.stringContaining("too narrow") });
  // A number that is not text, two kinds of answer at once and an open question with a figure are sent to nobody.
  const before = seen().length;
  for (const wrong of [{ ...typed, low: 0.1 }, { ...typed, not_known: "leave_open" }, { question: "frequency", not_known: "nought" }]) expect((await admin.post(`${round}/answers`).send(wrong)).status).toBe(400);
  expect(seen().length).toBe(before);

  answer("differs");
  const { digest } = held.answered.body.draft, { part, finding, scenario } = held.confirmed.body.confirmed;
  expect((await admin.post(`${round}/confirm`).send({ digest, part, finding })).body.code).toBe("guided_read_differs");
  answer("ran");
  const ran = await admin.post(`${here("guided").replace("/guided", "")}/scenarios/${scenario}/simulate`).send({ seed: 7, policy: "quick_10k" });
  expect(ran.body).toEqual({ recorded: true, number: held.ran.body.simulation.uuid });
});

it("a practice goes to the backend and leaves no line in this console", async () => {
  const given = Object.fromEntries(held.practice.body.questions.map((one: { id: string }) => [one.id, { low: "1", high: "2000" }]));
  const lines = async () => (await storage.getAllActivityLogs()).length;
  const before = await lines();
  answer("practised");
  const sent = await admin.post(here("practice")).send(given);
  expect([sent.status, sent.body]).toEqual([201, { recorded: true, number: null }]);
  expect(JSON.parse(seen().at(-1)!.body)).toEqual(given);
  expect(await lines()).toBe(before);
  expect((await admin.post(here("practice")).send({ moon: { low: "1", high: "2" } })).status).toBe(400);
});
