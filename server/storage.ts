import type { RetestCheckRecordView } from "@shared/backend-record";
import {
  type User, type InsertUser,
  type Client, type InsertClient,
  type Site, type InsertSite,
  type Test, type InsertTest, type NewTest,
  type Finding, type InsertFinding,
  type FindingSighting, type FindingCheck, type RetestWatch, type CollectWatch, type OwedPauseRow,
  type Document, type InsertDocument,
  type ActivityLog, type InsertActivityLog,
  type AIHealthMetric, type InsertAIHealthMetric, type BenchmarkReading,
  type AIControlSetting, type InsertAIControlSetting,
  type AIChatMessage, type InsertAIChatMessage, type NewPermissionChange, type PermissionChange,
  type Classifier, type InsertClassifier,
  type ConnectionSetting, type UpdateConnectionSettings,
  type SampleDataCounts,
  type ApiKey,
  type EmergencyAccount, type EmergencyUse, type KnownDeployment, type ProviderIdentity, type ProviderSeen,
  LEDGER_SOURCE_DASHBOARD_DIRECT,
} from "@shared/schema";
import { randomUUID } from "crypto";
import { DEFAULT_ACTIVE_SYSTEMS } from "@shared/ai-systems";
import { ratingOf } from "@shared/latest-scans";
import { backendScanIdOf, isEngineRecord } from "@shared/engine-record";
import type { ClientHoldings, LeftBehind } from "@shared/client-removal";
import { hashPassword, verifyPassword, dummyVerify } from "./password";
import { generateApiKey, hashApiKey, apiKeyPrefix } from "./api-keys";

/** What is on record of a client (IStorage.getClientHoldings). */
export interface ClientOnRecord { goes: ClientHoldings; activityLines: number }
/** What a caller that deletes a client knows of what runs for it (IStorage.deleteClient). */
export interface ClientSeen {
  tests: readonly string[];
  /** The retests' runs the engine has said have ended. */
  runsEnded: readonly string[];
  /** A retest no longer watched since before then is taken to have ended (as getOpenRetestWatches). */
  unwatchedSince: Date;
}
export type ClientRemoval = { removed: ClientHoldings; activityLines: number } | { removed: null; appeared: number; activityLines: number };

/** Whether a retest's run may still be going, by its watch: what the kill switch sends a stop by its id. */
const mayRunStill = (one: RetestWatch, unwatchedSince: Date): boolean =>
  one.state === "running" || (one.state === "unwatched" && one.endedAt !== null && one.endedAt >= unwatchedSince);
const idsOf = <T>(rows: ReadonlyMap<string, T>, which: (one: T) => boolean): Set<string> =>
  new Set(Array.from(rows.entries()).filter(([, one]) => which(one)).map(([key]) => key));
const drop = <T>(rows: Map<string, T>, which: (one: T) => boolean): void => { for (const key of Array.from(idsOf(rows, which))) rows.delete(key); };

/**
 * The single storage contract. Both the SQLite backend (production) and the
 * in-memory backend (tests) implement exactly this interface, so routes never
 * need to know which one is active.
 */
