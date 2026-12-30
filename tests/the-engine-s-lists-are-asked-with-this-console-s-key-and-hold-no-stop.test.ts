import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

import * as engine from "../server/engine";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import { KEPT, LISTS } from "./helpers/engine-lists";
import { KEPT_FOR_ALL_REFUSED } from "@shared/engine-lists";
import held from "./fixtures/back-to-service.json";

/**
 * The console's server between the pages and the engine's own lists (server/engine-lists.ts), and between
 * a page and an incident's way back (server/recoveries.ts): who may read and change what, a write in the
 * signed-in person's name and never in one a page sent, four ways of not knowing, and a scan's Stop that
 * goes while every list hangs.
 */
const KEY = "stand-in-operator-key"; // pragma: allowlist secret
const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const seen: Array<{ line: string; key: unknown; body: string }> = [];
let say: (line: string) => [status: number, body: unknown] | "hang" = () => [404, { detail: "Not Found" }];
const stub = http.createServer((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; }).on("end", () => {
    const line = `${req.method} ${req.url}`, stop = /^POST \/api\/scans\/[^/]+\/abort$/.test(line);
    seen.push({ line, key: req.headers["x-api-key"], body });
    const said = stop ? [200, { run_id: "run-1", state: "stopping" }] as const : say(line);
    if (said === "hang") return;
    res.writeHead(said[0], { "Content-Type": "application/json" }).end(typeof said[1] === "string" ? said[1] : JSON.stringify(said[1]));
  });
});
let backend: EconomicsStandIn, app: Awaited<ReturnType<typeof makeApp>>, admin: ReturnType<typeof request.agent>, member: ReturnType<typeof request.agent>;
const D = held.recoveries.deployment, OF = `/api/assurance/deployments/${D}`, FINDING = held.recoveries.recoveries[0].finding;

