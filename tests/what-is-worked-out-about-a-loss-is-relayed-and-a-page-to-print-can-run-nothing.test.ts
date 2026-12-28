import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";

/**
 * The console's routes over what Athena-Backend works out about a loss, against a stand-in with
 * answers recorded from the real routes on made-up data: each comes back byte for byte and is asked
 * with its own parameters alone; a page to print comes under a policy that lets nothing in it run;
 * and a write goes as it was sent, once, with the refusal in the backend's own words.
 */
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
interface Held { path: string; status: number; body: any } // eslint-disable-line @typescript-eslint/no-explicit-any
const held = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "economics-answers.json"), "utf8")) as Record<string, Held>;
const READS = ["changes", "paths", "concerns", "company", "learning-nine", "together", "report-board", "report-eu-ict-costs", "report-us-materiality", "report-insurer"];
/** The address this console serves it at: the backend's, without the last stroke of its path. */
const here = (one: Held) => one.path.replace(/\/(?=\?|$)/, "");
const at = (one: Held) => one.path.split("?")[0];
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>;
const seen = () => backend.seen.filter((one) => one.path.includes("/economics/"));

beforeAll(async () => {
  backend = await economicsStandIn(READS.map((name) => ({ name, method: "GET", path: at(held[name]), status: 200, content_type: "application/json", body: JSON.stringify(held[name].body) }) as never));
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  const app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
}, 60_000);
beforeEach(() => { backend.seen.length = 0; });
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("each answer is asked as the person, with its own parameters alone, and passed on as it came", async () => {
  for (const name of READS) {
    const one = held[name], asked = here(one), res = await admin.get(`${asked}${asked.includes("?") ? "&" : "?"}tenant=all`);
    expect([res.status, res.text], name).toEqual([200, JSON.stringify(one.body)]);
    const sent = seen().at(-1)!;
    expect(sent.path, name).toBe(at(one));
    expect([...new URLSearchParams(sent.query)], name).toEqual([...new URLSearchParams(one.path.split("?")[1] ?? "")]);
    expect(sent.bearer).toMatch(/^access-/);
  }
  // More time for a comparison is the same read at the backend; a question draws and records nothing.
  expect((await admin.post(here(held.changes)).send({})).text).toBe(JSON.stringify(held.changes.body));
  expect(seen().at(-1)!.method).toBe("GET");
  backend.answer(at(held.measure), 200, "application/json", JSON.stringify(held.measure.body));
  expect((await admin.post(here(held.measure)).send({ seed: 7, policy: "quick_10k" })).text).toBe(JSON.stringify(held.measure.body));
  backend.answer(at(held.changes), 503, "application/json", JSON.stringify({ code: "time_over_budget", detail: "x" }));
  expect((await admin.get(here(held.changes))).body.code).toBe("time_over_budget");
  const before = seen().length;
  for (const wrong of [`${here(held.changes)}?since=yesterday`, `${here(held["report-board"])}x`, `${here(held.concerns).split("?")[0]}?days=0`]) expect((await admin.get(wrong)).status, wrong).toBe(400);
  expect(seen().length).toBe(before);
});

it("a page to print is shown or saved as the backend made it, and nothing in it can run", async () => {
  const board = at(held["report-board"]), page = `${here(held["report-board"])}/page`, html = String(held["board-page"].body);
  backend.answer(board, 200, "text/html; charset=utf-8", html);
  const shown = await admin.get(page);
  expect([shown.status, shown.text]).toEqual([200, html]);
  expect(new URLSearchParams(seen().at(-1)!.query).get("output")).toBe("html");
  expect(shown.headers["content-type"]).toBe("text/html; charset=utf-8");
  const policy = String(shown.headers["content-security-policy"]);
  expect(policy).toContain("default-src 'none'");
  expect(policy).toMatch(/(^|; )sandbox$/);
  expect(policy).not.toMatch(/script|allow-/);
  expect(shown.headers["content-disposition"]).toBe("inline");
  expect((await admin.get(`${page}?download=1`)).headers["content-disposition"]).toMatch(/^attachment; filename="board-[0-9a-f]{8}\.html"$/);
  // What is not a page is never served as one, and a refusal is JSON with its words.
  backend.answer(board, 200, "application/json", "{}");
  expect((await admin.get(page)).body.code).toBe("backend_not_a_page");
  backend.answer(board, 404, "application/json", "{}");
  expect((await admin.get(page)).body.code).toBe("not_served");
});

it("a decision and a figure of several systems go once and as they were sent, and a refusal comes back in its own words", async () => {
  const learning = here(held["learning-nine"]).split("?")[0], { proposals: [proposal] } = held["learning-nine"].body, decision = { figure: proposal.figure, choice: "taken", because: "nine of them are on record", digest: proposal.digest, from: "2025-01-01", to: "2025-12-31", watched_because: "the ledger was closed" };
  backend.answer(`${learning}/`, 201, "application/json", JSON.stringify(held["learning-taken"].body));
  const taken = await admin.post(learning).send(decision);
  expect([taken.status, taken.body]).toEqual([201, { recorded: true, number: held["learning-taken"].body.uuid }]);
  expect(JSON.parse(seen().at(-1)!.body)).toEqual(decision);
  backend.answer(`${learning}/`, held["learning-differs"].status, "application/json", JSON.stringify(held["learning-differs"].body));
  expect((await admin.post(learning).send(decision)).body).toMatchObject({ code: "learning_differs", said: expect.stringContaining("not what was read") });
  // A takeover without a reason, or without the digest of what was read, is sent to nobody.
  const before = seen().length;
  for (const wrong of [{ ...decision, because: " " }, { ...decision, digest: undefined }]) expect((await admin.post(learning).send(wrong)).status).toBe(400);
  expect(seen().length).toBe(before);

  const company = here(held.company), total = held["company-own"].path.split("/").at(-3)!, said = held.company.body.totals[0].said, asked = { scenarios: said.scenarios, why: said.why, currency: said.currency, seed: 7, policy: "standard_100k" };
  backend.answer(`${company}/`, 200, "application/json", JSON.stringify(held.company.body.totals[0]));
  expect((await admin.post(company).send(asked)).status, "the very same is on record already").toBe(201);
  backend.answer(`${company}/${total}/confirm/`, 403, "application/json", JSON.stringify(held["company-own"].body));
  expect((await admin.post(`${company}/${total}/confirm`).send({ digest: held.company.body.totals[0].digest })).body.code).toBe("stated_second_person_required");
});
