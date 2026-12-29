import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import type request from "supertest";
import { makeApp, signIn, signInToBackend } from "./helpers";

/**
 * An answer from the engine, Athena-Backend or the assistant is read up to a
 * limit (server/answer-body.ts). A reader is told when an answer was larger than
 * that: never an empty list, never "not JSON", never a refusal.
 *
 * SAFETY: a stop's own answer that is too large says nothing of the stop. It is
 * read as neither taken nor refused: the stop is sent once more, and when that
 * does not settle it, what came of it is said to be unknown.
 */

type Agent = Awaited<ReturnType<typeof signIn>>;
type Answer = { status: number; body?: unknown; headers?: Record<string, string>; large?: number };
interface Service { url: string; calls: string[]; answer: (line: string) => Answer | undefined; /** Bytes of large bodies its connections took. */ sent: number; close: () => Promise<void> }

const MIB = 1024 * 1024;
const PIECE = Buffer.alloc(64 * 1024, "x");

/**
 * Sends JSON longer than `bytes`, that says `fields` for whoever would read it
 * whole: a piece at a time, each once the connection has taken the one before,
 * so what `took` counts is what was asked for. Ends when the connection does.
 */
async function sendLarge(res: http.ServerResponse, fields: Record<string, unknown>, bytes: number, took: (bytes: number) => void): Promise<void> {
  const closed = new Promise<void>((gone) => res.once("close", () => gone()));
  res.write(`${JSON.stringify({ ...fields, padding: "" }).slice(0, -2)}`);
  for (let sent = 0; sent < bytes && !res.destroyed; sent += PIECE.length) {
    took(PIECE.length);
    if (!res.write(PIECE)) await Promise.race([new Promise<void>((ready) => res.once("drain", () => ready())), closed]);
  }
  if (!res.destroyed) res.end('"}');
}

/** A service whose every answer the test decides: `large` pads the body past that many bytes. */
async function service(fallback: (line: string, raw: string) => Answer): Promise<Service> {
  const one: Service = { url: "", calls: [], answer: () => undefined, sent: 0, close: async () => undefined };
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const line = `${req.method} ${(req.url ?? "").split("?")[0]}`;
      one.calls.push(line);
      const said = one.answer(line) ?? fallback(line, raw);
      res.writeHead(said.status, { "Content-Type": "application/json", ...(said.headers ?? {}) });
      if (said.large === undefined) return void res.end(JSON.stringify(said.body ?? {}));
      void sendLarge(res, (said.body ?? {}) as Record<string, unknown>, said.large, (bytes) => { one.sent += bytes; });
    });
  });
  await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
  one.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  one.close = async () => { server.closeAllConnections?.(); await new Promise<void>((done) => server.close(() => done())); };
  return one;
}

let engine: Service;
let backend: Service;
let assistant: Service;
let admin: Agent;
let clientId = "";
let storage: typeof import("../server/storage-unified")["storage"];

beforeAll(async () => {
  engine = await service((line) => {
    if (line === "GET /api/scans/active") return { status: 200, body: { active: [] } };
    if (/^POST \/api\/scans\/[^/]+\/abort$/.test(line)) return { status: 200, body: { state: "aborting" } };
    return { status: 200, body: { status: "ok" } };
  });
  backend = await service((line, raw) => {
    if (line === "POST /api/token/") {
      const username = (JSON.parse(raw || "{}") as { username?: string }).username;
      return { status: 200, body: { access: `access-for-${username}`, refresh: `refresh-for-${username}` } };
    }
    return { status: 404, body: { detail: "Not found." } };
  });
  assistant = await service(() => ({ status: 200, body: { choices: [{ message: { content: "hello" } }] } }));
  process.env.ATHENA_ENGINE_URL = engine.url;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  process.env.ATHENA_FAILSAFE_URL = backend.url;
  process.env.ATHENA_FAILSAFE_USER = "svc-operator";
  process.env.ATHENA_FAILSAFE_PASSWORD = "svc-secret"; // pragma: allowlist secret
  process.env.ATHENA_ASSISTANT_URL = assistant.url;
  process.env.ATHENA_ASSISTANT_MODEL = "stub-model";
  const app = await makeApp();
  // A pause whose answer is not known is owed, and sent again: each answer here is for the press alone.
  app.locals.owedPauses.halt();
  admin = await signIn(app);
  await signInToBackend(admin as unknown as ReturnType<typeof request.agent>);
  storage = (await import("../server/storage-unified")).storage;
  clientId = (await storage.createClient({ name: "Large", company: "Large", email: "l@l.test" })).id;
}, 120_000);
afterAll(async () => {
  for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD",
    "ATHENA_ASSISTANT_URL", "ATHENA_ASSISTANT_MODEL"]) delete process.env[name];
  await Promise.all([engine, backend, assistant].map((one) => one.close()));
});
beforeEach(() => {
  for (const one of [engine, backend, assistant]) { one.calls.length = 0; one.answer = () => undefined; one.sent = 0; }
});

