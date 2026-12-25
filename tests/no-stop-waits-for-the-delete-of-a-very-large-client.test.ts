import { afterAll, beforeAll, expect, it, vi } from "vitest";
import Database from "better-sqlite3";

import { aDashboard, answerOf, aroundAHeldStore, close, reachOf, type Around, type Dashboard } from "./helpers/a-dashboard-on-a-held-store";

/**
 * SAFETY: a client's delete is one transaction, so that nothing of it is ever half gone. On a
 * client with a hundred thousand rows that takes the store a while, and for that while nobody
 * else can write. No stop waits for it: a scan's Stop, a retest's and the kill switch, pressed
 * once the delete is under way, are each at the engine before it is done.
 */

vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });
let around: Around;
let dash: Dashboard;
beforeAll(async () => { around = await aroundAHeldStore(); dash = await aDashboard("retest-1"); });
afterAll(async () => { await close(dash); await around.end(); });

const FINDINGS = 1_000, SIGHTINGS = 100_000, LINES = 20_000;

it("a scan's Stop, a retest's and the kill switch reach the engine while a hundred thousand rows are being deleted", async () => {
  const big = await dash.storage.createClient({ name: "Big", company: "Big", email: "big@b.test" });
  const file = new Database(dash.dbPath, { timeout: 30_000 });
  file.transaction(() => {
    const finding = file.prepare("INSERT INTO findings (id, fingerprint, client_id, engagement_ref, type, status, first_seen_at, last_seen_at, times_seen, source, is_sample) " +
      "VALUES (?, ?, ?, ?, 'xss', 'open', 1, 1, 1, 'dashboard-direct', 0)");
    for (let i = 0; i < FINDINGS; i += 1) finding.run(`f${i}`, `f${i}`, big.id, big.id);
    const sighting = file.prepare("INSERT INTO finding_sightings (id, finding_id, run_id, test_id, seen, observed_at, source) VALUES (?, ?, ?, NULL, 1, 1, 'dashboard-direct')");
    for (let i = 0; i < SIGHTINGS; i += 1) sighting.run(`s${i}`, `f${i % FINDINGS}`, `r${i}`);
    const line = file.prepare("INSERT INTO activity_logs (id, action, entity_type, entity_id, timestamp) VALUES (?, 'updated', 'finding', ?, 1)");
    for (let i = 0; i < LINES; i += 1) line.run(`l${i}`, `f${i % FINDINGS}`);
  })();
  file.close();

  // The delete's own step in the store has begun once the store's answer to it is being waited for.
  const deleting = vi.spyOn(dash.storage, "deleteClient");
  const calls = around.engineCalls.length;
  const pressed = around.send(dash.base, dash.cookie, { method: "DELETE", path: `/api/clients/${big.id}` });
  await vi.waitFor(() => expect(deleting).toHaveBeenCalled(), { timeout: 30_000, interval: 1 });
  const began = Date.now();
  let done = 0;
  void (deleting.mock.results[0].value as Promise<unknown>).then(() => { done = Date.now(); });
  const presses = [
    { method: "POST", path: `/api/scans/${dash.testId}/abort` },
    { method: "POST", path: "/api/retests/retest-1/abort" },
    { method: "PATCH", path: "/api/ai-control", body: { killSwitchEnabled: true } },
  ].map((one) => around.send(dash.base, dash.cookie, one));
  const reached = await reachOf(around, calls, 0, ["scan-of-retest-1", "retest-1", "ks-retest-1"]);
  const deleted = await answerOf(around, pressed, 60_000);
  expect([deleted.status, deleted.body]).toMatchObject([200, { removed: { findings: FINDINGS, sightings: SIGHTINGS }, activityLines: LINES }]);
  for (const id of presses) expect((await answerOf(around, id, 60_000)).status, id).toBe(200);
  const early = reached.map((at) => (at === null ? null : done - at));
  console.log(`[large delete] it took ${done - began} ms; the stops were at the engine ${early.join(", ")} ms before it was done`);
  for (const ms of early) expect(ms).toBeGreaterThan(0);
});
