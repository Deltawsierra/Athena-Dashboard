import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { newServiceToken } from "./helpers/control-plane-stand-in";

/**
 * A deployment's pause that Athena-Backend could not save, because another
 * transaction held the deployment's row, is answered 503 with `Retry-After`,
 * `code: "pause_owed"`, `paused: false` and `owed: true`, and "send it again".
 *
 * This server sends it again itself (server/owed-pauses.ts): at once, and then
 * at the interval the answer gave, until an answer says the deployment is
 * paused. The person who pressed it is told it is not paused yet and is being
 * sent; so is every page, with how often and since when; and nothing says
 * "paused" before an answer does. One press is one request in the record.
 */

vi.setConfig({ testTimeout: 60_000 });

const TOKEN = newServiceToken();
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN"];

type Said = { status: number; body?: unknown; retryAfter?: string } | "cut" | "hang";
const OWED = { code: "pause_owed", paused: false, owed: true, decision: "ready", detail: "Not paused. Another transaction holds this deployment's record. It is still owed: send it again." };
const owed: Said = { status: 503, body: OWED, retryAfter: "1" };
const PAUSED: Said = { status: 200, body: { decision: "paused", decision_label: "Deployment paused" } };

/** A backend whose recompute route answers each deployment what its test says, in turn; the last answer stands. */
async function backendStandIn() {
  const sent: Array<{ deployment: string; paused: unknown; at: number; token: unknown; connection: number | undefined }> = [];
  const says = new Map<string, Said[]>();
  const bodies: unknown[] = [];
  const lifts = { answer: { status: 200, body: { decision: "ready", decision_label: "Ready" } } as Exclude<Said, string> };
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const deployment = /deployments\/([^/]+)\/recompute\/$/.exec(req.url ?? "")?.[1];
      if (deployment === undefined) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(req.url === "/api/token/" ? { access: "access-1", refresh: "refresh-1" } : []));
        return;
      }
      const { paused } = JSON.parse(raw) as { paused?: unknown };
      bodies.push(JSON.parse(raw));
      sent.push({ deployment, paused, at: performance.now(), token: req.headers["x-failsafe-service-token"], connection: req.socket.remotePort });
      const answers = says.get(deployment) ?? [PAUSED];
      const answer = paused === false ? lifts.answer : answers.length > 1 ? answers.shift()! : answers[0];
      if (answer === "hang") return;
      if (answer === "cut") { req.socket.destroy(); return; }
      res.writeHead(answer.status, { "Content-Type": "application/json", ...(answer.retryAfter ? { "Retry-After": answer.retryAfter } : {}) });
      res.end(JSON.stringify(answer.body ?? {}));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    sent, says, lifts, bodies, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    of: (deployment: string) => sent.filter((one) => one.deployment === deployment),
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  };
}

let backend: Awaited<ReturnType<typeof backendStandIn>>;
let admin: Awaited<ReturnType<typeof signIn>>;
let storage: (typeof import("../server/storage-unified"))["storage"];
let timing: (typeof import("../server/owed-pauses"))["owedPauseTiming"];

beforeEach(async () => {
  backend = await backendStandIn();
  process.env.ATHENA_FAILSAFE_URL = backend.url;
  process.env.ATHENA_FAILSAFE_SERVICE_TOKEN = TOKEN;
  vi.resetModules();
  admin = await signIn(await makeApp());
  storage = (await import("../server/storage-unified")).storage;
  timing = (await import("../server/owed-pauses")).owedPauseTiming;
});
afterEach(async () => {
  // Whatever is still owed lands, so no keeper outlives its test.
  for (const deployment of backend.says.keys()) backend.says.set(deployment, [PAUSED]);
  await vi.waitFor(async () => expect((await standing()).filter((one) => one.state === "owed")).toEqual([]), { timeout: 20_000 });
  await backend.close();
  for (const name of ENV) delete process.env[name];
});

const press = (deployment: string, paused = true) => admin.post(`/api/assurance/deployments/${deployment}/recompute`).send({ paused });
type Standing = { deploymentUuid: string; state: string; firstPressedAt: string; timesSent: number; presses: number; lastAnswer: string | null; endedAt: string | null };
const standing = async () => (await admin.get("/api/assurance/owed-pauses")).body.pauses as Standing[];
const of = async (deployment: string) => (await standing()).find((one) => one.deploymentUuid === deployment);
/** The log's rows on this deployment, oldest first. */
const logged = async (deployment: string) => (await storage.getActivityLogsByEntity("assurance_deployment", deployment))
  .sort((a, b) => Number(a.timestamp) - Number(b.timestamp)) as Array<{ action: string; details: Record<string, unknown> }>;

function deploymentSaying(...answers: Said[]): string {
  const deployment = randomUUID();
  backend.says.set(deployment, answers);
  return deployment;
}

