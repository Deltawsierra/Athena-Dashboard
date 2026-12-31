import { db, sqlite } from "./db-sqlite";
import * as schema from "@shared/schema";
import { and, desc, eq, getTableColumns, gte, isNotNull, isNull, like, lt, lte, or, sql } from "drizzle-orm";
import crypto from "crypto";
import { randomUUID } from "crypto";
import { isDeepStrictEqual } from "util";
import { DEFAULT_ACTIVE_SYSTEMS } from "@shared/ai-systems";
import { ratingOf } from "@shared/latest-scans";
import { flagFromColumn } from "@shared/kill-switch-flag";
import {
  DuplicateBackendScan, DuplicateRetestCheck, joinedOwedPause, MOST_PEOPLE_WAITING, type ClientOnRecord, type ClientRemoval, type ClientSeen, type CollectWatchEnd, type IStorage, type OwedPauseNote, type RetestFiling, type RetestWatchEnd,
} from "./storage";
import type { RetestCheckRecordView } from "@shared/backend-record";
import { backendScanIdOf, isEngineRecord } from "@shared/engine-record";
import type { ClientHoldings, LeftBehind } from "@shared/client-removal";
import { hashPassword, verifyPassword, dummyVerify } from "./password";
import { generateApiKey, hashApiKey, apiKeyPrefix } from "./api-keys";
import { readsOnly, STORE_PAGE_ROWS } from "./store-protocol";
import type {
  User, InsertUser,
  Client, InsertClient,
  Site, InsertSite,
  Test, InsertTest, NewTest,
  Finding, InsertFinding,
  FindingSighting, FindingCheck, RetestWatch, CollectWatch, OwedPauseRow,
  Document, InsertDocument,
  ActivityLog, InsertActivityLog,
  AIHealthMetric, InsertAIHealthMetric, BenchmarkReading,
  AIControlSetting, InsertAIControlSetting,
  AIChatMessage, InsertAIChatMessage, NewPermissionChange, PermissionChange,
  Classifier, InsertClassifier,
  ConnectionSetting, UpdateConnectionSettings,
  SampleDataCounts,
  ApiKey,
  EmergencyAccount, EmergencyUse, KnownDeployment, ProviderIdentity, ProviderSeen,
} from "@shared/schema";

/** The settings table holds one row, and this is its id. */
const AI_CONTROL_ID = "singleton";
const CONNECTION_ID = "singleton";

/** The findings and the tests of one client, by id. */
const ITS_FINDINGS = "(SELECT id FROM findings WHERE client_id = @id)";
const ITS_TESTS = "(SELECT id FROM tests WHERE client_id = @id)";
/** A retest's watch whose run may still be going: the kill switch sends it a stop by its id (getOpenRetestWatches). */
const MAY_RUN_STILL = "(state = 'running' OR (state = 'unwatched' AND ended_at >= @since))";
/** Every row that goes with a client, a row before the one it names: the order they are deleted in. */
const ROWS_OF_A_CLIENT: Record<keyof ClientHoldings, string> = {
  sightings: `finding_sightings WHERE finding_id IN ${ITS_FINDINGS}`,
  checks: `finding_checks WHERE finding_id IN ${ITS_FINDINGS}`,
  retests: "retest_watches WHERE client_id = @id",
  collections: `collect_watches WHERE test_id IN ${ITS_TESTS}`,
  findings: "findings WHERE client_id = @id",
  tests: "tests WHERE client_id = @id",
  sites: "sites WHERE client_id = @id",
  documents: "documents WHERE client_id = @id",
};
/** The lines of the activity log about a client and about what goes with it. */
const LINES_ABOUT_A_CLIENT = "activity_logs WHERE (entity_type = 'client' AND entity_id = @id) " +
  `OR (entity_type = 'test' AND entity_id IN ${ITS_TESTS}) OR (entity_type = 'finding' AND entity_id IN ${ITS_FINDINGS}) ` +
  "OR (entity_type = 'site' AND entity_id IN (SELECT id FROM sites WHERE client_id = @id)) " +
  "OR (entity_type = 'document' AND entity_id IN (SELECT id FROM documents WHERE client_id = @id))";
const KEPT_FINDINGS = "(SELECT findings.id FROM findings JOIN clients ON clients.id = findings.client_id)";
/** Rows whose client, finding or test is gone, in the same order. Never one that a run still going, or being collected, needs. */
const ROWS_LEFT_BEHIND: Record<keyof LeftBehind, string> = {
  sightings: `finding_sightings WHERE finding_id NOT IN ${KEPT_FINDINGS}`,
  checks: `finding_checks WHERE finding_id NOT IN ${KEPT_FINDINGS}`,
  retests: `retest_watches WHERE client_id NOT IN (SELECT id FROM clients) AND NOT ${MAY_RUN_STILL}`,
  collections: "collect_watches WHERE state != 'running' AND test_id NOT IN (SELECT id FROM tests)",
  findings: "findings WHERE client_id NOT IN (SELECT id FROM clients)",
};

const tally = <K extends string>(rows: Record<K, string>, of: (from: string) => number): Record<K, number> =>
  Object.fromEntries(Object.entries<string>(rows).map(([kind, from]) => [kind, of(from)])) as Record<K, number>;
const rowsIn = (from: string, named: Record<string, string | number>): number =>
  (sqlite.prepare(`SELECT count(*) AS n FROM ${from}`).get(named) as { n: number }).n;

/**
 * The keys of an update that actually carry a value.
 *
 * Counting keys instead meant `{ phone: undefined }` looked like a change and
 * reached drizzle's set() as an empty object, which throws "No values to set"
 * and surfaced as a 500.
 */
function definedKeys(updates: object): string[] {
  return Object.entries(updates)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key);
}

/** The severity counts a dashboard adds up, for one test. */
function countFindings(test: Test): number {
  return (test.criticalCount ?? 0) + (test.highCount ?? 0)
    + (test.mediumCount ?? 0) + (test.lowCount ?? 0);
}

/**
 * A read made after a call's own write committed -- the row read back to
 * return it. A busy database is waited out here, off the event loop, and
 * never by running the whole call again: withBusyRetry re-runs a call only
 * when it failed busy before anything it does was committed, and a call
 * whose write is in cannot fail busy after it any more (one that still
 * cannot read back says so with an error that is not a busy one, which is
 * not retried). Re-running it wrote a second row for one call.
 */
