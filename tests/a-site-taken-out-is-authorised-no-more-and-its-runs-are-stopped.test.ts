import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { hybridBackendStandIn, type HybridBackendStandIn } from "./helpers/hybrid-backend-stand-in";

/**
 * A site deleted here went on being authorised at Athena-Backend: the delete told it nothing. Taking
 * a site out, or closing the testing window, takes the authority away there, stops what ran under it,
 * and waits for no store, no read and no kill switch. Giving authority is refused where a scan's start
 * would be.
 */
const TOKEN = "c3".repeat(32);
const aborts: string[] = [];
let next = 0;
let engine: http.Server;
let hybrid: HybridBackendStandIn;
let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let storage: typeof import("../server/storage-unified").storage;

beforeAll(async () => {
  engine = http.createServer((req, res) => {
    const url = req.url ?? "";
    const json = (code: number, body: unknown) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(url)?.[1];
    if (abort) { aborts.push(abort); return json(200, { run_id: abort, state: "aborting" }); }
    if (url === "/api/scans/active") return json(200, { active: [] });
    if (req.method === "POST" && url === "/api/scan") return json(202, { run_id: `run-${next += 1}`, state: "running" });
    return json(200, { run_id: url.split("/")[3], state: "running", done: false, result: null });
  });
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  const url = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  hybrid = await hybridBackendStandIn({ engine: { url, key: "backend-key" }, serviceToken: TOKEN });
  Object.assign(process.env, {
    ATHENA_ENGINE_URL: url, ATHENA_ENGINE_KEY: "dashboard-key", ATHENA_FAILSAFE_URL: hybrid.url, ATHENA_FAILSAFE_SERVICE_TOKEN: TOKEN,
  });
  vi.resetModules();
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
  storage = (await import("../server/storage-unified")).storage;
}, 60_000);
afterEach(async () => {
  vi.restoreAllMocks();
  aborts.length = 0;
  Object.assign(hybrid.controls, { holdEngagementReads: false, refuseEngagementChanges: false });
  hybrid.saysWhatItEnds.on = true;
  hybrid.setRole("admin", "admin");
  for (const test of await storage.getAllTests()) if (test.status === "running") await storage.updateTest(test.id, { status: "aborted" });
});
afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_SERVICE_TOKEN"]) delete process.env[name];
  await hybrid.close();
  engine.closeAllConnections();
  await new Promise<void>((done) => engine.close(() => done()));
});

/** A client with these hosts and a scan running on each. */
async function engaged(hosts: string[]) {
  const clientId = (await admin.post("/api/clients").send({ name: "Shop", company: "Harbor Goods", email: "it@harbor.example" })).body.id as string;
  const sites: string[] = [];
  for (const host of hosts) sites.push((await admin.post("/api/sites").send({ clientId, name: host, url: `https://${host}/start` })).body.id);
  const runs: string[] = [];
  for (const host of hosts) {
    const started = await admin.post("/api/scans").send({ clientId, target: `https://${host}/`, consent: true });
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    runs.push(started.body.runId);
  }
  const engagementId = (await storage.getClient(clientId))!.backendEngagementId!;
  hybrid.seen.length = 0;
  return { clientId, sites, runs, engagementId, scope: () => hybrid.engagements.get(engagementId)!.scope_hosts };
}
const changes = () => hybrid.seen.filter((one) => one.method === "PATCH" && one.path.startsWith("/api/pentest/engagements/"));