export interface IStorage {
  // Users
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getAllUsers(): Promise<User[]>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: string, user: Partial<InsertUser>): Promise<User | undefined>;
  deleteUser(id: string): Promise<boolean>;
  /** Returns the user when the credentials match; re-hashes legacy passwords. */
  validateUser(username: string, password: string): Promise<User | undefined>;

  // Clients
  getClient(id: string): Promise<Client | undefined>;
  getAllClients(): Promise<Client[]>;
  createClient(client: InsertClient): Promise<Client>;
  updateClient(id: string, client: Partial<InsertClient>): Promise<Client | undefined>;
  /** What is on record of a client: what its delete takes, and the lines of the activity log about it, which stay. */
  getClientHoldings(id: string): Promise<ClientOnRecord>;
  /**
   * Delete a client and every row that hangs on it, all or nothing, and answer with what went.
   * Nothing goes, and `appeared` counts why, where an engine scan of the client is on record that the
   * caller had not `seen`, or a retest of it that may still be running and is not among `runsEnded`: such a
   * row is that run's Stop, and what it finds would be filed for a client that is gone. Asked in the
   * same step as the delete, so nothing that starts meanwhile is missed.
   */
  deleteClient(id: string, seen: ClientSeen): Promise<ClientRemoval>;
  /** Rows left by deletes that did not take them: of a client, or a test, no longer on record. None that a run still needs. */
  countLeftBehind(unwatchedSince: Date): Promise<LeftBehind>;
  removeLeftBehind(unwatchedSince: Date): Promise<LeftBehind>;

  // Sites
  getSite(id: string): Promise<Site | undefined>;
  getAllSites(): Promise<Site[]>;
  getSitesByClient(clientId: string): Promise<Site[]>;
  createSite(site: InsertSite): Promise<Site>;
  updateSite(id: string, site: Partial<InsertSite>): Promise<Site | undefined>;
  deleteSite(id: string): Promise<boolean>;

  // Tests
  getTest(id: string): Promise<Test | undefined>;
  /**
   * A test as this process last read or wrote it, from memory, without asking
   * the database: what a Stop finds its run by, so no read -- locked, slow or
   * failing -- stands between a Stop and the engine. Undefined when this
   * process has not seen it.
   */
  peekTest(id: string): Test | undefined;
  /** Every test, from memory, once this process has read them all; null until it has. */
  peekAllTests(): Test[] | null;
  getAllTests(): Promise<Test[]>;
  getTestsByClient(clientId: string): Promise<Test[]>;
  getTestsBySite(siteId: string): Promise<Test[]>;
  /**
   * A new row. One row per backend scan: a test whose findings name a
   * `backendScanId` another row already names is refused (DuplicateBackendScan;
   * SQLite's unique index), so a scan started through the backend is recorded
   * or adopted once however many dashboards share the file.
   */
  createTest(test: NewTest): Promise<Test>;
  updateTest(id: string, test: Partial<InsertTest>): Promise<Test | undefined>;
  /**
   * Change a test from the row as it is when the change lands: `change` is
   * handed the row as it is when its answer is written (on SQLite by compare
   * and swap: written in one IMMEDIATE transaction only if the row is still the
   * one `change` was handed, else `change` is run again from the row as it then
   * stands, a bounded number of times -- store-client.ts; one synchronous step
   * in memory) and answers what to write, or null to write nothing. So a writer that sets its own part of
   * `findings` never writes back another writer's part as it was before that
   * one's write landed: the row's findings have more than one writer (the
   * live poll, a Stop's mirror, the collect watch), and each read the row
   * before an await. `change` must be synchronous and may be run again (a
   * row another writer changed first is worked out again). Answers the row as it now
   * stands -- unchanged when `change` answered null -- or undefined when there
   * is no such test.
   */
  updateTestWith(id: string, change: (test: Test) => Partial<InsertTest> | null): Promise<Test | undefined>;
  deleteTest(id: string): Promise<boolean>;

  // Findings
  getFinding(id: string): Promise<Finding | undefined>;
  getFindingsByClient(clientId: string): Promise<Finding[]>;
  /** The row this issue already has in this engagement, if any. */
  findFindingByFingerprint(clientId: string, fingerprint: string): Promise<Finding | undefined>;
  createFinding(finding: InsertFinding): Promise<Finding>;
  updateFinding(id: string, finding: Partial<Finding>): Promise<Finding | undefined>;
  /** What a run observed. Idempotent per (finding, run). */
  recordSighting(findingId: string, runId: string | null, testId: string | null, seen: boolean): Promise<void>;
  getSightings(findingId: string): Promise<FindingSighting[]>;
  /**
   * How many distinct findings this test sighted as seen, at critical and at
   * high (by each finding's severity, case-insensitively). The engine's scans
   * file every result they return, folded into distinct issues at the worst
   * severity each was reported at; a test a person records on the Tests
   * screen files none. The findings summary compares these with what the test
   * reported: a boolean "filed anything" read a scan that reported a critical
   * and filed only a medium as fully tracked.
   */
  filedSeriousFindings(testId: string): Promise<{ critical: number; high: number }>;
  /** A retest, appended. Never replaces an earlier one. */
  recordCheck(check: Omit<FindingCheck, "id" | "checkedAt">): Promise<FindingCheck>;
  getChecks(findingId: string): Promise<FindingCheck[]>;

  // Retest watches (server/retests.ts): a retest the engine answered 202 for,
  // kept here so a restart resumes it and no verdict is lost.
  /** Record a new watch. A second watch of the same engine run is refused (its primary key). */
  createRetestWatch(watch: RetestWatch): Promise<RetestWatch>;
  getRetestWatch(engineRunId: string): Promise<RetestWatch | undefined>;
  /**
   * Every watch still `running` -- what a dashboard starting up resumes --
   * and every one that ended `unwatched` (its run may still be going) at or
   * after `unwatchedSince`, which the kill switch sends a stop by id.
   */
  getOpenRetestWatches(unwatchedSince: Date): Promise<RetestWatch[]>;
  /** Change a watch that is still `running`; answers whether it was. */
  updateRunningRetestWatch(engineRunId: string, patch: Partial<Omit<RetestWatch, "engineRunId" | "state">>): Promise<boolean>;
  /**
   * End a watch that is still `running`, and -- in the same step, all or
   * nothing -- file its verdict when there is one. This is the claim: of two
   * dashboards that collected the same verdict, only the one whose call finds
   * the watch still running files it; the other's answers false and writes
   * nothing. A check for an engine run already filed is refused as well.
   */
  endRetestWatch(engineRunId: string, end: RetestWatchEnd, filing?: RetestFiling): Promise<boolean>;
  // Retest checks (server/retest-check-watch.ts): where a verdict's recording
  // at Athena-Backend stands, kept on the ENDED watch's row (`result.backend`,
  // shared/backend-record.ts RetestCheckRecordView) -- never on a running one,
  // and never in finding_checks, which is the dashboard's own filing.
  /** Set `result.backend` on a watch that ended with a verdict; answers whether there is one. */
  noteRetestCheckBackend(engineRunId: string, backend: RetestCheckRecordView): Promise<boolean>;
  /** Every watch that ended with a verdict whose backend standing is still `asking`: what a dashboard starting up resumes. */
  getRetestWatchesAskingBackend(): Promise<RetestWatch[]>;

  // Collect watches (server/collect-watch.ts): a scan started through
  // Athena-Backend whose run has ended, kept here until the backend has
  // collected its record, so a restart resumes it and the record is filed once.
  /** Record a new watch. A second watch of the same backend scan is refused (its primary key). */
  createCollectWatch(watch: CollectWatch): Promise<CollectWatch>;
  getCollectWatch(backendScanId: string): Promise<CollectWatch | undefined>;
  /** The watch of a test's scan, whatever its state, or undefined. */
  getCollectWatchByTest(testId: string): Promise<CollectWatch | undefined>;
  /** Every watch still `running`: what a dashboard starting up resumes. */
  getOpenCollectWatches(): Promise<CollectWatch[]>;
  /** Change a watch that is still `running`; answers whether it was. */
  updateRunningCollectWatch(backendScanId: string, patch: Partial<Omit<CollectWatch, "backendScanId" | "state">>): Promise<boolean>;
  /**
   * End a watch that is still `running`. This is the claim: of two dashboards
   * that collected the same record, only the one whose call finds the watch
   * still running files it into the row; the other's answers false and writes
   * nothing.
   */
  endCollectWatch(backendScanId: string, end: CollectWatchEnd): Promise<boolean>;

  // Owed pauses (server/owed-pauses.ts): a deployment's pause the backend could
  // not save yet, kept here so that a restart goes on sending it.
  /**
   * Keep an owed pause, and answer with the row as it is kept. One that is owed
   * already is joined (joinedOwedPause); one that has ended is replaced.
   */
  saveOwedPause(row: OwedPauseRow): Promise<OwedPauseRow>;
  /** Every pause still owed: what a console starting up goes on sending. */
  getOwedPauses(): Promise<OwedPauseRow[]>;
  /** Note what became of a send on one still owed. Answers with the row as it stands, noted or not; undefined when there is none. */
  noteOwedPause(deploymentUuid: string, note: OwedPauseNote): Promise<OwedPauseRow | undefined>;
  /**
   * End one still owed that was first pressed no later than `at`. This is the
   * claim: only the first end answers true, so of two consoles that send the same
   * pause, one records what became of it. `late`: the store did not take this
   * end when it came. One that was sent after `at` is not ended then: somebody has
   * pressed it since, or is still sending it, and learns its end from the backend.
   */
  endOwedPause(deploymentUuid: string, state: string, at: Date, late?: boolean): Promise<boolean>;

  // Documents
  getDocument(id: string): Promise<Document | undefined>;
  getAllDocuments(): Promise<Document[]>;
  getDocumentsByClient(clientId: string): Promise<Document[]>;
  createDocument(document: InsertDocument): Promise<Document>;
  updateDocument(id: string, document: Partial<InsertDocument>): Promise<Document | undefined>;
  deleteDocument(id: string): Promise<boolean>;

  /**
   * How much of what the screens are showing was written by the installer.
   *
   * Counted rather than assumed: a deployment that seeded once and has been
   * used since has both kinds of row in the same tables, and "sample data is
   * present" is not the same statement as "these three tests are samples".
   */
  countSampleData(): Promise<SampleDataCounts>;
  /** Remove every seeded row. Real records are untouched. */
  removeSampleData(): Promise<SampleDataCounts>;

  // Activity logs
  getAllActivityLogs(): Promise<ActivityLog[]>;
  getActivityLogsByEntity(entityType: string, entityId: string): Promise<ActivityLog[]>;
  createActivityLog(log: InsertActivityLog): Promise<ActivityLog>;
  /** The newest line under this account from before `before`, leaving out what a watch filed for it later (its details say `filedBy`). */
  getLastVisitLine(userId: string, before: Date): Promise<ActivityLog | undefined>;
  /** Of the lines of one action keep the newest `keep`, and remove those before them. How many it removed. */
  trimActivityLogs(action: string, keep: number): Promise<number>;

  // AI health
  getLatestAIHealthMetric(): Promise<AIHealthMetric | undefined>;
  getAIHealthMetrics(limit: number): Promise<AIHealthMetric[]>;
  createAIHealthMetric(metric: InsertAIHealthMetric): Promise<AIHealthMetric>;
  /**
   * The engine benchmark held by the latest reading that holds one, or null.
   * The sampler reads it to find the measurement before a new one: readings
   * taken while the engine was away hold none, and must not lose it.
   */
  getLatestBenchmarkReading(): Promise<BenchmarkReading | null>;

  // AI control (single row)
  getConnectionSettings(): Promise<ConnectionSetting | undefined>;
  updateConnectionSettings(
    settings: UpdateConnectionSettings, updatedBy: string | null,
  ): Promise<ConnectionSetting>;
  getAIControlSettings(): Promise<AIControlSetting | undefined>;
  updateAIControlSettings(settings: Partial<InsertAIControlSetting>): Promise<AIControlSetting>;
  /**
   * Whether the kill switch is engaged, and the system status shown beside a
   * refusal -- the only two fields the switch itself ever decides anything
   * from. Every other column of the settings row (`activeSystems`, the
   * concurrency and shutdown thresholds, who last changed it, when) is the
   * settings screen's business, not the switch's, and reading it costs
   * something no decision on a Stop-safety path should pay for what it does
   * not need.
   */
  getKillSwitchState(): Promise<{ killSwitchEnabled: boolean; systemStatus: string | null } | undefined>;

  // Chat
  getChatMessage(id: string): Promise<AIChatMessage | undefined>;
  getAllChatMessages(): Promise<AIChatMessage[]>;
  getChatMessagesByUser(userId: string): Promise<AIChatMessage[]>;
  createChatMessage(message: InsertAIChatMessage): Promise<AIChatMessage>;
  deleteChatMessage(id: string): Promise<boolean>;

  // What was allowed and taken back (server/permissions.ts): rows are only added.
  addPermissionChange(change: NewPermissionChange): Promise<void>;
  /** The newest row of each scope of one permission. */
  getPermissionStates(permission: string): Promise<PermissionChange[]>;
  /** The newest rows of one scope, newest first. */
  getPermissionChanges(permission: string, scope: string, most: number): Promise<PermissionChange[]>;

  // Classifiers
  getAllClassifiers(): Promise<Classifier[]>;
  getClassifier(id: string): Promise<Classifier | undefined>;
  createClassifier(classifier: InsertClassifier): Promise<Classifier>;
  updateClassifier(id: string, classifier: Partial<InsertClassifier>): Promise<Classifier | undefined>;
  deleteClassifier(id: string): Promise<boolean>;

  // API keys. The plaintext secret is generated here and returned exactly once,
  // by createApiKey; only its hash is ever stored. Every other method deals in
  // the stored record, never the secret.
  getAllApiKeys(): Promise<ApiKey[]>;
  /** Mint a key: returns the stored record AND the one-time plaintext secret. */
  createApiKey(input: { name: string; createdBy: string | null }): Promise<{ key: ApiKey; secret: string }>;
  /** The live (not revoked) key whose secret hashes to this, if any. */
  findActiveApiKeyByHash(keyHash: string): Promise<ApiKey | undefined>;
  /** Record that a key was just used to authenticate a request. */
  touchApiKey(id: string): Promise<void>;
  /** Revoke a key: it is kept for the audit trail but never authenticates again. */
  revokeApiKey(id: string): Promise<ApiKey | undefined>;

  // Who an identity provider knows, and which account each is (server/oidc.ts).
  getProviderIdentities(): Promise<ProviderIdentity[]>;
  /** Somebody signed in at the provider: kept, or seen again. Undefined when they are nobody here and the list of such people is full. */
  noteProviderSeen(seen: ProviderSeen): Promise<ProviderIdentity | undefined>;
  /** Make them `userId`. Undefined when they are another account already, or that account is another person's. */
  linkProviderIdentity(seen: ProviderSeen, userId: string, linkedBy: string): Promise<ProviderIdentity | undefined>;
  /** Forget them: they are nobody here until they are seen again. */
  deleteProviderIdentity(id: string): Promise<ProviderIdentity | undefined>;

  // The deployments there are to pause, as last read from the backend (server/stop-list.ts).
  getKnownDeployments(): Promise<KnownDeployment[]>;
  saveKnownDeployments(rows: KnownDeployment[]): Promise<void>;

  // Emergency accounts (server/emergency.ts). The code is made and hashed there; only its hash comes here.
  getAllEmergencyAccounts(): Promise<EmergencyAccount[]>;
  createEmergencyAccount(input: { holder: string; codeHash: string; createdBy: string | null }): Promise<EmergencyAccount>;
  /** Record a use: it is said on every screen until it is acknowledged. */
  noteEmergencyUse(id: string, use: EmergencyUse): Promise<void>;
  acknowledgeEmergencyUse(id: string, by: string | null): Promise<EmergencyAccount | undefined>;
  /** Withdraw an account: kept for the record, its code opens nothing again. */
  revokeEmergencyAccount(id: string): Promise<EmergencyAccount | undefined>;
}

