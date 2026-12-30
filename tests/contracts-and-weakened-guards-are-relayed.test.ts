import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";

import { forgetNotTold } from "../server/weakened-guards";
import { makeApp, signIn, signInToBackend } from "./helpers";

/**
 * The register of contracts and the list of weakened guards, against a stand-in Athena-Backend: a change that weakens a
 * guard is told after it was made and never waits for the telling; what was not taken is shown as not on the list; and a
 * customer's taking back goes through while the kill switch is engaged.
 */
let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let server: Server;
let told: Record<string, unknown>[] = [], taken: unknown[] = [];
/** How the stand-in takes a note: at once, not at all, or never answered. */
let notes: "taken" | "refused" | "silent" = "taken";
const LIST = { waiting: [], over: [], over_in_all: 0, began: "2026-12-30T00:00:00Z" };
const REGISTER = { contracts: [], taken_back: [], cannot: null, words: { boxes: {}, ways: {} }, you: { may_enter: true, may_take_back: true } };
const BACK = { uuid: "u", digest: "sha256:0", customer: "northwind", everything: true, boxes: [], operations: [], hosts: [], way: "By phone", words: "", signed: false, at: "2026-12-30T00:00:00Z", by: "admin" };

beforeAll(async () => {
  const http = await import("http");
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (part) => { raw += part; });
    req.on("end", () => {
      const say = (status: number, body: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      const at = `${req.method} ${req.url}`;
      if (req.url?.startsWith("/api/token/")) return say(200, { access: "a", refresh: "r", revoked: true });
      if (at === "GET /api/assurance/weakened-guards/") return say(200, LIST);
      if (at === "POST /api/assurance/weakened-guards/") {
        if (notes === "silent") return;
        if (notes === "refused") return say(503, { detail: "not now" });
        told.push(JSON.parse(raw) as Record<string, unknown>);
        return say(201, { stored: true });
      }
      if (at === "POST /api/assurance/weakened-guards/seen/") return say(409, { code: "you_did_it", detail: "You made this change, so somebody else has to look at it." });
      if (at === "GET /api/assurance/contracts/") return say(200, REGISTER);
      if (at === "POST /api/assurance/contracts/take-back/") {
        taken.push(JSON.parse(raw));
        return say(201, { taken_back: BACK, still_running: [], page: REGISTER });
      }
      return say(404, {});
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ATHENA_FAILSAFE_USER = "svc-dashboard";
  process.env.ATHENA_FAILSAFE_PASSWORD = "stand-in-only"; // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
}, 120_000);
afterAll(async () => {
  for (const key of ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"]) delete process.env[key];
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
});
beforeEach(() => { [told, taken, notes] = [[], [], "taken"]; forgetNotTold(); });

const detector = async (name: string) => (await admin.post("/api/classifiers").send({ name, type: "text", accuracy: 90 }).expect(201)).body.id as string;
const until = async (holds: () => boolean) => { for (let at = 0; at < 100 && !holds(); at += 1) await new Promise((next) => setTimeout(next, 20)); };

describe("a weakened guard", () => {
  it("is told once it is done, by its name, and what weakens nothing is not", async () => {
    const id = await detector("Phishing words");
    await admin.patch(`/api/classifiers/${id}`).send({ accuracy: 91 }).expect(200);
    await admin.patch(`/api/classifiers/${id}`).send({ status: "inactive" }).expect(200);
    await until(() => told.length === 1);
    await admin.delete(`/api/classifiers/${id}`).expect(200);
    await until(() => told.length === 2);
    expect(told.map((one) => [one.act, one.subject, one.detail])).toEqual([["detector_off", id, "Phishing words"], ["detector_removed", id, "Phishing words"]]);
    await admin.patch(`/api/classifiers/${id}`).send({ status: "inactive" }).expect(404);
    expect(told).toHaveLength(2);
  });

  it("waits for no answer of the backend's, and what was not taken is shown and sent again", async () => {
    const id = await detector("Slow");
    notes = "silent";
    // The backend never answers the note; the change is answered all the same.
    await admin.patch(`/api/classifiers/${id}`).send({ status: "inactive" }).expect(200);
    expect(told).toEqual([]);
    forgetNotTold();
    notes = "refused";
    await admin.delete(`/api/classifiers/${id}`).expect(200);
    await new Promise((next) => setTimeout(next, 200));
    const list = await admin.get("/api/assurance/weakened-guards").expect(200);
    expect(list.body).toMatchObject({ served: true, waiting: [], not_told: [{ said: "A detector was removed", detail: "Slow" }] });
    notes = "taken";
    expect((await admin.get("/api/assurance/weakened-guards")).body.not_told).toEqual([]);
    expect(told).toHaveLength(1);
    const seen = await admin.post("/api/assurance/weakened-guards/seen").send({ id: "told:1" });
    expect([seen.status, seen.body.code]).toEqual([409, "you_did_it"]);
  });
});

describe("the kill switch and the contracts", () => {
  it("takes a taking back while it is engaged, is told only when it is let go, and lets go while nothing is told", async () => {
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: true }).expect(200);
    await admin.post("/api/assurance/contracts").send({ record: {} }).expect(503);
    await admin.post("/api/assurance/contracts/take-back").send({ customer: "northwind", everything: true }).expect(200);
    expect(taken).toEqual([{ customer: "northwind", everything: true }]);
    expect(told).toEqual([]);
    notes = "refused";
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: false }).expect(200);
    await new Promise((next) => setTimeout(next, 200));
    expect((await admin.get("/api/assurance/weakened-guards")).body.not_told).toMatchObject([{ said: "The kill switch was let go" }]);
  });
});
