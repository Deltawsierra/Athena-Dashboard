import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";
import fs from "fs";
import path from "path";

import { NOT_A_LIST } from "@shared/unreadable-rows";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { CITING_ROUTE, DEP, EFFECT, OTHER_EFFECT, chain, citing } from "./helpers/citing-chains";

/**
 * The read of the chains that cite one observed effect (server/citing-chains.ts,
 * GET /api/assurance/deployments/:uuid/chain-outcomes/:outcome/citing-chains), against a
 * stand-in Athena-Backend that answers in the wire shapes its own test holds:
 *
 *   - one GET, as the signed-in person, with no parameter; the whole counts are carried
 *     beside the page of chains, so an effect whose chains are past the newest hundred of
 *     the chain list still names every one;
 *   - an id that is not 32 lowercase hex digits, and any parameter, is refused here, and
 *     nothing is sent;
 *   - a backend that does not route the read answers its own HTML page: "not served",
 *     told apart from the backend's JSON 404 for a deployment this person cannot read;
 *   - an answer with no list of chains, one about another effect, and a read that failed
 *     are each unavailable, with the backend's words: never no chain.
 */

let app: Express;
let user: Awaited<ReturnType<typeof signIn>>;
let server: Server;
interface Seen { method: string; url: string; authorization: string }
const seen: Seen[] = [];
/** What the stand-in answers for each deployment: a status, a content type and a body. */
const answers: Record<string, { status: number; body: unknown; html?: boolean }> = {
  [DEP]: { status: 200, body: citing([chain("ch-2"), chain("ch-1", { standing: false, verdict: "unproven" })], { matching_count: 140, standing_count: 1, truncated: true }) },
  "dep-none": { status: 200, body: citing([]) },
  "dep-unrecorded": { status: 200, body: citing([chain("ch-9")], { effect_recorded: false }) },
  "dep-bad-rows": { status: 200, body: citing([chain("ch-1"), null as never, "a chain" as never], { matching_count: "three", standing_count: null }) },
  "dep-not-a-list": { status: 200, body: { ...citing([]), chains: "two of them", matching_count: 2 } },
  "dep-no-list": { status: 200, body: { effect_outcome_id: EFFECT, effect_recorded: true, matching_count: 0 } },
  "dep-other-effect": { status: 200, body: citing([], { effect_outcome_id: OTHER_EFFECT }) },
  "dep-other-chain": { status: 200, body: citing([chain("ch-1"), chain("ch-2", { effect_outcome_id: OTHER_EFFECT })]) },
  "dep-older": { status: 404, body: "<!doctype html><html><body><h1>Not Found</h1></body></html>", html: true },
  "dep-unseen": { status: 404, body: { detail: "No Deployment matches the given query." } },
  "dep-refuses": { status: 400, body: { error: "an outcome's id is 32 lowercase hex digits", code: "bad_outcome_id" } },
  "dep-fails": { status: 503, body: { status: "unknown", detail: "the read failed: this is unknown, and not empty" } },
  "dep-forbidden": { status: 403, body: { detail: "You do not have permission to perform this action." } },
};

