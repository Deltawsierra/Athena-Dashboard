import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";

import { makeApp, signIn, signInToBackend } from "./helpers";

/**
 * Since Athena-Backend #249 every assurance ratio is served with `<name>_basis`
 * beside it (assurance/roi.py `ratio_basis`, assurance/operational.py). The relay
 * (server/assurance.ts) maps every field by name and dropped them: it now carries
 * each as `<name>Basis` (shared/ratio-basis.ts), only where served, so an answer
 * from an older backend keeps its shape; a basis that is not a record is null, and a
 * count that is not a count is null, never 0.
 */

const NO_ASSETS = "no_assets: nothing is in the component graph, so there is nothing to divide by";
const NO_FINDINGS = "no_findings: the deployment has no findings, so there is nothing to divide by";
const basis = (numerator: number, denominator: number, unknown: number, why: string | null = null) => ({ numerator, denominator, unknown, why });

const ANSWERS: Record<string, unknown> = {
  "/api/assurance/deployments/dep-1/executive-summary/": {
    system: {}, decision: {},
    asset_coverage: {
      total_assets: 0, coverage_ratio: null, managed_ratio: null,
      coverage_ratio_basis: basis(0, 0, 0, NO_ASSETS), managed_ratio_basis: { numerator: "x", denominator: 0, unknown: -1, why: NO_ASSETS, future_field: "not carried" },
    },
    remediation: { resolution_ratio: 0.5, resolution_ratio_basis: basis(2, 4, 1) },
    evidence: {}, findings: {}, assessments: {},
  },
  "/api/assurance/deployments/dep-old/executive-summary/": {
    system: {}, decision: {}, asset_coverage: { coverage_ratio: 0.5, managed_ratio: 0.25 }, remediation: { resolution_ratio: null },
    evidence: {}, findings: {}, assessments: {},
  },
  "/api/assurance/deployments/dep-1/operational-assurance/": {
    system: {}, decision: {},
    evidence_freshness: { freshness_ratio: 0.75, freshness_ratio_basis: basis(3, 4, 1) },
    change_backlog: { needs_reassessment_ratio: null, needs_reassessment_ratio_basis: basis(0, 0, 0, NO_FINDINGS) },
    remediation: { resolution_ratio: null, resolution_ratio_basis: "2 of 4" },
    summary: { freshness_ratio: 0.75, freshness_ratio_basis: basis(3, 4, 1), needs_reassessment_ratio: null, needs_reassessment_ratio_basis: basis(0, 0, 0, NO_FINDINGS) },
  },
};

describe("the relay carries the counts behind each ratio, only where served", () => {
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

  it("carries the executive summary's bases, a count that is not a count as null", async () => {
    const body = await read("/api/assurance/deployments/dep-1/executive-summary");
    expect(body.assetCoverage.coverageRatioBasis).toEqual(basis(0, 0, 0, NO_ASSETS));
    expect(body.assetCoverage.managedRatioBasis).toEqual({ numerator: null, denominator: 0, unknown: null, why: NO_ASSETS });
    expect(body.remediation.resolutionRatioBasis).toEqual(basis(2, 4, 1));
  });

  it("adds no basis to an answer from a backend that serves none", async () => {
    const body = await read("/api/assurance/deployments/dep-old/executive-summary");
    expect(body.assetCoverage).not.toHaveProperty("coverageRatioBasis");
    expect(body.assetCoverage).not.toHaveProperty("managedRatioBasis");
    expect(body.remediation).not.toHaveProperty("resolutionRatioBasis");
  });

  it("carries the operational roll-up's bases, and an unreadable one as null", async () => {
    const body = await read("/api/assurance/deployments/dep-1/operational-assurance");
    expect(body.evidenceFreshness.freshnessRatioBasis).toEqual(basis(3, 4, 1));
    expect(body.changeBacklog.needsReassessmentRatioBasis).toEqual(basis(0, 0, 0, NO_FINDINGS));
    expect(body.remediation.resolutionRatioBasis).toBeNull();
    expect(body.summary.freshnessRatioBasis).toEqual(basis(3, 4, 1));
    expect(body.summary.needsReassessmentRatioBasis).toEqual(basis(0, 0, 0, NO_FINDINGS));
  });
});
