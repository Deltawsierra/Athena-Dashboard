import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";

import { ruleMapOf } from "../server/rule-map";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { DIGEST, MAP_ROUTE, NOTHING, NOTICE, part, servedMap } from "./helpers/rule-maps";

/**
 * The rule map's relay (server/rule-map.ts), against a stand-in Athena-Backend:
 *
 *   - administrators only, and read as the signed-in person;
 *   - switched off, unreadable and not served yet are three answers, and none of them is a map;
 *   - a map with one field that cannot be read is not shown in part;
 *   - an export is the backend's own bytes, all of them, and leaves a row in the activity log
 *     that says who took which map in which state.
 */

let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let member: Awaited<ReturnType<typeof signIn>>;
let server: Server;
const seen: { url: string; authorization: string }[] = [];
const PDF = Buffer.from("%PDF-1.4 the whole document %%EOF");
type Answer = { status: number; body: unknown; type?: string };
let map: Answer;
let document: Answer;

beforeAll(async () => {
  const http = await import("http");
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      if (url.startsWith("/api/token/")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ access: "access-for-admin", refresh: "refresh-for-admin", revoked: true }));
      }
      seen.push({ url, authorization: req.headers.authorization ?? "" });
      const answer = url === "/api/assurance/rule-map/" ? map : url.startsWith("/api/assurance/rule-map/export/") ? document : { status: 404, body: "<h1>Not Found</h1>", type: "text/html" };
      res.writeHead(answer.status, { "Content-Type": answer.type ?? "application/json" });
      return res.end(typeof answer.body === "string" || Buffer.isBuffer(answer.body) ? answer.body : JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ATHENA_FAILSAFE_USER = "svc-dashboard";
  process.env.ATHENA_FAILSAFE_PASSWORD = "stand-in-only"; // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
  const password = "a-Long-enough-1-for-a-member"; // pragma: allowlist secret
  const made = await admin.post("/api/users").send({ username: "map-member", password, role: "user" });
  expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
  member = await signIn(app, "map-member", password);
}, 120_000);
afterAll(async () => {
  for (const key of ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"]) delete process.env[key];
  await new Promise<void>((done) => server.close(() => done()));
});
beforeEach(() => {
  map = { status: 200, body: servedMap() };
  document = { status: 200, body: PDF, type: "application/pdf" };
  seen.length = 0;
});

const exportsLogged = async () => ((await admin.get("/api/logs")).body as { action: string; entityType: string; entityId: string; userId: string; details: unknown }[])
  .filter((one) => one.entityType === "rule_map" && one.action === "exported");

describe("the rule map, relayed", () => {
  it("an administrator reads it whole, as themselves", async () => {
    const res = await admin.get(MAP_ROUTE);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ state: "on", notice: NOTICE, mapVersion: 3, digest: DIGEST, signed: false });
    expect(res.body.rows[0]).toEqual({
      rule: "door-rule", number: "D 1", title: null, readAtSource: null, asks: "Keep a list of the doors opened.", nothingOfOurs: false,
      records: [{ what: "The made-up ledger of doors opened.", howToGetIt: "By API, as JSON." }],
      notShown: ["Doors opened by hand."], customerDoes: "Counts its own doors.",
    });
    expect(res.body.rows[1]).toMatchObject({ nothingOfOurs: true, records: [] });
    expect(res.body.rules[1].noEvidence).toContain("We hold no record");
    expect(seen).toEqual([{ url: "/api/assurance/rule-map/", authorization: "Bearer access-for-admin" }]);
  });

  it("nobody else reads it or takes it away, and nothing is asked of the backend for them", async () => {
    expect((await member.get(MAP_ROUTE)).status).toBe(403);
    expect((await member.get(`${MAP_ROUTE}/export?output=pdf`)).status).toBe(403);
    expect(seen).toEqual([]);
  });

  it("switched off, unreadable and not served yet are each said, and none is a map", async () => {
    map.body = { switched_on: false, detail: "No map is recorded on this installation. It is switched off as delivered." };
    expect((await admin.get(MAP_ROUTE)).body).toEqual({ state: "off", detail: "No map is recorded on this installation. It is switched off as delivered." });
    expect((await admin.get(`${MAP_ROUTE}/export?output=pdf`)).body).toMatchObject({ code: "rule_map_off" });
    map.body = { switched_on: true, unreadable: { code: "another_file", detail: "the file: is not the one named" } };
    expect((await admin.get(MAP_ROUTE)).body).toEqual({ state: "unreadable", code: "another_file", detail: "the file: is not the one named" });
    expect((await admin.get(`${MAP_ROUTE}/export?output=pdf`)).status).toBe(409);
    map = { status: 404, body: "<!doctype html><h1>Not Found</h1>", type: "text/html" };
    expect(await admin.get(MAP_ROUTE)).toMatchObject({ status: 404, body: { code: "rule_map_not_served" } });
    expect(await exportsLogged()).toEqual([]);
  });

  it("a map with one part that cannot be read is not shown in part", () => {
    expect(ruleMapOf(servedMap()).state).toBe("on");
    for (const rows of [
      [part("door-rule", "D 1", { not_shown: [] })],
      [part("door-rule", "D 1", { nothing_of_ours: true })],
      [part("door-rule", "D 1", { ...NOTHING, nothing_of_ours: false })],
      [part("door-rule", "D 1", { asks: null })],
      "two of them",
    ]) expect(() => ruleMapOf(servedMap({ rows }))).toThrow(/could not be read, so none of it is shown/);
    expect(() => ruleMapOf(servedMap({ rules: [{ ...servedMap().rules[0], state: "met" }] }))).toThrow(/state/);
  });

  it("an export is the backend's own bytes, named a draft, and is written down before it is handed over", async () => {
    const res = await admin.get(`${MAP_ROUTE}/export?output=pdf`).buffer(true).parse((from, done) => {
      const parts: Buffer[] = [];
      from.on("data", (piece: Buffer) => parts.push(piece));
      from.on("end", () => done(null, Buffer.concat(parts)));
    });
    expect(res.status).toBe(200);
    expect(PDF.equals(res.body as Buffer)).toBe(true);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="DRAFT-evidence-beside-the-rules-v3.pdf"');
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(seen.map((one) => one.url)).toEqual(["/api/assurance/rule-map/export/?output=pdf", "/api/assurance/rule-map/"]);
    const [logged, ...more] = await exportsLogged();
    expect(more).toEqual([]);
    expect(logged).toMatchObject({
      entityId: DIGEST,
      details: { output: "pdf", mapVersion: 3, digest: DIGEST, rules: [{ id: "door-rule", state: "draft" }, { id: "window-rule", state: "draft" }] },
    });
    expect(logged.userId).toBeTruthy();
  });

  it("an export the backend refuses hands nothing over and writes nothing down", async () => {
    const before = (await exportsLogged()).length;
    document = { status: 503, body: { code: "export_busy", detail: "Another export is being made. Ask again in a few seconds." } };
    expect(await admin.get(`${MAP_ROUTE}/export?output=json`)).toMatchObject({
      status: 503, body: { code: "export_busy", error: "Another export is being made. Ask again in a few seconds." },
    });
    expect((await admin.get(`${MAP_ROUTE}/export?output=csv`)).status).toBe(400);
    expect((await admin.get(`${MAP_ROUTE}/export`)).status).toBe(400);
    expect((await exportsLogged()).length).toBe(before);
  });
});
