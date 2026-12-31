// @vitest-environment node
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";

import { makeApp } from "./helpers";
import { TEST_ADMIN_PASSWORD } from "./test-admin";
import type { IStorage } from "../server/storage";
import { FINDING_NEWS, SCAN_NEWS, findingNewsQuery, isFindingNews, isScanNews, newsAsked, type SinceLastVisit } from "@shared/since-last-visit";

/**
 * GET /api/since-last-visit: nothing on a first visit, within a day and when a record cannot be read; else counts that
 * are the rows of the lists they lead to, for whoever may read those lists, and nobody's name.
 */
const HOUR = 3_600_000, START = Date.parse("2026-03-02T08:00:00Z");
let app: Express, storage: IStorage;
const at = (hours: number) => vi.setSystemTime(START + hours * HOUR);
beforeAll(async () => {
  app = await makeApp();
  ({ storage } = await import("../server/storage-unified"));
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function signedIn(username: string) {
  const agent = request.agent(app);
  expect((await agent.post("/api/auth/login").send({ username, password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  await vi.waitFor(async () => expect((await storage.getAllActivityLogs())[0]).toMatchObject({ action: "login" }));
  return agent;
}
const PATH = "/api/since-last-visit";

it("shows nothing at first and within a day, then the counts of the lists, and names nobody", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(0);
  const reader = await storage.createUser({ username: "ordinary-reader", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
  expect((await (await signedIn("ordinary-reader")).get(PATH)).body).toEqual({ show: false });
  const north = await storage.createClient({ name: "Northwind", company: "Northwind", email: "a@northwind.example" } as never);
  const south = await storage.createClient({ name: "Southgate", company: "Southgate", email: "a@southgate.example" } as never);
  const finding = async (clientId: string, n: number, severity: string | null, patch: Record<string, unknown> = {}) => {
    const made = await storage.createFinding({ clientId, fingerprint: `f${n}`, engagementRef: "e", type: "header", severity, message: `finding ${n}`, target: "https://a.example" } as never);
    await storage.updateFinding(made.id, patch as never);
  };
  await finding(north.id, 1, "high", { status: "fixed", fixedAt: new Date(START + 50 * HOUR), fixedScanWord: "finding_closed_on_retest", statusChangedBy: reader.id });
  await finding(north.id, 2, "low", { status: "fixed", fixedAt: new Date(START + 50 * HOUR), fixedScanWord: null });
  await finding(south.id, 3, "medium", { reopenedAt: new Date(START + 51 * HOUR) });
  at(24);
  expect((await (await signedIn("ordinary-reader")).get(PATH)).body).toEqual({ show: false });
  at(60);
  await finding(north.id, 4, "critical");
  await finding(north.id, 5, null);
  await finding(south.id, 6, "high");
  // Of a client no list has a page for.
  await finding("a-client-no-longer-here", 7, "critical");
  const scan = async (status: string, completedAt: Date | null, findings: unknown = null) => {
    const made = await storage.createTest({ clientId: north.id, testType: "agent-scan", status } as never);
    await storage.updateTest(made.id, { completedAt, findings } as never);
  };
  await scan("completed", new Date());
  await scan("completed", new Date(), { scanVerdict: { word: "audit_incomplete", also: [], causes: [] } });
  await scan("failed", null);
  await scan("running", null);
  await scan("not_known", new Date());
  // A line a retest's watch files for them is no visit of theirs.
  await storage.createActivityLog({ action: "retest_collected", entityType: "test", entityId: "t", userId: reader.id, details: { filedBy: "retest_watch" } } as never);

  at(80);
  const agent = await signedIn("ordinary-reader");
  const answer = await agent.get(PATH);
  const news = answer.body as Extract<SinceLastVisit, { show: true }>;
  expect(news).toMatchObject({
    show: true, since: new Date(START + 24 * HOUR).toISOString(), newBySeverity: { critical: 1, high: 1, unrated: 1 }, scans: { ended: 3, amiss: 2, unknown: 1, notDated: 0 },
    findings: { new: [{ clientName: "Northwind", count: 2 }, { clientName: "Southgate", count: 1 }], confirmed: [{ clientName: "Northwind", count: 1 }], back: [{ clientName: "Southgate", count: 1 }] },
  });
  // Each count, against the list as its link narrows it.
  for (const which of FINDING_NEWS) for (const one of news.findings[which]) {
    const asked = newsAsked(findingNewsQuery(which, one.clientId, news.since), FINDING_NEWS)!;
    const { findings } = (await agent.get("/api/findings").query({ clientId: one.clientId })).body;
    expect(findings.filter((row: never) => isFindingNews(asked.which, row, asked.since)), which).toHaveLength(one.count);
  }
  const tests = (await agent.get("/api/tests")).body;
  for (const which of SCAN_NEWS) expect(tests.filter((row: never) => isScanNews(which, row, new Date(news.since))), which).toHaveLength(news.scans[which]);
  expect(news.hands).toBeNull();
  // Nobody is named, the reader who asked for the closing retest least of all; and a client without a page is not counted.
  expect(answer.text).not.toMatch(/ordinary-reader|a-client-no-longer-here/);
  expect(answer.text).not.toContain(reader.id);

  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(storage, "getFindingsByClient").mockRejectedValueOnce(new Error("disk"));
  const unread = await agent.get(PATH);
  expect([unread.status, Object.keys(unread.body)]).toEqual([500, ["message"]]);
});

it("names the owner of the most serious confirmed repair, and nobody wherever it is not theirs for certain", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(1000);
  const { sinceLastVisit } = await import("../server/since-last-visit");
  const boss = request.agent(app);
  expect((await boss.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  const owner = await storage.createUser({ username: "first-owner", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
  const other = await storage.createUser({ username: "second-owner", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
  const client = await storage.createClient({ name: "Eastbrook", company: "Eastbrook", email: "a@eastbrook.example" } as never);
  const hour = (h: number) => new Date(START + h * HOUR);
  /** One finding, taken through the console's own route, repaired at hour 1080; then what the reader is told. */
  let n = 100;
  const told = async ({ severity = "high", reader = other.id, owned = true, after = async (_id: string) => {}, patch = {} as Record<string, unknown> } = {}) => {
    at(1000);
    const made = await storage.createFinding({ clientId: client.id, fingerprint: `h${n++}`, engagementRef: "e", type: "header", severity, message: "A reply named another customer", target: "https://a.example" } as never);
    if (owned) expect((await boss.patch(`/api/findings/${made.id}`).send({ ownerId: owner.id })).status).toBe(200);
    at(1080);
    await storage.updateFinding(made.id, { status: "fixed", fixedAt: hour(1080), fixedScanWord: "finding_closed_on_retest", ...patch } as never);
    at(1090);
    await after(made.id);
    const read = Object.assign(Object.create(storage) as IStorage, {
      getAllClients: async () => [client], getFindingsByClient: async () => [(await storage.getFinding(made.id))!],
      getLastVisitLine: async () => ({ timestamp: hour(1050) }) as never,
    });
    const answer = await sinceLastVisit(read, reader, hour(1100).getTime());
    return answer.show ? answer.hands : "not shown";
  };
  const right = await told();
  expect(right).toMatchObject({ title: "A reply named another customer", name: "first-owner" });
  expect((right as { openHours: number }).openHours).toBeGreaterThanOrEqual(79);
  expect(await told({ reader: owner.id }), "the reader's own").toBeNull();
  expect(await told({ severity: "medium" })).toBeNull();
  expect(await told({ severity: "low" })).toBeNull();
  expect(await told({ owned: false }), "no owner").toBeNull();
  expect(await told({ after: async (id) => { await boss.patch(`/api/findings/${id}`).send({ ownerId: other.id }); }, reader: owner.id }), "another owner since").toBeNull();
  expect(await told({ patch: { reopenedAt: hour(1060) } }), "came back since").toBeNull();
});

it("refuses whom the lists refuse, with no count and no name", async () => {
  await storage.createUser({ username: "must-change", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true, mustChangePassword: true } as never);
  for (const [caller, status] of [[request(app), 401], [await signedIn("must-change"), 403]] as const) {
    for (const path of ["/api/tests", "/api/findings/summary", PATH]) {
      const refused = await caller.get(path);
      expect(refused.status, path).toBe(status);
      expect(refused.text).not.toMatch(/Northwind|Southgate|"scans"/);
    }
  }
});

it("the store on disk finds the same line", async () => {
  process.env.ATHENA_DB_PATH = ":memory:";
  const { storage: disk } = await import("../server/storage-sqlite");
  const line = (userId: string, action: string, details: unknown = null) => disk.createActivityLog({ action, entityType: "test", entityId: null, userId, details } as never);
  await line("p1", "login");
  const last = await line("p1", "updated", { note: 'a "filedBy": of their own' });
  await line("p1", "retest_collected", { filedBy: "retest_watch" });
  await line("p2", "login");
  expect((await disk.getLastVisitLine("p1", new Date(Date.now() + 1000)))?.id).toBe(last.id);
  expect(await disk.getLastVisitLine("p1", new Date(0))).toBeUndefined();
});
