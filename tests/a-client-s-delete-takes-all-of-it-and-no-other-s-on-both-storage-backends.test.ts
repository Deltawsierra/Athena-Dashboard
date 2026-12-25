import { beforeAll, describe, expect, it } from "vitest";

import type { ClientSeen, IStorage } from "../server/storage";
import type { CollectWatch, RetestWatch } from "../shared/schema";

/**
 * "Delete client" said that all associated data would be lost, and the client's findings
 * stayed, with their sightings, checks and watches: in no list, and on no page. On both
 * storage backends the delete takes them in one step, and counts them; another client's
 * rows, at the same address and of the same name, stay as they were to the last byte; and
 * nothing goes while a run may still need its row.
 */

const BACKENDS: Array<{ name: string; open: () => Promise<IStorage> }> = [
  { name: "memory", open: async () => new (await import("../server/storage")).MemStorage() },
  { name: "sqlite", open: async () => { process.env.ATHENA_DB_PATH = ":memory:"; return (await import("../server/storage-sqlite")).storage; } },
];
const DAY = 24 * 60 * 60_000;
const since = () => new Date(Date.now() - DAY);
let made = 0;

describe.each(BACKENDS)("deleting a client on the $name backend", ({ open }) => {
  let storage: IStorage;
  beforeAll(async () => { storage = await open(); });

  const retestOf = (clientId: string, testId: string, over: Partial<RetestWatch> = {}): RetestWatch => ({
    engineRunId: `retest-${made += 1}`, testId, clientId, twinId: 1, findingId: null, engagementRef: null, requestedBy: null, requestedFrom: null,
    startedAt: new Date(), deadlineAt: new Date(Date.now() + DAY), state: "stopped", engineState: "aborted", reason: null, error: null, lastReadAt: null,
    lastReadError: null, stopAcceptedAt: null, stopUnreadAt: null, endedAt: new Date(), result: null, ...over,
  });
  const collectOf = (testId: string, over: Partial<CollectWatch> = {}): CollectWatch => ({
    backendScanId: `scan-${made += 1}`, testId, engineRunId: "run", startedAt: new Date(), deadlineAt: new Date(Date.now() + DAY), state: "collected",
    lastAnswer: "collected", lastReadAt: null, lastReadError: null, endedAt: new Date(), record: { target: "https://shared.example/" }, ...over,
  });

  /** A client with rows of every kind: two findings, three sightings, one check, one retest, two tests, one collected copy, one site, one document. */
  async function aClient(name = "Same Name") {
    const client = await storage.createClient({ name, company: name, email: "same@shared.example" });
    const site = await storage.createSite({ clientId: client.id, name: "Shared", url: "https://shared.example" });
    const document = await storage.createDocument({ clientId: client.id, title: "Report", documentType: "report" } as never);
    const scan = await storage.createTest({ clientId: client.id, testType: "vulnerability-scan", status: "completed", findings: { runId: `run-${made += 1}`, target: "https://shared.example/" } });
    const byHand = await storage.createTest({ clientId: client.id, testType: "manual", status: "completed" });
    const findings = [];
    for (const type of ["xss", "csrf"]) {
      findings.push(await storage.createFinding({
        fingerprint: `${type}@shared.example`, clientId: client.id, siteId: site.id, engagementRef: client.id, type, severity: "high", target: "https://shared.example/", status: "open",
      } as never));
    }
    await storage.recordSighting(findings[0].id, "run-1", scan.id, true);
    await storage.recordSighting(findings[0].id, "run-2", scan.id, false);
    await storage.recordSighting(findings[1].id, "run-1", scan.id, true);
    await storage.recordCheck({ findingId: findings[0].id, verdict: "still_open", detail: null, runId: null, inventoryDigest: null, checkedBy: null, engineRunId: null, filedVia: null, requestedAt: null });
    const retest = await storage.createRetestWatch(retestOf(client.id, scan.id));
    const collected = await storage.createCollectWatch(collectOf(scan.id));
    for (const [entityType, entityId] of [["client", client.id], ["test", scan.id], ["finding", findings[0].id], ["site", site.id], ["document", document.id]]) {
      await storage.createActivityLog({ action: "made", entityType, entityId });
    }
    return { id: client.id, site, document, scan, byHand, findings, retest, collected };
  }
  type AClient = Awaited<ReturnType<typeof aClient>>;
  const ALL = { findings: 2, sightings: 3, checks: 1, retests: 1, tests: 2, collections: 1, sites: 1, documents: 1 };
  const seenOf = (one: AClient, over: Partial<ClientSeen> = {}): ClientSeen => ({ tests: [one.scan.id, one.byHand.id], runsEnded: [], unwatchedSince: since() , ...over });
  /** Everything on record of a client, read row by row by the ids it was made with. */
  const everything = async (one: AClient) => ({
    client: await storage.getClient(one.id), sites: await storage.getSitesByClient(one.id), documents: await storage.getDocumentsByClient(one.id),
    tests: await storage.getTestsByClient(one.id), findings: await storage.getFindingsByClient(one.id),
    sightings: await Promise.all(one.findings.map((each) => storage.getSightings(each.id))), checks: await Promise.all(one.findings.map((each) => storage.getChecks(each.id))),
    retest: await storage.getRetestWatch(one.retest.engineRunId), collected: await storage.getCollectWatch(one.collected.backendScanId),
  });
  const NOTHING = { client: undefined, sites: [], documents: [], tests: [], findings: [], sightings: [[], []], checks: [[], []], retest: undefined, collected: undefined };
  const lines = async (one: AClient) => (await storage.getAllActivityLogs()).filter((each) => [one.id, one.scan.id, one.findings[0].id, one.site.id, one.document.id].includes(each.entityId ?? "")).length;

  it("takes every row of it, counts what it counted before, and leaves another client's as they were", async () => {
    const [gone, kept] = [await aClient(), await aClient()];
    const before = JSON.stringify(await everything(kept));
    expect(await storage.getClientHoldings(gone.id)).toEqual({ goes: ALL, activityLines: 5 });
    expect(await storage.deleteClient(gone.id, seenOf(gone))).toEqual({ removed: ALL, activityLines: 5 });
    expect(await everything(gone)).toEqual(NOTHING);
    expect(JSON.stringify(await everything(kept))).toBe(before);
    expect([await lines(gone), await lines(kept)]).toEqual([5, 5]);
    expect(await storage.countLeftBehind(since())).toEqual({ findings: 0, sightings: 0, checks: 0, retests: 0, collections: 0 });
    expect(await storage.deleteClient(gone.id, seenOf(gone))).toEqual({ removed: null, appeared: 0, activityLines: 1 });
  });

  it("SAFETY: takes nothing while a scan it was not told of, or a retest that may still run, is on record", async () => {
    const one = await aClient();
    const refused = async (seen: Partial<ClientSeen> = {}) => {
      const before = JSON.stringify(await everything(one));
      expect(await storage.deleteClient(one.id, seenOf(one, seen))).toMatchObject({ removed: null, appeared: 1 });
      expect(JSON.stringify(await everything(one))).toBe(before);
    };
    const begun = await storage.createTest({ clientId: one.id, testType: "vulnerability-scan", status: "running", findings: { runId: "begun-meanwhile", target: null } });
    await refused();
    const tests = [one.scan.id, one.byHand.id, begun.id];
    const running = await storage.createRetestWatch(retestOf(one.id, one.scan.id, { state: "running", endedAt: null }));
    await refused({ tests });
    const unwatched = await storage.createRetestWatch(retestOf(one.id, one.scan.id, { state: "unwatched", endedAt: new Date(Date.now() - DAY / 2) }));
    await refused({ tests, runsEnded: [running.engineRunId] });
    // One given up on longer ago than the kill switch still sends a stop to, and a test somebody wrote down by hand, hold nothing.
    await storage.createRetestWatch(retestOf(one.id, one.scan.id, { state: "unwatched", endedAt: new Date(Date.now() - 2 * DAY) }));
    await storage.createTest({ clientId: one.id, testType: "manual", status: "running" });
    expect(await storage.deleteClient(one.id, seenOf(one, { tests, runsEnded: [running.engineRunId, unwatched.engineRunId] })))
      .toMatchObject({ removed: { ...ALL, tests: 4, retests: 4 } });
    expect(await storage.getRetestWatch(running.engineRunId)).toBeUndefined();
  });

  it("counts and removes what earlier deletes left behind, and nothing that is somebody's or that a run needs", async () => {
    const kept = await aClient();
    const before = JSON.stringify(await everything(kept));
    const finding = await storage.createFinding({ fingerprint: "left", clientId: "long-gone", engagementRef: "long-gone", type: "xss", status: "open" } as never);
    await storage.recordSighting(finding.id, "run-9", "gone-test", true);
    await storage.recordCheck({ findingId: finding.id, verdict: "closed", detail: null, runId: null, inventoryDigest: null, checkedBy: null, engineRunId: null, filedVia: null, requestedAt: null });
    const ended = await storage.createRetestWatch(retestOf("long-gone", "gone-test"));
    const running = await storage.createRetestWatch(retestOf("long-gone", "gone-test", { state: "running", endedAt: null }));
    const copy = await storage.createCollectWatch(collectOf("gone-test"));
    const collecting = await storage.createCollectWatch(collectOf("gone-test", { state: "running", endedAt: null, record: null }));
    const left = { findings: 1, sightings: 1, checks: 1, retests: 1, collections: 1 };
    expect(await storage.countLeftBehind(since())).toEqual(left);
    expect(await storage.removeLeftBehind(since())).toEqual(left);
    expect(await storage.countLeftBehind(since())).toEqual({ findings: 0, sightings: 0, checks: 0, retests: 0, collections: 0 });
    expect([await storage.getFinding(finding.id), await storage.getRetestWatch(ended.engineRunId), await storage.getCollectWatch(copy.backendScanId)]).toEqual([undefined, undefined, undefined]);
    expect(await storage.getRetestWatch(running.engineRunId)).toBeDefined();
    expect(await storage.getCollectWatch(collecting.backendScanId)).toBeDefined();
    expect(JSON.stringify(await everything(kept))).toBe(before);
  });

  it("a scan's own delete takes the copy of its record at the backend, and leaves its findings to its client", async () => {
    const one = await aClient();
    expect(await storage.deleteTest(one.scan.id)).toBe(true);
    expect(await storage.getCollectWatch(one.collected.backendScanId)).toBeUndefined();
    expect(await storage.getFindingsByClient(one.id)).toHaveLength(2);
    expect(await storage.countLeftBehind(since())).toMatchObject({ findings: 0, sightings: 0, collections: 0 });
  });
});
