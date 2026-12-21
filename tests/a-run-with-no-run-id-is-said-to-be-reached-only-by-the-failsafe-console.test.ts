import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A run the engine started with no run id a stop can address is named by no
 * scan Stop and by no kill switch: only the Failsafe console (pause, stand
 * down or terminate the engine) reaches it. The engine's start answer for such
 * a run told the operator that "the kill switch on the AI Control page, or a
 * failsafe pause, stops it".
 *
 * Now it says plainly that only the Failsafe console reaches it. A run whose
 * id is blank after trimming is still sent the kill switch's stop by that id
 * (shared/engine-record.ts stopIdFrom), and its answer still says so.
 *
 * (The retest launch's own words for a retest with no run id are pinned in
 * tests/every-launch-answer-is-read-by-its-answer-field-and-a-202-is-never-done.test.ts.)
 */

let startBody: Record<string, unknown> = {};
const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  req.on("data", () => undefined);
  req.on("end", () => {
    res.writeHead(req.url === "/api/scan" ? 202 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/scan" ? startBody : { detail: "Not Found" }));
  });
});

let engine: typeof import("../server/engine");

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "dashboard-key";
  vi.resetModules();
  engine = await import("../server/engine");
});

afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  server.closeAllConnections?.();
  await new Promise<void>((r) => server.close(() => r()));
});

const start = async (body: Record<string, unknown>) => {
  startBody = body;
  return engine.startScan({ target: "https://nostop.example/", engagementRef: "eng-1", scope: ["nostop.example"] } as never);
};

describe("a scan start the engine answered with no run id a stop can address", () => {
  for (const [label, body] of [
    ["no run_id", { state: "running" }],
    ["run_id null", { run_id: null, state: "running" }],
    ["run_id \"..\"", { run_id: "..", state: "running" }],
    ["run_id \"a/b\"", { run_id: "a/b", state: "running" }],
  ] as const) {
    it(`(${label}) says only the Failsafe console reaches it, and never that the kill switch stops it`, async () => {
      const started = await start(body);
      expect(started.runId).toBeNull();
      expect(started.stopId ?? null).toBeNull();
      expect(started.warning).toContain("so no Stop and no kill switch here can name it");
      expect(started.warning).toContain("only the Failsafe console reaches it (pause, stand down or terminate the engine)");
      expect(started.warning).not.toMatch(/kill switch (on the AI Control page )?(, or a failsafe pause, )?stops it/);
    });
  }

  it("(run_id \" \", blank after trimming) says the kill switch sends it a stop by that id, and that the Failsafe console reaches it", async () => {
    const started = await start({ run_id: " ", state: "running" });
    expect(started.runId).toBeNull();
    expect(started.stopId).toBe(" ");
    expect(started.warning).toBe(
      "the engine answered HTTP 202 to this scan start with a run id no Stop here is offered for (run_id: \" \"): it is " +
      "recorded as running, the kill switch on the AI Control page sends it a stop by that id, and the Failsafe console " +
      "(pause, stand down or terminate the engine) reaches it",
    );
  });

  it("a run id a stop can name carries no such warning", async () => {
    const started = await start({ run_id: "run-1", state: "running" });
    expect(started.runId).toBe("run-1");
    expect(started.warning).toBeUndefined();
  });
});