/** How a watch ended (RetestWatch fields). */
export type RetestWatchEnd = Pick<RetestWatch, "state" | "engineState" | "reason" | "error" | "endedAt" | "result"> &
  Partial<Pick<RetestWatch, "findingId" | "lastReadAt" | "lastReadError">>;

/** A collected verdict's filing: the finding's change and its check, written with the watch's end. */
export interface RetestFiling {
  findingId: string;
  findingPatch: Partial<Finding>;
  check: Omit<FindingCheck, "id" | "checkedAt">;
}

/** Raised when a check for an engine run that already has one is filed: one retest, one check. */
export class DuplicateRetestCheck extends Error {}

/** A second test row naming a backend scan another row already names: refused, so a backend scan is recorded or adopted once. */
export class DuplicateBackendScan extends Error {}

/** The most people kept who are nobody here: an administrator picks them out by eye, and anybody at the provider may appear. */
export const MOST_PEOPLE_WAITING = 200;

/** What became of an owed pause's last send (OwedPauseRow fields). */
export type OwedPauseNote = Pick<OwedPauseRow, "timesSent" | "lastSentAt" | "lastAnswer" | "decision">;

/**
 * An owed pause that is kept, joined by `row`: the same press said again, whose
 * counts go up and never down; or another press of the same deployment, whose
 * counts are added. The first press's time and person stand, and what became of
 * the last send. The one rule, for both stores.
 */
export function joinedOwedPause(kept: OwedPauseRow, row: OwedPauseRow): OwedPauseRow {
  if (kept.state !== "owed") return row;
  const same = kept.firstPressedAt.getTime() === row.firstPressedAt.getTime();
  const first = row.firstPressedAt < kept.firstPressedAt ? row : kept;
  const last = row.lastSentAt < kept.lastSentAt ? kept : row;
  return {
    ...last, firstPressedAt: first.firstPressedAt, userId: first.userId, ipAddress: first.ipAddress, pressedBy: first.pressedBy,
    about: last.about ?? kept.about ?? row.about,
    presses: same ? Math.max(kept.presses, row.presses) : kept.presses + row.presses,
    timesSent: same ? Math.max(kept.timesSent, row.timesSent) : kept.timesSent + row.timesSent,
  };
}

