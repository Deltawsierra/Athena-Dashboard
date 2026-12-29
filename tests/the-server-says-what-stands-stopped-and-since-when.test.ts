import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";

import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";

/**
 * GET /api/stopped (server/stopped.ts): the kill switch with when it was pressed and by whom, for a signed-in person.
 * The first press counts, not a later one or another setting's change; a switch that could not be read is "not read",
 * never "not engaged"; and a store that does not answer holds the answer no longer than its bound.
 */
let app: Express;
let storage: typeof import("../server/storage-unified")["storage"];
let admin: ReturnType<typeof request.agent>;

beforeEach(async () => {
  vi.resetModules();
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  ({ storage } = await import("../server/storage-unified"));
  app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  admin = request.agent(app);
  await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
}, 120_000);
afterEach(() => vi.restoreAllMocks());
const read = async () => (await admin.get("/api/stopped")).body;
const change = (body: Record<string, unknown>) => admin.patch("/api/ai-control").send(body);

describe("what stands stopped", () => {
  it("names when the switch was first pressed and by whom, until it is released", async () => {
    expect((await request(app).get("/api/stopped")).status).toBe(401);
    expect(await read()).toMatchObject({ killSwitch: { state: "not_engaged" }, achilles: [], deployments: false });
    const before = Date.now();
    await change({ killSwitchEnabled: true });
    const { killSwitch } = await read();
    expect(killSwitch).toMatchObject({ state: "engaged", atIs: "pressed", by: "admin" });
    expect(Date.parse(killSwitch.at)).toBeGreaterThanOrEqual(before);
    await change({ killSwitchEnabled: true });
    expect((await read()).killSwitch.at).toBe(killSwitch.at);
    await change({ killSwitchEnabled: false });
    expect((await read()).killSwitch).toEqual({ state: "not_engaged" });
  });

  it("a switch another dashboard pressed is said with when the settings were last changed, as that", async () => {
    await storage.updateAIControlSettings({ killSwitchEnabled: true, lastModifiedBy: null });
    expect((await read()).killSwitch).toMatchObject({ state: "engaged", atIs: "last_changed", by: null });
  });

  it("a store that fails or hangs is said as not read, in time, and a press held in memory is said all the same", async () => {
    vi.spyOn(storage, "getAIControlSettings").mockRejectedValue(new Error("disk is gone"));
    expect((await read()).killSwitch).toEqual({ state: "not_read", why: "disk is gone" });
    vi.spyOn(storage, "getAIControlSettings").mockReturnValue(new Promise(() => undefined));
    expect((await read()).killSwitch.state).toBe("not_read");
    vi.spyOn(storage, "updateAIControlSettings").mockRejectedValue(new Error("disk is gone"));
    await change({ killSwitchEnabled: true });
    expect((await read()).killSwitch).toMatchObject({ state: "engaged", atIs: "pressed", by: "admin" });
  });
});
