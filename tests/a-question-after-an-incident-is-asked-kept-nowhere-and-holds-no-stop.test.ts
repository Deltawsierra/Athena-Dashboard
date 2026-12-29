import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import request from "supertest";

import * as engine from "../server/engine";
import { QUESTIONS } from "../server/asked";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import answers from "./fixtures/asked-answers.json";
import held from "./fixtures/incident-questions.json";

/**
 * The console's server between the pages of an incident and the engine (server/asked.ts) and Athena-Backend
 * (server/incident-questions.ts): what is sent as whom, what is refused before it is sent, that nothing of a
 * record is written here, and a scan's Stop and the stop of every scan that go while all of it hangs.
 */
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
const D = held.deployment, OF = `/api/assurance/deployments/${D}`, KEY = held.dependents.subjects[0].ref, FINDING = held.incident_records.incidents[0].subject.ref;
const LISTS = [["incident-records", held.incident_records], ["dependents", held.dependents], ["repair-objects", held.repair_objects], ["advisory-updates", held.advisory_updates], ["outages", held.outages]] as const;
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>, member: ReturnType<typeof request.agent>;

beforeAll(async () => {
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
  backend = await economicsStandIn(LISTS.map(([name, body]) => ({ name, method: "GET", path: `${OF}/${name}/`, status: 200, content_type: "application/json", body: JSON.stringify(body) })) as never);
  Object.assign(process.env, { ATHENA_ENGINE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "stand-in", ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in" }); // pragma: allowlist secret
  const app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
  await admin.post("/api/users").send({ username: "member.one", password: "a-Long-made-up-1", role: "user" }); // pragma: allowlist secret
  member = request.agent(app);
  await member.post("/api/auth/login").send({ username: "member.one", password: "a-Long-made-up-1" }); // pragma: allowlist secret
}, 60_000);
beforeEach(() => { seen.length = 0; backend.seen.length = 0; });
afterAll(async () => {
  (await import("../server/product-stops"))._haltForTests();
  stub.closeAllConnections();
  await new Promise((done) => stub.close(done));
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("asks each question once as it was handed in, for anybody signed in, and writes nothing of it down", async () => {
  const { storage } = await import("../server/storage-unified");
  const noted = vi.spyOn(storage, "createActivityLog");
  for (const [name, { path, keeps }] of Object.entries(QUESTIONS)) {
    const held = (answers as Record<string, object>)[name], record = name === "firewall" ? { export: "line one\nline two" } : { a: "of the record" };
    say = (line) => (line === `POST ${path}` ? [keeps ? 201 : 200, held] : [404, {}]);
    const got = await member.post(`/api/engine/asked/${name}`).send(record);
    expect([got.status, seen.at(-1)], name).toEqual([200, { line: `POST ${path}`, body: name === "firewall" ? "line one\nline two" : JSON.stringify(record) }]);
    expect(got.body.answer.answer, name).toEqual("question" in held ? (held as { answer: unknown }).answer : held);
  }
  const asked = seen.length;
  expect((await member.post("/api/engine/asked/other").send({ a: 1 })).status).toBe(404);
  expect((await member.post("/api/engine/asked/loaded").send({})).body.code).toBe("refused_here");
  expect((await member.post("/api/engine/asked/loaded").send({ a: "x".repeat(81_000) })).status).toBe(413);
  expect(seen).toHaveLength(asked);
  // Why it does not fit is said by its field, and what was handed in is not repeated.
  say = () => [422, { detail: [{ loc: ["body", "parts", 0, "path"], msg: "Field required", input: "what was handed in" }] }];
  const refused = await member.post("/api/engine/asked/loaded").send({ a: 1 });
  expect([refused.status, refused.body.error]).toEqual([409, "The engine did not take it: parts › 0 › path: Field required."]);
  expect(noted).not.toHaveBeenCalled();
});

it("reads the backend's records as served and as the person, and sends a word once in its form", async () => {
  for (const [name, body] of LISTS) expect((await admin.get(`${OF}/${name}?offset=${name === "advisory-updates" ? "" : 5}`)).text, name).toBe(JSON.stringify(body));
  const judged = { subject: { kind: "finding", ref: FINDING }, part: "record", document: { happened: { answer: "confirmed" } } };
  const used = { subject: KEY, part: "uses", says: "not_whole", document: { uses: [] }, why: "One more was found.", supersedes: held.dependents.subjects[0].uses.word!.digest };
  for (const [list, body] of [["incident-records", judged], ["dependents", used]] as const) {
    backend.answer(`${OF}/${list}/`, 201, "application/json", "{}");
    expect((await admin.post(`${OF}/${list}`).send(body)).status, list).toBe(201);
    const last = backend.seen.at(-1)!;
    expect([`${last.method} ${last.path}`, JSON.parse(String(last.body))]).toEqual([`POST ${OF}/${list}/`, body]);
    expect(last.bearer).toMatch(/^access-/);
  }
  const sent = backend.seen.length;
  for (const [list, body] of [["incident-records", { ...judged, part: "x" }], ["dependents", { ...used, subject: "reports key" }]] as const) expect((await admin.post(`${OF}/${list}`).send(body)).body.code).toBe("refused_here");
  expect(backend.seen).toHaveLength(sent);
});

it("SAFETY: a scan's Stop and the stop of every scan go while each question hangs, and a question is asked under an engaged kill switch", async () => {
  const { storage } = await import("../server/storage-unified");
  const client = await storage.createClient({ name: "Harbor" } as never);
  const scan = await storage.createTest({ clientId: client.id, testType: "vulnerability-scan", status: "running", findings: { runId: "run-1", target: "https://t.example", results: [] } } as never);
  say = () => "hang";
  const hanging = Object.keys(QUESTIONS).map((name) => member.post(`/api/engine/asked/${name}`).send({ export: "x" }).then((one) => one.status));
  await vi.waitFor(() => expect(seen.filter((one) => !/abort/.test(one.line))).toHaveLength(Object.keys(QUESTIONS).length));
  expect((await member.post(`/api/scans/${scan.id}/abort`).send({})).body.stopped).toBe(true);
  expect((await member.post("/api/scans/stop-all").send({})).status).toBe(200);
  stub.closeAllConnections();
  expect(new Set(await Promise.all(hanging))).toEqual(new Set([503]));
  expect(engine.OWN_LIST_MS).toBeLessThan(15_000);
  say = (line) => (line === "POST /api/ask/loaded" ? [200, answers.loaded] : [200, { active: [] }]);
  expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
  expect((await member.post("/api/engine/asked/loaded").send({ a: 1 })).status).toBe(200);
  expect((await member.post("/api/engine/ask/finding").send({ records: [] })).status).toBe(503);
}, 60_000);