beforeAll(async () => {
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
  backend = await economicsStandIn([{ name: "recoveries", method: "GET", path: `${OF}/recoveries/`, status: 200, content_type: "application/json", body: JSON.stringify(held.recoveries) }] as never);
  Object.assign(process.env, { ATHENA_ENGINE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: KEY, ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
  await admin.post("/api/users").send({ username: "member.one", password: "a-Long-made-up-1", role: "user" }); // pragma: allowlist secret
  member = request.agent(app);
  await member.post("/api/auth/login").send({ username: "member.one", password: "a-Long-made-up-1" }); // pragma: allowlist secret
}, 60_000);
beforeEach(() => { seen.length = 0; backend.seen.length = 0; });
afterAll(async () => {
  stub.closeAllConnections();
  await new Promise((done) => stub.close(done));
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

describe("the engine's own lists", () => {
  it("are passed on as answered; a member reads what is kept and no list about people, and changes nothing", async () => {
    say = (line) => [200, line.endsWith("/kept") ? KEPT : LISTS[line.split("/api/")[1] as keyof typeof LISTS]];
    for (const name of ["kept", "value-sources", "ai-routes", "exposed-persons", "assistant-reach"]) expect((await admin.get(`/api/engine/${name}`)).body.answer, name).toEqual(name === "kept" ? KEPT : LISTS[name as keyof typeof LISTS]);
    expect(new Set(seen.map((one) => one.key))).toEqual(new Set([KEY]));
    const asked = seen.length;
    for (const name of ["value-sources", "exposed-persons", "assistant-reach"]) expect((await member.get(`/api/engine/${name}`)).status, name).toBe(403);
    expect((await member.post("/api/engine/kept").send({ kind: "value_sources", rule: "keep", days: 30 })).status).toBe(403);
    expect((await member.post("/api/engine/exposed-persons/7/taken-up").send({})).status).toBe(403);
    expect(seen).toHaveLength(asked);
    expect((await member.get("/api/engine/kept")).status).toBe(200);
  });

  it("a change goes once and in the signed-in person's name; a refusal is the engine's, and no answer is not known", async () => {
    say = () => [201, {}];
    expect((await admin.post("/api/engine/kept").send({ kind: "gateway_records", rule: "shorten", days: 30 })).status).toBe(201);
    expect((await admin.post("/api/engine/exposed-persons/7/taken-up").send({ by: "somebody else" })).status).toBe(201);
    const by = JSON.parse(seen[0].body).by as string;
    expect(seen.map((one) => [one.line, JSON.parse(one.body)])).toEqual([["POST /api/kept", { kind: "gateway_records", rule: "shorten", days: 30, by }], ["POST /api/exposed-persons/7/taken-up", { by }]]);
    expect(by).not.toBe("");
    for (const body of [{ kind: "x", rule: "keep", days: 30 }, { kind: "value_sources", rule: "keep", days: 6 }, { kind: "value_sources", rule: "keep", days: 30, by: "x" }]) expect((await admin.post("/api/engine/kept").send(body)).status).toBe(400);
    say = () => [422, { detail: "exposed_person_notices takes only: keep, shorten." }];
    const refused = await admin.post("/api/engine/kept").send({ kind: "exposed_person_notices", rule: "do not write", days: 30 });
    expect([refused.status, refused.body.error]).toEqual([409, "Nothing was recorded: the engine refused it, in its own words: “exposed_person_notices takes only: keep, shorten.”"]);
    // How long a handed-in file stays is no single customer's: the engine turns down a key that belongs to one.
    say = () => [403, { detail: "a file that was handed in runs for every tenant of this engine" }];
    const forAll = await admin.post("/api/engine/kept").send({ kind: "files_waiting", rule: "keep", days: 30 });
    expect([forAll.status, forAll.body.error]).toEqual([409, KEPT_FOR_ALL_REFUSED]);
    say = () => [500, "x"];
    expect((await admin.post("/api/engine/kept").send({ kind: "value_sources", rule: "keep", days: 30 })).body.code).toBe("engine_outcome_unknown");
  });

  it("an older engine, a refused key and an answer that is none are three things, and none is an empty list", async () => {
    for (const [answer, code] of [[[404, { detail: "Not Found" }], "engine_not_served"], [[403, {}], "engine_refused_key"], [[200, { kinds: null }], "engine_unreadable"], [[200, "x"], "engine_unreadable"]] as const) {
      say = () => answer as [number, unknown];
      const read = await admin.get("/api/engine/kept");
      expect([read.status, read.body.code, read.body.answer]).toEqual([502, code, undefined]);
    }
  });

  it("a scan's Stop goes while every list and a change hang", async () => {
    say = () => "hang";
    const open = ["kept", "value-sources", "ai-routes", "exposed-persons", "assistant-reach"].map((name) => engine.ownList(`/api/${name}`, name).catch(() => null));
    open.push(engine.ownList("/api/kept", "a change", { days: 30 }).catch(() => null));
    await vi.waitFor(() => expect(seen).toHaveLength(6));
    const first = await Promise.race([engine.abortRun("run-1").then((one) => one.accepted), ...open.map((one) => one.then(() => "a list ended first"))]);
    expect(first).toBe(true);
    stub.closeAllConnections();
    await Promise.all(open);
  });
});

describe("the way back to service", () => {
  it("is read as the person and as served; a word, an acceptance and who does a retest are each sent once in the backend's form", async () => {
    expect((await admin.get(`${OF}/recoveries?finding=${FINDING}&tenant=all`)).text).toBe(JSON.stringify(held.recoveries));
    const word = { finding: FINDING, part: "service", says: "not_back", why: "The pump stopped again.", supersedes: null, document: null, rests_on: null, owner: null };
    const accept = { act: "accept_gate", subject: "preservation", why: "x", until: "2027-01-11T23:59:59Z" }, owner = { owed: "result", ref: FINDING, owner: "user:4", due_on: "2027-01-02", why: null };
    for (const [path, body] of [["recoveries", word], [`recoveries/${FINDING}/acts`, accept], ["result-parts/owners", owner]] as const) {
      backend.answer(`${OF}/${path}/`, 201, "application/json", JSON.stringify({ recorded: true }));
      expect((await admin.post(`${OF}/${path}`).send(body)).status, path).toBe(201);
    }
    backend.answer(`${OF}/recoveries/`, 409, "application/json", JSON.stringify({ code: "gates_not_open", detail: "gates_not_open: gate 2 is not known", recorded: false }));
    const refused = await admin.post(`${OF}/recoveries`).send({ ...word, says: "back", why: null, owner: "user:1" });
    expect([refused.status, refused.body.code, refused.body.said]).toEqual([409, "gates_not_open", "gate 2 is not known"]);
    const asked = backend.seen.filter((one) => /recoveries|result-parts/.test(one.path));
    expect(asked.map((one) => `${one.method} ${one.path}${one.query}`)).toEqual([`GET ${OF}/recoveries/?finding=${FINDING}`, `POST ${OF}/recoveries/`, `POST ${OF}/recoveries/${FINDING}/acts/`, `POST ${OF}/result-parts/owners/`, `POST ${OF}/recoveries/`]);
    for (const one of asked) expect(one.bearer).toMatch(/^access-/);
    for (const body of [{ ...word, part: "x" }, { ...word, extra: 1 }, { ...word, owner: "dana" }]) expect((await admin.post(`${OF}/recoveries`).send(body)).body.code).toBe("refused_here");
  });
});
