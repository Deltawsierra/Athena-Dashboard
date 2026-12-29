import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { HOSTILE, T_CHECK, T_REC, servedProperty, servedRepair } from "./helpers/repair-and-standing";

/**
 * What Athena-Backend serves since #248 reaches the page through this console's
 * server (server/assurance.ts), every word as served (shared/repair-and-standing.ts):
 *
 *   - a finding's `repair` (GET /api/assurance/findings), with each property's latest
 *     record and the engine's latest retest check;
 *   - a claim's `standing` on the deployment's claims list
 *     (GET /api/assurance/deployments/:uuid/assurance-claims);
 *   - on the decision (GET /api/assurance/deployments/:uuid/decision-support), a
 *     supporting claim's `"standing": "narrowed"` and the claims block's
 *     `withdrawn_not_counted`.
 *
 * Before this change the relay dropped all four: it maps every backend field by name.
 * That allow-list is deliberate (one camelCase mapping per read, so a shape this
 * server cannot read is said, never passed on), so exactly these fields are added,
 * and a field it does not name is still not carried. An answer from an older backend,
 * with none of them, keeps the shape it had.
 */

const PLAIN_FINDING = {
  uuid: "f-old", deployment_uuid: "dep-1", finding_type: "prompt_injection", title: "older backend", severity: "high",
  status: "open", status_label: "Open", evidence: [], retest_checks: [],
};

const ANSWERS: Record<string, unknown> = {
  "/api/assurance/findings/": [
    {
      ...PLAIN_FINDING, uuid: "f-1", title: "two properties",
      repair: servedRepair({
        state: "incomplete",
        properties: [
          servedProperty(),
          servedProperty({
            property: HOSTILE, state: "not_applicable", kind: "not_applicable", attack_retest: "not_run",
            legitimate_control: "missing", reason: HOSTILE, recorded_by: HOSTILE, ref: "rv-2", future_field: "not carried",
          }),
          7,
          null,
        ],
        future_field: "not carried",
      }),
    },
    PLAIN_FINDING,
    { ...PLAIN_FINDING, uuid: "f-null", repair: null },
    { ...PLAIN_FINDING, uuid: "f-text", repair: "verified" },
  ],
  "/api/assurance/deployments/dep-1/assurance-claims/": [
    { uuid: "c-current", claim_type: "a", status: "supported", statement: "s", standing: { standing: "current", reasons: [], narrowed_to: null, rests_on: [] } },
    {
      uuid: "c-narrowed", claim_type: "b", status: "supported", statement: "s",
      standing: { standing: "narrowed", reasons: ["route_changed:asset-2", "not_run_on:asset-3"], narrowed_to: ["asset-1"], rests_on: [] },
    },
    {
      uuid: "c-withdrawn", claim_type: "c", status: "supported", statement: "s",
      standing: { standing: "withdrawn", reasons: ["rests_on:c-old", HOSTILE, 4], narrowed_to: [], rests_on: ["c-old"], future_field: "x" },
    },
    { uuid: "c-unserved", claim_type: "d", status: "supported", statement: "s", standing: null },
    { uuid: "c-older", claim_type: "e", status: "supported", statement: "s" },
  ],
  "/api/assurance/deployments/dep-1/decision-support/": {
    decision: "ready", decision_label: "Ready", note: "Ready, and supported by 1 current assurance claim(s).",
    claims: {
      has_claims: true, retest_pending: false, contradicted: [], stale: [], unknown: [],
      supporting: [
        { uuid: "c-current", claim_type: "a", status: "supported", statement: "s" },
        { uuid: "c-narrowed", claim_type: "b", status: "supported", statement: "s", standing: "narrowed" },
      ],
      withdrawn_not_counted: 2,
    },
  },
  "/api/assurance/deployments/dep-held/decision-support/": {
    decision: "needs_remediation", note: "n",
    claims: {
      has_claims: true,
      contradicted: [{ uuid: "c-w", claim_type: "a", status: "contradicted", statement: "s", standing: "withdrawn" }],
      stale: [{ uuid: "c-s", claim_type: "a", status: "stale", statement: "s", standing: "superseded" }],
      unknown: [{ uuid: "c-u", claim_type: "a", status: "unknown", statement: "s" }],
      supporting: [],
      withdrawn_not_counted: 1,
    },
  },
  "/api/assurance/deployments/dep-1/revalidation-plan/": {
    deployment_uuid: "dep-1", system_fingerprint: "f", note: "n",
    summary: { required: 0, still_current: 1, withdrawn_not_counted: 2, outstanding_unknowns: 0 },
    required: [], outstanding_unknowns: [], still_current: [],
  },
  "/api/assurance/deployments/dep-none/revalidation-plan/": {
    deployment_uuid: "dep-none", system_fingerprint: "f", note: "n",
    summary: { required: 0, still_current: 1, outstanding_unknowns: 0 }, required: [], outstanding_unknowns: [], still_current: [],
  },
  "/api/assurance/deployments/dep-odd/revalidation-plan/": {
    deployment_uuid: "dep-odd", system_fingerprint: "f", note: "n",
    summary: { required: 0, still_current: 1, withdrawn_not_counted: -1, outstanding_unknowns: 0 }, required: [], outstanding_unknowns: [], still_current: [],
  },
  "/api/assurance/deployments/dep-none/decision-support/": {
    decision: "ready", note: "n", claims: { has_claims: true, supporting: [{ uuid: "c-1", claim_type: "a", status: "supported", statement: "s" }] },
  },
  "/api/assurance/deployments/dep-odd/decision-support/": {
    decision: "ready", note: "n", claims: { has_claims: true, supporting: [], withdrawn_not_counted: "two" },
  },
};

