import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";
import { randomUUID } from "node:crypto";

import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";

/**
 * What a stop is pressed from (GET /api/stop-list, server/stop-list.ts): the runs that
 * may be running and the deployments there are to pause, served from this server's
 * memory to every session that holds its stops, whatever its store and Athena-Backend do.
 */
let app: Express;
let storage: typeof import("../server/storage-unified")["storage"];
let stopList: typeof import("../server/stop-list");
let admin: ReturnType<typeof request.agent>;

beforeEach(async () => {
  vi.resetModules();
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  ({ storage } = await import("../server/storage-unified"));
  stopList = await import("../server/stop-list");
  app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  admin = request.agent(app);
  await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
}, 120_000);
afterEach(() => vi.restoreAllMocks());

const orders = { uuid: randomUUID(), name: "Order desk", environment: "production" };

describe("the stop list", () => {
  it("names each scan that may be running and each deployment read, with the store silent", async () => {
    const client = await storage.createClient({ name: "R", company: "R", email: "r@r.test" });
    const scan = async (runId: string, status: string) => storage.createTest({
      clientId: client.id, testType: "vulnerability-scan", status, findings: { runId, target: "https://t.example/", results: [] },
    });
    const running = await scan("run-1", "running");
    await scan("run-2", "completed");
    stopList.noteDeployments([orders]);
    for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(storage))) {
      if (name === "constructor" || name.startsWith("peek") || typeof (storage as unknown as Record<string, unknown>)[name] !== "function") continue;
      vi.spyOn(storage as unknown as Record<string, () => unknown>, name).mockImplementation(() => new Promise<never>(() => undefined));
    }
    const { body, status } = await admin.get("/api/stop-list");
    expect(status).toBe(200);
    expect(body.scans).toMatchObject([{ testId: running.id, runId: "run-1", target: "https://t.example/", status: "running" }]);
    expect(body.deployments).toMatchObject([{ ...orders, seenAt: expect.any(String) }]);
  });

  it("says that the scans are not known, never none, before the recorded ones have been read", async () => {
    vi.spyOn(storage, "peekAllTests").mockReturnValue(null);
    expect((await admin.get("/api/stop-list")).body.scans).toBeNull();
  });

  it("shows deployments to an administrator only, and nothing to nobody", async () => {
    stopList.noteDeployments([orders]);
    await admin.post("/api/users").send({ username: "reader", password: "a-reader-password", role: "user" }); // pragma: allowlist secret
    const reader = request.agent(app);
    await reader.post("/api/auth/login").send({ username: "reader", password: "a-reader-password" }); // pragma: allowlist secret
    expect((await reader.get("/api/stop-list")).body).toMatchObject({ deployments: null, scans: [] });
    expect((await request(app).get("/api/stop-list")).status).toBe(401);
  });

  it("keeps a deployment's name over a restart, writes a page that polls once, and lets go of one nobody reads", async () => {
    const save = vi.spyOn(storage, "saveKnownDeployments");
    for (let i = 0; i < 5; i += 1) stopList.noteDeployments([orders]);
    await vi.waitFor(async () => expect(await storage.getKnownDeployments()).toHaveLength(1));
    expect(save).toHaveBeenCalledTimes(1);
    stopList.noteDeployments([{ ...orders, name: "Order desk 2" }]);
    expect(save.mock.calls.length + 0).toBeLessThanOrEqual(2);
    await vi.waitFor(async () => expect((await storage.getKnownDeployments())[0].name).toBe("Order desk 2"));
    stopList._resetStopListForTests();
    expect(stopList.knownDeployments()).toEqual([]);
    await stopList.learnKnownDeployments();
    expect(stopList.knownDeployments()).toMatchObject([{ uuid: orders.uuid, name: "Order desk 2" }]);
    expect(stopList.knownDeployments(Date.now() + stopList.KEPT_FOR_MS + 1)).toEqual([]);
  });

  it("a name that cannot be kept is still listed, and is written with the next read of it", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const save = vi.spyOn(storage, "saveKnownDeployments").mockRejectedValueOnce(new Error("SQLITE_FULL"));
    stopList.noteDeployments([orders]);
    await vi.waitFor(() => expect(said).toHaveBeenCalled());
    expect(stopList.knownDeployments()).toHaveLength(1);
    stopList.noteDeployments([orders]);
    await vi.waitFor(async () => expect(await storage.getKnownDeployments()).toHaveLength(1));
    expect(save).toHaveBeenCalledTimes(2);
  });
});
