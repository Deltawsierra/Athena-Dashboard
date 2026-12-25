import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { newServiceToken } from "./helpers/control-plane-stand-in";

/**
 * SAFETY: a scan whose run this dashboard's engine key could never read (the row says
 * `stop: "backend"`) is reached, as far as is known, only by Athena-Backend's own stop.
 *
 * Its direct Stop asked the engine first and the backend after the engine had
 * answered, so an engine that never answered held back the one stop that works for as
 * long as a stop is waited for, 20 seconds. Both are asked in the same moment now, and
 * each can be asked by itself; neither waits for the other or answers for it.
 *
 * The backend may take its stop and still owe it (202, `stop.state: "owed"`). That was
 * recorded as mirrored, and nothing more. What it said is kept and said now, and a
 * direct Stop the engine took changes nothing of it.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/** A server that keeps each POST it is sent and answers it by `answer`, or holds it while `held` is set. */
async function peer(first: { status: number; body: unknown }) {
  const seen: Array<{ path: string; body: string }> = [];
  const state = { answer: first, held: false };
  const waiting: Array<() => void> = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const json = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      const path = req.url ?? "/";
      if (path.startsWith("/api/token/")) return json(200, { access: "access-1", refresh: "refresh-1" });
      if (!/\/(abort|stop\/)$/.test(path)) return json(200, path.includes("/active") ? { active: [] } : []);
      seen.push({ path, body: raw });
      const answer = () => json(state.answer.status, state.answer.body);
      if (state.held) waiting.push(answer);
      else answer();
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return Object.assign(state, {
    seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    letGo: () => { state.held = false; waiting.splice(0).forEach((answer) => answer()); },
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  });
}

const NOT_KNOWN = { status: 404, body: { detail: "No such scan run" } };
const TAKEN = { status: 200, body: { state: "aborting" } };
const OWED = { status: 202, body: { status: "pending", stop: { state: "owed", detail: "Owed, not delivered: the engine did not answer." }, stop_saved: true } };
const DELIVERED = { status: 200, body: { status: "pending", stop: { state: "delivered", detail: "the engine answered 200" }, stop_saved: true } };

let engine: Awaited<ReturnType<typeof peer>>;
let backend: Awaited<ReturnType<typeof peer>>;
let admin: Awaited<ReturnType<typeof signIn>>;
let storage: typeof import("../server/storage-unified").storage;
let clientId = "";
beforeAll(async () => {
  engine = await peer(NOT_KNOWN);
  backend = await peer(DELIVERED);
  Object.assign(process.env, { ATHENA_ENGINE_URL: engine.url, ATHENA_ENGINE_KEY: "ce_op_test", ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_SERVICE_TOKEN: newServiceToken() });
  vi.resetModules();
  admin = await signIn(await makeApp());
  await signInToBackend(admin);
  ({ storage } = await import("../server/storage-unified"));
  clientId = (await storage.createClient({ name: "C", company: "C", email: "c@c.test" })).id;
});
afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_SERVICE_TOKEN"]) delete process.env[name];
  await engine.close();
  await backend.close();
});
beforeEach(() => {
  for (const one of [engine, backend]) { one.letGo(); one.seen.length = 0; }
  engine.answer = NOT_KNOWN;
  backend.answer = DELIVERED;
});

/** A scan recorded as running; `only`: one this key could never read. */
async function aScan(only = true) {
  const [runId, backendScanId] = [randomUUID(), randomUUID()];
  const findings = { runId, target: "https://offline.invalid/", results: [], backendScanId, ...(only ? { stop: "backend" } : {}) };
  const { id } = await storage.createTest({ clientId, testType: "vulnerability-scan", status: "running", findings });
  return { id, abort: `/api/scans/${runId}/abort`, stop: `/api/pentest/scans/${backendScanId}/stop/` };
}
const direct = (id: string) => admin.post(`/api/scans/${id}/abort`);
const atBackend = (id: string) => admin.post(`/api/scans/${id}/backend-stop`);
const onRow = async (id: string) => ((await storage.getTest(id))!.findings as { backendMirror?: Record<string, unknown> }).backendMirror;
const paths = (of: typeof engine) => of.seen.map((one) => one.path);

