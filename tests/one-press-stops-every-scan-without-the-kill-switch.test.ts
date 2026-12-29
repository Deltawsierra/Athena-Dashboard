import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";

import { makeApp, signIn, TEST_ADMIN_PASSWORD } from "./helpers";
import { clearProductEnv, productStandIn, type ProductStandIn } from "./helpers/product-stand-ins";

/**
 * SAFETY: whoever may stop one scan stops them all with one press (POST /api/scans/stop-all,
 * server/product-stops.ts), from memory, while the store hangs, and without the kill switch. What came of
 * each is said by itself, and one that nobody answered is sent again until the engine answers.
 */
let engine: ProductStandIn;
let app: Express;
/** What the engine answers to the stop of each run; null: nothing. */
let answers: Record<string, { status: number; body: unknown } | null>;

beforeEach(async () => {
  answers = { "run-1": { status: 200, body: { state: "aborting" } }, "run-2": null, "run-3": { status: 200, body: { state: "completed", detail: "not running" } } };
  engine = await productStandIn((path) => { const run = /scans\/(run-\d)\/abort/.exec(path)?.[1]; return run === undefined ? { status: 200, body: {} } : answers[run]; });
  Object.assign(process.env, { ATHENA_ENGINE_URL: engine.url, ATHENA_ENGINE_KEY: "ce_op_test" });
  vi.resetModules();
  app = await makeApp();
  const { storage } = await import("../server/storage-unified");
  for (const role of ["user", "operator"]) await storage.createUser({ username: role, password: TEST_ADMIN_PASSWORD, role, isActive: true });
  const client = await storage.createClient({ name: "Harbor" } as never);
  for (const [n, status] of [[1, "running"], [2, "running"], [3, "running"], [4, "completed"]] as const) {
    await storage.createTest({ clientId: client.id, testType: "vulnerability-scan", status, findings: { runId: `run-${n}`, target: `https://t${n}.example`, results: [] } } as never);
  }
  const { productStopTiming } = await import("../server/product-stops");
  Object.assign(productStopTiming, { answerMs: 300, againMs: 100 });
}, 60_000);
afterEach(async () => {
  vi.restoreAllMocks();
  (await import("../server/product-stops"))._haltForTests();
  await engine.close();
  clearProductEnv();
});
const sent = (run: string) => engine.seen.filter((one) => one.path.includes(`/${run}/abort`)).length;

describe("the stop of every scan", () => {
  it.each(["user", "operator"])("goes for a signed-in %s with the store hanging, and an unanswered one is sent again until it is answered", async (who) => {
    const agent = await signIn(app, who);
    const { storage } = await import("../server/storage-unified");
    for (const name of ["getTest", "getAllTests", "createActivityLog", "saveOwedPause", "getUser", "getAIControlSettings"]) {
      vi.spyOn(storage as unknown as Record<string, () => unknown>, name).mockImplementation(() => new Promise<never>(() => undefined));
    }
    const answer = await agent.post("/api/scans/stop-all");
    expect([answer.status, answer.body.code]).toEqual([504, "stop_unanswered"]);
    const { scans } = answer.body.products;
    expect([scans.sent, scans.left]).toEqual([3, []]);
    const by = Object.fromEntries(scans.runs.map((one: { runId: string; last: { state: string; notes: string[] } }) => [one.runId, one.last]));
    expect([by["run-1"].state, by["run-2"].state, by["run-3"].state]).toEqual(["taken", "sending_again", "taken"]);
    expect(by["run-3"].notes[0]).toContain("had ended already");
    expect([sent("run-1"), sent("run-4")]).toEqual([1, 0]);

    answers["run-2"] = { status: 200, body: { state: "aborting" } };
    await vi.waitFor(async () => {
      const now = (await agent.get("/api/stop-list")).body.products.scans.runs;
      expect(now.map((one: { last: { state: string } }) => one.last.state)).toEqual(["taken", "taken", "taken"]);
    }, { timeout: 15_000 });
    expect(sent("run-2")).toBeGreaterThan(1);
    // It is no kill switch: nothing is held back by it.
    vi.restoreAllMocks();
    expect((await (await signIn(app)).get("/api/ai-control")).body.killSwitchEnabled).toBe(false);
  }, 60_000);

  it("goes with the one press of the server's own page for a person who may not engage the kill switch", async () => {
    answers["run-2"] = { status: 500, body: {} };
    const page = await (await signIn(app, "user")).post("/stop/all").type("form").send({});
    const lines = Array.from(page.text.matchAll(/<p role="status">([^<]*)<\/p>/g), (one) => one[1]);
    expect(lines[0]).toBe("Athena: the kill switch was not engaged, as this server takes it from an administrator alone. Every scan was sent its stop.");
    expect(lines[1]).toContain("3 stops were sent");
    expect(lines[2]).toMatch(/^Athena, https:\/\/t2\.example: Sent, no answer that it was taken, sending again\./);
    expect(lines[3]).toMatch(/^Athena, https:\/\/t1\.example: The engine took the stop at .* UTC\.$/);
  }, 60_000);
});
