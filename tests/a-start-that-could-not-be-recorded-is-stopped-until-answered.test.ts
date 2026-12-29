import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { hybridBackendStandIn, type HybridBackendStandIn } from "./helpers/hybrid-backend-stand-in";
import { saidOfRun } from "../shared/product-stops";

/**
 * SAFETY: a scan the engine took and this console could not record is stopped, and that stop is owed until it is
 * answered: no row here would show the run. "No such scan run" to this console's own key is no end of it, as
 * Athena-Backend started it with its own; so the backend is asked for its own Stop as well.
 */
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let hybrid: HybridBackendStandIn;
let admin: Awaited<ReturnType<typeof signIn>>;
let answer: { status: number; body: unknown } | null = null;
const aborted: string[] = [];
const engine = http.createServer((req, res) => {
  req.resume().on("end", () => {
    const json = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    const at = req.url ?? "/";
    if (at === "/health") return json(200, { status: "ok" });
    if (at === "/api/scans/active") return json(200, { active: [] });
    if (at.endsWith("/abort")) {
      aborted.push(at.split("/")[3]);
      return answer === null ? undefined : json(answer.status, answer.body);
    }
    json(202, { run_id: randomUUID(), state: "running" });
  });
});

beforeAll(async () => {
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  const url = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  Object.assign(process.env, { ATHENA_ENGINE_URL: url, ATHENA_ENGINE_KEY: "k" });
  hybrid = await hybridBackendStandIn({ engine: { url, key: "k" } });
  process.env.ATHENA_FAILSAFE_URL = hybrid.url;
  vi.resetModules();
  admin = await signIn(await makeApp());
  await signInToBackend(admin);
  const { productStopTiming } = await import("../server/product-stops");
  Object.assign(productStopTiming, { answerMs: 200, againMs: 100 });
  (await import("../server/owed-pauses")).owedPauseTiming.answerMs = 200;
});
afterAll(async () => {
  (await import("../server/product-stops"))._haltForTests();
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL"]) delete process.env[name];
  await hybrid.close();
  engine.closeAllConnections();
  await new Promise<void>((done) => engine.close(() => done()));
});

it("SAFETY: is sent its stop again until the engine answers, is shown with why, and is asked for at the backend too", async () => {
  const { storage } = await import("../server/storage-unified");
  const clientId = (await admin.post("/api/clients").send({ name: "N", company: "N", email: "n@x.test" })).body.id;
  await admin.post("/api/sites").send({ clientId, name: "N", url: "https://acme.example" });
  hybrid.holdStops();
  vi.spyOn(storage, "createTest").mockRejectedValue(new Error("disk full"));
  const started = await admin.post("/api/scans").send({ consent: true, clientId, target: "https://acme.example/" });
  vi.restoreAllMocks();
  expect([started.status, started.body.stopped, started.body.sentAgain]).toEqual([500, false, true]);
  expect(started.body.error).toMatch(/could not be recorded here .*did not take .*The stop is owed/);
  const runId = started.body.runId as string;
  const runs = async () => ((await admin.get("/api/stop-list")).body.products.scans.runs as Array<Parameters<typeof saidOfRun>[0]>).filter((one) => one.runId === runId);
  await vi.waitFor(() => expect(aborted.filter((one) => one === runId).length).toBeGreaterThan(2), { timeout: 10_000 });
  const direct = (await runs()).find((one) => !one.atBackend)!;
  expect(saidOfRun(direct, () => "then")).toMatch(/^This console could not record the start of this scan, and sent it a stop; the scan was not confirmed stopped\. Sent, no answer/);
  // The backend's own Stop has no answer either, and is owed beside it.
  const theirs = async () => ((await admin.get("/api/stop-list")).body.products.scans.runs as Array<Parameters<typeof saidOfRun>[0]>).find((one) => one.atBackend);
  await vi.waitFor(async () => expect((await theirs())?.last.state).toBe("sending_again"), { timeout: 10_000 });
  hybrid.releaseStops();
  await vi.waitFor(async () => expect((await theirs())?.last.state).toBe("taken"), { timeout: 10_000 });

  answer = { status: 200, body: { state: "aborting" } };
  await vi.waitFor(async () => expect((await runs()).find((one) => !one.atBackend)?.last.state).toBe("taken"), { timeout: 10_000 });
  const sent = aborted.length;
  await new Promise((over) => setTimeout(over, 500));
  expect(aborted.length, "sent again after it was taken").toBe(sent);
});
