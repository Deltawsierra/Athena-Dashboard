import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import request from "supertest";

import { FILES_SAMPLE, DESTINATIONS_SAMPLE, OBLIGATIONS_SAMPLE } from "../client/src/sample/came-in";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";

/**
 * The console's server between the pages and the rules about data, the laws (server/where-data-goes.ts), the files
 * that came in and the assistants that visit (server/engine-lists.ts): who may read and write each, what goes on, and
 * a scan's Stop that goes while all of it hangs.
 */
const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const seen: Array<{ line: string; body: string }> = [];
let hang = false;
const stub = http.createServer((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; }).on("end", () => {
    const line = `${req.method} ${req.url}`;
    seen.push({ line, body });
    if (hang && !/\/abort$/.test(line)) return;
    const [status, said] = /\/abort$/.test(line) ? [200, { run_id: "run-1", state: "stopping" }] : line === "GET /api/admissions" ? [200, FILES_SAMPLE] : /^POST \/api\/(admissions|known)/.test(line) ? [201, {}] : /^DELETE/.test(line) ? [200, {}] : [404, {}];
    res.writeHead(status as number, { "Content-Type": "application/json" }).end(JSON.stringify(said));
  });
});
const D = "00000000-0000-4000-8000-00000000d001", OF = `/api/assurance/deployments/${D}`, LAW = OBLIGATIONS_SAMPLE.list.obligations[0].uuid;
let backend: EconomicsStandIn, admin: ReturnType<typeof request.agent>, member: ReturnType<typeof request.agent>;

