import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import type { IStorage } from "../server/storage";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { servedPage } from "./helpers/scan-permissions";

/**
 * What the assistant may be told, kept by Athena-Backend (server/assistant-kept.ts), against a stand-in of it that keeps
 * defaults and customers: the backend and this console both have to say yes, what cannot be read is off, what was said
 * before the backend kept it is taken over once, and no Stop asks any of it.
 */
type Agent = Awaited<ReturnType<typeof signIn>>;
interface Row { on: boolean | null; version: number; locked?: boolean }
const [ALERTS, TOLD] = ["assistant_reads_alerts", "assistant_told_results"];

let app: Express, admin: Agent, operator: Agent, storage: IStorage, server: Server, mine = "", other = "";
let asked = 0;
let puts: { path: string; body: Record<string, any> }[] = [];
/** What the stand-in does: serves the two or is older, cannot be read, refuses a change; and what runs before each read. */
let backend: { serves: boolean; broken: boolean; refuses: boolean; rows: Map<string, Row>; before: () => void };
let models = 0;

const row = (key: string): Row => backend.rows.get(key) ?? { on: key.startsWith("customers/") ? null : false, version: 0 };
function overview(customer: string | null) {
  const of = (id: string) => { const one = row(`defaults/${id}`); return { on: one.on, locked: one.locked ?? false, version: one.version, stored: one.version > 0 }; };
  const page = servedPage({ [ALERTS]: { ...of(ALERTS), customers: { count: 0, named: [] } }, [TOLD]: of(TOLD) });
  if (!backend.serves) return { ...page, permissions: page.permissions.slice(0, 4) };
  if (customer === null) return page;
  const all = row(`defaults/${ALERTS}`), own = row(`customers/${customer}/${ALERTS}`);
  const level = all.locked ? "lock" : own.on === null ? "default" : "customer";
  const on = level === "lock" ? false : own.on ?? all.on;
  return { ...page, customer: { uuid: customer, permissions: { [ALERTS]: { on, said: level, level, version: own.version, may_turn_on: !all.locked } } } };
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (piece) => { raw += piece; });
    req.on("end", () => {
      const url = new URL(req.url ?? "", "http://x"), say = (status: number, body: unknown) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
      if (url.pathname.startsWith("/v1")) { models += 1; return say(200, { choices: [{ message: { content: "A1 is critical." } }] }); }
      if (url.pathname.startsWith("/api/token/")) return say(200, { access: "a", refresh: "r", revoked: true });
      const path = url.pathname.replace("/api/assurance/scan-permissions/", "").replace(/\/$/, "");
      if (path === url.pathname) return say(404, {});
      asked += 1;
      backend.before();
      if (backend.broken) return say(500, { detail: "the tables cannot be read" });
      if (req.method === "PUT") {
        const body = JSON.parse(raw), was = row(path);
        puts.push({ path, body });
        if (backend.refuses) return say(403, { code: "not_yours", detail: "Not yours to change." });
        if (body.version !== undefined && body.version !== was.version) return say(409, { code: "changed_meanwhile", detail: "Somebody changed this meanwhile." });
        if (body.on === was.on && was.version > 0 && body.locked === undefined) return say(409, { code: "nothing_changed", detail: "That is how it stands already." });
        if (body.on && !body.why) return say(400, { code: "why_missing", detail: "Say in one line why." });
        backend.rows.set(path, { on: body.on === undefined ? was.on : body.on, version: was.version + 1, locked: body.locked ?? was.locked });
      }
      return say(200, overview(url.searchParams.get("customer")));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { ATHENA_ASSISTANT_URL: `${at}/v1`, ATHENA_FAILSAFE_URL: at, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  backend = { serves: false, broken: false, refuses: false, rows: new Map(), before: () => undefined };
  app = await makeApp();
  ({ storage } = await import("../server/storage-unified"));
  admin = await signIn(app);
  await signInToBackend(admin);
  await admin.patch("/api/settings/connections").send({ assistantModel: "stand-in-one" }).expect(200);
  const password = "tests-only-operator-7"; // pragma: allowlist secret
  await admin.post("/api/users").send({ username: "an-operator", password, role: "operator", email: "o@example.test" }).expect(201);
  operator = await signIn(app, "an-operator", password);
  await signInToBackend(operator, password);
  for (const name of ["Northwind", "Other"]) {
    const { id } = await storage.createClient({ name, company: name, email: "c@example.test" } as never);
    if (mine === "") mine = id; else other = id;
    await storage.createFinding({ fingerprint: id, clientId: id, engagementRef: "e", type: "open_admin", severity: "critical", message: "m", endpoint: "/admin" } as never);
  }
}, 120_000);
afterAll(async () => {
  for (const key of ["ATHENA_ASSISTANT_URL", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"]) delete process.env[key];
  await new Promise<void>((done) => server.close(() => done()));
});
beforeEach(() => { [puts, models, asked] = [[], 0, 0]; Object.assign(backend, { broken: false, refuses: false, before: () => undefined }); });

const stands = async (customer = mine) => (await admin.get(`/api/assistant/alerts?customer=${customer}`).expect(200)).body;
const say = async (what: "alerts" | "deployment", more: object = {}) =>
  admin.post(`/api/assistant/${what}/on`).send({ customer: mine, boundTo: (await stands()).goes.boundTo, ...more });
const ask = (customer = mine) => admin.post("/api/assistant/alerts/ask")
  .send({ customer, question: "What?", from: "2020-01-01T00:00:00Z", until: "2100-01-01T00:00:00Z", severity: "any" });
const entry = async (id: string) => (await admin.get("/api/assurance/scan-permissions").expect(200)).body.permissions.find((one: { id: string }) => one.id === id);
const put = async (id: string, body: object) => admin.put(`/api/assurance/scan-permissions/defaults/${id}`).send({ bound_to: (await stands()).goes.boundTo, ...body });

// In order: each step begins where the one before ended.
describe("what the assistant may be told", () => {
  it("holds as it was said here until it is taken over, once, and nothing is widened by it", async () => {
    await say("alerts").then((res) => expect(res.status).toBe(200));
    await say("deployment").then((res) => expect(res.status).toBe(200));
    await operator.post("/api/assistant/alerts/off").send({ customer: other }).expect(200);
    backend.serves = true;
    expect(await stands()).toMatchObject({ on: true, before: true, kept: "backend" });
    await ask().expect(201);
    await ask(other).expect(403);
    expect(await entry(ALERTS)).toMatchObject({ on: false, assistant: { before: ["Northwind"] } });
    expect(await entry(TOLD)).toMatchObject({ on: true, assistant: { before: ["this installation"] } });
    expect(puts).toEqual([]);
    await admin.post("/api/assurance/scan-permissions/take-over").send({}).expect(200);
    expect(puts.map((one) => [one.path, one.body.on, one.body.version]).sort()).toEqual([
      [`customers/${mine}/${ALERTS}`, true, 0], [`customers/${other}/${ALERTS}`, false, 0], [`defaults/${TOLD}`, true, 0]].sort());
    expect(puts.find((one) => one.path.includes(mine))!.body.why).toMatch(/^Taken over from this console: turned on there by admin on \d{4}-\d\d-\d\d, for stand-in-one at /);
    await admin.post("/api/assurance/scan-permissions/take-over").send({}).expect(200);
    expect(puts).toHaveLength(3);
    expect(await stands()).toMatchObject({ on: true, before: false });
    // A yes that is only here counts no more: the backend that lost its rows has it off.
    const rows = backend.rows;
    backend.rows = new Map();
    await ask().expect(403);
    backend.rows = rows;
    await ask().expect(201);
  });

  it("is off where the backend cannot be read, where it is locked there, and where it goes off while a question is made ready", async () => {
    backend.broken = true;
    await ask().expect(403);
    await admin.post("/api/chat").send({ message: "How many sites?" }).expect(201);
    expect(models).toBe(1);
    expect((await admin.get("/api/chat")).body.at(-1).attachments).toMatchObject({ told: false });
    backend.broken = false;
    let reads = 0;
    backend.before = () => { reads += 1; if (reads === 2) backend.broken = true; };
    await ask().expect(403);
    expect([reads, models]).toEqual([2, 1]);
    // Off at the backend, whatever was said here.
    Object.assign(backend, { broken: false, before: () => undefined });
    const key = `customers/${mine}/${ALERTS}`, was = row(key);
    backend.rows.set(key, { ...was, on: false });
    await ask().expect(403);
    backend.rows.set(key, was);
    // Turned off here while the backend is asked, and while a yes is on its way there: the off holds.
    const { setPermission, customerScope, ASSISTANT_READS_ALERTS } = await import("../server/permissions");
    const offHere = () => void setPermission(ASSISTANT_READS_ALERTS, customerScope(mine), { on: false, by: null });
    const during = (when: number) => { reads = 0; Object.assign(backend, { broken: false, before: () => { reads += 1; if (reads === when) offHere(); } }); };
    during(2);
    await ask().expect(403);
    expect(models).toBe(1);
    const { goes } = await stands();
    during(5);
    const late = await admin.post("/api/assistant/alerts/on").send({ customer: mine, boundTo: goes.boundTo, why: "Again" });
    expect([late.status, late.body.code]).toEqual([409, "turned_off_meanwhile"]);
    await ask().expect(403);
    Object.assign(backend, { broken: false, before: () => undefined });
    await say("alerts", { why: "Again" }).then((res) => expect(res.status, JSON.stringify(res.body)).toBe(200));
    await put(ALERTS, { version: 0, on: false, locked: true }).then((res) => expect(res.status, JSON.stringify(res.body)).toBe(200));
    await ask().expect(403);
    await put(ALERTS, { version: 1, locked: false, why: "Allowed again" }).then((res) => expect(res.status).toBe(200));
    await ask().expect(201);
  });

  it("an off holds here though the backend refuses it, and the next yes stores that off first", async () => {
    backend.refuses = true;
    const off = await operator.post("/api/assistant/deployment/off").send({}).expect(200);
    expect(off.body).toEqual({ on: false, passedOn: false });
    backend.refuses = false;
    expect(await entry(TOLD)).toMatchObject({ on: false, stored: true, assistant: { off_here: "It was turned off." } });
    puts = [];
    expect((await put(TOLD, { version: 1, on: true, why: "They asked", bound_to: "another" })).body.code).toBe("endpoint_changed");
    expect((await put(TOLD, { version: 7, on: true, why: "They asked" })).body.code).toBe("changed_meanwhile");
    await put(TOLD, { version: 1, on: true, why: "They asked" }).then((res) => expect(res.status, JSON.stringify(res.body)).toBe(200));
    expect(puts.map((one) => one.body.on)).toEqual([false, true]);
    expect(puts[1].body.why).toMatch(/^They asked \(for stand-in-one at /);
    expect((await entry(TOLD)).on).toBe(true);
  });

  it("on for all reaches a customer with no word of its own, and not one that said no; another model ends all of it", async () => {
    const third = (await storage.createClient({ name: "Third", company: "Third", email: "c@example.test" } as never)).id;
    // On at the backend alone, for no endpoint that was shown to anybody: off.
    backend.rows.set(`defaults/${ALERTS}`, { on: true, version: 3 });
    expect(await stands(third)).toMatchObject({ on: false, because: expect.stringContaining("nobody turned it on in this console") });
    await put(ALERTS, { version: 3, on: true, why: "All of them" }).then((res) => expect(res.status, JSON.stringify(res.body)).toBe(200));
    expect([(await stands(third)).on, (await stands(other)).on]).toEqual([true, false]);
    // An off said here that the backend did not take holds against its yes for all.
    backend.refuses = true;
    await operator.post("/api/assistant/alerts/off").send({ customer: third }).expect(200);
    backend.refuses = false;
    expect((await stands(third)).on).toBe(false);
    await say("alerts", { customer: third, why: "Again" }).then((res) => expect(res.status, JSON.stringify(res.body)).toBe(200));
    expect((await stands(third)).on).toBe(true);
    const back = await admin.put(`/api/assurance/scan-permissions/customers/${other}/${ALERTS}`).send({ version: 1, on: null });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await stands(other)).on).toBe(true);
    await admin.patch("/api/settings/connections").send({ assistantModel: "stand-in-two" }).expect(200);
    await admin.patch("/api/settings/connections").send({ assistantModel: "stand-in-one" }).expect(200);
    expect([(await stands(third)).on, (await stands(mine)).on, (await entry(TOLD)).on]).toEqual([false, false, false]);
  });

  it("no Stop reads it or waits for it, while neither the backend's rows nor this console's can be read", async () => {
    backend.broken = true;
    const reads = [vi.spyOn(storage, "getPermissionChanges"), vi.spyOn(storage, "getPermissionStates")];
    for (const each of reads) each.mockRejectedValue(new Error("locked"));
    try {
      const stopped = await admin.post("/api/scans/stop-all").send({});
      expect(stopped.status, JSON.stringify(stopped.body)).toBeLessThan(300);
      for (const each of reads) expect(each).not.toHaveBeenCalled();
      expect(asked).toBe(0);
    } finally {
      for (const each of reads) each.mockRestore();
    }
  });
});