const running = (runId: string) => storage.createTest({
  clientId, testType: "vulnerability-scan", status: "running", findings: { runId, target: "https://offline.invalid/", results: [] },
});
/** Answers for one line, one after another; the last is kept. */
const inTurn = (wanted: string, answers: Answer[]) => {
  const left = [...answers];
  return (line: string) => (line === wanted ? (left.length > 1 ? left.shift() : left[0]) : undefined);
};
const LARGER = /larger than the \d+ (KiB|MiB) this dashboard reads/;

describe("a stop sent to the engine, whose answer is too large to read", () => {
  it("is sent once more, and the second answer is the stop's", async () => {
    const test = await running("run-again");
    const line = "POST /api/scans/run-again/abort";
    engine.answer = inTurn(line, [{ status: 200, body: { state: "aborting" }, large: 5 * MIB }, { status: 200, body: { state: "aborting" } }]);
    const stop = await admin.post(`/api/scans/${test.id}/abort`);
    expect(stop.status).toBe(200);
    expect(stop.body.stopped).toBe(true);
    expect(stop.body.answerUnread).toBeUndefined();
    expect(engine.calls.filter((one) => one === line)).toHaveLength(2);
  });

  it("the run had ended by then: said as that, never as a stop taken", async () => {
    const test = await running("run-ended");
    engine.answer = inTurn("POST /api/scans/run-ended/abort", [
      { status: 200, body: { state: "aborting" }, large: 5 * MIB }, { status: 200, body: { state: "aborted", detail: "not running" } }]);
    const stop = await admin.post(`/api/scans/${test.id}/abort`);
    expect(stop.body).toMatchObject({ stopped: false, alreadyFinished: true });
  });

  it.each([
    ["too large again", { status: 200, body: { state: "aborting", detail: "not running" }, large: 5 * MIB }],
    ["a refusal", { status: 500, body: { detail: "no" } }],
    ["a run it does not know", { status: 404, body: { detail: "No such scan run" } }],
  ] as Array<[string, Answer]>)("the second answer is %s: what came of the stop is unknown, never accepted, never refused", async (tag, second) => {
    const run = `run-${tag.replace(/ /g, "-")}`;
    const test = await running(run);
    const line = `POST /api/scans/${run}/abort`;
    engine.answer = inTurn(line, [{ status: 200, body: { state: "aborting", detail: "not running" }, large: 5 * MIB }, second]);
    const stop = await admin.post(`/api/scans/${test.id}/abort`);
    expect(stop.status).toBe(200);
    expect(stop.body.answerUnread).toBe(true);
    expect(stop.body.alreadyFinished).toBeUndefined();
    expect(stop.body.unknownRun).toBeUndefined();
    expect(stop.body.detail).toMatch(LARGER);
    expect(stop.body.detail).toMatch(/not known/);
    expect(engine.calls.filter((one) => one === line)).toHaveLength(2);
    // Its record is written after its answer.
    await vi.waitFor(async () => {
      expect((await storage.getActivityLogsByEntity("test", test.id)).map((one) => one.action)).toContain("abort_sent_answer_unread");
    }, { timeout: 5_000 });
  });

  it("holds back the delete of its scan: a stop whose outcome is unknown is not a run that ended", async () => {
    const test = await running("run-delete");
    engine.answer = (line) => (line.endsWith("/abort") ? { status: 200, large: 5 * MIB } : undefined);
    const gone = await admin.delete(`/api/tests/${test.id}`);
    expect(gone.status).toBe(409);
    expect(gone.body.message).toMatch(/Nothing was deleted/);
    expect(gone.body.message).toMatch(/not known/);
    expect(gone.body.message).not.toMatch(/could not be stopped/);
    expect(await storage.getTest(test.id)).toBeDefined();
  });

  it("the kill switch counts it as a stop whose answer was not read, and still sends every other run its stop", async () => {
    await running("run-switch-a");
    await running("run-switch-b");
    // Counted here is what the press itself sends: what the server sends again after it is another file's (every-stop-nobody-answered).
    (await import("../server/product-stops"))._haltForTests();
    engine.answer = (line) => (line.includes("run-switch-a") ? { status: 200, large: 5 * MIB } : undefined);
    try {
      const pressed = await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
      expect(pressed.status).toBe(200);
      expect(engine.calls.filter((one) => one.includes("run-switch-a"))).toHaveLength(2);
      expect(engine.calls.filter((one) => one.includes("run-switch-b"))).toHaveLength(1);
      const of = (run: string) => (pressed.body.stops.scans as Array<{ runId: string; detail: string }>).find((one) => one.runId === run);
      expect(of("run-switch-a")).toMatchObject({ answerUnread: true, sentAgain: true });
      expect(of("run-switch-a")!.detail).toMatch(/not known/);
      expect(of("run-switch-b")).toMatchObject({ stopped: true });
      expect(of("run-switch-b")).not.toHaveProperty("answerUnread");
    } finally {
      engine.answer = () => undefined;
      const lifted = await admin.patch("/api/ai-control").send({ killSwitchEnabled: false, systemStatus: "operational" });
      expect(lifted.status).toBe(200);
    }
  });
});

