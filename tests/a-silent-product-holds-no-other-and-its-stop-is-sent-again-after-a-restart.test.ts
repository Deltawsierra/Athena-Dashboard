import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";
import { signIn } from "./helpers";
import { noteDatabase, releaseAndRemove } from "./helpers/databases-in-use";
import { clearProductEnv, counted, inForce, productStandIn, type ProductStandIn } from "./helpers/product-stand-ins";

/**
 * SAFETY: a product that does not answer holds no other back, and its stop is sent again until it
 * answers, by the console that starts next as well (server/product-stops.ts). Once taken, it is not
 * sent again. Two consoles, one after the other, on one database file.
 */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let achilles: ProductStandIn;
let minotaur: ProductStandIn;
let dir: string;
beforeAll(async () => {
  achilles = await productStandIn(() => null);
  minotaur = await productStandIn(() => counted(0));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "athena-product-stops-"));
  Object.assign(process.env, {
    ATHENA_STORAGE: "sqlite", ATHENA_DB_PATH: path.join(dir, "athena.db"), SESSION_SECRET: "test-secret-that-is-at-least-32-characters", // pragma: allowlist secret
    ATHENA_ACHILLES_STOP_URL: achilles.url, ATHENA_ACHILLES_STOP_CUSTOMERS: "acme", ATHENA_ACHILLES_STOP_KEY_ACME: "key-of-acme",
    ATHENA_REPLICA_URL: minotaur.url, ATHENA_REPLICA_STOP_KEY: "key-that-stops",
  });
});
afterAll(async () => {
  clearProductEnv();
  delete process.env.ATHENA_DB_PATH;
  process.env.ATHENA_STORAGE = "memory";
  await Promise.all([achilles.close(), minotaur.close()]);
  await releaseAndRemove([dir]);
});

/** A console, its modules loaded anew as in a process of its own. */
async function start() {
  vi.resetModules();
  await noteDatabase();
  const { createApp } = await import("../server/app");
  const stops = await import("../server/product-stops");
  const { owedPauseTiming } = await import("../server/owed-pauses");
  Object.assign(stops.productStopTiming, { answerMs: 100, againMs: 100 });
  Object.assign(owedPauseTiming, { answerMs: 100 });
  const app = createApp();
  await (await import("../server/init-data")).initializeDefaultData();
  await adminHasSetPassword();
  return { stops, agent: await signIn(app, "admin", TEST_ADMIN_PASSWORD), storage: (await import("../server/storage-unified")).storage };
}

describe("a product that does not answer", () => {
  it("holds no other, and is sent its stop until it answers, after a restart too, and then no more", async () => {
    const first = await start();
    const [silent, other] = await Promise.all([first.agent.post("/api/achilles/stop-all"), first.agent.post("/api/replicas/stop-all")]);
    expect([other.status, other.body.count]).toEqual([200, 0]);
    expect([silent.status, silent.body.code, silent.body.products.achilles.customers[0].last.state]).toEqual([504, "stop_unanswered", "sending_again"]);
    await vi.waitFor(() => expect(achilles.seen.length).toBeGreaterThan(2), { timeout: 10_000 });
    await vi.waitFor(async () => expect((await first.storage.getOwedPauses()).map((row) => row.deploymentUuid)).toEqual(["stop:achilles:acme"]), { timeout: 10_000 });
    first.stops._haltForTests();
    // It is no deployment's pause, and is never sent on as one.
    expect((await first.agent.get("/api/assurance/owed-pauses")).body.pauses).toEqual([]);

    const second = await start();
    const before = achilles.seen.length;
    await vi.waitFor(() => expect(achilles.seen.length).toBeGreaterThan(before), { timeout: 10_000 });
    expect(achilles.seen.every((one) => one.headers.authorization === "Bearer key-of-acme")).toBe(true);
    // With the name on its row, before the restart and after it.
    expect(new Set(achilles.seen.map((one) => JSON.parse(one.body).answer.by))).toEqual(new Set(["admin"]));
    const list = async () => (await second.agent.get("/api/stop-list")).body.products.achilles.customers[0].last;
    expect((await list()).state).toBe("sending_again");
    achilles.answer = () => inForce();
    await vi.waitFor(async () => expect(await list()).toMatchObject({ state: "taken", since: "2026-01-02T03:04:05.000Z" }), { timeout: 10_000 });
    await vi.waitFor(async () => expect(await second.storage.getOwedPauses()).toEqual([]), { timeout: 10_000 });
    const sent = achilles.seen.length;
    await new Promise((done) => setTimeout(done, 600));
    expect(achilles.seen.length, "sent again after it was taken").toBe(sent);
    const actions = (await second.storage.getAllActivityLogs()).map((one) => one.action);
    expect(actions.filter((one) => /^(customer|replicas)_/.test(one)).sort()).toEqual(["customer_stop_owed", "customer_stopped", "replicas_all_stopped"]);
    second.stops._haltForTests();
  });
});