/** How a collect watch ended (CollectWatch fields). */
export type CollectWatchEnd = Pick<CollectWatch, "state" | "endedAt" | "record"> &
  Partial<Pick<CollectWatch, "lastAnswer" | "lastReadAt" | "lastReadError">>;

function defaultControlSettings(): AIControlSetting {
  return {
    id: randomUUID(),
    systemStatus: "active",
    killSwitchEnabled: false,
    overrideMode: false,
    // Every system this build can switch, on: an install that has never
    // touched the AI Control page scans as it always did.
    activeSystems: [...DEFAULT_ACTIVE_SYSTEMS],
    maxConcurrentTests: 5,
    autoShutdownThreshold: 90,
    lastModifiedBy: null,
    lastModifiedAt: new Date(),
  };
}

/** In-memory backend. Used by tests and by ATHENA_STORAGE=memory. */

/**
 * A copy, the lists and records inside it included: never the stored object,
 * and never the caller's.
 *
 * The in-memory backend used to hand out live references, so a caller that
 * mutated a returned record rewrote the store behind everyone's back. The
 * SQLite backend cannot do that, and the two must behave alike. So every read
 * answers a copy, and every write stores one and answers with the row it was
 * made from. (peekTest and peekAllTests, which a stop reads in the turn it is
 * pressed, copy the row alone, as the SQLite store's client does.)
 */
function copy<T>(value: T): T {
  return structuredClone(value);
}

/**
 * A test's findings, as the dashboard adds them up.
 *
 * vulnerabilitiesFound is a separate column the seeder set to 15 while the
 * severity counts add to 15 as well; the dashboard sums the severities, so
 * that is what "findings" has to mean here or the notice reports a different
 * number from the figure it is explaining.
 */
function countFindings(test: Test): number {
  return (test.criticalCount ?? 0) + (test.highCount ?? 0)
    + (test.mediumCount ?? 0) + (test.lowCount ?? 0);
}

export class MemStorage implements IStorage {
  private users = new Map<string, User>();
  private clients = new Map<string, Client>();
  private sites = new Map<string, Site>();
  private tests = new Map<string, Test>();
  private documents = new Map<string, Document>();
  private activityLogs = new Map<string, ActivityLog>();
  private aiHealthMetrics = new Map<string, AIHealthMetric>();
  private aiControlSettings: AIControlSetting | undefined = defaultControlSettings();
  private connectionSettings: ConnectionSetting | undefined;
  private chatMessages = new Map<string, AIChatMessage>();
  private classifiers = new Map<string, Classifier>();
  private apiKeys = new Map<string, ApiKey>();

  // Users
  async getUser(id: string) { return copy(this.users.get(id)); }
  async getUserByUsername(username: string) {
    return copy(Array.from(this.users.values()).find((u) => u.username === username));
  }
  async getAllUsers() { return copy(Array.from(this.users.values())); }
  async createUser(insertUser: InsertUser): Promise<User> {
    // SQLite enforces users.username UNIQUE and this backend did not, so the
    // two disagreed about a duplicate: here the second row was accepted and
    // could then never sign in, because the lookup returns the first.
    const clash = Array.from(this.users.values()).some(
      (existing) => existing.username === insertUser.username,
    );
    if (clash) {
      const error = new Error("UNIQUE constraint failed: users.username") as Error & { code?: string };
      error.code = "SQLITE_CONSTRAINT_UNIQUE";
      throw error;
    }

    const user: User = {
      email: null,
      isActive: true,
      mustChangePassword: false,
      ...insertUser,
      password: await hashPassword(insertUser.password),
      id: randomUUID(),
      createdAt: new Date(),
    };
    this.users.set(user.id, copy(user));
    return user;
  }
  async updateUser(id: string, updates: Partial<InsertUser>) {
    const user = this.users.get(id);
    if (!user) return undefined;
    const next = { ...updates };
    if (next.password) next.password = await hashPassword(next.password);
    const updated: User = { ...user, ...next };
    this.users.set(id, copy(updated));
    return updated;
  }
  async deleteUser(id: string) { return this.users.delete(id); }
  async validateUser(username: string, password: string) {
    const user = await this.getUserByUsername(username);
    if (!user) {
      // Spend the same work as a real check. Returning immediately made login
      // timing a username oracle: an unknown name answered in about a
      // twentieth of the time a real one took.
      await dummyVerify(password);
      return undefined;
    }
    const result = await verifyPassword(password, user.password);
    if (!result.ok) return undefined;
    if (result.needsRehash) {
      const verified = user.password;
      const rehashed = await hashPassword(password);
      // Only over the hash this sign-in verified (see storage-sqlite.ts): a
      // password changed while the rehash ran is the account's now.
      const current = this.users.get(user.id);
      if (!current) return undefined;
      if (current.password !== verified) {
        // Replaced under it: another sign-in's rehash of this same password, or a
        // change. The hash in force decides (storage-sqlite.ts).
        return (await verifyPassword(password, current.password)).ok ? copy(current) : undefined;
      }
      const updated: User = { ...current, password: rehashed };
      this.users.set(user.id, copy(updated));
      return updated;
    }
    return user;
  }

