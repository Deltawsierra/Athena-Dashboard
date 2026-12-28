import { beforeEach, describe, expect, it } from "vitest";

import { MemStorage } from "../server/storage";

/**
 * No row the in-memory store hands out is the row it holds.
 *
 * SQLite answers every read with a row of its own making, so a caller that
 * changes one changes nothing stored. The in-memory store, which the suite
 * runs on, copied some reads and handed the stored object itself out of the
 * rest -- users, clients, sites, tests, findings, documents, classifiers and
 * API keys, and what each create and update answered -- so a caller that
 * wrote on a row it had read passed here and lost the write in production.
 *
 * For each of them: change what was handed out, the lists inside it included,
 * and read again. What was stored stands.
 */

type Row = Record<string, unknown>;
const NOTE = "written on the row that was handed out";

/** Write over every field of a row, and inside every list and record it holds. */
function scribble(row: unknown): void {
  if (row === null || typeof row !== "object") return;
  for (const [key, value] of Object.entries(row as Row)) {
    if (value !== null && typeof value === "object" && !(value instanceof Date)) scribble(value);
    else if (key !== "id") (row as Row)[key] = NOTE;
  }
  if (Array.isArray(row)) row.push(NOTE);
}

let storage: MemStorage;
let ids: Record<"user" | "client" | "site" | "test" | "finding" | "document" | "classifier" | "key" | "emergency", string>;

const FINDINGS = { runId: "run-1", target: "https://k.example/", results: [{ type: "x", severity: "high" }] };

beforeEach(async () => {
  storage = new MemStorage();
  const user = await storage.createUser({ username: "someone", password: "a-password-nobody-uses", role: "user" }); // pragma: allowlist secret
  const client = await storage.createClient({ name: "Kestrel", company: "Kestrel", email: "k@example.test" });
  const site = await storage.createSite({ clientId: client.id, url: "https://k.example/", name: "Shop" });
  const test = await storage.createTest({ clientId: client.id, siteId: site.id, testType: "scan", findings: structuredClone(FINDINGS) });
  const finding = await storage.createFinding({ fingerprint: "fp-1", clientId: client.id, engagementRef: "k.example", type: "xss", status: "open" });
  await storage.recordSighting(finding.id, "run-1", test.id, true);
  await storage.recordCheck({
    findingId: finding.id, verdict: "closed", detail: null, runId: null, inventoryDigest: null, checkedBy: null,
    engineRunId: "run-2", filedVia: null, requestedAt: null,
  });
  const document = await storage.createDocument({ clientId: client.id, title: "Report", documentType: "report" });
  const classifier = await storage.createClassifier({ name: "Detector", type: "threat", accuracy: 91 });
  const { key } = await storage.createApiKey({ name: "a key", createdBy: user.id });
  const emergency = await storage.createEmergencyAccount({ holder: "The night lead", codeHash: "a-hash", createdBy: user.id });
  await storage.createActivityLog({ action: "created", entityType: "test", entityId: test.id, details: { list: ["a"] } });
  await storage.createAIHealthMetric({ cpuUsage: 1, memoryUsage: 2, modelsLoaded: ["one"] });
  await storage.createChatMessage({ userId: user.id, message: "hello", sender: "user" });
  await storage.updateConnectionSettings({ assistantModel: "a-model" }, null);
  ids = {
    user: user.id, client: client.id, site: site.id, test: test.id, finding: finding.id, document: document.id,
    classifier: classifier.id, key: key.id, emergency: emergency.id,
  };
});

