import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";

import { makeApp, signIn, signInToBackend } from "./helpers";

/**
 * A claim's take-down (revoke, contradict) answers, since Athena-Backend #249, with
 * the decision it moved HELD pending its recompute: `decision_recomputed: false`,
 * `decision_pending_recompute: true`, `decision` (the held decision, or null where it
 * could not be held) and the backend's `decision_unrecomputed` sentence
 * (assurance/views.py `_said_of_the_hold`).
 *
 * The relay (server/assurance.ts transitionClaim) dropped every one of them: it maps
 * each field by name. It now carries exactly these four, each only where served, so
 * the answer to any other move keeps the shape it had. A field served in a shape that
 * is not its own reads null, never false and never a decision.
 */

const EVENT = {
  uuid: "ev-1", from_status: "supported", from_status_label: "Supported", to_status: "revoked", to_status_label: "Revoked",
  actor: "admin", note: "", created_at: "2026-12-07T10:00:00Z",
};
const HELD_SENTENCE =
  "The take-down is committed and the decision is held at needs_more_evidence -- never ready, never better than it stood -- " +
  "pending its recompute, which the first read that publishes it makes.";
const NOT_HELD_SENTENCE =
  "The take-down is committed; the decision could not be held with it (OperationalError). The stored decision stands as it " +
  "was until the deployment's next refresh.";

const ANSWERS: Record<string, unknown> = {
  "/api/assurance/claims/c-held/transition/": {
    status: "revoked", status_label: "Revoked", event: EVENT,
    decision_recomputed: false, decision_pending_recompute: true, decision: "needs_more_evidence",
    decision_unrecomputed: HELD_SENTENCE, future_field: "not carried",
  },
  "/api/assurance/claims/c-not-held/transition/": {
    status: "contradicted", status_label: "Contradicted", event: { ...EVENT, to_status: "contradicted" },
    decision_recomputed: false, decision_pending_recompute: true, decision: null, decision_unrecomputed: NOT_HELD_SENTENCE,
  },
  "/api/assurance/claims/c-plain/transition/": {
    status: "supported", status_label: "Supported", event: { ...EVENT, to_status: "supported" },
  },
  "/api/assurance/claims/c-odd/transition/": {
    status: "revoked", status_label: "Revoked", event: EVENT,
    decision_recomputed: "no", decision_pending_recompute: 1, decision: 7, decision_unrecomputed: ["x"],
  },
};

describe("the relay carries what a take-down says of the decision it moved", () => {
  let app: Express;
  let user: Awaited<ReturnType<typeof signIn>>;
  let server: Server;

  beforeAll(async () => {
    const http = await import("http");
    server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const [path] = (req.url ?? "").split("?");
        const json = (code: number, payload: unknown) => {
          res.writeHead(code, { "Content-Type": "application/json" });
          res.end(JSON.stringify(payload));
        };
        if (path === "/api/token/" && req.method === "POST") {
          let username = "(none)";
          try { username = String((JSON.parse(raw || "{}") as { username?: unknown }).username); } catch { /* not JSON */ }
          return json(200, { access: `access-for-${username}`, refresh: `refresh-for-${username}` });
        }
        if (path === "/api/token/revoke/") return json(200, { revoked: true });
        if (path === "/api/token/refresh/") return json(200, { access: "access-for-admin", refresh: "refresh-for-admin" });
        if (req.method === "POST" && path in ANSWERS) return json(200, ANSWERS[path]);
        return json(404, { detail: "Not found." });
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${port}`;
    process.env.ATHENA_FAILSAFE_USER = "svc-operator";
    process.env.ATHENA_FAILSAFE_PASSWORD = "svc-secret"; // pragma: allowlist secret
    app = await makeApp();
    user = await signIn(app);
    await signInToBackend(user);
  });

  afterAll(async () => {
    delete process.env.ATHENA_FAILSAFE_URL;
    delete process.env.ATHENA_FAILSAFE_USER;
    delete process.env.ATHENA_FAILSAFE_PASSWORD;
    await new Promise<void>((r) => server.close(() => r()));
  });

  async function move(uuid: string, toStatus: string) {
    const res = await user.post(`/api/assurance/claims/${uuid}/transition`).send({ toStatus });
    expect(res.status, JSON.stringify(res.body).slice(0, 200)).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain("not carried");
    return res.body;
  }

  it("carries a take-down's held decision, pending its recompute, with the backend's sentence", async () => {
    const body = await move("c-held", "revoked");
    expect(body).toMatchObject({
      status: "revoked",
      decisionRecomputed: false,
      decisionPendingRecompute: true,
      decision: "needs_more_evidence",
      decisionUnrecomputed: HELD_SENTENCE,
    });
    expect(body).not.toHaveProperty("futureField");
  });

  it("carries a hold the backend could not make as a null decision, never a decision", async () => {
    const body = await move("c-not-held", "contradicted");
    expect(body).toMatchObject({ decisionRecomputed: false, decisionPendingRecompute: true, decision: null, decisionUnrecomputed: NOT_HELD_SENTENCE });
  });

  it("adds nothing to the answer of a move that says nothing of the decision", async () => {
    const body = await move("c-plain", "supported");
    expect(Object.keys(body).sort()).toEqual(["event", "status", "statusLabel"]);
  });

  it("reads a decision field served in a shape that is not its own as null, never false or a decision", async () => {
    const body = await move("c-odd", "revoked");
    expect(body).toMatchObject({ decisionRecomputed: null, decisionPendingRecompute: null, decision: null, decisionUnrecomputed: null });
  });
});