beforeAll(async () => {
  const http = await import("http");
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      const send = (status: number, body: unknown, html = false) => {
        res.writeHead(status, { "Content-Type": html ? "text/html; charset=utf-8" : "application/json" });
        res.end(html ? String(body) : JSON.stringify(body));
      };
      if (url === "/api/token/") return send(200, { access: "access-for-admin", refresh: "refresh-for-admin" });
      if (url.startsWith("/api/token/")) return send(200, { access: "access-for-admin", refresh: "refresh-for-admin", revoked: true });
      seen.push({ method: req.method ?? "", url, authorization: req.headers.authorization ?? "" });
      const deployment = /^\/api\/assurance\/deployments\/([^/]+)\/chain-outcomes\/[^/]+\/citing-chains\/$/.exec(url.split("?")[0])?.[1];
      const answer = deployment === undefined ? undefined : answers[deployment];
      return answer ? send(answer.status, answer.body, answer.html) : send(404, { detail: "Not found." });
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ATHENA_FAILSAFE_USER = "svc-dashboard";
  process.env.ATHENA_FAILSAFE_PASSWORD = "stand-in-only"; // pragma: allowlist secret
  app = await makeApp();
  user = await signIn(app);
  await signInToBackend(user);
}, 120_000);
afterAll(async () => {
  for (const key of ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"]) delete process.env[key];
  await new Promise<void>((done) => server.close(() => done()));
});

const read = (deployment: string, outcome = EFFECT, query = "") => user.get(`${CITING_ROUTE(deployment, outcome)}${query}`);

describe("the chains that cite an observed effect", () => {
  it("an effect past the newest hundred chains still lists every chain that cites it, with the whole counts", async () => {
    const from = seen.length;
    const res = await read(DEP);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({
      effectOutcomeId: EFFECT, effectRecorded: true, matchingCount: 140, standingCount: 1, returned: 2, truncated: true, pageSize: 100,
      chains: [
        { uuid: "ch-2", workflow: "refunds", effect: "refund issued", verdict: "proven", standing: true, recordedAt: "2026-11-02T10:05:00+00:00" },
        { uuid: "ch-1", workflow: "refunds", effect: "refund issued", verdict: "unproven", standing: false, recordedAt: "2026-11-02T10:05:00+00:00" },
      ],
    });
    // One GET on the read's own path, as the person, with no parameter: the chain list is not read for it.
    expect(seen.slice(from)).toEqual([
      { method: "GET", url: `/api/assurance/deployments/${DEP}/chain-outcomes/${EFFECT}/citing-chains/`, authorization: "Bearer access-for-admin" },
    ]);
  });

  it("none, and an id the deployment holds no effect under, are carried as the backend says them", async () => {
    expect((await read("dep-none")).body).toEqual({
      effectOutcomeId: EFFECT, effectRecorded: true, matchingCount: 0, standingCount: 0, returned: 0, truncated: false, pageSize: 100, chains: [],
    });
    const unrecorded = (await read("dep-unrecorded")).body;
    expect(unrecorded).toMatchObject({ effectRecorded: false, matchingCount: 1 });
    expect(unrecorded.chains).toHaveLength(1);
  });

  it("a row or a count that cannot be read is said, never dropped and never 0", async () => {
    const rows = (await read("dep-bad-rows")).body;
    expect(rows.chains).toHaveLength(1);
    expect(rows.unreadable).toEqual({ chains: 2 });
    expect([rows.matchingCount, rows.standingCount]).toEqual([null, null]);
    const notAList = (await read("dep-not-a-list")).body;
    expect(notAList).toMatchObject({ chains: [], matchingCount: 2, unreadable: { chains: NOT_A_LIST } });
  });

  it("an answer with no list, or about another effect, is unavailable: never no chain, and never another effect's", async () => {
    for (const deployment of ["dep-no-list", "dep-other-effect", "dep-other-chain"]) {
      const res = await read(deployment);
      expect(res.status, deployment).toBe(503);
      expect(res.body.chains, deployment).toBeUndefined();
    }
  });

  it("a backend without the read is said not to serve it, apart from a deployment this person cannot read", async () => {
    const older = await read("dep-older");
    expect(older.status).toBe(404);
    expect(older.body).toEqual({ code: "citing_chains_not_served", error: "Athena-Backend does not serve this read yet." });
    const unseen = await read("dep-unseen");
    expect(unseen.status).toBe(404);
    expect(unseen.body).toEqual({
      code: "deployment_not_found", error: "Athena-Backend shows you no such deployment: No Deployment matches the given query.",
    });
  });

  it("a read that failed is unavailable with the backend's words, a refusal is a refusal, and its 400 is its own", async () => {
    const failed = await read("dep-fails");
    expect(failed.status).toBe(503);
    expect(failed.body.error).toContain("this is unknown, and not empty");
    const forbidden = await read("dep-forbidden");
    expect([forbidden.status, forbidden.body.code]).toEqual([403, "backend_refused"]);
    const refused = await read("dep-refuses");
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ backendCode: "bad_outcome_id" });
    expect(refused.body.error).toContain("32 lowercase hex digits");
  });

  it("an id that is not one, and any parameter, is refused here and nothing is sent", async () => {
    const from = seen.length;
    for (const outcome of ["not-an-id", "A".repeat(32), "0".repeat(31), "0".repeat(33), "01234567-89ab-cdef-0123-456789abcdef", `${EFFECT}%2F..`]) {
      const res = await read(DEP, outcome);
      expect([res.status, res.body.code], outcome).toEqual([400, "invalid_outcome"]);
    }
    const query = await read(DEP, EFFECT, "?offset=100");
    expect([query.status, query.body.code]).toEqual([400, "unknown_parameter"]);
    expect(seen.length).toBe(from);
  });

  it("relays no write, and names the backend's path and field names in server/citing-chains.ts alone", async () => {
    for (const method of ["post", "put", "patch", "delete"] as const) {
      expect((await user[method](CITING_ROUTE(DEP, EFFECT)).send({})).status, method).not.toBe(200);
    }
    expect(seen.every((one) => one.method === "GET")).toBe(true);
    const root = path.resolve(__dirname, "..");
    const files = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
      const rel = `${dir}/${entry.name}`;
      if (/settings/i.test(entry.name)) return [];
      return entry.isDirectory() ? files(rel) : /\.tsx?$/.test(entry.name) ? [rel] : [];
    });
    const wire = [/citing-chains\/[`'"]/, /\beffect_recorded\b/, /\bstanding_count\b/];
    const holders = [...files("server"), ...files("client/src"), ...files("shared")]
      .filter((file) => wire.some((one) => one.test(fs.readFileSync(path.join(root, file), "utf8"))));
    expect(holders).toEqual(["server/citing-chains.ts"]);
  });
});
