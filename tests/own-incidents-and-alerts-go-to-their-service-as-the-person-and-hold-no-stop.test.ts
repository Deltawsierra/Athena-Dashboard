import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import request from "supertest";

import * as engine from "../server/engine";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import held from "./fixtures/own-incidents-and-alerts.json";

/**
 * The console's server between the pages and Athena-Backend (server/own-incidents.ts) and the engine's table of
 * alerts, its two questions and the logs that came in (server/engine-lists.ts): what is read and written as whom,
 * and a scan's Stop that goes while all of them hang.
 */
const KEY = "stand-in-operator-key"; // pragma: allowlist secret
const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const seen: Array<{ line: string; body: string }> = [];
let say: (line: string) => [status: number, body: unknown] | "hang" = () => [404, {}];
const stub = http.createServer((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; }).on("end", () => {
    const line = `${req.method} ${req.url}`;
    seen.push({ line, body });
    const said = /\/abort$/.test(line) ? [200, { run_id: "run-1", state: "stopping" }] as const : say(line);
    if (said !== "hang") res.writeHead(said[0], { "Content-Type": "application/json" }).end(JSON.stringify(said[1]));
  });
});
const D = held.deployment, OF = `/api/assurance/deployments/${D}`, OWN = held.own.incidents[0].incident, subject = { kind: "own_incident", ref: OWN };
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>, member: ReturnType<typeof request.agent>;

beforeAll(async () => {
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
  backend = await economicsStandIn([["own-incidents", held.own], ["attributions", held.attributions], ["connections", held.connections]].map(([name, body]) =>
    ({ name, method: "GET", path: `${OF}/${name}/`, status: 200, content_type: "application/json", body: JSON.stringify(body) })) as never);
  Object.assign(process.env, { ATHENA_ENGINE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: KEY, ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  const app = await makeApp();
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

it("reads as served and as the person, sends each word once in the backend's form, and passes on its refusal", async () => {
  expect((await admin.get(`${OF}/own-incidents?offset=5&tenant=all`)).text).toBe(JSON.stringify(held.own));
  expect((await admin.get(`${OF}/attributions?own_incident=${OWN}`)).text).toBe(JSON.stringify(held.attributions));
  expect((await admin.get(`${OF}/connections`)).text).toBe(JSON.stringify(held.connections));
  const stage = { incident: OWN, part: "seen", says: "not_known", why: "Nobody looked.", supersedes: null }, named = { subject, step: "person", says: "named", value: "Example Person", evidence: [{ needs: "authority", kind: "elsewhere", ref: "x" }], why: "", supersedes: null };
  const { supersedes: _none, ...sentStage } = stage, { why: _why, supersedes: _s, ...sentNamed } = named, yes = { subject, to: "name_a_person", why: "x", until: "2027-01-11T10:00:00.000Z" }, choice = { route: "detection:cve-email", method: "POST", choice: "wait", why: "x" };
  for (const [at, there, body, sent] of [[`${OF}/own-incidents`, `${OF}/own-incidents/`, stage, sentStage], [`${OF}/attributions/yes`, `${OF}/attributions/yes/`, yes, yes], ["/api/assurance/gateway/routes", "/api/audit/gateway/routes/", choice, choice]] as const) {
    backend.answer(there, 201, "application/json", "{}");
    expect((await admin.post(at).send(body)).status, at).toBe(201);
    const last = backend.seen.at(-1)!;
    expect([`${last.method} ${last.path}`, JSON.parse(String(last.body))]).toEqual([`POST ${there}`, sent]);
    expect(last.bearer).toMatch(/^access-/);
  }
  backend.answer(`${OF}/attributions/`, 409, "application/json", JSON.stringify({ code: "yes_missing", detail: "Nothing was stored", recorded: false }));
  const refused = await admin.post(`${OF}/attributions`).send(named);
  expect([refused.status, refused.body.code, JSON.parse(String(backend.seen.at(-1)!.body))]).toEqual([409, "yes_missing", sentNamed]);
  const asked = backend.seen.length;
  for (const body of [{ ...stage, says: "reached" }, { ...stage, part: "x" }]) expect((await admin.post(`${OF}/own-incidents`).send(body)).body.code).toBe("refused_here");
  expect((await admin.post(`${OF}/attributions`).send({ ...named, says: "not_known" })).body.code).toBe("refused_here");
  expect(backend.seen).toHaveLength(asked);
});

it("the table is changed by an administrator in their own name; a question is asked by anybody and is not logged", async () => {
  say = (line) => (line.startsWith("GET") ? [200, line.includes("log-batches") ? held.batches : held.policy] : line.includes("/ask/") ? [200, held.finding] : [201, {}]);
  expect((await member.get("/api/engine/alert-policy")).body.answer).toEqual(held.policy);
  expect((await member.get("/api/engine/log-batches")).body.answer).toEqual(held.batches);
  for (const path of ["", "/take", "/leave", "/waiting/3"]) expect((await member.post(`/api/engine/alert-policy${path}`).send({})).status, path).toBe(403);
  expect(seen).toHaveLength(2);
  expect((await admin.post("/api/engine/alert-policy/waiting/3").send({ agrees: true })).status).toBe(201);
  expect(JSON.parse(seen.at(-1)!.body)).toEqual({ agrees: true, by: expect.stringMatching(/./) });
  expect((await admin.post("/api/engine/alert-policy/take").send({ because: "x", by: "somebody else" })).status).toBe(400);
  expect((await member.post("/api/engine/ask/finding").send({ finding: "only-in-the-question", service: "s", records: [] })).body.answer).toEqual(held.finding);
  say = () => [409, { detail: "The second person is somebody else, with a key of their own." }];
  expect((await admin.post("/api/engine/alert-policy/waiting/3").send({ agrees: true })).body.error).toMatch(/Nothing was recorded: .*somebody else, with a key of their own/);
  const lines = await admin.get("/api/logs");
  expect(lines.status).toBe(200);
  expect(JSON.stringify(lines.body)).toContain("alert_policy_answered");
  expect(JSON.stringify(lines.body)).not.toContain("only-in-the-question");
});

it("a scan's Stop goes while the table, the logs and both questions hang", async () => {
  say = () => "hang";
  const open = ["/api/alert-policy", "/api/log-batches"].map((path) => engine.ownList(path, path).catch(() => null));
  for (const path of ["/api/ask/finding", "/api/ask/repair", "/api/alert-policy/take"]) open.push(engine.ownList(path, path, {}).catch(() => null));
  await vi.waitFor(() => expect(seen).toHaveLength(5));
  expect(await Promise.race([engine.abortRun("run-1").then((one) => one.accepted), ...open.map((one) => one.then(() => "one of them ended first"))])).toBe(true);
  stub.closeAllConnections();
  await Promise.all(open);
});