  // Clients
  async getClient(id: string) { return copy(this.clients.get(id)); }
  async getAllClients() { return copy(Array.from(this.clients.values())); }
  async createClient(insertClient: InsertClient): Promise<Client> {
    const client: Client = {
      status: "active",
      phone: null,
      notes: null,
      lastTestDate: null,
      isSample: false,
      backendEngagementId: null,
      testingWindowStart: null,
      testingWindowEnd: null,
      ...insertClient,
      id: randomUUID(),
      createdAt: new Date(),
    };
    this.clients.set(client.id, copy(client));
    return client;
  }
  async updateClient(id: string, updates: Partial<InsertClient>) {
    const client = this.clients.get(id);
    if (!client) return undefined;
    const updated: Client = { ...client, ...updates };
    this.clients.set(id, copy(updated));
    return updated;
  }
  async getClientHoldings(id: string): Promise<ClientOnRecord> { return this.countOnRecordOf(id); }
  private countOnRecordOf(id: string): ClientOnRecord {
    const tests = idsOf(this.tests, (one) => one.clientId === id);
    const findings = idsOf(this.findings, (one) => one.clientId === id);
    const sites = idsOf(this.sites, (one) => one.clientId === id);
    const documents = idsOf(this.documents, (one) => one.clientId === id);
    const about: Record<string, ReadonlySet<string>> = { client: new Set([id]), test: tests, finding: findings, site: sites, document: documents };
    return {
      goes: {
        findings: findings.size, tests: tests.size, sites: sites.size, documents: documents.size,
        sightings: this.sightings.filter((one) => findings.has(one.findingId)).length,
        checks: this.checks.filter((one) => findings.has(one.findingId)).length,
        retests: idsOf(this.retestWatches, (one) => one.clientId === id).size,
        collections: idsOf(this.collectWatches, (one) => tests.has(one.testId)).size,
      },
      activityLines: Array.from(this.activityLogs.values()).filter((one) => one.entityId !== null && about[one.entityType]?.has(one.entityId)).length,
    };
  }
  async deleteClient(id: string, seen: ClientSeen): Promise<ClientRemoval> {
    // Nothing here is awaited: one step, as the SQLite store's transaction is.
    const { goes, activityLines } = this.countOnRecordOf(id);
    if (!this.clients.has(id)) return { removed: null, appeared: 0, activityLines };
    const tests = idsOf(this.tests, (one) => one.clientId === id);
    const appeared = idsOf(this.tests, (one) => one.clientId === id && !seen.tests.includes(one.id) && isEngineRecord(one.findings)).size
      + idsOf(this.retestWatches, (one) => one.clientId === id && mayRunStill(one, seen.unwatchedSince) && !seen.runsEnded.includes(one.engineRunId)).size;
    if (appeared > 0) return { removed: null, appeared, activityLines };
    const findings = idsOf(this.findings, (one) => one.clientId === id);
    this.sightings = this.sightings.filter((one) => !findings.has(one.findingId));
    this.checks = this.checks.filter((one) => !findings.has(one.findingId));
    drop(this.retestWatches, (one) => one.clientId === id);
    drop(this.collectWatches, (one) => tests.has(one.testId));
    for (const rows of [this.findings, this.tests, this.sites, this.documents]) drop(rows as Map<string, { clientId: string | null }>, (one) => one.clientId === id);
    this.clients.delete(id);
    return { removed: goes, activityLines };
  }
  async countLeftBehind(unwatchedSince: Date): Promise<LeftBehind> {
    const kept = idsOf(this.findings, (one) => this.clients.has(one.clientId));
    return {
      findings: this.findings.size - kept.size,
      sightings: this.sightings.filter((one) => !kept.has(one.findingId)).length,
      checks: this.checks.filter((one) => !kept.has(one.findingId)).length,
      retests: idsOf(this.retestWatches, (one) => !this.clients.has(one.clientId) && !mayRunStill(one, unwatchedSince)).size,
      collections: idsOf(this.collectWatches, (one) => !this.tests.has(one.testId) && one.state !== "running").size,
    };
  }
  async removeLeftBehind(unwatchedSince: Date): Promise<LeftBehind> {
    const left = await this.countLeftBehind(unwatchedSince);
    drop(this.findings, (one) => !this.clients.has(one.clientId));
    this.sightings = this.sightings.filter((one) => this.findings.has(one.findingId));
    this.checks = this.checks.filter((one) => this.findings.has(one.findingId));
    drop(this.retestWatches, (one) => !this.clients.has(one.clientId) && !mayRunStill(one, unwatchedSince));
    drop(this.collectWatches, (one) => !this.tests.has(one.testId) && one.state !== "running");
    return left;
  }

  // Sites
  async getSite(id: string) { return copy(this.sites.get(id)); }
  async getAllSites() { return copy(Array.from(this.sites.values())); }
  async getSitesByClient(clientId: string) {
    return copy(Array.from(this.sites.values()).filter((s) => s.clientId === clientId));
  }
  async createSite(insertSite: InsertSite): Promise<Site> {
    const site: Site = {
      environment: "production",
      status: "active",
      isSample: false,
      ...insertSite,
      id: randomUUID(),
      createdAt: new Date(),
    };
    this.sites.set(site.id, copy(site));
    return site;
  }
  async updateSite(id: string, updates: Partial<InsertSite>) {
    const site = this.sites.get(id);
    if (!site) return undefined;
    const updated: Site = { ...site, ...updates };
    this.sites.set(id, copy(updated));
    return updated;
  }
  async deleteSite(id: string) { return this.sites.delete(id); }

  // Tests
  async getTest(id: string) { return copy(this.tests.get(id)); }
  peekTest(id: string) {
    const test = this.tests.get(id);
    return test ? { ...test } : undefined;
  }
  peekAllTests() { return Array.from(this.tests.values()).map((one) => ({ ...one })); }
  async getAllTests() { return copy(Array.from(this.tests.values())); }
  async getTestsByClient(clientId: string) {
    return copy(Array.from(this.tests.values()).filter((t) => t.clientId === clientId));
  }
  async getTestsBySite(siteId: string) {
    return copy(Array.from(this.tests.values()).filter((t) => t.siteId === siteId));
  }
  // Findings
  private findings = new Map<string, Finding>();

  async getFinding(id: string) { return copy(this.findings.get(id)); }
  async getFindingsByClient(clientId: string) {
    return copy(Array.from(this.findings.values()).filter((f) => f.clientId === clientId));
  }
  async findFindingByFingerprint(clientId: string, fingerprint: string) {
    return copy(Array.from(this.findings.values()).find(
      (f) => f.clientId === clientId && f.fingerprint === fingerprint,
    ));
  }
  async createFinding(insert: InsertFinding): Promise<Finding> {
    const now = new Date();
    const finding: Finding = {
      siteId: null, severity: null, message: null, target: null,
      endpoint: null, header: null, status: "open", ownerId: null,
      statusNote: null, statusChangedBy: null, statusChangedAt: null,
      timesSeen: 1, lastTestId: null, lastRunId: null,
      fixedAt: null, fixedByRunId: null, fixedVerdict: null, fixedScanWord: null, reopenedAt: null,
      source: LEDGER_SOURCE_DASHBOARD_DIRECT,
      isSample: false,
      ...insert,
      id: randomUUID(),
      firstSeenAt: now,
      lastSeenAt: now,
    } as Finding;
    this.findings.set(finding.id, copy(finding));
    return finding;
  }
  async updateFinding(id: string, patch: Partial<Finding>) {
    const existing = this.findings.get(id);
    if (!existing) return undefined;
    const updated = { ...existing, ...patch, id: existing.id };
    this.findings.set(id, copy(updated));
    return updated;
  }

  private sightings: FindingSighting[] = [];
  private checks: FindingCheck[] = [];

  async recordSighting(findingId: string, runId: string | null, testId: string | null, seen: boolean) {
    // One observation per finding per run: a status poll that fires twice on
    // the same run must not write the same fact twice.
    const already = this.sightings.find(
      (one) => one.findingId === findingId && one.runId === runId,
    );
    if (already) { already.seen = seen; return; }
    this.sightings.push({
      id: randomUUID(), findingId, runId, testId, seen, observedAt: new Date(), source: LEDGER_SOURCE_DASHBOARD_DIRECT,
    });
  }
  async getSightings(findingId: string) {
    return copy(this.sightings.filter((one) => one.findingId === findingId));
  }
  async filedSeriousFindings(testId: string) {
    const ids = new Set(
      this.sightings.filter((one) => one.testId === testId && one.seen).map((one) => one.findingId),
    );
    const counts = { critical: 0, high: 0 };
    for (const id of Array.from(ids)) {
      // Read as every reader reads it (ratingOf: any case, trimmed), so a row
      // filed as " high" before filing normalised it is a filed high.
      const rating = ratingOf(this.findings.get(id)?.severity);
      if (rating === "critical" || rating === "high") counts[rating] += 1;
    }
    return counts;
  }
  async recordCheck(check: Omit<FindingCheck, "id" | "checkedAt">) {
    return this.appendCheck(check);
  }
  /** As SQLite's unique index on finding_checks(engine_run_id): one check per engine run. */
  private appendCheck(check: Omit<FindingCheck, "id" | "checkedAt">): FindingCheck {
    if (check.engineRunId && this.checks.some((one) => one.engineRunId === check.engineRunId)) {
      throw new DuplicateRetestCheck(`a check is already filed for engine run ${check.engineRunId}`);
    }
    const row: FindingCheck = { ...check, id: randomUUID(), checkedAt: new Date() };
    this.checks.push(copy(row));
    return row;
  }
  async getChecks(findingId: string) {
    return copy(this.checks.filter((one) => one.findingId === findingId));
  }