beforeAll(async () => {
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
  backend = await economicsStandIn(([["data-destinations", DESTINATIONS_SAMPLE], ["legal-obligations", OBLIGATIONS_SAMPLE.list]] as const).map(([name, body]) => ({ name, method: "GET", path: `${OF}/${name}/`, status: 200, content_type: "application/json", body: JSON.stringify(body) })) as never);
  Object.assign(process.env, { ATHENA_ENGINE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "stand-in", ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in" }); // pragma: allowlist secret
  const app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
  await admin.post("/api/users").send({ username: "member.one", password: "a-Long-made-up-1", role: "user" }); // pragma: allowlist secret
  member = request.agent(app);
  await member.post("/api/auth/login").send({ username: "member.one", password: "a-Long-made-up-1" }); // pragma: allowlist secret
}, 60_000);
afterAll(async () => {
  (await import("../server/product-stops"))._haltForTests();
  stub.closeAllConnections();
  await new Promise((done) => stub.close(done));
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

it("reads the rules and the laws as served, and sends each write whole, once, by an administrator", async () => {
  expect((await admin.get(`${OF}/data-destinations`)).text).toBe(JSON.stringify(DESTINATIONS_SAMPLE));
  expect((await admin.get(`${OF}/legal-obligations`)).text).toBe(JSON.stringify(OBLIGATIONS_SAMPLE.list));
  const rules = { destinations: DESTINATIONS_SAMPLE.destinations, why: "The auditor changed", supersedes: DESTINATIONS_SAMPLE.digest };
  const next = { source_version: "2027", operative_date: "2027-07-01", reason: "newer_version", why: "It was amended" };
  for (const [path, body] of [["data-destinations", rules], [`legal-obligations/${LAW}/supersede`, next]] as const) {
    backend.answer(`${OF}/${path}/`, 201, "application/json", "{}");
    expect((await admin.post(`${OF}/${path}`).send(body)).status, path).toBe(201);
    expect(JSON.parse(String(backend.seen.at(-1)!.body)), path).toEqual(body);
    const sent = backend.seen.length;
    expect((await member.post(`${OF}/${path}`).send(body)).status, path).toBe(403);
    const { why: _why, ...without } = body;
    expect((await admin.post(`${OF}/${path}`).send(without)).body.code, path).toBe("refused_here");
    expect(backend.seen).toHaveLength(sent);
  }
});

it("passes the last hours on as served, asks for no stretch the backend has not, and says a backend that keeps none is that", async () => {
  const at = "/api/assurance/deployments/last-hours/", kept = { hours: 24, deployments: [], note: "as served" };
  backend.answer(at, 200, "application/json", JSON.stringify(kept));
  expect((await admin.get("/api/assurance/last-hours?hours=24")).body).toEqual(kept);
  const sent = backend.seen.length;
  for (const hours of ["0", "169", "1.5", "24&hours=2"]) expect((await admin.get(`/api/assurance/last-hours?hours=${hours}`)).status, hours).toBe(400);
  expect(backend.seen).toHaveLength(sent);
  backend.answer(at, 404, "application/json", JSON.stringify({ detail: "Not found." }));
  expect((await admin.get("/api/assurance/last-hours?hours=24")).status).toBe(404);
  expect((await request(await makeApp()).get("/api/assurance/last-hours?hours=24")).status).toBe(401);
});

it("shows which files came in to an administrator or operator, and withdraws one in the person's name", async () => {
  expect((await member.get("/api/engine/admissions")).status).toBe(403);
  expect((await admin.get("/api/engine/admissions")).body.answer).toEqual(FILES_SAMPLE);
  const digest = FILES_SAMPLE.files[0].digest;
  expect((await member.post("/api/engine/admissions/withdraw").send({ digest, why: "Not ours" })).status).toBe(403);
  expect((await admin.post("/api/engine/admissions/withdraw").send({ digest, why: "Not ours", use: "read" })).status).toBe(201);
  const { why, ...rest } = JSON.parse(seen.at(-1)!.body);
  expect(rest).toEqual({ digest, use: "read" });
  expect(why).toMatch(/^\S+: Not ours$/);
  expect((await admin.post("/api/engine/known-assistants/remove").send({ name: "Shop Helper" })).status).toBe(201);
  expect(seen.at(-1)).toEqual({ line: "DELETE /api/known-assistants?name=Shop%20Helper", body: "" });
  // An older engine knows neither route: said by its code, never as an empty list.
  expect((await member.get("/api/engine/known-assistants")).body.code).toBe("engine_not_served");
});

it("SAFETY: a scan's Stop goes while the lists of files and assistants hang", async () => {
  const { storage } = await import("../server/storage-unified");
  const client = await storage.createClient({ name: "Harbor" } as never);
  const scan = await storage.createTest({ clientId: client.id, testType: "vulnerability-scan", status: "running", findings: { runId: "run-1", target: "https://t.example", results: [] } } as never);
  hang = true;
  const before = seen.length, paths = ["admissions", "known-assistants", "looked-for"];
  const hanging = paths.map((name) => admin.get(`/api/engine/${name}`).then((one) => one.status));
  await vi.waitFor(() => expect(seen.length).toBe(before + paths.length));
  expect((await member.post(`/api/scans/${scan.id}/abort`).send({})).body.stopped).toBe(true);
  // A read whose connection breaks may be sent once more: that one is answered.
  hang = false;
  stub.closeAllConnections();
  await Promise.all(hanging);
}, 60_000);

it("SAFETY: what only takes access away goes through an engaged kill switch, and what gives it does not", async () => {
  expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
  const digest = FILES_SAMPLE.files[0].digest, sent = seen.length;
  expect((await member.post("/api/engine/admissions/withdraw").send({ digest, why: "Not ours" })).status).toBe(403);
  expect((await admin.post("/api/engine/known-assistants").send({ name: "Shop Helper" })).status).toBe(503);
  expect(seen.slice(sent).filter((one) => /admissions|assistants/.test(one.line))).toEqual([]);
  expect((await admin.post("/api/engine/admissions/withdraw").send({ digest, why: "Not ours" })).status).toBe(201);
  expect((await admin.post("/api/engine/known-assistants/remove").send({ name: "Shop Helper" })).status).toBe(201);
}, 60_000);
