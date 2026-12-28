import { afterEach, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { makeApp, signIn } from "./helpers";

/**
 * A list of tests said "running" of a run that had ended for as long as nobody
 * opened that scan's own page: only that page's read wrote the end down. A read
 * of the list now has the runs it calls running looked for in the engine's own
 * list, and the end of one that is gone is in the list read next. While a run
 * goes on, its row says when the engine was last heard on it.
 */
let engine: http.Server | null = null;
afterEach(async () => {
  engine?.closeAllConnections();
  await new Promise((done) => engine ? engine.close(done) : done(null));
  delete process.env.ATHENA_ENGINE_URL;
  delete process.env.ATHENA_ENGINE_KEY;
});

it("writes the end of a run the engine no longer lists, and says when it last heard of one that goes on", async () => {
  engine = http.createServer((req, res) => {
    const say = (body: unknown) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.url === "/api/scans/active") return say({ active: [{ run_id: "goes-on", state: "running" }] });
    if (req.url === "/api/scans/has-ended") return say({ run_id: "has-ended", state: "failed", done: true, findings: [] });
    return say({ status: "ok" });
  });
  await new Promise<void>((ready) => engine!.listen(0, "127.0.0.1", ready));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "k";
  vi.resetModules();
  const app = await makeApp();
  const admin = await signIn(app);
  const { storage } = await import("../server/storage");
  const client = await storage.createClient({ name: "Lab", company: "Lab", email: "lab@lab.invalid" } as never);
  for (const runId of ["goes-on", "has-ended"]) {
    await storage.createTest({ clientId: client.id, siteId: null, testType: "penetration-testing", status: "running", findings: { runId, target: "http://127.0.0.1/" } } as never);
  }
  const list = async () => Object.fromEntries((await admin.get("/api/tests")).body.map((one: { findings: { runId: string } }) => [one.findings.runId, one]));

  expect((await list())["has-ended"]).toMatchObject({ status: "running", engineReadAt: null });
  await vi.waitFor(async () => expect((await list())["has-ended"].status).toBe("failed"), { timeout: 5_000 });
  const read = await list();
  expect(read["goes-on"].status).toBe("running");
  expect(Date.parse(read["goes-on"].engineReadAt)).toBeGreaterThan(Date.now() - 60_000);
  expect("engineReadAt" in read["has-ended"]).toBe(false);
}, 30_000);
