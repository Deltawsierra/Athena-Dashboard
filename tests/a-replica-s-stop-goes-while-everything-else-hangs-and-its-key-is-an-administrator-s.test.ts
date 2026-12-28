import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";

import { makeApp, signIn, TEST_ADMIN_PASSWORD } from "./helpers";
import { BUILT, KEYS, PLANTED, REPLICA_ENV, replicaStandIn, type ReplicaStandIn } from "./helpers/replica-stand-in";

/**
 * SAFETY: the two stops of the replicas (server/replicas.ts) go out while every other request to
 * the service hangs, the store answers nothing and the kill switch is engaged. What is held is
 * counted, not timed. And the answer key goes to an administrator, by its own route, and to nobody
 * and by nothing else.
 */

let service: ReplicaStandIn;
let app: Express;
beforeEach(async () => {
  service = await replicaStandIn();
  Object.assign(process.env, REPLICA_ENV, { ATHENA_REPLICA_URL: service.url });
  vi.resetModules();
  app = await makeApp();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await service.close();
  for (const name of [...Object.keys(REPLICA_ENV), "ATHENA_REPLICA_URL"]) delete process.env[name];
});

describe("replicas", () => {
  it("both stops go out and are answered while everything else hangs", async () => {
    const { storage } = await import("../server/storage-unified");
    const admin = await signIn(app);
    expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    expect((await admin.post("/api/replicas").send({ sample: "shop-python" })).status, "a build, under the kill switch").toBe(503);
    expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: false })).status).toBe(200);

    const server = http.createServer(app);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const cookie = ((await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).headers["set-cookie"] as unknown as string[])
      .map((one) => one.split(";")[0]).join("; ");
    const send = (method: string, path: string, body?: unknown) =>
      fetch(`${at}${path}`, { method, headers: { cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

    service.hold = true;
    let answered = 0;
    const others = [
      // A company, a walk through it, a day on a copy and its papers hang too.
      send("POST", "/api/replicas/companies", {}), send("POST", `/api/replicas/companies/${BUILT}/walk`), send("POST", `/api/replicas/${BUILT}/days`, {}), send("GET", `/api/replicas/${BUILT}/papers`),
      // The prompt box and a copy to be taken away hang first of all.
      send("POST", "/api/replicas/prompt/read", { text: "a shop", ai: "read" }), send("POST", "/api/replicas/prompt/plan", { form: {} }), send("POST", "/api/replicas/prompt/build", { form: {}, seed: 1, yes: "x" }),
      send("POST", "/api/replicas/outside", { permission: {} }), send("DELETE", `/api/replicas/${BUILT}`),
      ...Array.from({ length: 24 }, () => send("GET", "/api/replicas/map")),
      ...Array.from({ length: 4 }, () => send("POST", "/api/replicas", { sample: "shop-python" })),
    ];
    for (const one of others) one.then(() => { answered += 1; }, () => undefined);
    // As many as this console opens for what is no stop; the rest wait behind them.
    await vi.waitFor(() => expect(service.holding()).toBe(16), { timeout: 10_000 });
    const never = () => new Promise<never>(() => undefined);
    vi.spyOn(storage, "getUser").mockImplementation(never);
    vi.spyOn(storage, "createActivityLog").mockImplementation(never);

    const one = await send("POST", `/api/replicas/${BUILT}/stop`);
    expect([one.status, (await one.json()).jobs[0].state]).toEqual([200, "stopping"]);
    const all = await send("POST", "/api/replicas/stop-all");
    expect([all.status, (await all.json()).count]).toEqual([200, 1]);
    expect([answered, service.holding()], "nothing else was answered meanwhile").toEqual([0, 16]);
    expect(service.seen.filter((seen) => seen.key === KEYS.stop).map((seen) => seen.path)).toEqual([`/replicas/${BUILT}/stop`, "/replicas/stop-all"]);

    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
    await Promise.allSettled(others);
  });

  it("the answer key is asked for by an administrator alone, and stands in no other answer", async () => {
    const { storage } = await import("../server/storage-unified");
    await storage.createUser({ username: "member", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
    const [admin, member] = [await signIn(app), await signIn(app, "member")];
    const key = `/api/replicas/${BUILT}/key`;

    expect((await member.post(key).send({ why: "curious" })).status).toBe(403);
    expect((await admin.post(key).send({ why: "  " })).status).toBe(400);
    expect(service.seen.filter((one) => one.key === KEYS.referee), "nothing was asked of the referee's side").toEqual([]);

    const opened = await admin.post(key).send({ why: "the test is over" });
    expect([opened.status, opened.body.key.name, opened.headers["cache-control"]]).toEqual([200, PLANTED, "no-store"]);
    expect(service.seen.at(-1)).toMatchObject({ key: KEYS.referee, body: { why: "the test is over" } });

    const reads = [];
    for (const path of ["", "/about", "/questions", "/samples", "/map", `/${BUILT}`, `/jobs/${BUILT}`]) reads.push(await admin.get(`/api/replicas${path}`));
    const others = [
      ...reads,
      await admin.post("/api/replicas").send({ sample: "shop-python" }), await admin.post(`/api/replicas/${BUILT}/repairs`).send({ diff: "x", origin: "outside" }),
      await admin.post(`/api/replicas/${BUILT}/stop`), await admin.post("/api/replicas/stop-all"), await admin.delete(`/api/replicas/${BUILT}`), await admin.get("/api/logs"),
    ];
    expect(others.map((one) => one.status)).toEqual([200, 200, 200, 200, 200, 200, 200, 202, 200, 200, 200, 200, 200]);
    const told = others.map((one) => one.text).join("\n");
    for (const secret of [PLANTED, ...Object.values(KEYS), service.url]) expect(told).not.toContain(secret);
  });
});