  private retestWatches = new Map<string, RetestWatch>();
  async createRetestWatch(watch: RetestWatch) {
    if (this.retestWatches.has(watch.engineRunId)) {
      throw new Error(`engine run ${watch.engineRunId} is already watched`);
    }
    this.retestWatches.set(watch.engineRunId, copy(watch));
    return copy(watch);
  }
  async getRetestWatch(engineRunId: string) {
    const row = this.retestWatches.get(engineRunId);
    return copy(row);
  }
  async getOpenRetestWatches(unwatchedSince: Date) {
    return copy(Array.from(this.retestWatches.values())
      .filter((one) => one.state === "running"
        || (one.state === "unwatched" && one.endedAt !== null && one.endedAt.getTime() >= unwatchedSince.getTime())));
  }
  async updateRunningRetestWatch(engineRunId: string, patch: Partial<Omit<RetestWatch, "engineRunId" | "state">>) {
    const row = this.retestWatches.get(engineRunId);
    if (!row || row.state !== "running") return false;
    this.retestWatches.set(engineRunId, copy({ ...row, ...patch }));
    return true;
  }
  async endRetestWatch(engineRunId: string, end: RetestWatchEnd, filing?: RetestFiling) {
    // Synchronous from the read to the last write: nothing else runs between
    // them, so the check-and-set is the claim.
    const row = this.retestWatches.get(engineRunId);
    if (!row || row.state !== "running") return false;
    if (filing) {
      const finding = this.findings.get(filing.findingId);
      if (!finding) throw new Error(`finding ${filing.findingId} is not on record`);
      this.appendCheck(filing.check);
      this.findings.set(finding.id, copy({ ...finding, ...filing.findingPatch, id: finding.id }));
    }
    this.retestWatches.set(engineRunId, copy({ ...row, ...end }));
    return true;
  }
  async noteRetestCheckBackend(engineRunId: string, backend: RetestCheckRecordView) {
    const row = this.retestWatches.get(engineRunId);
    if (!row || row.state !== "verdict") return false;
    this.retestWatches.set(engineRunId, copy({ ...row, result: { ...(row.result ?? {}), backend } }));
    return true;
  }
  async getRetestWatchesAskingBackend() {
    return copy(Array.from(this.retestWatches.values())
      .filter((one) => one.state === "verdict" && (one.result?.backend as { state?: unknown } | undefined)?.state === "asking"));
  }

  private collectWatches = new Map<string, CollectWatch>();
  async createCollectWatch(watch: CollectWatch) {
    if (this.collectWatches.has(watch.backendScanId)) {
      throw new Error(`backend scan ${watch.backendScanId} is already watched`);
    }
    this.collectWatches.set(watch.backendScanId, copy(watch));
    return copy(watch);
  }
  async getCollectWatch(backendScanId: string) {
    const row = this.collectWatches.get(backendScanId);
    return copy(row);
  }
  async getCollectWatchByTest(testId: string) {
    const row = Array.from(this.collectWatches.values()).find((one) => one.testId === testId);
    return copy(row);
  }
  async getOpenCollectWatches() {
    return copy(Array.from(this.collectWatches.values()).filter((one) => one.state === "running"));
  }
  async updateRunningCollectWatch(backendScanId: string, patch: Partial<Omit<CollectWatch, "backendScanId" | "state">>) {
    const row = this.collectWatches.get(backendScanId);
    if (!row || row.state !== "running") return false;
    this.collectWatches.set(backendScanId, copy({ ...row, ...patch }));
    return true;
  }
  async endCollectWatch(backendScanId: string, end: CollectWatchEnd) {
    // Synchronous from the read to the write: the check-and-set is the claim.
    const row = this.collectWatches.get(backendScanId);
    if (!row || row.state !== "running") return false;
    this.collectWatches.set(backendScanId, copy({ ...row, ...end }));
    return true;
  }

  private owedPauses = new Map<string, OwedPauseRow>();
  async saveOwedPause(row: OwedPauseRow) {
    const kept = this.owedPauses.get(row.deploymentUuid);
    const saved = copy(kept === undefined ? row : joinedOwedPause(kept, row));
    this.owedPauses.set(row.deploymentUuid, saved);
    return copy(saved);
  }
  async getOwedPauses() {
    return copy(Array.from(this.owedPauses.values()).filter((one) => one.state === "owed"));
  }
  async noteOwedPause(deploymentUuid: string, note: OwedPauseNote) {
    const kept = this.owedPauses.get(deploymentUuid);
    if (kept?.state === "owed") Object.assign(kept, copy(note), { timesSent: Math.max(kept.timesSent, note.timesSent) });
    return copy(kept);
  }
  async endOwedPause(deploymentUuid: string, state: string, at: Date, late = false) {
    // Synchronous from the read to the write: the check-and-set is the claim.
    const kept = this.owedPauses.get(deploymentUuid);
    if (kept?.state !== "owed" || kept.firstPressedAt > at || (late && kept.lastSentAt > at)) return false;
    Object.assign(kept, { state, endedAt: new Date(at) });
    return true;
  }

  async createTest(insertTest: NewTest): Promise<Test> {
    // As SQLite's unique index idx_tests_backend_scan: one row per backend scan.
    const scanId = backendScanIdOf(insertTest.findings);
    if (scanId !== null && Array.from(this.tests.values()).some((one) => backendScanIdOf(one.findings) === scanId)) {
      throw new DuplicateBackendScan(`a test already names backend scan ${scanId}`);
    }
    const test: Test = {
      status: "pending",
      siteId: null,
      severity: null,
      completedAt: null,
      summary: null,
      findings: null,
      vulnerabilitiesFound: 0,
      criticalCount: 0,
      highCount: 0,
      mediumCount: 0,
      lowCount: 0,
      executedBy: null,
      isSample: false,
      ...insertTest,
      id: randomUUID(),
      startedAt: new Date(),
    };
    this.tests.set(test.id, copy(test));
    return test;
  }
  async updateTest(id: string, updates: Partial<InsertTest>) {
    const test = this.tests.get(id);
    if (!test) return undefined;
    const updated: Test = { ...test, ...updates };
    this.tests.set(id, copy(updated));
    return updated;
  }
  async updateTestWith(id: string, change: (test: Test) => Partial<InsertTest> | null) {
    // Synchronous from the read to the write: no other write of the row lands between.
    const test = this.tests.get(id);
    if (!test) return undefined;
    const updates = change(copy(test));
    if (updates === null) return copy(test);
    const updated: Test = { ...test, ...updates };
    this.tests.set(id, copy(updated));
    return updated;
  }
  async deleteTest(id: string) {
    drop(this.collectWatches, (one) => one.testId === id);
    return this.tests.delete(id);
  }