describe("a pause the backend answers as owed", () => {
  it("is sent again at once, and then at the interval given, until an answer says paused; and no more", async () => {
    const deployment = deploymentSaying(owed, owed, owed, owed, PAUSED);
    const answer = await press(deployment);

    // Told as it is: not paused, and being sent.
    expect(answer.status).toBe(503);
    expect(answer.headers["retry-after"]).toBe("1");
    expect(answer.body).toMatchObject({ reason: "pause_owed", paused: false, owed: true, deploymentUuid: deployment });
    expect(answer.body.error).toMatch(/^Not paused yet, sending again/);
    expect(answer.body.error).toContain("Another transaction holds this deployment's record");

    await vi.waitFor(() => expect(backend.of(deployment).length).toBe(3), { timeout: 20_000, interval: 10 });
    const waiting = (await of(deployment))!;
    expect(waiting).toMatchObject({ state: "owed", presses: 1, endedAt: null, lastAnswer: OWED.detail });
    expect(waiting.firstPressedAt).toBe(answer.body.firstPressedAt);

    await vi.waitFor(async () => expect((await of(deployment))?.state).toBe("paused"), { timeout: 20_000 });
    const sent = backend.of(deployment);
    expect(sent.length).toBe(5);
    for (const one of sent) expect(one).toMatchObject({ paused: true, token: TOKEN });
    // The second did not wait for the interval; each after it did.
    const waits = sent.slice(1).map((one, i) => one.at - sent[i].at);
    expect(Math.min(...waits.slice(1))).toBeGreaterThanOrEqual(990);
    expect(waits[0]).toBeLessThan(Math.min(...waits.slice(1)));
    expect(await of(deployment)).toMatchObject({ timesSent: 5, presses: 1, firstPressedAt: answer.body.firstPressedAt });

    await new Promise((r) => setTimeout(r, 1_500));
    expect(backend.of(deployment).length, "nothing is sent once it is in force").toBe(5);
    // One press, one request; and what became of it.
    const rows = await logged(deployment);
    expect(rows.map((one) => one.action)).toEqual(["pause_owed", "pause_in_force"]);
    expect(rows[1].details).toMatchObject({ decision: "paused", timesSent: 5, firstPressedAt: answer.body.firstPressedAt });
  });

  it("goes on being sent when a send is cut off, fails, or is not answered at all", async () => {
    timing.answerMs = 700;
    const deployment = deploymentSaying(owed, "cut", { status: 500, body: { detail: "Server Error" } }, { status: 503, body: { detail: "busy" } }, "hang", PAUSED);
    expect((await press(deployment)).status).toBe(503);
    await vi.waitFor(async () => expect((await of(deployment))?.state).toBe("paused"), { timeout: 30_000 });
    expect(backend.of(deployment).length).toBe(6);
  });

  it("waits behind no other: one that hangs holds back neither another deployment's nor a press", async () => {
    const stuck = deploymentSaying(owed, "hang");
    const other = deploymentSaying(owed, owed, PAUSED);
    await press(stuck);
    await vi.waitFor(() => expect(backend.of(stuck).length).toBe(2), { timeout: 20_000, interval: 10 });
    await press(other);
    await vi.waitFor(async () => expect((await of(other))?.state).toBe("paused"), { timeout: 20_000 });
    expect((await of(stuck))?.state).toBe("owed");

    // Pressed again while its own send hangs: sent at once, and this one lands.
    backend.says.set(stuck, [PAUSED]);
    const again = await press(stuck);
    expect(again.status).toBe(200);
    expect(again.body.decision).toBe("paused");
    expect(await of(stuck)).toMatchObject({ state: "paused", presses: 2 });
    // Every send went on a connection of its own.
    const ports = [...backend.of(stuck), ...backend.of(other)].map((one) => one.connection);
    expect(new Set(ports).size).toBe(ports.length);
  });

  it("pressed again while owed, joins the one being sent: one keeper, and each press in the record", async () => {
    const deployment = deploymentSaying(owed);
    await press(deployment);
    await vi.waitFor(() => expect(backend.of(deployment).length).toBe(2), { timeout: 20_000, interval: 10 });
    expect((await press(deployment)).body).toMatchObject({ reason: "pause_owed", owed: true });
    expect(await of(deployment)).toMatchObject({ state: "owed", presses: 2 });
    const from = backend.of(deployment).length;
    await new Promise((r) => setTimeout(r, 3_300));
    expect(backend.of(deployment).length - from, "sent once an interval, not twice").toBeLessThanOrEqual(4);
    expect((await logged(deployment)).map((one) => one.action)).toEqual(["pause_owed", "pause_owed"]);
  });

  it("ends when the backend refuses it, in its words, and is never called paused", async () => {
    const deployment = deploymentSaying(owed, { status: 404, body: { detail: "No Deployment matches the given query." } });
    await press(deployment);
    await vi.waitFor(async () => expect((await of(deployment))?.state).toBe("refused"), { timeout: 20_000 });
    expect((await of(deployment))!.lastAnswer).toContain("No Deployment matches");
    await new Promise((r) => setTimeout(r, 1_300));
    expect(backend.of(deployment).length).toBe(2);
    expect((await logged(deployment)).map((one) => one.action)).toEqual(["pause_owed", "pause_refused"]);
  });

  it("never carries the stop credential an answer quoted back, to a page or to the log", async () => {
    const deployment = deploymentSaying({ status: 503, body: { ...OWED, detail: `Not paused (${TOKEN}).` }, retryAfter: "1" });
    const answer = await press(deployment);
    expect(answer.body.reason).toBe("pause_owed");
    expect(answer.text).not.toContain(TOKEN);
    expect(JSON.stringify(await standing())).not.toContain(TOKEN);
    expect(JSON.stringify(await logged(deployment))).not.toContain(TOKEN);
  });

  it("answered 200 with another decision in force, is said as that and not as paused", async () => {
    const deployment = deploymentSaying(owed, { status: 200, body: { decision: "ready", decision_label: "Ready" } });
    await press(deployment);
    await vi.waitFor(async () => expect((await of(deployment))?.state).toBe("not_in_force"), { timeout: 20_000 });
  });

  it("is sent no more once a person lifts the pause, and goes on when the lift is refused", async () => {
    await signInToBackend(admin);
    const deployment = deploymentSaying(owed);
    const pauses = () => backend.of(deployment).filter((one) => one.paused === true).length;
    await press(deployment);
    await vi.waitFor(() => expect(pauses()).toBe(2), { timeout: 20_000, interval: 10 });
    backend.lifts.answer = { status: 409, body: { detail: "not now" } };
    expect((await press(deployment, false)).status).toBe(409);
    expect((await of(deployment))?.state).toBe("owed");
    const before = pauses();
    await vi.waitFor(() => expect(pauses()).toBeGreaterThan(before), { timeout: 20_000, interval: 10 });

    backend.lifts.answer = { status: 200, body: { decision: "ready", decision_label: "Ready" } };
    expect((await press(deployment, false)).status).toBe(200);
    expect((await of(deployment))?.state).toBe("lifted");
    const after = pauses();
    await new Promise((r) => setTimeout(r, 1_500));
    expect(pauses()).toBe(after);
  });
});

