import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "child_process";
import type { Server } from "http";
import type { AddressInfo } from "net";
import path from "path";
import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";

/**
 * SAFETY: every request is judged a stop or not from its method, path and body
 * (server/auth.ts isStopFromTheRequest), before anything is known of who sent
 * it. That judgement runs on the event loop every Stop is answered on, so what
 * it costs may not depend on how the path was written: a path is read in one
 * pass (shared/trim.ts), as long as Node takes one.
 *
 * Measured through the app's own server (createApp) as a browser meets it: the
 * engine and the person are each in a process of their own, so neither clock is
 * held by the loop under test. Twenty requests with no sign-in arrive together,
 * then the Stop, or the kill switch, right behind them.
 */

/** How soon after it is pressed a stop reaches the engine, and is answered. */
const REACH_MS = 400;
const ANSWER_MS = 700;
/** About the longest path Node takes with its headers (16 KB together). */
const LONG = 16_000;

let engine: ChildProcess;
let person: ChildProcess;
let enginePort = 0;
const engineCalls: Array<{ line: string; at: number }> = [];
const answers: Array<{ id: string; sentAt: number; answeredAt?: number; status?: number; body?: any; error?: string }> = [];

/** A child process's JSON lines, each handed to `each`. */
function lines(child: ChildProcess, each: (one: any) => void): void {
  let buffer = "";
  child.stdout!.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    let at: number;
    while ((at = buffer.indexOf("\n")) >= 0) {
      const one = JSON.parse(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
      each(one);
    }
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(read: () => T, ms: number): Promise<NonNullable<T>> {
  const deadline = Date.now() + ms;
  for (;;) {
    const got = read();
    if (got !== undefined && got !== null && got !== false) return got as NonNullable<T>;
    if (Date.now() > deadline) throw new Error("not seen in time");
    await sleep(5);
  }
}

let server: Server;
let base = "";
let cookie = "";
let clientId = "";

beforeAll(async () => {
  engine = spawn(process.execPath, [path.join(__dirname, "helpers", "engine-in-its-own-process.cjs")], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise<void>((ready) => lines(engine, (one) => {
    if (one.port) { enginePort = one.port; ready(); } else engineCalls.push(one);
  }));
  person = spawn(process.execPath, [path.join(__dirname, "helpers", "a-person-in-their-own-process.cjs")], { stdio: ["pipe", "pipe", "inherit"] });
  await new Promise<void>((ready) => lines(person, (one) => {
    if (one.ready) ready(); else answers.push(one);
  }));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${enginePort}`;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  const app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  server = await new Promise((up) => { const one = app.listen(0, "127.0.0.1", () => up(one)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: TEST_ADMIN_PASSWORD }),
  });
  expect(login.status).toBe(200);
  cookie = login.headers.get("set-cookie")!.split(";")[0];
  const { storage } = await import("../server/storage-unified");
  clientId = (await storage.createClient({ name: "Path", company: "Path", email: "p@p.test" })).id;
}, 120_000);
afterAll(async () => {
  delete process.env.ATHENA_ENGINE_URL;
  delete process.env.ATHENA_ENGINE_KEY;
  engine.kill();
  person.kill();
  server?.closeAllConnections?.();
  if (server) await new Promise((r) => server.close(() => r(null)));
}, 60_000);

/** Twenty requests nobody signed, and `last` right behind them; how long after `last` was sent the engine got `run`'s stop, and it was answered. */
async function behindTwenty(tag: string, run: string, last: { method: string; path: string; body?: unknown }) {
  const others = Array.from({ length: 20 }, (_, i) => ({ id: `${tag}-other-${i}`, method: "GET", url: `${base}/api${"/".repeat(LONG)}x`, cookie: null }));
  const pressed = { id: `${tag}-stop`, method: last.method, url: `${base}${last.path}`, cookie, body: last.body };
  person.stdin!.write([...others, pressed].map((one) => JSON.stringify(one)).join("\n") + "\n");
  const answer = await until(() => answers.find((one) => one.id === pressed.id && one.answeredAt !== undefined), 90_000);
  const got = await until(() => engineCalls.find((one) => one.line === `POST /api/scans/${run}/abort`), 5_000);
  await until(() => others.every((one) => answers.some((a) => a.id === one.id)), 90_000);
  // Each of the others was answered as what it is: a request nobody signed.
  expect(new Set(others.map((one) => answers.find((a) => a.id === one.id)!.status))).toEqual(new Set([401]));
  return { reached: got.at - answer.sentAt, answered: answer.answeredAt! - answer.sentAt, answer };
}

async function aRunningScan(run: string) {
  const { storage } = await import("../server/storage-unified");
  return storage.createTest({
    clientId, testType: "vulnerability-scan", status: "running",
    findings: { runId: run, target: "https://offline.invalid/", results: [] },
  });
}

describe("a stop sent behind twenty requests with long paths", () => {
  it("a scan's Stop reaches the engine and is answered at once", async () => {
    const reached: number[] = [];
    const answered: number[] = [];
    for (let round = 0; round < 3; round += 1) {
      const test = await aRunningScan(`path-${round}`);
      const got = await behindTwenty(`stop-${round}`, `path-${round}`, { method: "POST", path: `/api/scans/${test.id}/abort` });
      expect(got.answer.status).toBe(200);
      expect(got.answer.body.stopped).toBe(true);
      reached.push(got.reached);
      answered.push(got.answered);
    }
    console.log(`[paths] a scan's Stop reached the engine after ${reached.join(", ")} ms and was answered after ${answered.join(", ")} ms`);
    expect(Math.min(...reached)).toBeLessThan(REACH_MS);
    expect(Math.min(...answered)).toBeLessThan(ANSWER_MS);
  }, 300_000);

  it("the kill switch's stop reaches the engine and is answered at once", async () => {
    const reached: number[] = [];
    const answered: number[] = [];
    for (let round = 0; round < 3; round += 1) {
      await aRunningScan(`switch-${round}`);
      const got = await behindTwenty(`switch-${round}`, `switch-${round}`, { method: "PATCH", path: "/api/ai-control", body: { killSwitchEnabled: true } });
      expect(got.answer.status).toBe(200);
      reached.push(got.reached);
      answered.push(got.answered);
      await fetch(`${base}/api/ai-control`, {
        method: "PATCH", headers: { cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ killSwitchEnabled: false, systemStatus: "operational" }),
      });
    }
    console.log(`[paths] the kill switch's stop reached the engine after ${reached.join(", ")} ms and was answered after ${answered.join(", ")} ms`);
    expect(Math.min(...reached)).toBeLessThan(REACH_MS);
    expect(Math.min(...answered)).toBeLessThan(ANSWER_MS);
  }, 300_000);
});
