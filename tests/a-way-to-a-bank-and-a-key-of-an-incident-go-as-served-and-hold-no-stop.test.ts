import { afterAll, beforeAll, expect, it, vi } from "vitest";
import request from "supertest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import held from "./fixtures/ways-to-a-bank-and-keys.json";

/**
 * The console's server for the ways to a bank (server/money-ways.ts), the keys of an incident
 * (server/incident-questions.ts) and the signed results (server/handovers.ts): read as served and as the person, a word
 * sent once in its form with nothing of its document in this console's own log, and a refusal passed on in its words.
 */
const D = "11111111-2222-4333-8444-555555555555", OF = `/api/assurance/deployments/${D}`, HEAD = `sha256:${"a".repeat(64)}`;
const RESULTS = { results: [], recorded_count: 0 }, way = held.money_ways.ways[0], key = held.incident_keys.keys[0];
const LISTS = [["money-ways", held.money_ways], ["incident-keys", held.incident_keys], ["achilles-scan-results", RESULTS]] as const;
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const, saved = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>;

beforeAll(async () => {
  backend = await economicsStandIn(LISTS.map(([name, body]) => ({ name, method: "GET", path: `${OF}/${name}/`, status: 200, content_type: "application/json", body: JSON.stringify(body) })) as never);
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in" }); // pragma: allowlist secret
  admin = await signIn(await makeApp());
  await signInToBackend(admin);
}, 60_000);
afterAll(async () => {
  (await import("../server/product-stops"))._haltForTests();
  await backend.close();
  for (const name of ENV) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
});

it("reads as served, and sends each word once, as the person, with its document out of this console's log", async () => {
  for (const [name, body] of LISTS) expect((await admin.get(`${OF}/${name}${name === "achilles-scan-results" ? "" : "?offset=0"}`)).text, name).toBe(JSON.stringify(body));
  expect((await admin.get(`${OF}/incident-keys?finding=other`)).status).toBe(400);
  const noted = vi.spyOn((await import("../server/storage-unified")).storage, "createActivityLog");
  const said = [
    ["money-ways", { says: "there", document: { name: "Vendor payouts", pays_from: "the operating account" } }], ["money-ways", { way: way.ref, says: "gone", supersedes: HEAD, why: "The line was closed" }],
    ["dependents", { subject: key.ref, part: "issuer_answer", says: "refused", document: { came_back: "401" }, supersedes: HEAD, why: "Tried again" }], ["dependents", { subject: key.ref, part: "our_side", says: "done", document: { did: "replaced" } }],
    ["dependents", { subject: key.ref, part: "in_an_incident", says: "named", document: { incidents: [] } }],
  ] as const;
  for (const [list, body] of said) {
    backend.answer(`${OF}/${list}/`, 201, "application/json", "{}");
    expect((await admin.post(`${OF}/${list}`).send(body)).status).toBe(201);
    const last = backend.seen.at(-1)!;
    expect([`${last.method} ${last.path}`, JSON.parse(String(last.body))]).toEqual([`POST ${OF}/${list}/`, body]);
    expect(last.bearer).toMatch(/^access-/);
  }
  expect(JSON.stringify(noted.mock.calls)).not.toMatch(/operating account|came_back|The line was closed/);
  const sent = backend.seen.length;
  for (const body of [{ says: "gone", why: "x" }, { ...said[1][1], approved: "approved_outside" }, { way: way.ref, says: "there", document: {} }]) expect((await admin.post(`${OF}/money-ways`).send(body)).body.code).toBe("refused_here");
  expect(backend.seen).toHaveLength(sent);
  backend.answer(`${OF}/money-ways/`, 400, "application/json", JSON.stringify({ code: "looks_like_an_account", detail: "pays_from looks as if it holds the number of an account", recorded: false }));
  expect((await admin.post(`${OF}/money-ways`).send(said[0][1])).body).toMatchObject({ code: "looks_like_an_account", backendStatus: 400, said: "pays_from looks as if it holds the number of an account" });
});