describe("a stop sent to Athena-Backend, whose answer is too large to read", () => {
  const PAUSE = "POST /api/assurance/deployments/dep-1/recompute/";
  const pause = () => admin.post("/api/assurance/deployments/dep-1/recompute").send({ paused: true });

  it("a pause is sent once more, and the second answer is the pause's", async () => {
    backend.answer = inTurn(PAUSE, [{ status: 200, large: 5 * MIB }, { status: 200, body: { decision: "paused", decision_label: "Deployment paused" } }]);
    const paused = await pause();
    expect(paused.status).toBe(200);
    expect(paused.body).toMatchObject({ decision: "paused" });
    expect(backend.calls.filter((one) => one === PAUSE)).toHaveLength(2);
  });

  it.each([
    ["too large again", { status: 200, large: 5 * MIB }],
    ["a refusal", { status: 400, body: { detail: "already paused" } }],
  ] as Array<[string, Answer]>)("a pause answered with %s the second time is unknown: never paused, never refused", async (_tag, second) => {
    backend.answer = inTurn(PAUSE, [{ status: 200, large: 5 * MIB }, second]);
    const paused = await pause();
    expect(paused.status).toBe(503);
    expect(paused.body.error).toMatch(LARGER);
    expect(paused.body.error).toMatch(/not known/);
    expect(backend.calls.filter((one) => one === PAUSE)).toHaveLength(2);
  });

  it("a claim's revocation is sent once more too; lifting a pause, or any other write, is not", async () => {
    const REVOKE = "POST /api/assurance/claims/claim-1/transition/";
    backend.answer = (line) => (line === REVOKE || line === PAUSE ? { status: 200, large: 5 * MIB } : undefined);
    const revoked = await admin.post("/api/assurance/claims/claim-1/transition").send({ toStatus: "revoked" });
    expect(revoked.status).toBe(503);
    expect(revoked.body.error).toMatch(/not known/);
    expect(backend.calls.filter((one) => one === REVOKE)).toHaveLength(2);
    backend.calls.length = 0;
    const lifted = await admin.post("/api/assurance/deployments/dep-1/recompute").send({ paused: false });
    expect(lifted.status).toBe(503);
    expect(lifted.body.error).toMatch(LARGER);
    expect(backend.calls.filter((one) => one === PAUSE)).toHaveLength(1);
  });

  it("a failsafe pause is drafted once more, and unknown when that answer is too large as well; a release is sent once", async () => {
    const DRAFT = "POST /api/failsafe/commands/";
    const command = { uuid: "c-1", engine_id: "engine-1", action: "pause", status: "pending", signers: [], signing_bytes: "00" };
    const draft = (action: string) => admin.post("/api/failsafe/commands").send({ action, engineId: "engine-1" });
    backend.answer = inTurn(DRAFT, [{ status: 201, large: 5 * MIB }, { status: 200, body: command }]);
    const drafted = await draft("pause");
    expect(drafted.status).toBeLessThan(300);
    expect(JSON.stringify(drafted.body)).toContain("c-1");
    expect(backend.calls.filter((one) => one === DRAFT)).toHaveLength(2);

    backend.calls.length = 0;
    backend.answer = (line) => (line === DRAFT ? { status: 201, large: 5 * MIB } : undefined);
    const unknown = await draft("pause");
    expect(unknown.status).toBe(503);
    expect(unknown.body.error).toMatch(/not known/);
    expect(backend.calls.filter((one) => one === DRAFT)).toHaveLength(2);

    backend.calls.length = 0;
    const release = await draft("release");
    expect(release.status).toBe(503);
    expect(release.body.error).toMatch(LARGER);
    expect(backend.calls.filter((one) => one === DRAFT)).toHaveLength(1);
  });
});