/** Each read of the store, by its name, as a caller makes it. */
const READS: Array<[string, () => Promise<unknown>]> = [
  ["getUser", () => storage.getUser(ids.user)],
  ["getUserByUsername", () => storage.getUserByUsername("someone")],
  ["getAllUsers", () => storage.getAllUsers()],
  ["validateUser", () => storage.validateUser("someone", "a-password-nobody-uses")], // pragma: allowlist secret
  ["getClient", () => storage.getClient(ids.client)],
  ["getAllClients", () => storage.getAllClients()],
  ["getSite", () => storage.getSite(ids.site)],
  ["getAllSites", () => storage.getAllSites()],
  ["getSitesByClient", () => storage.getSitesByClient(ids.client)],
  ["getTest", () => storage.getTest(ids.test)],
  ["getAllTests", () => storage.getAllTests()],
  ["getTestsByClient", () => storage.getTestsByClient(ids.client)],
  ["getTestsBySite", () => storage.getTestsBySite(ids.site)],
  ["getFinding", () => storage.getFinding(ids.finding)],
  ["getFindingsByClient", () => storage.getFindingsByClient(ids.client)],
  ["findFindingByFingerprint", () => storage.findFindingByFingerprint(ids.client, "fp-1")],
  ["getSightings", () => storage.getSightings(ids.finding)],
  ["getChecks", () => storage.getChecks(ids.finding)],
  ["getDocument", () => storage.getDocument(ids.document)],
  ["getAllDocuments", () => storage.getAllDocuments()],
  ["getDocumentsByClient", () => storage.getDocumentsByClient(ids.client)],
  ["getAllActivityLogs", () => storage.getAllActivityLogs()],
  ["getActivityLogsByEntity", () => storage.getActivityLogsByEntity("test", ids.test)],
  ["getAIHealthMetrics", () => storage.getAIHealthMetrics(5)],
  ["getAllClassifiers", () => storage.getAllClassifiers()],
  ["getClassifier", () => storage.getClassifier(ids.classifier)],
  ["getAllApiKeys", () => storage.getAllApiKeys()],
  ["getAllEmergencyAccounts", () => storage.getAllEmergencyAccounts()],
  ["getAllChatMessages", () => storage.getAllChatMessages()],
  ["getAIControlSettings", () => storage.getAIControlSettings()],
  ["getConnectionSettings", () => storage.getConnectionSettings()],
];

/** Each write that answers with the row it left, by its name. */
const WRITES: Array<[string, () => Promise<unknown>, () => Promise<unknown>]> = [
  ["updateUser", () => storage.updateUser(ids.user, { email: "new@example.test" }), () => storage.getUser(ids.user)],
  ["updateClient", () => storage.updateClient(ids.client, { notes: "a note" }), () => storage.getClient(ids.client)],
  ["updateSite", () => storage.updateSite(ids.site, { name: "Store" }), () => storage.getSite(ids.site)],
  ["updateTest", () => storage.updateTest(ids.test, { summary: "done" }), () => storage.getTest(ids.test)],
  ["updateTestWith", () => storage.updateTestWith(ids.test, () => ({ summary: "done" })), () => storage.getTest(ids.test)],
  ["updateTestWith, changing nothing", () => storage.updateTestWith(ids.test, () => null), () => storage.getTest(ids.test)],
  ["updateFinding", () => storage.updateFinding(ids.finding, { statusNote: "seen" }), () => storage.getFinding(ids.finding)],
  ["updateDocument", () => storage.updateDocument(ids.document, { title: "Final" }), () => storage.getDocument(ids.document)],
  ["updateClassifier", () => storage.updateClassifier(ids.classifier, { accuracy: 90 }), () => storage.getClassifier(ids.classifier)],
  ["revokeApiKey", () => storage.revokeApiKey(ids.key), async () => (await storage.getAllApiKeys())[0]],
  ["acknowledgeEmergencyUse", () => storage.acknowledgeEmergencyUse(ids.emergency, "someone"), async () => (await storage.getAllEmergencyAccounts())[0]],
  ["revokeEmergencyAccount", () => storage.revokeEmergencyAccount(ids.emergency), async () => (await storage.getAllEmergencyAccounts())[0]],
  ["updateAIControlSettings", () => storage.updateAIControlSettings({ maxConcurrentTests: 4 }), () => storage.getAIControlSettings()],
];

describe("a row read from the in-memory store", () => {
  it.each(READS)("%s: a change to what it answered changes nothing stored", async (_name, read) => {
    const first = await read();
    const said = structuredClone(first);
    scribble(first);
    expect(first, "the row handed out was written on").not.toEqual(said);
    expect(await read()).toEqual(said);
  });

  it.each(WRITES)("%s: a change to the row it answered changes nothing stored", async (_name, write, read) => {
    const answered = await write();
    const said = structuredClone(await read());
    scribble(answered);
    expect(await read()).toEqual(said);
  });

  it("each create answers a copy, and keeps none of the caller's own lists", async () => {
    const findings = structuredClone(FINDINGS);
    const made = await storage.createTest({ clientId: ids.client, testType: "scan", findings });
    scribble(made);
    findings.results.push({ type: "added", severity: "low" });
    expect((await storage.getTest(made.id))?.findings).toEqual(FINDINGS);
    expect((await storage.getTest(made.id))?.testType).toBe("scan");
  });
});
