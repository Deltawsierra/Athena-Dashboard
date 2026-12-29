import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";

import { makeApp, signIn, TEST_ADMIN_PASSWORD } from "./helpers";
import { clearProductEnv, counted, inForce, productStandIn, type ProductStandIn } from "./helpers/product-stand-ins";

/**
 * SAFETY: the stops of Athena, Achilles and Minotaur (server/product-stops.ts, server/stop-page.ts)
 * leave while the store, Athena-Backend, the engine and every read hang. What has arrived is
 * counted, not timed. An emergency code sends them, and nobody who is not signed in does.
 */
let achilles: ProductStandIn;
let minotaur: ProductStandIn;
/** Athena's engine, and its backend: each takes every request; the engine's list is all that is answered. */
let silent: ProductStandIn;
let app: Express;
let server: http.Server;
let at: string;

beforeEach(async () => {
  achilles = await productStandIn(() => inForce());
  minotaur = await productStandIn(() => counted(2));
  silent = await productStandIn((path) => (path === "/api/scans/active" ? { status: 200, body: { active: [{ run_id: "run-1", target: "", kind: "scan", state: "running" }] } } : null));
  Object.assign(process.env, {
    ATHENA_ACHILLES_STOP_URL: achilles.url, ATHENA_ACHILLES_STOP_CUSTOMERS: "acme, Harbor Bank", ATHENA_ACHILLES_STOP_KEY_ACME: "key-of-acme", ATHENA_ACHILLES_STOP_KEY_HARBOR_BANK: "key-of-harbor",
    ATHENA_REPLICA_URL: minotaur.url, ATHENA_REPLICA_STOP_KEY: "key-that-stops", ATHENA_ENGINE_URL: silent.url, ATHENA_ENGINE_KEY: "ce_op_test", ATHENA_FAILSAFE_URL: silent.url,
  });
  vi.resetModules();
  app = await makeApp();
  server = http.createServer(app);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterEach(async () => {
  vi.restoreAllMocks();
  (await import("../server/product-stops"))._haltForTests();
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  await Promise.all([achilles, minotaur, silent].map((one) => one.close()));
  clearProductEnv();
});

/** From here on the store answers nothing: every call to it is left open. */
async function theStoreHangs(): Promise<void> {
  const { storage } = await import("../server/storage-unified");
  for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(storage))) {
    if (name === "constructor" || name.startsWith("peek") || typeof (storage as unknown as Record<string, unknown>)[name] !== "function") continue;
    vi.spyOn(storage as unknown as Record<string, () => unknown>, name).mockImplementation(() => new Promise<never>(() => undefined));
  }
}
const aborted = () => silent.seen.filter((one) => /run-1.*abort/.test(one.path)).length;