describe("a read whose answer is too large", () => {
  it("is told so on the engine's list of live runs, never as no runs", async () => {
    engine.answer = (line) => (line === "GET /api/scans/active" ? { status: 200, body: { active: [] }, large: 5 * MIB } : undefined);
    const { activeRuns } = await import("../server/engine");
    await expect(activeRuns()).rejects.toThrow(LARGER);
  });

  it("a scan start answered so sends a stop to the run its header names, and says the answer was too large", async () => {
    engine.answer = (line) => (line === "POST /api/scan" ? { status: 202, headers: { "X-Run-Id": "named-run" }, body: { run_id: "in-body" }, large: 5 * MIB } : undefined);
    const { startScan, UnrecognisedScanAnswer } = await import("../server/engine");
    const failed = await startScan({ target: "https://offline.invalid/", scope: ["offline.invalid"] } as never).catch((cause: unknown) => cause);
    expect(failed).toBeInstanceOf(UnrecognisedScanAnswer);
    expect((failed as Error).message).toMatch(LARGER);
    expect((failed as { stopId: string | null }).stopId).toBe("named-run");
  });

  it.each([
    ["the deployments", "/api/assurance/deployments", "GET /api/assurance/deployments/", []],
    ["a claim's history", "/api/assurance/claims/c-1/events", "GET /api/assurance/claims/c-1/events/", { results: [] }],
    ["a deployment's receipt", "/api/assurance/deployments/d-1/receipt", "GET /api/assurance/deployments/d-1/receipt/", {}],
    ["the failsafe state", "/api/failsafe/state", "GET /api/failsafe/state/", { ready: [] }],
  ] as Array<[string, string, string, unknown]>)("is told so on %s, never as none", async (_what, route, line, body) => {
    backend.answer = (one) => (one === line ? { status: 200, body: Array.isArray(body) ? {} : body, large: 5 * MIB } : undefined);
    const read = await admin.get(route);
    expect(read.status).toBe(503);
    expect(read.body.error).toMatch(LARGER);
  });

  it("is let go at the limit: the rest of it is never taken", async () => {
    backend.answer = (line) => (line === "GET /api/assurance/deployments/" ? { status: 200, large: 64 * MIB } : undefined);
    const read = await admin.get("/api/assurance/deployments");
    expect(read.status).toBe(503);
    // More than the limit was asked for, and nothing like the whole: what the connection held when it was let go.
    expect(backend.sent).toBeGreaterThan(4 * MIB);
    expect(backend.sent).toBeLessThan(32 * MIB);
  });

  it("the assistant's reply is told so, and nothing is stored as its words", async () => {
    assistant.answer = () => ({ status: 200, body: { choices: [{ message: { content: "should not be shown" } }] }, large: 5 * MIB });
    const { reply, AssistantUnavailable } = await import("../server/assistant");
    const failed = await reply([{ role: "user", content: "hello" }], "").catch((cause: unknown) => cause);
    expect(failed).toBeInstanceOf(AssistantUnavailable);
    expect((failed as Error).message).toMatch(LARGER);
  });

  it("an answer of a size any of them sends is read as it always was", async () => {
    backend.answer = (line) => (line === "GET /api/assurance/claims/c-1/events/" ? { status: 200, body: { results: [] }, large: 3 * MIB } : undefined);
    expect((await admin.get("/api/assurance/claims/c-1/events")).status).toBe(200);
  });
});