async function readBack<T>(read: () => T | Promise<T>): Promise<T> {
  const deadline = Date.now() + BUSY_RETRY_FOR_MS;
  for (;;) {
    try {
      return await read();
    } catch (cause) {
      if (!isBusy(cause)) throw cause;
      if (Date.now() >= deadline) {
        throw new Error(`written, but it could not be read back: ${cause instanceof Error ? cause.message : String(cause)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 10 + Math.floor(Math.random() * 20)));
    }
  }
}

/**
 * What the store's worker thread answers (server/store-worker.ts): every
 * call of the storage contract but the two the event loop answers from
 * memory (peekTest, peekAllTests) and the one whose change is a function
 * (updateTestWith), which cannot cross between threads. The client on the
 * loop (server/store-client.ts) answers those three itself -- updateTestWith
 * by compare and swap, with updateTestIfUnchanged below -- and the tests it
 * holds in memory are filled from every test an answer carries.
 */
type StoreCalls = Omit<IStorage, "peekTest" | "peekAllTests" | "updateTestWith">;

/**
 * The SQLite backend. It runs on the store's own worker thread (server/store-worker.ts), never on the
 * event loop: better-sqlite3 runs each statement synchronously, for as long as the disk takes to answer it, and a
 * statement on the loop held every request -- a Stop included -- for as long as a slow or stalled disk held it
 * (2908-2934 ms behind a statement held 3 s; DASH-STORE-OFF-THE-LOOP). The server calls it through its client
 * (server/store-client.ts), by message.
 */
export class SqliteStorage implements StoreCalls {
  // Users
  async getUser(id: string): Promise<User | undefined> {
    return db.select().from(schema.users).where(eq(schema.users.id, id)).get();
  }
  async getUserByUsername(username: string): Promise<User | undefined> {
    return db.select().from(schema.users).where(eq(schema.users.username, username)).get();
  }
  async getAllUsers(): Promise<User[]> {
    return db.select().from(schema.users).all();
  }
  async createUser(user: InsertUser): Promise<User> {
    const row: User = {
      email: null,
      isActive: true,
      mustChangePassword: false,
      ...user,
      password: await hashPassword(user.password),
      id: crypto.randomUUID(),
      createdAt: new Date(),
    };
    db.insert(schema.users).values(row).run();
    return (await readBack(() => this.getUser(row.id)))!;
  }
  async updateUser(id: string, user: Partial<InsertUser>): Promise<User | undefined> {
    const updates = { ...user };
    if (updates.password) updates.password = await hashPassword(updates.password);
    if (definedKeys(updates).length > 0) {
      db.update(schema.users).set(updates).where(eq(schema.users.id, id)).run();
    }
    return readBack(() => this.getUser(id));
  }
  async deleteUser(id: string): Promise<boolean> {
    return db.delete(schema.users).where(eq(schema.users.id, id)).run().changes > 0;
  }
  async validateUser(username: string, password: string): Promise<User | undefined> {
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
      const rehashed = await hashPassword(password);
      // Only over the hash this sign-in verified. The rehash is slow, and a
      // password changed while it ran is the account's now: written over it,
      // the old password stood again, and this sign-in's session held the
      // account's current stamp. A sign-in whose hash was replaced under it
      // verified a password the account no longer has, and is refused.
      let written = 0;
      try {
        written = db
          .update(schema.users)
          .set({ password: rehashed })
          .where(and(eq(schema.users.id, user.id), eq(schema.users.password, user.password)))
          .run().changes;
      } catch (cause) {
        // SAFETY: a full disk keeps the hash that is there, and refuses nobody whose password is right against it (read
        // below): the next sign-in rehashes. A lock is waited out, as every write's is (withBusyRetry).
        if (isBusy(cause)) throw cause;
      }
      if (written === 0) {
        // Replaced under it: by another sign-in's rehash of this same password
        // (the password is still the account's), or by a change (it is not). The
        // hash in force decides, as a sign-in would (#65 review round 4, F3).
        const now = await this.getUser(user.id);
        if (!now || !(await verifyPassword(password, now.password)).ok) return undefined;
        return now;
      }
      user.password = rehashed;
    }
    return user;
  }

  // Clients
  async getClient(id: string): Promise<Client | undefined> {
    return db.select().from(schema.clients).where(eq(schema.clients.id, id)).get();
  }
  async getAllClients(): Promise<Client[]> {
    return db.select().from(schema.clients).all();
  }
  async createClient(client: InsertClient): Promise<Client> {
    const row: Client = {
      status: "active",
      phone: null,
      notes: null,
      lastTestDate: null,
      isSample: false,
      backendEngagementId: null,
      testingWindowStart: null,
      testingWindowEnd: null,
      ...client,
      id: crypto.randomUUID(),
      createdAt: new Date(),
    };
    db.insert(schema.clients).values(row).run();
    return (await readBack(() => this.getClient(row.id)))!;
  }
  async updateClient(id: string, client: Partial<InsertClient>): Promise<Client | undefined> {
    if (definedKeys(client).length > 0) {
      db.update(schema.clients).set(client).where(eq(schema.clients.id, id)).run();
    }
    return readBack(() => this.getClient(id));
  }
  async getClientHoldings(id: string): Promise<ClientOnRecord> {
    return {
      goes: tally(ROWS_OF_A_CLIENT, (from) => rowsIn(from, { id })),
      activityLines: rowsIn(LINES_ABOUT_A_CLIENT, { id }),
    };
  }
  async deleteClient(id: string, seen: ClientSeen): Promise<ClientRemoval> {
    // There are no foreign keys, so what hangs on the client is removed here,
    // in one IMMEDIATE transaction: whatever is left names an id that is gone.
    const run = sqlite.transaction((): ClientRemoval => {
      const activityLines = rowsIn(LINES_ABOUT_A_CLIENT, { id });
      if (rowsIn("clients WHERE id = @id", { id }) === 0) return { removed: null, appeared: 0, activityLines };
      const known = new Set(seen.tests);
      const appeared = db.select({ id: schema.tests.id }).from(schema.tests).where(eq(schema.tests.clientId, id)).all()
        .filter((one) => !known.has(one.id))
        .filter((one) => isEngineRecord(db.select({ findings: schema.tests.findings }).from(schema.tests).where(eq(schema.tests.id, one.id)).get()?.findings)).length
        + rowsIn(`retest_watches WHERE client_id = @id AND ${MAY_RUN_STILL} AND engine_run_id NOT IN (SELECT value FROM json_each(@ended))`,
          { id, since: seen.unwatchedSince.getTime(), ended: JSON.stringify(seen.runsEnded) });
      if (appeared > 0) return { removed: null, appeared, activityLines };
      const removed = tally(ROWS_OF_A_CLIENT, (from) => sqlite.prepare(`DELETE FROM ${from}`).run({ id }).changes);
      db.delete(schema.clients).where(eq(schema.clients.id, id)).run();
      return { removed, activityLines };
    });
    return run.immediate();
  }
  async countLeftBehind(unwatchedSince: Date): Promise<LeftBehind> {
    return tally(ROWS_LEFT_BEHIND, (from) => rowsIn(from, { since: unwatchedSince.getTime() }));
  }
  async removeLeftBehind(unwatchedSince: Date): Promise<LeftBehind> {
    const run = sqlite.transaction((): LeftBehind =>
      tally(ROWS_LEFT_BEHIND, (from) => sqlite.prepare(`DELETE FROM ${from}`).run({ since: unwatchedSince.getTime() }).changes));
    return run.immediate();
  }

  // Sites
  async getSite(id: string): Promise<Site | undefined> {
    return db.select().from(schema.sites).where(eq(schema.sites.id, id)).get();
  }
  async getAllSites(): Promise<Site[]> {
    return db.select().from(schema.sites).all();
  }
  async getSitesByClient(clientId: string): Promise<Site[]> {
    return db.select().from(schema.sites).where(eq(schema.sites.clientId, clientId)).all();
  }
  async createSite(site: InsertSite): Promise<Site> {
    const row: Site = {
      environment: "production",
      status: "active",
      isSample: false,
      ...site,
      id: crypto.randomUUID(),
      createdAt: new Date(),
    };
    db.insert(schema.sites).values(row).run();
    return (await readBack(() => this.getSite(row.id)))!;
  }
  async updateSite(id: string, site: Partial<InsertSite>): Promise<Site | undefined> {
    if (definedKeys(site).length > 0) {
      db.update(schema.sites).set(site).where(eq(schema.sites.id, id)).run();
    }
    return readBack(() => this.getSite(id));
  }
  async deleteSite(id: string): Promise<boolean> {
    return db.delete(schema.sites).where(eq(schema.sites.id, id)).run().changes > 0;
  }

  // Tests. The tests this process has read or written are kept in memory on
  // the event loop, by the client (store-client.ts peekTest / peekAllTests),
  // so a Stop finds the run it names without asking the store first.
  async getTest(id: string): Promise<Test | undefined> {
    return db.select().from(schema.tests).where(eq(schema.tests.id, id)).get();
  }
  /**
   * One page of the tests table, after the row `afterRowid` (0 for the
   * first), in rowid order, at most STORE_PAGE_ROWS rows; `lastRowid` is where
   * the next page starts, null on an empty page. The client reads the whole
   * table a page a message (store-client.ts getAllTests): 60,000 rows in one
   * message held the event loop 169-180 ms to read, and an unbounded
   * `SELECT * FROM tests` on the loop held it 623 ms; a Stop waits behind one
   * page at most.
   *
   * Paged by rowid, not OFFSET: OFFSET counts live rows from the start on
   * every page, so a row deleted behind the cursor would shift every page
   * after it and could skip or repeat a row. A page's own last rowid names
   * exactly where the next one starts, whatever else is written meanwhile.
   */
  async getTestsPage(afterRowid: number): Promise<{ rows: Test[]; lastRowid: number | null }> {
    const page = db
      .select({ ...getTableColumns(schema.tests), __rowid: sql<number>`tests."rowid"` })
      .from(schema.tests)
      .where(sql`tests."rowid" > ${afterRowid}`)
      .orderBy(sql`tests."rowid"`)
      .limit(STORE_PAGE_ROWS)
      .all();
    const rows = page.map(({ __rowid: _rowid, ...row }) => row as Test);
    return { rows, lastRowid: page.length === 0 ? null : page[page.length - 1].__rowid };
  }
  async getAllTests(): Promise<Test[]> {
    const rows: Test[] = [];
    let after = 0;
    for (;;) {
      const page = await this.getTestsPage(after);
      rows.push(...page.rows);
      if (page.lastRowid === null || page.rows.length < STORE_PAGE_ROWS) break;
      after = page.lastRowid;
      // A start caught mid-scan by a fresh row past the cursor is not missed:
      // trackStart marks it directly (routes.ts), off this read entirely.
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    return rows;
  }
  async getTestsByClient(clientId: string): Promise<Test[]> {
    return db.select().from(schema.tests).where(eq(schema.tests.clientId, clientId)).all();
  }
  async getTestsBySite(siteId: string): Promise<Test[]> {
    return db.select().from(schema.tests).where(eq(schema.tests.siteId, siteId)).all();
  }
  // Findings
  async getFinding(id: string): Promise<Finding | undefined> {
    return db.select().from(schema.findings).where(eq(schema.findings.id, id)).get();
  }
  async getFindingsByClient(clientId: string): Promise<Finding[]> {
    return db.select().from(schema.findings)
      .where(eq(schema.findings.clientId, clientId)).all();
  }
  async findFindingByFingerprint(
    clientId: string, fingerprint: string,
  ): Promise<Finding | undefined> {
    // Keyed on the customer, which is what the unique index is on. Not the
    // engagement string: one customer scanned with a site named and again
    // without it yields two engagement references for the same issue.
    return db.select().from(schema.findings)
      .where(and(
        eq(schema.findings.clientId, clientId),
        eq(schema.findings.fingerprint, fingerprint),
      )).get();
  }
  async createFinding(insert: InsertFinding): Promise<Finding> {
    const now = new Date();
    const row: Finding = {
      siteId: null, severity: null, message: null, target: null,
      endpoint: null, header: null, status: "open", ownerId: null,
      statusNote: null, statusChangedBy: null, statusChangedAt: null,
      timesSeen: 1, lastTestId: null, lastRunId: null,
      fixedAt: null, fixedByRunId: null, fixedVerdict: null, fixedScanWord: null, reopenedAt: null,
      source: schema.LEDGER_SOURCE_DASHBOARD_DIRECT,
      isSample: false,
      ...insert,
      id: randomUUID(),
      firstSeenAt: now,
      lastSeenAt: now,
    } as Finding;
    db.insert(schema.findings).values(row).run();
    return row;
  }
  async recordSighting(
    findingId: string, runId: string | null, testId: string | null, seen: boolean,
  ): Promise<void> {
    // Idempotent per (finding, run): the status route can poll the same run
    // more than once and must not write the same observation again.
    const already = db.select().from(schema.findingSightings)
      .where(and(
        eq(schema.findingSightings.findingId, findingId),
        runId === null
          ? isNull(schema.findingSightings.runId)
          : eq(schema.findingSightings.runId, runId),
      )).get();
    if (already) {
      db.update(schema.findingSightings).set({ seen })
        .where(eq(schema.findingSightings.id, already.id)).run();
      return;
    }
    db.insert(schema.findingSightings).values({
      id: randomUUID(), findingId, runId, testId, seen, observedAt: new Date(), source: schema.LEDGER_SOURCE_DASHBOARD_DIRECT,
    }).run();
  }
  async getSightings(findingId: string): Promise<FindingSighting[]> {
    return db.select().from(schema.findingSightings)
      .where(eq(schema.findingSightings.findingId, findingId)).all();
  }
  async filedSeriousFindings(testId: string): Promise<{ critical: number; high: number }> {
    // Distinct findings: a finding sighted twice by one test is one finding.
    // Served by idx_sightings_test, then the findings primary key.
    // Grouped by the severity as stored, and read here as every reader reads it
    // (shared/latest-scans.ts ratingOf: any case, trimmed). Lower-cased alone, a
    // row filed as " high" before filing normalised it was no filed high, while
    // the summary counted it as an open one. Each finding has one severity, so
    // the distinct counts of its stored spellings add up.
    const severity = sql<string>`coalesce(${schema.findings.severity}, '')`;
    const rows = db.select({ severity, n: sql<number>`count(distinct ${schema.findings.id})` })
      .from(schema.findingSightings)
      .innerJoin(schema.findings, eq(schema.findings.id, schema.findingSightings.findingId))
      .where(and(eq(schema.findingSightings.testId, testId), eq(schema.findingSightings.seen, true)))
      .groupBy(severity)
      .all();
    const counts = { critical: 0, high: 0 };
    for (const row of rows) {
      const rating = ratingOf(row.severity);
      if (rating === "critical" || rating === "high") counts[rating] += Number(row.n);
    }
    return counts;
  }
  async recordCheck(check: Omit<FindingCheck, "id" | "checkedAt">): Promise<FindingCheck> {
    const row: FindingCheck = { ...check, id: randomUUID(), checkedAt: new Date() };
    db.insert(schema.findingChecks).values(row).run();
    return row;
  }
  async getChecks(findingId: string): Promise<FindingCheck[]> {
    return db.select().from(schema.findingChecks)
      .where(eq(schema.findingChecks.findingId, findingId)).all();
  }

  async createRetestWatch(watch: RetestWatch): Promise<RetestWatch> {
    db.insert(schema.retestWatches).values(watch).run();
    return watch;
  }
  async getRetestWatch(engineRunId: string): Promise<RetestWatch | undefined> {
    return db.select().from(schema.retestWatches).where(eq(schema.retestWatches.engineRunId, engineRunId)).get();
  }
  async getOpenRetestWatches(unwatchedSince: Date): Promise<RetestWatch[]> {
    return db.select().from(schema.retestWatches).where(or(
      eq(schema.retestWatches.state, "running"),
      and(eq(schema.retestWatches.state, "unwatched"), gte(schema.retestWatches.endedAt, unwatchedSince)),
    )).all();
  }
  async updateRunningRetestWatch(
    engineRunId: string, patch: Partial<Omit<RetestWatch, "engineRunId" | "state">>,
  ): Promise<boolean> {
    if (definedKeys(patch).length === 0) return (await this.getRetestWatch(engineRunId))?.state === "running";
    return db.update(schema.retestWatches).set(patch)
      .where(and(eq(schema.retestWatches.engineRunId, engineRunId), eq(schema.retestWatches.state, "running")))
      .run().changes === 1;
  }
  async endRetestWatch(engineRunId: string, end: RetestWatchEnd, filing?: RetestFiling): Promise<boolean> {
    // One IMMEDIATE transaction, the claim first: the UPDATE that moves the
    // watch off `running` takes the write lock, and a second dashboard on this
    // file waits for it, then finds the watch ended and writes nothing. The
    // filing is in the same transaction, so a claim is never left without its
    // check, nor a check without its claim.
    const run = sqlite.transaction((): boolean => {
      const claimed = db.update(schema.retestWatches).set(end)
        .where(and(eq(schema.retestWatches.engineRunId, engineRunId), eq(schema.retestWatches.state, "running")))
        .run().changes === 1;
      if (!claimed) return false;
      if (filing) {
        const changed = db.update(schema.findings).set(filing.findingPatch)
          .where(eq(schema.findings.id, filing.findingId)).run().changes;
        if (changed !== 1) throw new Error(`finding ${filing.findingId} is not on record`);
        try {
          db.insert(schema.findingChecks).values({ ...filing.check, id: randomUUID(), checkedAt: new Date() }).run();
        } catch (cause) {
          if (String(cause).includes("UNIQUE")) {
            throw new DuplicateRetestCheck(`a check is already filed for engine run ${filing.check.engineRunId}`);
          }
          throw cause;
        }
      }
      return true;
    });
    return run.immediate();
  }
  async noteRetestCheckBackend(engineRunId: string, backend: RetestCheckRecordView): Promise<boolean> {
    // One IMMEDIATE transaction: the row is read and its `result` written back with
    // the standing, so a standing written by another dashboard a moment ago is
    // not lost to a stale read. Only a watch that ended with a verdict takes it.
    const run = sqlite.transaction((): boolean => {
      const row = db.select().from(schema.retestWatches).where(eq(schema.retestWatches.engineRunId, engineRunId)).get();
      if (!row || row.state !== "verdict") return false;
      return db.update(schema.retestWatches).set({ result: { ...(row.result ?? {}), backend } })
        .where(and(eq(schema.retestWatches.engineRunId, engineRunId), eq(schema.retestWatches.state, "verdict")))
        .run().changes === 1;
    });
    return run.immediate();
  }
  async getRetestWatchesAskingBackend(): Promise<RetestWatch[]> {
    // Narrowed by the column's text first (every standing carries the key), then read by the field.
    return db.select().from(schema.retestWatches)
      .where(and(eq(schema.retestWatches.state, "verdict"), like(schema.retestWatches.result, '%"backend"%')))
      .all()
      .filter((one) => (one.result?.backend as { state?: unknown } | undefined)?.state === "asking");
  }

  async createCollectWatch(watch: CollectWatch): Promise<CollectWatch> {
    db.insert(schema.collectWatches).values(watch).run();
    return watch;
  }
  async getCollectWatch(backendScanId: string): Promise<CollectWatch | undefined> {
    return db.select().from(schema.collectWatches).where(eq(schema.collectWatches.backendScanId, backendScanId)).get();
  }
  async getCollectWatchByTest(testId: string): Promise<CollectWatch | undefined> {
    return db.select().from(schema.collectWatches).where(eq(schema.collectWatches.testId, testId)).get();
  }
  async getOpenCollectWatches(): Promise<CollectWatch[]> {
    return db.select().from(schema.collectWatches).where(eq(schema.collectWatches.state, "running")).all();
  }
  async updateRunningCollectWatch(
    backendScanId: string, patch: Partial<Omit<CollectWatch, "backendScanId" | "state">>,
  ): Promise<boolean> {
    if (definedKeys(patch).length === 0) return (await this.getCollectWatch(backendScanId))?.state === "running";
    return db.update(schema.collectWatches).set(patch)
      .where(and(eq(schema.collectWatches.backendScanId, backendScanId), eq(schema.collectWatches.state, "running")))
      .run().changes === 1;
  }
  async endCollectWatch(backendScanId: string, end: CollectWatchEnd): Promise<boolean> {
    // The claim: the UPDATE that moves the watch off `running` takes the write
    // lock; a second dashboard on this file finds it ended and files nothing.
    return db.update(schema.collectWatches).set(end)
      .where(and(eq(schema.collectWatches.backendScanId, backendScanId), eq(schema.collectWatches.state, "running")))
      .run().changes === 1;
  }

  async saveOwedPause(row: OwedPauseRow): Promise<OwedPauseRow> {
    // One IMMEDIATE transaction: a press another console kept a moment ago is joined, never written over.
    const run = sqlite.transaction((): OwedPauseRow => {
      const kept = this.owedPause(row.deploymentUuid);
      const saved = kept === undefined ? row : joinedOwedPause(kept, row);
      db.insert(schema.owedPauses).values(saved).onConflictDoUpdate({ target: schema.owedPauses.deploymentUuid, set: saved }).run();
      return saved;
    });
    return run.immediate();
  }
  async getOwedPauses(): Promise<OwedPauseRow[]> {
    return db.select().from(schema.owedPauses).where(eq(schema.owedPauses.state, "owed")).all();
  }
  async noteOwedPause(deploymentUuid: string, note: OwedPauseNote): Promise<OwedPauseRow | undefined> {
    db.update(schema.owedPauses).set({ ...note, timesSent: sql`max(${schema.owedPauses.timesSent}, ${note.timesSent})` })
      .where(and(eq(schema.owedPauses.deploymentUuid, deploymentUuid), eq(schema.owedPauses.state, "owed"))).run();
    return this.owedPause(deploymentUuid);
  }
  async endOwedPause(deploymentUuid: string, state: string, at: Date, late = false): Promise<boolean> {
    // The claim: the UPDATE that moves it off `owed` takes the write lock; a second console on this file finds it ended.
    return db.update(schema.owedPauses).set({ state, endedAt: at })
      .where(and(eq(schema.owedPauses.deploymentUuid, deploymentUuid), eq(schema.owedPauses.state, "owed"), lte(schema.owedPauses.firstPressedAt, at),
        late ? lte(schema.owedPauses.lastSentAt, at) : undefined))
      .run().changes === 1;
  }
  private owedPause(deploymentUuid: string): OwedPauseRow | undefined {
    return db.select().from(schema.owedPauses).where(eq(schema.owedPauses.deploymentUuid, deploymentUuid)).get();
  }

  async updateFinding(id: string, patch: Partial<Finding>): Promise<Finding | undefined> {
    const { id: _ignored, ...fields } = patch;
    if (Object.keys(fields).length > 0) {
      db.update(schema.findings).set(fields).where(eq(schema.findings.id, id)).run();
    }
    return readBack(() => this.getFinding(id));
  }

  async createTest(test: NewTest): Promise<Test> {
    const row: Test = {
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
      ...test,
      id: crypto.randomUUID(),
      startedAt: new Date(),
    };
    try {
      db.insert(schema.tests).values(row).run();
    } catch (cause) {
      // The unique index on the backend scan a row names (db-sqlite.ts
      // createBackendScanIndex): a second row for one backend scan is refused.
      if (cause instanceof Error && cause.message.includes("idx_tests_backend_scan")) {
        throw new DuplicateBackendScan(`a test already names backend scan ${backendScanIdOf(row.findings)}`);
      }
      throw cause;
    }
    return (await readBack(() => this.getTest(row.id)))!;
  }
  async updateTest(id: string, test: Partial<InsertTest>): Promise<Test | undefined> {
    if (definedKeys(test).length > 0) {
      db.update(schema.tests).set(test).where(eq(schema.tests.id, id)).run();
    }
    return readBack(() => this.getTest(id));
  }
  /**
   * The write of updateTestWith (store-client.ts), by compare and swap: `updates` is written only if the row is still
   * `seen`, the row the change was worked out from -- compared and written in one IMMEDIATE transaction, under the
   * write lock, so a write another writer, or another dashboard on this file, made since `seen` was read is never
   * written over. Answers whether it was written, and the row as it now stands: the row written, or the one another
   * writer left, from which the client works the change out again (undefined when there is no such test). A busy
   * database refuses it at BEGIN, before anything is written, and withBusyRetry tries it again; no statement here
   * waits on the lock.
   */
  async updateTestIfUnchanged(
    id: string, seen: Test, updates: Partial<InsertTest>,
  ): Promise<{ written: boolean; row: Test | undefined }> {
    const run = sqlite.transaction((): { written: boolean; row: Test | undefined } => {
      const row = db.select().from(schema.tests).where(eq(schema.tests.id, id)).get();
      if (!row || !isDeepStrictEqual(row, seen)) return { written: false, row };
      if (definedKeys(updates).length > 0) db.update(schema.tests).set(updates).where(eq(schema.tests.id, id)).run();
      return { written: true, row: db.select().from(schema.tests).where(eq(schema.tests.id, id)).get() };
    });
    return run.immediate();
  }
  async deleteTest(id: string): Promise<boolean> {
    return db.transaction(() => {
      // The copy of its record at Athena-Backend goes with it: nothing else names it.
      db.delete(schema.collectWatches).where(eq(schema.collectWatches.testId, id)).run();
      return db.delete(schema.tests).where(eq(schema.tests.id, id)).run().changes > 0;
    });
  }

  // Documents
  async getDocument(id: string): Promise<Document | undefined> {
    return db.select().from(schema.documents).where(eq(schema.documents.id, id)).get();
  }
  async getAllDocuments(): Promise<Document[]> {
    return db.select().from(schema.documents).all();
  }
  async getDocumentsByClient(clientId: string): Promise<Document[]> {
    return db.select().from(schema.documents).where(eq(schema.documents.clientId, clientId)).all();
  }
  async createDocument(document: InsertDocument): Promise<Document> {
    const now = new Date();
    const row: Document = {
      description: null,
      fileUrl: null,
      createdBy: null,
      isSample: false,
      ...document,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    db.insert(schema.documents).values(row).run();
    return (await readBack(() => this.getDocument(row.id)))!;
  }
  async updateDocument(id: string, document: Partial<InsertDocument>): Promise<Document | undefined> {
    db.update(schema.documents)
      .set({ ...document, updatedAt: new Date() })
      .where(eq(schema.documents.id, id))
      .run();
    return readBack(() => this.getDocument(id));
  }
  async deleteDocument(id: string): Promise<boolean> {
    return db.delete(schema.documents).where(eq(schema.documents.id, id)).run().changes > 0;
  }

  // Sample data
  async countSampleData(): Promise<SampleDataCounts> {
    const tests = db.select().from(schema.tests)
      .where(eq(schema.tests.isSample, true)).all();
    return {
      clients: db.select().from(schema.clients).where(eq(schema.clients.isSample, true)).all().length,
      sites: db.select().from(schema.sites).where(eq(schema.sites.isSample, true)).all().length,
      tests: tests.length,
      documents: db.select().from(schema.documents).where(eq(schema.documents.isSample, true)).all().length,
      findings: tests.reduce((sum, test) => sum + countFindings(test), 0),
    };
  }
  async removeSampleData(): Promise<SampleDataCounts> {
    const removed = await this.countSampleData();
    // One transaction: a half-removed seed leaves a dashboard whose notice
    // says one thing and whose figures say another, which is worse than
    // either state on its own.
    db.transaction(() => {
      db.delete(schema.tests).where(eq(schema.tests.isSample, true)).run();
      db.delete(schema.documents).where(eq(schema.documents.isSample, true)).run();
      db.delete(schema.sites).where(eq(schema.sites.isSample, true)).run();
      db.delete(schema.clients).where(eq(schema.clients.isSample, true)).run();
    });
    return removed;
  }

  // Activity logs
  async getAllActivityLogs(): Promise<ActivityLog[]> {
    // rowid breaks a tie between entries written in one millisecond: newest first, as the in-memory store lists them.
    return db.select().from(schema.activityLogs).orderBy(desc(schema.activityLogs.timestamp), desc(sql`rowid`)).all();
  }
  async getActivityLogsByEntity(entityType: string, entityId: string): Promise<ActivityLog[]> {
    return db
      .select()
      .from(schema.activityLogs)
      .where(and(eq(schema.activityLogs.entityType, entityType), eq(schema.activityLogs.entityId, entityId)))
      .orderBy(desc(schema.activityLogs.timestamp), desc(sql`rowid`))
      .all();
  }
  async getLastVisitLine(userId: string, before: Date): Promise<ActivityLog | undefined> {
    return db.select().from(schema.activityLogs)
      .where(and(eq(schema.activityLogs.userId, userId), lt(schema.activityLogs.timestamp, before),
        // Text of a person's own holds its quotation marks escaped, so this finds the field's name alone.
        sql`coalesce(${schema.activityLogs.details}, '') NOT LIKE '%"filedBy":%'`))
      .orderBy(desc(schema.activityLogs.timestamp)).limit(1).get();
  }
  async createActivityLog(log: InsertActivityLog): Promise<ActivityLog> {
    const row: ActivityLog = {
      entityId: null,
      userId: null,
      details: null,
      ipAddress: null,
      ...log,
      id: crypto.randomUUID(),
      timestamp: new Date(),
    };
    db.insert(schema.activityLogs).values(row).run();
    return (await readBack(() => db.select().from(schema.activityLogs).where(eq(schema.activityLogs.id, row.id)).get()))!;
  }
  async trimActivityLogs(action: string, keep: number): Promise<number> {
    return sqlite.prepare("DELETE FROM activity_logs WHERE action = @action AND rowid NOT IN " +
      "(SELECT rowid FROM activity_logs WHERE action = @action ORDER BY rowid DESC LIMIT @keep)").run({ action, keep }).changes;
  }

  // AI health
  async getLatestAIHealthMetric(): Promise<AIHealthMetric | undefined> {
    return db.select().from(schema.aiHealthMetrics).orderBy(desc(schema.aiHealthMetrics.timestamp)).limit(1).get();
  }
  async getAIHealthMetrics(limit: number): Promise<AIHealthMetric[]> {
    return db
      .select()
      .from(schema.aiHealthMetrics)
      .orderBy(desc(schema.aiHealthMetrics.timestamp))
      .limit(Math.max(1, Math.min(limit, 1000)))
      .all();
  }
  async createAIHealthMetric(metric: InsertAIHealthMetric): Promise<AIHealthMetric> {
    const row: AIHealthMetric = {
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
      ...metric,
      id: crypto.randomUUID(),
      timestamp: new Date(),
    };
    db.insert(schema.aiHealthMetrics).values(row).run();
    return (await readBack(() => db.select().from(schema.aiHealthMetrics).where(eq(schema.aiHealthMetrics.id, row.id)).get()))!;
  }
  async getLatestBenchmarkReading(): Promise<BenchmarkReading | null> {
    const held = db
      .select({ benchmark: schema.aiHealthMetrics.benchmark })
      .from(schema.aiHealthMetrics)
      .where(isNotNull(schema.aiHealthMetrics.benchmark))
      // rowid breaks a tie between two readings written in one millisecond.
      .orderBy(desc(schema.aiHealthMetrics.timestamp), desc(sql`rowid`))
      .limit(1)
      .get();
    return held?.benchmark ?? null;
  }

  // AI control: exactly one row, under a fixed id.
  //
  // It used to be "the first row we find", created on first update with a
  // random id and no constraint, so two concurrent updates each inserted a row
  // and one of the two settings was silently lost. Later writes then updated
  // only one of the duplicates.
  // Where this deployment talks to. One row, like the AI control settings
  // below, and written whole rather than merged column by column so a form
  // that clears a field actually clears it.
  async getConnectionSettings(): Promise<ConnectionSetting | undefined> {
    return db
      .select()
      .from(schema.connectionSettings)
      .where(eq(schema.connectionSettings.id, CONNECTION_ID))
      .get();
  }

  async updateConnectionSettings(
    settings: UpdateConnectionSettings, updatedBy: string | null,
  ): Promise<ConnectionSetting> {
    const existing = await this.getConnectionSettings();
    const now = new Date();
    if (!existing) {
      db.insert(schema.connectionSettings).values({
        engineUrl: null, engineKey: null,
        assistantUrl: null, assistantKey: null, assistantModel: null,
        ...settings,
        id: CONNECTION_ID, updatedAt: now, updatedBy,
      } as any).run();
      return (await readBack(() => this.getConnectionSettings()))!;
    }
    db.update(schema.connectionSettings)
      .set({ ...settings, updatedAt: now, updatedBy } as any)
      .where(eq(schema.connectionSettings.id, existing.id))
      .run();
    return (await readBack(() => this.getConnectionSettings()))!;
  }

  async getAIControlSettings(): Promise<AIControlSetting | undefined> {
    // The flag is read as stored, not through the boolean column (shared/kill-switch-flag.ts flagFromColumn):
    // that read the text "true" and the integer 2 as off.
    const { killSwitchEnabled: _flag, ...columns } = getTableColumns(schema.aiControlSettings);
    const row = db
      .select({ ...columns, killSwitchFlag: sql<unknown>`${schema.aiControlSettings.killSwitchEnabled}` })
      .from(schema.aiControlSettings)
      .where(eq(schema.aiControlSettings.id, AI_CONTROL_ID))
      .get();
    if (!row) return undefined;
    const { killSwitchFlag, ...rest } = row;
    return { ...rest, killSwitchEnabled: flagFromColumn(killSwitchFlag) };
  }
  async getKillSwitchState(): Promise<{ killSwitchEnabled: boolean; systemStatus: string | null } | undefined> {
    // Anything stored but an integer 0 (false) reads as engaged, never off (shared/kill-switch-flag.ts).
    const row = db
      .select({
        killSwitchFlag: sql<unknown>`${schema.aiControlSettings.killSwitchEnabled}`,
        systemStatus: schema.aiControlSettings.systemStatus,
      })
      .from(schema.aiControlSettings)
      .where(eq(schema.aiControlSettings.id, AI_CONTROL_ID))
      .get();
    return row ? { killSwitchEnabled: flagFromColumn(row.killSwitchFlag), systemStatus: row.systemStatus } : undefined;
  }
  async updateAIControlSettings(settings: Partial<InsertAIControlSetting>): Promise<AIControlSetting> {
    const existing = await this.getAIControlSettings();
    const now = new Date();
    if (!existing) {
      const row: AIControlSetting = {
        systemStatus: "active",
        killSwitchEnabled: false,
        overrideMode: false,
        activeSystems: [...DEFAULT_ACTIVE_SYSTEMS],
        maxConcurrentTests: 5,
        autoShutdownThreshold: 90,
        lastModifiedBy: null,
        ...settings,
        id: AI_CONTROL_ID,
        lastModifiedAt: now,
      };
      db.insert(schema.aiControlSettings).values(row).onConflictDoUpdate({
        target: schema.aiControlSettings.id,
        set: { ...settings, lastModifiedAt: now },
      }).run();
      return (await readBack(() => this.getAIControlSettings()))!;
    }
    db.update(schema.aiControlSettings)
      .set({ ...settings, lastModifiedAt: now })
      .where(eq(schema.aiControlSettings.id, existing.id))
      .run();
    return (await readBack(() => this.getAIControlSettings()))!;
  }

  // Chat
  async getChatMessage(id: string): Promise<AIChatMessage | undefined> {
    return db.select().from(schema.aiChatMessages).where(eq(schema.aiChatMessages.id, id)).get();
  }
  async getAllChatMessages(): Promise<AIChatMessage[]> {
    return db.select().from(schema.aiChatMessages).orderBy(schema.aiChatMessages.timestamp).all();
  }
  async getChatMessagesByUser(userId: string): Promise<AIChatMessage[]> {
    return db
      .select()
      .from(schema.aiChatMessages)
      .where(eq(schema.aiChatMessages.userId, userId))
      .orderBy(schema.aiChatMessages.timestamp)
      .all();
  }
  async createChatMessage(message: InsertAIChatMessage): Promise<AIChatMessage> {
    const row: AIChatMessage = {
      attachments: null,
      ...message,
      id: crypto.randomUUID(),
      timestamp: new Date(),
    };
    db.insert(schema.aiChatMessages).values(row).run();
    return (await readBack(() => this.getChatMessage(row.id)))!;
  }
  async deleteChatMessage(id: string): Promise<boolean> {
    return db.delete(schema.aiChatMessages).where(eq(schema.aiChatMessages.id, id)).run().changes > 0;
  }

  // What was allowed and taken back
  async addPermissionChange(change: NewPermissionChange): Promise<void> {
    db.insert(schema.permissionChanges).values({ ...change, at: new Date() }).run();
  }
  async getPermissionStates(permission: string): Promise<PermissionChange[]> {
    const rows = schema.permissionChanges;
    return db.select().from(rows).where(and(eq(rows.permission, permission),
      sql`${rows.seq} IN (SELECT MAX(seq) FROM permission_changes WHERE permission = ${permission} GROUP BY scope)`)).all();
  }
  async getPermissionChanges(permission: string, scope: string, most: number): Promise<PermissionChange[]> {
    const rows = schema.permissionChanges;
    return db.select().from(rows).where(and(eq(rows.permission, permission), eq(rows.scope, scope))).orderBy(desc(rows.seq)).limit(most).all();
  }

  // Classifiers
  async getAllClassifiers(): Promise<Classifier[]> {
    return db.select().from(schema.classifiers).all();
  }
  async getClassifier(id: string): Promise<Classifier | undefined> {
    return db.select().from(schema.classifiers).where(eq(schema.classifiers.id, id)).get();
  }
  async createClassifier(classifier: InsertClassifier): Promise<Classifier> {
    const row: Classifier = {
      status: "active",
      trainingDataSize: 0,
      lastTrainedAt: null,
      description: null,
      ...classifier,
      id: crypto.randomUUID(),
      createdAt: new Date(),
    };
    db.insert(schema.classifiers).values(row).run();
    return (await readBack(() => this.getClassifier(row.id)))!;
  }
  async updateClassifier(id: string, classifier: Partial<InsertClassifier>): Promise<Classifier | undefined> {
    if (definedKeys(classifier).length > 0) {
      db.update(schema.classifiers).set(classifier).where(eq(schema.classifiers.id, id)).run();
    }
    return readBack(() => this.getClassifier(id));
  }
  async deleteClassifier(id: string): Promise<boolean> {
    return db.delete(schema.classifiers).where(eq(schema.classifiers.id, id)).run().changes > 0;
  }

  // API keys
  async getAllApiKeys(): Promise<ApiKey[]> {
    return db.select().from(schema.apiKeys).orderBy(desc(schema.apiKeys.createdAt)).all();
  }
  async getApiKey(id: string): Promise<ApiKey | undefined> {
    return db.select().from(schema.apiKeys).where(eq(schema.apiKeys.id, id)).get();
  }
  async createApiKey(input: { name: string; createdBy: string | null }): Promise<{ key: ApiKey; secret: string }> {
    const secret = generateApiKey();
    const row: ApiKey = {
      id: crypto.randomUUID(),
      name: input.name,
      prefix: apiKeyPrefix(secret),
      keyHash: hashApiKey(secret),
      createdBy: input.createdBy,
      createdAt: new Date(),
      lastUsedAt: null,
      revokedAt: null,
    };
    db.insert(schema.apiKeys).values(row).run();
    return { key: (await readBack(() => this.getApiKey(row.id)))!, secret };
  }
  async findActiveApiKeyByHash(keyHash: string): Promise<ApiKey | undefined> {
    return db
      .select()
      .from(schema.apiKeys)
      .where(and(eq(schema.apiKeys.keyHash, keyHash), isNull(schema.apiKeys.revokedAt)))
      .get();
  }
  async touchApiKey(id: string): Promise<void> {
    db.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, id)).run();
  }
  async revokeApiKey(id: string): Promise<ApiKey | undefined> {
    const existing = await this.getApiKey(id);
    if (!existing) return undefined;
    if (existing.revokedAt == null) {
      db.update(schema.apiKeys).set({ revokedAt: new Date() }).where(eq(schema.apiKeys.id, id)).run();
    }
    return readBack(() => this.getApiKey(id));
  }

  // Who an identity provider knows
  async getProviderIdentities(): Promise<ProviderIdentity[]> {
    return db.select().from(schema.providerIdentities).orderBy(desc(schema.providerIdentities.lastSeenAt)).all();
  }
  private providerIdentity(seen: ProviderSeen): ProviderIdentity | undefined {
    return db.select().from(schema.providerIdentities)
      .where(and(eq(schema.providerIdentities.issuer, seen.issuer), eq(schema.providerIdentities.subject, seen.subject))).get();
  }
  async noteProviderSeen({ issuer, subject, name, email }: ProviderSeen): Promise<ProviderIdentity | undefined> {
    const now = new Date();
    // One IMMEDIATE transaction: two sign-ins of one person at once are one row.
    return sqlite.transaction((): ProviderIdentity | undefined => {
      const kept = this.providerIdentity({ issuer, subject, name, email });
      if (kept) {
        db.update(schema.providerIdentities).set({ name, email, lastSeenAt: now, timesSeen: kept.timesSeen + 1 })
          .where(eq(schema.providerIdentities.id, kept.id)).run();
      } else {
        const waiting = db.select({ n: sql<number>`count(*)` }).from(schema.providerIdentities).where(isNull(schema.providerIdentities.userId)).get();
        if ((waiting?.n ?? 0) >= MOST_PEOPLE_WAITING) return undefined;
        db.insert(schema.providerIdentities).values({
          id: crypto.randomUUID(), issuer, subject, userId: null, name, email, firstSeenAt: now, lastSeenAt: now, timesSeen: 1, linkedBy: null, linkedAt: null,
        }).run();
      }
      return this.providerIdentity({ issuer, subject, name, email });
    }).immediate();
  }
  async linkProviderIdentity({ issuer, subject, name, email }: ProviderSeen, userId: string, linkedBy: string): Promise<ProviderIdentity | undefined> {
    const now = new Date();
    return sqlite.transaction((): ProviderIdentity | undefined => {
      const kept = this.providerIdentity({ issuer, subject, name, email });
      const theirs = db.select().from(schema.providerIdentities).where(eq(schema.providerIdentities.userId, userId)).get();
      if ((kept && kept.userId !== null && kept.userId !== userId) || (theirs && theirs.id !== kept?.id)) return undefined;
      if (kept) {
        db.update(schema.providerIdentities).set({ name, email, userId, linkedBy, linkedAt: now }).where(eq(schema.providerIdentities.id, kept.id)).run();
      } else {
        db.insert(schema.providerIdentities).values({
          id: crypto.randomUUID(), issuer, subject, userId, name, email, firstSeenAt: now, lastSeenAt: now, timesSeen: 1, linkedBy, linkedAt: now,
        }).run();
      }
      return this.providerIdentity({ issuer, subject, name, email });
    }).immediate();
  }
  async deleteProviderIdentity(id: string): Promise<ProviderIdentity | undefined> {
    return db.delete(schema.providerIdentities).where(eq(schema.providerIdentities.id, id)).returning().get();
  }

  // The deployments there are to pause
  async getKnownDeployments(): Promise<KnownDeployment[]> {
    return db.select().from(schema.knownDeployments).all();
  }
  async saveKnownDeployments(rows: KnownDeployment[]): Promise<void> {
    // One transaction: a first read of a large estate is one write, not hundreds.
    sqlite.transaction(() => {
      for (const row of rows) {
        db.insert(schema.knownDeployments).values(row).onConflictDoUpdate({ target: schema.knownDeployments.uuid, set: row }).run();
      }
    }).immediate();
  }

  // Emergency accounts
  async getAllEmergencyAccounts(): Promise<EmergencyAccount[]> {
    return db.select().from(schema.emergencyAccounts).orderBy(desc(schema.emergencyAccounts.createdAt)).all();
  }
  async getEmergencyAccount(id: string): Promise<EmergencyAccount | undefined> {
    return db.select().from(schema.emergencyAccounts).where(eq(schema.emergencyAccounts.id, id)).get();
  }
  async createEmergencyAccount(input: { holder: string; codeHash: string; createdBy: string | null }): Promise<EmergencyAccount> {
    const row: EmergencyAccount = {
      id: crypto.randomUUID(), ...input, createdAt: new Date(), lastUsedAt: null, lastUsedFrom: null, lastUseWasDrill: null,
      lastDrillAt: null, acknowledgedAt: null, acknowledgedBy: null, revokedAt: null,
    };
    db.insert(schema.emergencyAccounts).values(row).run();
    return (await readBack(() => this.getEmergencyAccount(row.id)))!;
  }
  async noteEmergencyUse(id: string, use: EmergencyUse): Promise<void> {
    db.update(schema.emergencyAccounts).set({ ...use, acknowledgedAt: null, acknowledgedBy: null })
      .where(eq(schema.emergencyAccounts.id, id)).run();
  }
  async acknowledgeEmergencyUse(id: string, by: string | null): Promise<EmergencyAccount | undefined> {
    db.update(schema.emergencyAccounts).set({ acknowledgedAt: new Date(), acknowledgedBy: by })
      .where(eq(schema.emergencyAccounts.id, id)).run();
    return readBack(() => this.getEmergencyAccount(id));
  }
  async revokeEmergencyAccount(id: string): Promise<EmergencyAccount | undefined> {
    db.update(schema.emergencyAccounts).set({ revokedAt: new Date() })
      .where(and(eq(schema.emergencyAccounts.id, id), isNull(schema.emergencyAccounts.revokedAt))).run();
    return readBack(() => this.getEmergencyAccount(id));
  }
}

/** How long, in all, a statement is retried while another connection holds the lock it needs. */
const BUSY_RETRY_FOR_MS = 5_000;

function isBusy(cause: unknown): boolean {
  const code = (cause as { code?: unknown } | null)?.code;
  return typeof code === "string" && (code.startsWith("SQLITE_BUSY") || code.startsWith("SQLITE_LOCKED"));
}

/** A call waiting in the BusyLine for its turn. */
type Waiting = { seat: number; go: () => void; fail: (cause: unknown) => void; deadline: number; cause: unknown };

/**
 * One line, first come first served, for the calls a busy database refused --
 * and for every write made while one may be refused: no statement on the
 * event loop ever waits on the lock (db-sqlite.ts BUSY_TIMEOUT_MS is 0: a try
 * is refused at once), and at most ONE call tries at a time while the
 * database is, or may be, busy. So a flood of writes under a held lock --
 * however many, and however they were started, all in one turn of the loop
 * included -- costs the loop one refused try per retry round, never one per
 * write waiting.
 *
 *   - Every call takes a place (`seat`) when it is made, and the line is kept
 *     in the order of those places: a call refused after it was made goes back
 *     where it was made, never behind a later one. So writes land in the order
 *     they were made: a later write of the same row is never overtaken by an
 *     earlier one.
 *   - While the line is not empty, or any call's try is still out (made, and
 *     not yet known to have succeeded or been refused -- `trying`), a new call
 *     that writes joins the line at once instead of trying. So a burst of
 *     writes made in one turn of the loop makes ONE try, not one each. A call
 *     that only reads goes straight through (readsOnly): under WAL a read
 *     never takes the write lock, and one the database still refuses joins the
 *     line like any other.
 *   - The head of the line tries again every 10-30 ms while the database is
 *     busy. When it succeeds the lock is free, and the rest follow one per
 *     turn of the loop.
 *   - A call still waiting when its BUSY_RETRY_FOR_MS are up fails: with the
 *     busy error it met, or, if it never tried, with one saying the lock was
 *     held longer than it waits.
 *   - The head is taken, and a new call joins, in constant time. The calls
 *     past their time are looked for by a pass over the whole line, made only
 *     once the earliest deadline noted may have passed -- but that note is
 *     not moved later when its call leaves the line, so under a steady flood
 *     the pass can run on most steps (measured in the round-five review: 406
 *     of 663 steps, over about 3,259 waiting calls each). Each pass costs
 *     microseconds, and changes no call's order or outcome.
 */
export class BusyLine {
  /**
   * The line, in seat order, from `head` on: a step takes the head in O(1)
   * (the index moves; the array is compacted only now and then), and a call
   * joins at the back in O(1) -- every new call's seat is the highest. Only a
   * call going back to its place (refused after it was made) is placed by a
   * binary search. The one step that touches every call waiting is the
   * search for calls past their time (expire), made only once
   * `earliestDeadline` has passed -- which, left stale by a call that went,
   * can be most steps under a steady flood: not constant time, but a pass of
   * microseconds.
   */
  private waiting: Array<Waiting | undefined> = [];
  private head = 0;
  /** No call waiting has a deadline before this (it may be earlier than any does): the line is searched for calls past their time only once it has passed. */
  private earliestDeadline = Number.POSITIVE_INFINITY;
  private scheduled = false;
  private busyNow = false;
  private seats = 0;
  /** Tries that are out: made, and not yet known to have succeeded or been refused. */
  private trying = 0;

  /** Whether a new write waits its turn: calls are waiting for the lock, a try is still out, or the last one was refused. */
  get queued(): boolean {
    return this.busyNow || this.length > 0 || this.trying > 0;
  }

  /** How many calls are waiting in the line. */
  get length(): number {
    return this.waiting.length - this.head;
  }

  /** A place in the line's order, taken when a call is made. */
  seat(): number {
    this.seats += 1;
    return this.seats;
  }

  /** A try is going out; `settled` is called once it is known how it went. */
  begin(): () => void {
    this.trying += 1;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.trying -= 1;
    };
  }

  /** A call outside the line met a busy database: from now on new writes wait their turn. */
  sawBusy(): void {
    this.busyNow = true;
  }

  /** Wait for this call's turn to try (again), at the place it took when it was made. */
  turn(seat: number, deadline: number, cause: unknown): Promise<void> {
    return new Promise<void>((go, fail) => {
      this.place({ seat, go, fail, deadline, cause });
      this.earliestDeadline = Math.min(this.earliestDeadline, deadline);
      this.schedule(this.busyNow ? "timer" : "now");
    });
  }

  /** What one try from the line came to: a busy refusal keeps the line waiting on a timer; anything else lets the next one go. */
  tried(busy: boolean): void {
    this.busyNow = busy;
    this.scheduled = false;
    if (this.length > 0) this.schedule(busy ? "timer" : "now");
  }

  /** Put a call in its place by seat: at the back (a new call), at the front (the head going back), or found by a binary search. */
  private place(entry: Waiting): void {
    const last = this.waiting.length - 1;
    if (this.length === 0 || this.waiting[last]!.seat < entry.seat) {
      this.waiting.push(entry);
      return;
    }
    if (entry.seat < this.waiting[this.head]!.seat && this.head > 0) {
      this.head -= 1;
      this.waiting[this.head] = entry;
      return;
    }
    let low = this.head;
    let high = this.waiting.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.waiting[mid]!.seat < entry.seat) low = mid + 1;
      else high = mid;
    }
    this.waiting.splice(low, 0, entry);
  }

  /** Take the head of the line. */
  private take(): Waiting | undefined {
    if (this.length === 0) return undefined;
    const entry = this.waiting[this.head];
    this.waiting[this.head] = undefined;
    this.head += 1;
    if (this.head === this.waiting.length) {
      this.waiting = [];
      this.head = 0;
    } else if (this.head >= 1024 && this.head * 2 >= this.waiting.length) {
      this.waiting = this.waiting.slice(this.head);
      this.head = 0;
    }
    return entry;
  }

  /**
   * Fail every call whose time is up, wherever it is in the line. Searched
   * only once the earliest deadline has passed -- so a step normally does
   * nothing here -- and then once for all of them.
   */
  private expire(now: number): void {
    if (now < this.earliestDeadline) return;
    const kept: Array<Waiting | undefined> = [];
    const late: Waiting[] = [];
    let earliest = Number.POSITIVE_INFINITY;
    for (let at = this.head; at < this.waiting.length; at += 1) {
      const one = this.waiting[at]!;
      if (one.deadline <= now) late.push(one);
      else {
        kept.push(one);
        earliest = Math.min(earliest, one.deadline);
      }
    }
    this.waiting = kept;
    this.head = 0;
    this.earliestDeadline = earliest;
    for (const one of late) one.fail(one.cause ?? this.expired());
  }

  private schedule(when: "timer" | "now"): void {
    if (this.scheduled) return;
    this.scheduled = true;
    const next = () => {
      // Calls whose time is up -- wherever they are in the line -- fail with
      // the refusal they met, or, never having tried, with one saying so.
      this.expire(Date.now());
      const head = this.take();
      if (!head) {
        this.scheduled = false;
        this.earliestDeadline = Number.POSITIVE_INFINITY;
        return;
      }
      // The head tries; its result (tried) schedules the next.
      head.go();
    };
    if (when === "now") setImmediate(next);
    else setTimeout(next, 10 + Math.floor(Math.random() * 20));
  }

  private expired(): unknown {
    const error = new Error("database is locked (another connection held its lock for longer than this call waits)") as Error & { code: string };
    error.code = "SQLITE_BUSY";
    return error;
  }
}

/**
 * Wait for a lock without holding the event loop.
 *
 * Each statement is tried once and refused at once when another connection
 * holds the lock it needs (BUSY_TIMEOUT_MS is 0); a call refused as busy, and
 * every write made while one may be, waits its turn in one line (BusyLine)
 * and is tried again, for up to BUSY_RETRY_FOR_MS in all -- off the loop, one
 * call at a time, so every other request, and every Stop, is served in
 * between however many writes are waiting.
 *
 * A call is tried again from the start only when it failed busy before
 * anything it does was committed: every call writes one statement, or one
 * transaction rolled back whole, and any read it makes after its write is
 * waited out inside the call (readBack), never by running it
 * again -- so no write is ever made twice.
 */
export function withBusyRetry<T extends object>(target: T, retryForMs = BUSY_RETRY_FOR_MS, line = new BusyLine()): T {
  return new Proxy(target, {
    get(object, property, receiver) {
      const value = Reflect.get(object, property, receiver);
      if (typeof value !== "function" || property === "constructor") return value;
      return async (...args: unknown[]) => {
        const deadline = Date.now() + retryForMs;
        const seat = line.seat();
        let inLine = false;
        // Decided synchronously, when the call is made: a write made while
        // another's try is still out -- in the same turn of the loop, say --
        // waits its turn rather than trying beside it.
        if (line.queued && !readsOnly(property)) {
          await line.turn(seat, deadline, null);
          inLine = true;
        }
        const writes = !readsOnly(property);
        for (;;) {
          // A write's try is out until it is known how it went; a read's
          // never holds a write back.
          const settled = writes || inLine ? line.begin() : () => undefined;
          try {
            const result = await value.apply(object, args);
            settled();
            if (inLine) line.tried(false);
            return result;
          } catch (cause) {
            settled();
            if (!isBusy(cause)) {
              if (inLine) line.tried(false);
              throw cause;
            }
            if (inLine) line.tried(true);
            else line.sawBusy();
            if (Date.now() >= deadline) throw cause;
            await line.turn(seat, deadline, cause);
            inLine = true;
          }
        }
      };
    },
  });
}

/**
 * Every call the store's worker thread answers: SqliteStorage's own methods,
 * by name. The worker takes no other (store-worker.ts).
 */
export const STORE_CALLS: readonly string[] = Object.freeze(
  Object.getOwnPropertyNames(SqliteStorage.prototype).filter((name) => name !== "constructor"),
);

/**
 * The store as the server calls it: a client of the worker thread that runs SqliteStorage (store-client.ts),
 * made in storage-sqlite-client.ts, which the event loop loads without this module or the driver.
 */
export { SqliteStoreClient, storage } from "./storage-sqlite-client";