describe("a lift", () => {
  it("keeps the reason given for it in this console's log, and sends the backend's route what it takes", async () => {
    await signInToBackend(admin);
    const deployment = deploymentSaying(PAUSED);
    const lift = (reason?: unknown) => admin.post(`/api/assurance/deployments/${deployment}/recompute`).send({ paused: false, reason });
    expect((await lift("The fix is in.")).status).toBe(200);
    expect((await logged(deployment)).at(-1)).toMatchObject({ action: "recomputed", details: { paused: false, reason: "The fix is in." } });
    expect(backend.bodies.at(-1)).toEqual({ paused: false });
    // Without one, as every caller of the route has lifted until now.
    expect((await lift()).status).toBe(200);
    expect((await logged(deployment)).at(-1)!.details).not.toHaveProperty("reason");
    for (const none of ["", "   ", 7]) expect((await lift(none)).status, JSON.stringify(none)).toBe(400);
  });
});

describe("a pause not answered as owed is treated as it always was", () => {
  it.each([
    ["a 503 that does not say it is owed", { status: 503, body: { detail: "Service Unavailable" }, retryAfter: "1" }],
    ["a 503 that says it is owed and paused at once", { status: 503, body: { ...OWED, paused: true }, retryAfter: "1" }],
    ["a 500 with the same words", { status: 500, body: OWED }],
  ])("%s: 503 to the person, sent once, and nothing is owed", async (_what, answer) => {
    const deployment = deploymentSaying(answer as Said);
    const res = await press(deployment);
    expect(res.status).toBe(503);
    expect(res.body.reason).not.toBe("pause_owed");
    await new Promise((r) => setTimeout(r, 1_300));
    expect(backend.of(deployment).length).toBe(1);
    expect(await of(deployment)).toBeUndefined();
  });

  it("one that is saved at once is paused, sent once, and not listed", async () => {
    const deployment = deploymentSaying(PAUSED);
    const res = await press(deployment);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ decision: "paused", decisionLabel: "Deployment paused" });
    expect(await of(deployment)).toBeUndefined();
    expect((await logged(deployment)).map((one) => one.action)).toEqual(["recomputed"]);
  });
});
