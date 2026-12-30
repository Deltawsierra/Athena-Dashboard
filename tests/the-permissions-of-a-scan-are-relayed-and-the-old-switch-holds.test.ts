import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Express } from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";

import { EngineRefused, type RetestAnswer } from "../server/engine";
import { retestInTurn, retestQueue } from "../server/retest-in-turn";
import { gateOf, setOfRetest, type RetestSet } from "../server/scan-permissions";
import { storage } from "../server/storage-unified";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { servedPage } from "./helpers/scan-permissions";

/**
 * The relay of what a scan may do (server/scan-permissions.ts), against a stand-in Athena-Backend: a change goes there
 * as the person and its refusal comes back in its words; an old switch of the AI Control page that is off goes on
 * holding until a default is stored there; and a retest that cannot be asked about is not sent.
 */

let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let server: Server;
let page: { status: number; body: unknown };
/** What Athena-Backend answers when a retest's set is asked for; null for one from before it signs any. */
let permit: { status: number; body: unknown } | null = null;
let put: { status: number; body: unknown } | null;
let sent: { url: string; body: Record<string, unknown> }[] = [];

const switches = (activeSystems: string[]) => storage.updateAIControlSettings({ activeSystems });
const BOTH = ["penetration-testing", "vulnerability-scanner"];
const SCANS = "start_vulnerability_scans";
const OLD = { error: "switched off on the AI Control page", reason: "system_off" };

beforeAll(async () => {
  const http = await import("http");
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (part) => { raw += part; });
    req.on("end", () => {
      const url = req.url ?? "";
      const say = (status: number, body: unknown) => {
        res.writeHead(status, { "Content-Type": typeof body === "string" ? "text/html" : "application/json" });
        res.end(typeof body === "string" ? body : JSON.stringify(body));
      };
      if (url.startsWith("/api/token/")) return say(200, { access: "a", refresh: "r", revoked: true });
      if (url === "/api/pentest/retests/permissions/" && permit !== null) return say(permit.status, permit.body);
      if (!url.startsWith("/api/assurance/scan-permissions/")) return say(404, "<h1>Not Found</h1>");
      if (req.method === "PUT") {
        sent.push({ url, body: JSON.parse(raw) as Record<string, unknown> });
        return put === null ? say(200, servedPage({ [SCANS]: { on: false, stored: true, version: 1 } })) : say(put.status, put.body);
      }
      return say(page.status, page.body);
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
  await new Promise<void>((done) => server.close(() => done()));
});
beforeEach(async () => {
  [page, put, sent] = [{ status: 200, body: servedPage() }, null, []];
  await switches(BOTH);
});

const one = (body: { permissions: { id: string; on: boolean; held_by_old_switch?: boolean }[] }, id: string) => body.permissions.find((each) => each.id === id)!;

describe("the permissions of a scan", () => {
  it("are served as the backend holds them, and an answer that cannot be read whole is not shown", async () => {
    const read = await admin.get("/api/assurance/scan-permissions");
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect([read.body.served, one(read.body, SCANS).on]).toEqual([true, true]);
    page = { status: 200, body: { ...servedPage(), permissions: [{ id: SCANS }] } };
    expect((await admin.get("/api/assurance/scan-permissions")).status).toBe(503);
    page = { status: 404, body: "<h1>Not Found</h1>" };
    expect((await admin.get("/api/assurance/scan-permissions")).body).toEqual({ served: false });
  });

  it("go to the backend as they were asked, and its refusal comes back in its words", async () => {
    put = { status: 409, body: { code: "changed_meanwhile", detail: "Somebody changed this meanwhile." } };
    const refused = await admin.put("/api/assurance/scan-permissions/defaults/email_report").send({ version: 2, on: true, why: "All" });
    expect([refused.status, refused.body]).toEqual([409, { error: "Somebody changed this meanwhile.", code: "changed_meanwhile" }]);
    expect(sent).toEqual([{ url: "/api/assurance/scan-permissions/defaults/email_report/", body: { version: 2, on: true, why: "All" } }]);
  });

  it("show an old switch that is off as off, and the first change stores it there before anything else", async () => {
    await switches(["penetration-testing"]);
    const read = await admin.get("/api/assurance/scan-permissions");
    expect(one(read.body, SCANS)).toMatchObject({ on: false, held_by_old_switch: true });
    expect(one(read.body, "start_penetration_tests").on).toBe(true);
    await admin.put(`/api/assurance/scan-permissions/defaults/${SCANS}`).send({ version: 0, on: true, why: "Back on" });
    expect(sent.map((each) => [each.body.version, each.body.on, each.body.why])).toEqual([
      [0, false, "As it was switched on the AI Control page"], [1, true, "Back on"]]);
  });
});

describe("the gate of a start", () => {
  const asked = (oldOff: typeof OLD | null, retest: boolean) =>
    // As the signed-in person: the gate is asked inside a request (server/person-credential.ts).
    gateOf("vulnerability_scan", oldOff, retest);

  it("holds by the old switch where no backend is connected, and lets a start go where it is on", async () => {
    const url = process.env.ATHENA_FAILSAFE_URL;
    delete process.env.ATHENA_FAILSAFE_URL;
    try {
      expect(await asked(OLD, false)).toMatchObject({ goes: false, body: OLD });
      expect(await asked(null, true)).toEqual({ goes: true });
    } finally {
      process.env.ATHENA_FAILSAFE_URL = url;
    }
  });

  it("does not send a retest it could not ask about, and says that Stop works", async () => {
    // Outside a request nobody is signed in to the backend, so nothing can be read.
    const held = await asked(null, true);
    expect(held).toMatchObject({ goes: false, status: 409, body: { reason: "permissions_not_read" } });
    expect(JSON.stringify(held)).toContain("Stop works");
    // A scan's launch is asked at the backend itself, so it is not held up here.
    expect(await asked(null, false)).toEqual({ goes: true });
  });
});

describe("a retest under its signed set", () => {
  const of = { url: "https://shop.example/", engagementId: 7, scan: null, testType: "penetration_test" };
  const verdict = { answer: "verdict" } as unknown as RetestAnswer;
  const free = async () => null;

  it("goes as before at a backend that signs none, and is not sent where the backend refuses", async () => {
    permit = null;
    await storage.getAIControlSettings();
    const relay = await admin.get("/api/assurance/scan-permissions");
    expect(relay.status).toBe(200);
    // Asked outside a request there is no signed-in person, and what cannot be signed is not sent.
    expect(await setOfRetest(of)).toMatchObject({ refused: { status: 503, body: { reason: "permissions_not_read" } } });
  });

  it("asks for a new set after a full queue, asks nobody twice, and ends with the kill switch", async () => {
    retestQueue.waitsMs = [1, 1];
    let made = 0;
    const sets = async (): Promise<RetestSet> => ({ launch_id: `athena-backend-retest-${(made += 1)}`, permissions: {} });
    const used: (string | undefined)[] = [];
    const full = async (set: RetestSet | null) => {
      used.push(set?.launch_id);
      if (used.length < 3) throw new EngineRefused("the engine answered 429", 429);
      return verdict;
    };
    expect(await retestInTurn(sets, full, free)).toEqual({ answered: verdict });
    expect(new Set(used).size).toBe(3);

    used.length = 0;
    const pressed = { refused: { status: 503, body: { reason: "kill_switch" } } };
    expect(await retestInTurn(sets, full, async () => (used.length > 0 ? pressed : null))).toEqual(pressed);
    expect(used).toHaveLength(1);
  });
});