  // Documents
  async getDocument(id: string) { return copy(this.documents.get(id)); }
  async getAllDocuments() { return copy(Array.from(this.documents.values())); }
  async getDocumentsByClient(clientId: string) {
    return copy(Array.from(this.documents.values()).filter((d) => d.clientId === clientId));
  }
  async createDocument(insertDocument: InsertDocument): Promise<Document> {
    const now = new Date();
    const document: Document = {
      description: null,
      fileUrl: null,
      createdBy: null,
      isSample: false,
      ...insertDocument,
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.documents.set(document.id, copy(document));
    return document;
  }
  async updateDocument(id: string, updates: Partial<InsertDocument>) {
    const document = this.documents.get(id);
    if (!document) return undefined;
    const updated: Document = { ...document, ...updates, updatedAt: new Date() };
    this.documents.set(id, copy(updated));
    return updated;
  }
  async deleteDocument(id: string) { return this.documents.delete(id); }

  // Sample data
  async countSampleData(): Promise<SampleDataCounts> {
    const clients = Array.from(this.clients.values()).filter((one) => one.isSample);
    const sites = Array.from(this.sites.values()).filter((one) => one.isSample);
    const tests = Array.from(this.tests.values()).filter((one) => one.isSample);
    const documents = Array.from(this.documents.values()).filter((one) => one.isSample);
    return {
      clients: clients.length,
      sites: sites.length,
      tests: tests.length,
      documents: documents.length,
      findings: tests.reduce((sum, test) => sum + countFindings(test), 0),
    };
  }
  async removeSampleData(): Promise<SampleDataCounts> {
    const removed = await this.countSampleData();
    // Children first, so a failure part-way leaves orphans rather than
    // clients whose tests point at nothing.
    for (const [id, one] of Array.from(this.tests.entries())) if (one.isSample) this.tests.delete(id);
    for (const [id, one] of Array.from(this.documents.entries())) if (one.isSample) this.documents.delete(id);
    for (const [id, one] of Array.from(this.sites.entries())) if (one.isSample) this.sites.delete(id);
    for (const [id, one] of Array.from(this.clients.entries())) if (one.isSample) this.clients.delete(id);
    return removed;
  }

  // Activity logs
  async getAllActivityLogs() {
    // Reverse before sorting so that entries written in the same millisecond
    // come back newest first, matching SQLite's rowid tiebreak. Sorting the
    // insertion order directly returned same-millisecond ties oldest first, so
    // "newest first" meant the opposite thing in tests and in production.
    return copy(Array.from(this.activityLogs.values())
      .reverse()
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime()));
  }
  async getActivityLogsByEntity(entityType: string, entityId: string) {
    return (await this.getAllActivityLogs()).filter(
      (l) => l.entityType === entityType && l.entityId === entityId,
    );
  }
  async getLastVisitLine(userId: string, before: Date) {
    return (await this.getAllActivityLogs()).find((one) => one.userId === userId && one.timestamp < before &&
      (one.details as { filedBy?: unknown } | null)?.filedBy === undefined);
  }
  async createActivityLog(insertLog: InsertActivityLog): Promise<ActivityLog> {
    const log: ActivityLog = {
      entityId: null,
      userId: null,
      details: null,
      ipAddress: null,
      ...insertLog,
      id: randomUUID(),
      timestamp: new Date(),
    };
    this.activityLogs.set(log.id, copy(log));
    return log;
  }
  async trimActivityLogs(action: string, keep: number): Promise<number> {
    // In the order they were written, which a Map keeps.
    const old = Array.from(this.activityLogs.values()).filter((log) => log.action === action).slice(0, -keep || undefined);
    for (const { id } of old) this.activityLogs.delete(id);
    return old.length;
  }

  // AI health
  async getLatestAIHealthMetric() {
    return (await this.getAIHealthMetrics(1))[0];
  }
  async getAIHealthMetrics(limit: number) {
    // Same clamp as the SQLite backend, which bounded it to 1..1000.
    const bounded = Math.min(Math.max(Number.isFinite(limit) ? limit : 50, 1), 1000);
    return copy(Array.from(this.aiHealthMetrics.values())
      .reverse()
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      .slice(0, bounded));
  }
  async createAIHealthMetric(insertMetric: InsertAIHealthMetric): Promise<AIHealthMetric> {
    const metric: AIHealthMetric = {
      activeScans: 0,
      totalScansToday: 0,
      modelsLoaded: null,
      lastTrainingDate: null,
      // Null, not zero. A figure nobody measured is absent; zero would read
      // as a measured zero, which for a detection accuracy is a claim.
      successRate: null,
      averageResponseTime: null,
      detectionAccuracy: null,
      falsePositiveRate: null,
      guardsChecked: null,
      guardsFailing: null,
      benchmark: null,
      benchmarkUnmeasured: null,
      ...insertMetric,
      id: randomUUID(),
      timestamp: new Date(),
    };
    this.aiHealthMetrics.set(metric.id, copy(metric));
    return metric;
  }
  async getLatestBenchmarkReading() {
    const held = Array.from(this.aiHealthMetrics.values())
      .reverse()
      .filter((metric) => metric.benchmark)
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
    return copy(held[0]?.benchmark ?? null);
  }

  // Where this deployment talks to
  async getConnectionSettings() { return copy(this.connectionSettings); }
  async updateConnectionSettings(
    settings: UpdateConnectionSettings, updatedBy: string | null,
  ) {
    const base = this.connectionSettings ?? {
      id: "connection-settings",
      engineUrl: null, engineKey: null,
      assistantUrl: null, assistantKey: null, assistantModel: null,
      updatedAt: new Date(), updatedBy: null,
    };
    this.connectionSettings = {
      ...base, ...settings, updatedAt: new Date(), updatedBy,
    } as ConnectionSetting;
    return copy(this.connectionSettings);
  }

  // AI control
  async getAIControlSettings() { return copy(this.aiControlSettings); }
  async updateAIControlSettings(updates: Partial<InsertAIControlSetting>) {
    const base = this.aiControlSettings ?? defaultControlSettings();
    this.aiControlSettings = copy({ ...base, ...updates, lastModifiedAt: new Date() });
    return copy(this.aiControlSettings);
  }
  async getKillSwitchState() {
    const s = this.aiControlSettings;
    return s ? { killSwitchEnabled: s.killSwitchEnabled, systemStatus: s.systemStatus } : undefined;
  }

  // Chat
  async getChatMessage(id: string) { return copy(this.chatMessages.get(id)); }
  async getAllChatMessages() {
    return copy(Array.from(this.chatMessages.values()).sort(
      (a, b) => a.timestamp.getTime() - b.timestamp.getTime(),
    ));
  }
  async getChatMessagesByUser(userId: string) {
    return (await this.getAllChatMessages()).filter((m) => m.userId === userId);
  }
  async createChatMessage(insertMessage: InsertAIChatMessage): Promise<AIChatMessage> {
    const message: AIChatMessage = {
      attachments: null,
      ...insertMessage,
      id: randomUUID(),
      timestamp: new Date(),
    };
    this.chatMessages.set(message.id, copy(message));
    return message;
  }
  async deleteChatMessage(id: string) { return this.chatMessages.delete(id); }