describe("taking authority away", () => {
  it("a deleted site's host leaves the scope as a stop, its run gets its Stop, and the rest goes on", async () => {
    const { sites, runs, scope, clientId } = await engaged(["shop.example", "pay.example"]);
    const gone = await admin.delete(`/api/sites/${sites[1]}`);
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(scope()).toEqual(["shop.example"]);
    expect(changes()).toMatchObject([{ by: "service token", stop: true, json: { scope_hosts: ["shop.example"] } }]);
    expect(aborts).toEqual([runs[1]]);
    // A stop the engine took is no end.
    expect(gone.body).toMatchObject({ taken: true, recordedHere: true, scopeLeft: ["shop.example"], backendNamed: true, runs: [{ runId: runs[1], state: "asked" }], elsewhere: [] });
    expect((await admin.get(`/api/sites?clientId=${clientId}`)).body.map((one: { id: string }) => one.id)).toEqual([sites[0]]);
  });

  it("goes while the store and Athena-Backend's reads hang and the kill switch is engaged, on what the page read", async () => {
    const { clientId, sites, runs, scope, engagementId } = await engaged(["shop.example", "pay.example"]);
    expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    aborts.length = 0;
    // Never answered while this waits: whatever waited for one of them would not come to an end.
    for (const read of ["getClient", "getSite", "getSitesByClient", "deleteSite", "getUser", "getKillSwitchState"] as const) {
      vi.spyOn(storage, read).mockImplementation(() => new Promise<never>(() => undefined));
    }
    hybrid.controls.holdEngagementReads = true;
    const out = await admin.post(`/api/clients/${clientId}/backend-engagement/withdraw-hosts`)
      .send({ hosts: ["pay.example"], siteIds: [sites[1]], scope: ["shop.example", "pay.example"], backendEngagementId: engagementId });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(scope()).toEqual(["shop.example"]);
    expect(aborts).toEqual([runs[1]]);
    expect(out.body).toMatchObject({ taken: true, recordedHere: false });

    const closed = await admin.post(`/api/clients/${clientId}/testing-window/close`).send({ backendEngagementId: engagementId });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(hybrid.engagements.get(engagementId)!.testing_window_end! < new Date().toISOString(), "the window is over there").toBe(true);
    vi.restoreAllMocks();

    // Giving authority is no stop.
    hybrid.controls.holdEngagementReads = false;
    const [start, end] = [new Date(), new Date(Date.now() + 86_400_000)].map((one) => one.toISOString());
    for (const [path, body] of [["/api/sites", { clientId, name: "New", url: "https://new.example" }], [`/api/clients/${clientId}/testing-window`, { start, end }]] as const) {
      expect((await admin.post(path).send(body)).status, path).toBe(503);
    }
    expect(scope()).toEqual(["shop.example"]);
    expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: false })).status).toBe(200);
    // The site whose row could not be deleted gives its host back to no scan's start.
    await admin.post(`/api/clients/${clientId}/testing-window`).send({ start: new Date(Date.now() - 60_000).toISOString(), end });
    expect((await admin.post("/api/scans").send({ clientId, target: "https://shop.example/", consent: true })).status).toBe(201);
    expect(scope()).toEqual(["shop.example"]);
  }, 30_000);

  it("says so when Athena-Backend did not take it, and keeps the site to press again; its silence about its scans is not read as none", async () => {
    const { clientId, sites, runs, scope } = await engaged(["shop.example"]);
    hybrid.controls.refuseEngagementChanges = true;
    const failed = await admin.delete(`/api/sites/${sites[0]}`);
    expect([failed.status, failed.body.reason, failed.body.taken]).toEqual([502, "not_withdrawn", false]);
    expect(failed.body.error).toContain("may still be authorized there");
    expect(aborts).toEqual([runs[0]]);
    expect(scope()).toEqual(["shop.example"]);
    expect((await admin.get(`/api/sites?clientId=${clientId}`)).body).toHaveLength(1);
    hybrid.controls.refuseEngagementChanges = false;
    hybrid.saysWhatItEnds.on = false;
    const again = await admin.delete(`/api/sites/${sites[0]}`);
    expect(again.body).toMatchObject({ taken: true, backendSaid: null, backendNamed: false });
  });
});

describe("who may, and giving authority", () => {
  it("nobody signed out takes anything away; a viewer at Athena-Backend, or one who cannot ask it, gives nothing", async () => {
    const { clientId, sites, engagementId, scope } = await engaged(["shop.example"]);
    for (const path of ["testing-window/close", "backend-engagement/withdraw-hosts"]) {
      expect((await request(app).post(`/api/clients/${clientId}/${path}`).send({ hosts: ["shop.example"], backendEngagementId: engagementId })).status).toBe(401);
    }
    expect((await request(app).delete(`/api/sites/${sites[0]}`)).status).toBe(401);
    hybrid.setRole("admin", "viewer");
    const add = () => admin.post("/api/sites").send({ clientId, name: "New", url: "https://new.example" });
    expect((await add()).status).toBe(403);
    const url = process.env.ATHENA_FAILSAFE_URL;
    process.env.ATHENA_FAILSAFE_URL = "http://127.0.0.1:9";
    expect((await add()).status).toBe(503);
    process.env.ATHENA_FAILSAFE_URL = url;
    expect((await admin.get(`/api/sites?clientId=${clientId}`)).body).toHaveLength(1);
    // Nor is the host left behind by editing the address.
    expect((await admin.patch(`/api/sites/${sites[0]}`).send({ url: "https://other.example" })).status).toBe(409);
    expect((await admin.patch(`/api/clients/${clientId}`).send({ testingWindowEnd: new Date().toISOString() })).status).toBe(409);
    expect([changes(), scope()]).toEqual([[], ["shop.example"]]);
  });
});