describe("the relay carries a repair, a claim's standing and the withdrawn count as served", () => {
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
        if (req.method === "GET" && path in ANSWERS) return json(200, ANSWERS[path]);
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

  async function read(path: string) {
    const res = await user.get(path);
    expect(res.status, `${path}: ${JSON.stringify(res.body).slice(0, 200)}`).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain("not carried");
    return res.body;
  }

  it("carries a finding's repair, every property and the retest check, each word as served", async () => {
    const [one] = await read("/api/assurance/findings?deployment=dep-1");
    expect(one.repair).toEqual({
      state: "incomplete",
      basis: "verifications",
      verified: true,
      properties: [
        {
          property: "auth.bypass", state: "verified_within_scope", kind: "root_fix", compensatingControl: false,
          attackRetest: "failed", legitimateControl: "succeeded", reason: null, recordedBy: "reviewer-1", recordedAt: T_REC, ref: "rv-1",
        },
        {
          property: HOSTILE, state: "not_applicable", kind: "not_applicable", compensatingControl: false,
          attackRetest: "not_run", legitimateControl: "missing", reason: HOSTILE, recordedBy: HOSTILE, recordedAt: T_REC, ref: "rv-2",
        },
      ],
      retest: { engineRunId: "run-7", verdict: "closed", result: "attack_not_reproduced", scanVerdict: null, closes: false, collectedAt: T_CHECK },
      // The two property rows that are not records are counted, never dropped silently.
      unreadable: { properties: 2 },
    });
  });

  it("adds exactly `repair` to a finding: one from an older backend keeps its shape, and an unreadable one is null", async () => {
    const [withRepair, older, servedNull, servedText] = await read("/api/assurance/findings?deployment=dep-1");
    expect(Object.keys(withRepair).filter((key) => !Object.hasOwn(older, key))).toEqual(["repair"]);
    expect(older).not.toHaveProperty("repair");
    expect(servedNull.repair).toBeNull();
    expect(servedText.repair).toBeNull();
  });

  it("carries a claim's standing with why, and says nothing it was not served", async () => {
    const claims = await read("/api/assurance/deployments/dep-1/assurance-claims");
    const byId = Object.fromEntries(claims.map((c: { uuid: string }) => [c.uuid, c]));
    expect(byId["c-current"].standing).toEqual({ standing: "current", reasons: [], narrowedTo: null, restsOn: [] });
    expect(byId["c-narrowed"].standing).toEqual({
      standing: "narrowed", reasons: ["route_changed:asset-2", "not_run_on:asset-3"], narrowedTo: ["asset-1"], restsOn: [],
    });
    expect(byId["c-withdrawn"].standing).toEqual({
      standing: "withdrawn", reasons: ["rests_on:c-old", HOSTILE], narrowedTo: [], restsOn: ["c-old"], unreadable: { reasons: 1 },
    });
    // Served null: carried as null. Not served at all (an older backend): not carried.
    expect(byId["c-unserved"].standing).toBeNull();
    expect(byId["c-older"]).not.toHaveProperty("standing");
    expect(Object.keys(byId["c-withdrawn"]).filter((key) => !Object.hasOwn(byId["c-older"], key))).toEqual(["standing"]);
  });

  it("carries the decision's narrowed mark and withdrawn count where served, and its note as served", async () => {
    const body = await read("/api/assurance/deployments/dep-1/decision-support");
    expect(body.note).toBe("Ready, and supported by 1 current assurance claim(s).");
    expect(body.claims.supporting).toEqual([
      { uuid: "c-current", claimType: "a", status: "supported", statement: "s" },
      { uuid: "c-narrowed", claimType: "b", status: "supported", statement: "s", standing: "narrowed" },
    ]);
    expect(body.claims.withdrawnNotCounted).toBe(2);
  });

  it("carries neither where the backend served neither, and a count it cannot read as null, never 0", async () => {
    const none = await read("/api/assurance/deployments/dep-none/decision-support");
    expect(none.claims).not.toHaveProperty("withdrawnNotCounted");
    expect(none.claims.supporting[0]).not.toHaveProperty("standing");
    const odd = await read("/api/assurance/deployments/dep-odd/decision-support");
    expect(odd.claims.withdrawnNotCounted).toBeNull();
  });

  it("carries the standing of a contradicted, stale or unknown claim where served, and none where not (#250)", async () => {
    const body = await read("/api/assurance/deployments/dep-held/decision-support");
    expect(body.claims.contradicted).toEqual([{ uuid: "c-w", claimType: "a", status: "contradicted", statement: "s", standing: "withdrawn" }]);
    expect(body.claims.stale).toEqual([{ uuid: "c-s", claimType: "a", status: "stale", statement: "s", standing: "superseded" }]);
    expect(body.claims.unknown).toEqual([{ uuid: "c-u", claimType: "a", status: "unknown", statement: "s" }]);
    expect(body.claims.withdrawnNotCounted).toBe(1);
  });

  it("carries the revalidation plan's withdrawn count where served, none where not, and one it cannot read as null (#250)", async () => {
    expect((await read("/api/assurance/deployments/dep-1/revalidation-plan")).summary).toEqual({
      required: 0, stillCurrent: 1, outstandingUnknowns: 0, withdrawnNotCounted: 2,
    });
    expect((await read("/api/assurance/deployments/dep-none/revalidation-plan")).summary).toEqual({
      required: 0, stillCurrent: 1, outstandingUnknowns: 0,
    });
    expect((await read("/api/assurance/deployments/dep-odd/revalidation-plan")).summary.withdrawnNotCounted).toBeNull();
  });
});