  // What was allowed and taken back
  private permissionChanges: PermissionChange[] = [];
  async addPermissionChange(change: NewPermissionChange) {
    this.permissionChanges.push({ ...change, seq: this.permissionChanges.length + 1, at: new Date() });
  }
  async getPermissionStates(permission: string) {
    const newest = new Map(this.permissionChanges.filter((one) => one.permission === permission).map((one) => [one.scope, one]));
    return copy(Array.from(newest.values()));
  }
  async getPermissionChanges(permission: string, scope: string, most: number) {
    return copy(this.permissionChanges.filter((one) => one.permission === permission && one.scope === scope).reverse().slice(0, most));
  }

  // Classifiers
  async getAllClassifiers() { return copy(Array.from(this.classifiers.values())); }
  async getClassifier(id: string) { return copy(this.classifiers.get(id)); }
  async createClassifier(insertClassifier: InsertClassifier): Promise<Classifier> {
    const classifier: Classifier = {
      status: "active",
      trainingDataSize: 0,
      lastTrainedAt: null,
      description: null,
      ...insertClassifier,
      id: randomUUID(),
      createdAt: new Date(),
    };
    this.classifiers.set(classifier.id, copy(classifier));
    return classifier;
  }
  async updateClassifier(id: string, updates: Partial<InsertClassifier>) {
    const classifier = this.classifiers.get(id);
    if (!classifier) return undefined;
    const updated: Classifier = { ...classifier, ...updates };
    this.classifiers.set(id, copy(updated));
    return updated;
  }
  async deleteClassifier(id: string) { return this.classifiers.delete(id); }

  // API keys
  async getAllApiKeys() { return copy(Array.from(this.apiKeys.values())); }
  async createApiKey(input: { name: string; createdBy: string | null }): Promise<{ key: ApiKey; secret: string }> {
    const secret = generateApiKey();
    const key: ApiKey = {
      id: randomUUID(),
      name: input.name,
      prefix: apiKeyPrefix(secret),
      keyHash: hashApiKey(secret),
      createdBy: input.createdBy,
      createdAt: new Date(),
      lastUsedAt: null,
      revokedAt: null,
    };
    this.apiKeys.set(key.id, copy(key));
    return { key, secret };
  }
  async findActiveApiKeyByHash(keyHash: string) {
    return copy(Array.from(this.apiKeys.values()).find(
      (k) => k.keyHash === keyHash && k.revokedAt == null,
    ));
  }
  async touchApiKey(id: string) {
    const key = this.apiKeys.get(id);
    if (key) this.apiKeys.set(id, { ...key, lastUsedAt: new Date() });
  }
  async revokeApiKey(id: string) {
    const key = this.apiKeys.get(id);
    if (!key) return undefined;
    if (key.revokedAt != null) return copy(key);
    const revoked: ApiKey = { ...key, revokedAt: new Date() };
    this.apiKeys.set(id, copy(revoked));
    return revoked;
  }

  // Who an identity provider knows
  private providerIdentities = new Map<string, ProviderIdentity>();
  private providerIdentity(seen: ProviderSeen): ProviderIdentity | undefined {
    return Array.from(this.providerIdentities.values()).find((one) => one.issuer === seen.issuer && one.subject === seen.subject);
  }
  async getProviderIdentities() { return copy(Array.from(this.providerIdentities.values())); }
  async noteProviderSeen({ issuer, subject, name, email }: ProviderSeen) {
    const kept = this.providerIdentity({ issuer, subject, name, email });
    const now = new Date();
    if (!kept && Array.from(this.providerIdentities.values()).filter((one) => one.userId === null).length >= MOST_PEOPLE_WAITING) return undefined;
    const row: ProviderIdentity = kept
      ? { ...kept, name, email, lastSeenAt: now, timesSeen: kept.timesSeen + 1 }
      : { id: randomUUID(), issuer, subject, userId: null, name, email, firstSeenAt: now, lastSeenAt: now, timesSeen: 1, linkedBy: null, linkedAt: null };
    this.providerIdentities.set(row.id, copy(row));
    return row;
  }
  async linkProviderIdentity({ issuer, subject, name, email }: ProviderSeen, userId: string, linkedBy: string) {
    const kept = this.providerIdentity({ issuer, subject, name, email });
    if (kept && kept.userId !== null && kept.userId !== userId) return undefined;
    if (Array.from(this.providerIdentities.values()).some((one) => one.userId === userId && one.id !== kept?.id)) return undefined;
    const now = new Date();
    const row: ProviderIdentity = {
      ...(kept ?? { id: randomUUID(), issuer, subject, firstSeenAt: now, lastSeenAt: now, timesSeen: 1 }), name, email, userId, linkedBy, linkedAt: now,
    };
    this.providerIdentities.set(row.id, copy(row));
    return row;
  }
  async deleteProviderIdentity(id: string) {
    const kept = this.providerIdentities.get(id);
    this.providerIdentities.delete(id);
    return copy(kept);
  }

  private knownDeployments = new Map<string, KnownDeployment>();
  async getKnownDeployments() { return copy(Array.from(this.knownDeployments.values())); }
  async saveKnownDeployments(rows: KnownDeployment[]) { for (const row of rows) this.knownDeployments.set(row.uuid, copy(row)); }

  // Emergency accounts
  private emergencyAccounts = new Map<string, EmergencyAccount>();
  async getAllEmergencyAccounts() { return copy(Array.from(this.emergencyAccounts.values())); }
  async createEmergencyAccount(input: { holder: string; codeHash: string; createdBy: string | null }) {
    const account: EmergencyAccount = {
      id: randomUUID(), ...input, createdAt: new Date(), lastUsedAt: null, lastUsedFrom: null, lastUseWasDrill: null,
      lastDrillAt: null, acknowledgedAt: null, acknowledgedBy: null, revokedAt: null,
    };
    this.emergencyAccounts.set(account.id, copy(account));
    return account;
  }
  private changeEmergencyAccount(id: string, change: Partial<EmergencyAccount>): EmergencyAccount | undefined {
    const account = this.emergencyAccounts.get(id);
    if (!account) return undefined;
    const changed: EmergencyAccount = { ...account, ...change };
    this.emergencyAccounts.set(id, copy(changed));
    return changed;
  }
  async noteEmergencyUse(id: string, use: EmergencyUse) {
    this.changeEmergencyAccount(id, { ...use, acknowledgedAt: null, acknowledgedBy: null });
  }
  async acknowledgeEmergencyUse(id: string, by: string | null) {
    return this.changeEmergencyAccount(id, { acknowledgedAt: new Date(), acknowledgedBy: by });
  }
  async revokeEmergencyAccount(id: string) {
    const account = this.emergencyAccounts.get(id);
    return account?.revokedAt != null ? copy(account) : this.changeEmergencyAccount(id, { revokedAt: new Date() });
  }
}

export const storage = new MemStorage();