describe("the direct Stop of a scan only the backend can stop", () => {
  it("asks the backend while the engine has not answered, and answers when the engine does", async () => {
    engine.held = true;
    const scan = await aScan();
    let answered = false;
    const pressed = direct(scan.id).then((answer) => { answered = true; return answer; });
    await vi.waitFor(() => expect(paths(backend)).toEqual([scan.stop]));
    expect(paths(engine)).toEqual([scan.abort]);
    await vi.waitFor(async () => expect(await onRow(scan.id)).toMatchObject({ mirrored: true, stop: { state: "delivered" } }));
    expect(answered, "the engine still holds its answer").toBe(false);
    engine.letGo();
    expect((await pressed).status, "the engine does not know the run to this key").toBe(502);
    expect(paths(backend), "asked once").toHaveLength(1);
  });

  it("is answered as the engine answers, while the backend never does", async () => {
    backend.held = true;
    engine.answer = TAKEN;
    const scan = await aScan();
    expect((await direct(scan.id)).body).toMatchObject({ stopped: true });
    expect(paths(backend)).toEqual([scan.stop]);
    expect(await onRow(scan.id), "nothing said for it").toBeUndefined();
  });

  it("taken by the engine, marks nothing as done that the backend still owes", async () => {
    engine.answer = TAKEN;
    backend.answer = OWED;
    const scan = await aScan();
    expect((await direct(scan.id)).body).toMatchObject({ stopped: true });
    await vi.waitFor(async () => expect(await onRow(scan.id)).toMatchObject({ mirrored: true, stop: { state: "owed", detail: OWED.body.stop.detail } }));
    const log = async () => (await storage.getActivityLogsByEntity("test", scan.id)).map((one) => [one.action, (one.details as { stop?: string } | null)?.stop]);
    await vi.waitFor(async () => expect(await log()).toContainEqual(["abort_mirrored", "owed"]));
  });

  it("of any other scan the backend started, tells the backend after the engine has answered, as before", async () => {
    engine.held = true;
    engine.answer = TAKEN;
    const scan = await aScan(false);
    const pressed = direct(scan.id).then((answer) => answer);
    await vi.waitFor(() => expect(paths(engine)).toEqual([scan.abort]));
    expect(paths(backend)).toEqual([]);
    engine.letGo();
    expect((await pressed).body).toMatchObject({ stopped: true });
    await vi.waitFor(() => expect(paths(backend)).toEqual([scan.stop]));
    expect(JSON.parse(backend.seen[0].body).reason).toContain("the engine accepted the stop");
  });
});

describe("the backend's own Stop, asked for by itself", () => {
  it.each([["delivered", DELIVERED, DELIVERED.body.stop], ["owed", OWED, OWED.body.stop]] as const)("says what the backend said (%s), and asks the engine nothing", async (state, answer, stop) => {
    backend.answer = answer;
    const scan = await aScan();
    const said = await atBackend(scan.id);
    expect(said.status).toBe(200);
    expect(said.body).toEqual({ asked: true, state, detail: stop.detail, readAt: expect.stringMatching(/^\d{4}-/) });
    expect(paths(backend)).toEqual([scan.stop]);
    expect(paths(engine)).toEqual([]);
    await vi.waitFor(async () => expect(await onRow(scan.id)).toMatchObject({ stop: { state } }));
  });

  it.each([[{}], [{ stop: "delivered" }], [{ stop: { state: "done" } }], [null]])("an answer that does not say (%j) is never read as carried out", async (body) => {
    backend.answer = { status: 200, body };
    expect((await atBackend((await aScan()).id)).body).toMatchObject({ asked: true, state: null });
  });

  it("refused by the backend, says so in its words", async () => {
    backend.answer = { status: 403, body: { detail: "Not yours to stop." } };
    const said = await atBackend((await aScan()).id);
    expect(said.status).toBe(502);
    expect(said.body.error).toMatch(/^Athena-Backend did not take the stop: .*Not yours to stop\./);
  });

  it("goes while the direct one hangs, and under an engaged kill switch; and there is none for a scan the backend did not start", async () => {
    const scan = await aScan();
    engine.held = true;
    void direct(scan.id).then(() => undefined, () => undefined);
    await vi.waitFor(() => expect(paths(engine)).toHaveLength(1));
    expect((await atBackend(scan.id)).status).toBe(200);
    engine.letGo();
    await storage.updateAIControlSettings({ killSwitchEnabled: true });
    try {
      expect((await atBackend(scan.id)).status).toBe(200);
    } finally {
      await storage.updateAIControlSettings({ killSwitchEnabled: false });
    }
    const own = await storage.createTest({ clientId, testType: "vulnerability-scan", status: "running", findings: { runId: "run-own", target: "https://offline.invalid/", results: [] } });
    expect((await atBackend(own.id)).status).toBe(409);
    expect((await atBackend(randomUUID())).status).toBe(404);
  });
});