describe("the stops of all three products", () => {
  it("leave and are answered while the store, the backend, the engine and every read hang", async () => {
    const cookie = ((await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).headers["set-cookie"] as unknown as string[]).map((one) => one.split(";")[0]).join("; ");
    const send = (method: string, path: string, body?: unknown) =>
      fetch(`${at}${path}`, { method, headers: { cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    await theStoreHangs();
    let answered = 0;
    const reads = Array.from({ length: 20 }, () => send("GET", "/api/assurance/deployments").then(() => { answered += 1; }, () => undefined));

    const pressed = [send("POST", "/api/replicas/stop-all"), send("POST", "/api/achilles/stop-all"), send("PATCH", "/api/ai-control", { killSwitchEnabled: true })];
    const [ofMinotaur, ofAchilles] = await Promise.all(pressed.slice(0, 2));
    expect([ofMinotaur.status, (await ofMinotaur.json()).count, ofAchilles.status]).toEqual([200, 2, 200]);
    await vi.waitFor(() => expect(aborted()).toBeGreaterThan(0), { timeout: 20_000 });
    expect(answered, "no read was answered meanwhile").toBe(0);

    // Exactly what each product takes, and with its own key.
    expect(minotaur.seen.map((one) => [one.method, one.path, one.headers["x-minotaur-key"], one.body])).toEqual([["POST", "/replicas/stop-all", "key-that-stops", ""]]);
    expect(achilles.seen.map((one) => [one.method, one.path, one.headers.authorization, JSON.parse(one.body)]).sort()).toEqual(["key-of-acme", "key-of-harbor"].map((key) =>
      ["POST", "/action-gate/revoke", `Bearer ${key}`, { answer: { step: "stop_customer", by: "admin", why: "stopped from Athena's console" } }]));

    // The switch is engaged now: they pass it, and how they stand is read from memory.
    for (const path of ["/api/achilles/customers/acme/stop", "/api/replicas/stop-all"]) expect((await send("POST", path)).status, path).toBe(200);
    const text = await (await send("GET", "/api/stop-list")).text();
    const { products } = JSON.parse(text);
    expect(products.minotaur).toMatchObject({ notSetUp: null, last: { state: "taken", count: 2 } });
    expect(products.achilles.customers.map((one: { customer: string; last: { since: string } }) => [one.customer, one.last.since])).toEqual([["acme", "2026-01-02T03:04:05.000Z"], ["Harbor Bank", "2026-01-02T03:04:05.000Z"]]);
    for (const held of ["key-of", "key-that", achilles.url, minotaur.url]) expect(text).not.toContain(held);
    server.closeAllConnections();
    await Promise.allSettled([...reads, ...pressed]);
  }, 60_000);

  it("go by one press on the server's own page, each said by itself, and not from a person who is not signed in", async () => {
    const lines = (html: string) => Array.from(html.matchAll(/<p role="status">([^<]*)<\/p>/g), (one) => one[1]);
    const nobody = await request(app).post("/stop/all").type("form").send({});
    expect(lines(nobody.text).slice(1)).toEqual(["Achilles: no stop was sent.", "Minotaur: no stop was sent."]);
    expect((await request(app).post("/stop/minotaur").type("form").send({})).text).toContain("Minotaur: refused, and no stop was sent.");
    expect([...minotaur.seen, ...achilles.seen]).toEqual([]);

    const { storage } = await import("../server/storage-unified");
    await storage.createUser({ username: "member", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
    const member = await (await signIn(app, "member")).post("/stop/all").type("form").send({});
    expect(lines(member.text)).toEqual([
      expect.stringContaining("Athena: the kill switch was not engaged"), expect.stringContaining("Athena's scans: Pressed at"), "Achilles, acme: In force since 2026-01-02 03:04:05 UTC.", "Achilles, Harbor Bank: In force since 2026-01-02 03:04:05 UTC.",
      expect.stringMatching(/^Minotaur: Taken at .* UTC: 2 jobs stopped\.$/),
    ]);
  }, 60_000);

  it("carry a name that any reader can take, and go without one that is not in memory", async () => {
    const { actorName, noteAccount } = await import("../server/auth");
    const as = (id: string) => actorName({ session: { userId: id } } as never);
    noteAccount({ id: "odd", role: "user", isActive: true, username: `\u0000 ${"\u{1F600}".repeat(90)}\ud83d` });
    noteAccount({ id: "blank", role: "user", isActive: true, username: "\u0007" });
    expect([as("odd"), as("blank"), as("nobody-knows")]).toEqual(["\u{1F600}".repeat(80), null, null]);
    const { stopCustomer } = await import("../server/achilles-stops");
    expect((await stopCustomer("acme", null)).state).toBe("taken");
    expect(JSON.parse(achilles.seen[0].body)).toEqual({ answer: { step: "stop_customer", why: "stopped from Athena's console" } });
  });

  it("go with an emergency code", async () => {
    const made = await (await signIn(app)).post("/api/emergency-accounts").send({ holder: "The night lead" });
    const night = request.agent(app);
    expect((await night.post("/api/auth/emergency").send({ code: made.body.code })).status).toBe(200);
    await theStoreHangs();
    for (const path of ["/api/replicas/stop-all", "/api/achilles/stop-all", "/api/achilles/customers/Harbor%20Bank/stop"]) expect((await night.post(path)).status, path).toBe(200);
    expect(achilles.seen.map((one) => JSON.parse(one.body).answer.by)).toEqual(Array(3).fill("emergency code"));
  }, 60_000);
});
