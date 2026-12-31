import { randomBytes } from "node:crypto";
import type { Express, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { Readable } from "node:stream";
import { MAX_ERROR_ANSWER_BYTES, bodyOf } from "./answer-body";
import { storage } from "./storage-unified";
import { openReport } from "./db-report";
import { heldInMemory } from "./held-in-memory";
import { endedByCap, sessionCap, signedInOnceMore } from "./session-cap";
import { FailedSignIns } from "./failed-sign-ins";
import { _forgetTriesForTests, placeOf, takeTurn, type HowItEnded } from "./sign-in-pace";
import { storeHealth, untilItSaves, whyTheStoreFailed } from "./store-health";
import { STOPS_WITHOUT_THIS_CONSOLE } from "@shared/store-health";
import { patiently, STORE_NOT_ANSWERED } from "./store-protocol";
import { loadFindingsSummary, SummaryReadError } from "./findings-summary";
import { sinceLastVisitHandler } from "./since-last-visit";
import {
  requireAuth, requireAdmin, requireAdminOrOperator, requireAdminUnlessStop, requireClientChanger, type StopKind, asyncHandler, actor, sessionUser, accountNow, accountOfSession, noteAccount, noteAccountDeleted, reviseLiveSessions,
  refreshAccount, ACCOUNT_REFRESH_MS,
  requirePasswordChanged, refusePasswordChangeRequired, PASSWORD_CHANGE_REQUIRED, endOtherSessions, passwordStamp, PROVIDER_SESSION_MS, whyStopsOnly,
  asTheSessionHoldsIt, isStopFromTheRequest,
  learnApiKeys, noteApiKey, noteApiKeyRevoked,
  refuseNotSignedIn,
} from "./auth";
import { verifyPassword, isLegacyDefaultPassword, newPasswordRefusal } from "./password";
import * as assistant from "./assistant";
import { askHandler as askAboutAlerts, isAboutAlerts, switchHandler, withAlertsBeside } from "./assistant-alerts";
import { setVoiceHandler, voiceFor, voiceHandler } from "./athena-voice";
import { ALERTS_SWITCH, SUMMARY_SWITCH, endWhereTheEndpointChanged, mayBeTold, mayTurnOn, sinceTheSummary, summarySwitchHandler, toldWith, turnOffHandler, turnOnHandler } from "./assistant-switches";
import * as settings from "./settings";
import * as engine from "./engine";
import * as backendScans from "./backend-scans";
import { retestAuthority, type RetestAnswerOfAuthority } from "./retest-authority";
import { retestInTurn, type NotSent } from "./retest-in-turn";
import * as retests from "./retests";
import { CollectWatcher, type CollectHooks } from "./collect-watch";
import { adoptBackendScans, firstDirectReads, recordEnd as endOfRecord, type AdoptionDeps, type AdoptionOutcome } from "./backend-adoption";
import * as failsafe from "./failsafe";
import { TRAIL_CURSOR, TRAIL_MORE, TRAIL_NEXT, TRAIL_TOTAL } from "@shared/trail-page";
import * as assurance from "./assurance";
import { OwedPauses, type OwedPauseView } from "./owed-pauses";
import {
  copyTableHandler, copyTablesHandler, deviceReportsHandler, devicesHandler, failureCardsHandler, fixPromisesHandler, peopleCountsHandler,
  promiseLooksHandler, supplierSheetsHandler, writeCardHandler, writeCountHandler, writeLookHandler,
} from "./deployment-records";
import { agreeCriteriaHandler, fixedListsHandler, listAnswersHandler, measuredRunsHandler, outcomeMeasuresHandler, outsideReportHandler, outsideReportsHandler, watchedHandler, writeCriteriaHandler } from "./assurance-records";
import { gatewayHandler, gatewayWatchHandler } from "./gateway";
import { knownDeployments, learnKnownDeployments, noteDeployments } from "./stop-list";
import type { StopList } from "@shared/stop-list";
import { registerEconomicsRoutes } from "./economics";
import * as answers from "./economics-answers";
import * as first from "./economics-first";
import * as stated from "./economics-stated";
import { reachHistoryHandlers } from "./reach-history";
import { citingChainsHandler } from "./citing-chains";
import { ruleMapExportHandler, ruleMapHandler } from "./rule-map";
import { bankWordsHandler } from "./bank-words";
import { Refused as PermissionRefused } from "./permissions-relay";
import * as scanPermissions from "./scan-permissions";
import * as customerContracts from "./customer-contracts";
import { notForThisTarget, withoutTheAccount } from "./retest-sign-in";
import * as weakened from "./weakened-guards";
import { ownPermissionsSchema } from "@shared/scan-permissions";
import * as ownIncidents from "./own-incidents";
import { repairPlanTextHandler, repairPlansHandler, repairTriesHandler, stageCoverageHandler, writePlanActHandler, writePlanHandler } from "./repairs";
import { recoveriesHandler, recoveryTextHandler, resultPartsHandler, writeRecoveryActHandler, writeRetestOwnerHandler, writeWordHandler } from "./recoveries";
import { admissionsHandler, knownAssistantsHandler, lookedForHandler, removeAssistantHandler, stateAssistantHandler, withdrawFileHandler, agreePolicyHandler, aiRoutesHandler, alertPolicyHandler, askFindingHandler, askRepairHandler, assistantReachHandler, changePolicyHandler, chooseKeptHandler, exposedPersonsHandler, keptHandler, leavePolicyHandler, logBatchesHandler, protectionOwnerHandler, takePolicyHandler, takeUpNoticeHandler, valueSourcesHandler } from "./engine-lists";
import { actingAloneHandler, actingCaseHandler, actingCasesHandler, actingSecondHandler, actingWriteHandler } from "./acting-alone";
import { ACTING_ALONE_REFUSED, ACT_WRITES, CASE_WRITES } from "@shared/acting-alone";
import { askedHandler, isAsked } from "./asked";
import * as incidentQuestions from "./incident-questions";
import * as ownOrders from "./own-orders";
import * as traceStores from "./trace-stores";
import * as workflowPackages from "./workflow-packages";
import { lastHoursHandler } from "./last-hours";
import { stoppedNow, type FirstPress } from "./stopped";
import * as whereDataGoes from "./where-data-goes";
import * as handovers from "./handovers";
import { moneyWaysHandler, writeMoneyWayHandler } from "./money-ways";
import * as learned from "./learned";
import { FILES_REFUSED, PEOPLE_READ_REFUSED } from "@shared/engine-lists";
import { registerBackendHealthRoutes } from "./backend-health";
import { isProductStopRow, keepUntilAnswered, pressEveryOther, engagementRun, presserOf, productStopTiming, productStops, registerProductStops, type OwnRuns, type RunToStop } from "./product-stops";
import type { Outcome as KeptOutcome } from "./stop-wire";
import { registerOtherConsoles } from "./other-consoles";
import { boundedRelayRead, runBoundedRead } from "./read-deadline";
import {
  ATTEMPT_COOKIE, OIDC_TIMING, SignInRefused, beginSignIn, codeOf, finishSignIn, loadProvider, providerLabel, watchProviderSession, type ProviderPerson, type SignInReason,
} from "./oidc";
import {
  SAML_COOKIE, SAML_TIMING, UNLINKED_COOKIE, UNLINKED_PATH, beginSaml, finishSaml, keepUnlinked, loadSaml, samlCookie, samlForThePage, samlLabel, samlMetadata, unlinkedCookie, unlinkedOf, type CameBack,
} from "./saml";
import { PROVIDER_RETURN } from "./own-page";
import {
  EMERGENCY_TIMING, emergencyAccountFor, emergencyAccountsKnown, emergencyNotices, emergencyRefused, emergencySession, emergencyUsed,
  forgetEmergencyAccount, generateEmergencyCode, hashEmergencyCode, keepEmergencyAccountsLearnt, noteEmergencyAccount,
} from "./emergency";
import { SIGN_IN_REQUIRED, asThePerson, forgetPerson, signInPersonByStatement, signInPerson } from "./person-credential";
import * as idempotency from "./idempotency";
import { controlMap, type ScanFinding } from "./compliance";
import { AI_SYSTEMS, DEFAULT_ACTIVE_SYSTEMS, MAX_CONCURRENT_TESTS, MIN_CONCURRENT_TESTS, systemOfScan } from "@shared/ai-systems";
import { isEngineInternal } from "@shared/engine-internal";
import {
  ADOPTION_KEYS, BACKEND_RECORD_KEYS, NOT_KNOWN_KEY, NOT_KNOWN_STATUS, backendEngagementIdOf, backendScanIdOf, engineRunIdOf, engineStopIdOf,
  isEngineRecord, notKnownRecordedOf, runIdFrom, stopIdFrom, stoppedAtBackendToo, stoppedOnlyAtBackend, type NotKnownMark, type NotKnownRecorded,
} from "@shared/engine-record";
import type { AboutRun } from "@shared/product-stops";
import { baseUrl as controlPlaneAddress, ControlPlaneRefused, ControlPlaneSignInRequired, ControlPlaneUnanswered, ControlPlaneUnavailable } from "./control-plane";
import { IDEMPOTENCY_HEADER } from "@shared/idempotency";
import { ratingOf } from "@shared/latest-scans";
import { coverageOf } from "@shared/scan-coverage";
import { closedOnRetest, notReportedAgain, scanVerdictOf } from "@shared/scan-verdict";
import { NOT_A_LIST, UNREADABLE_ROWS_HEADER, unreadableHeaderValue, withUnreadable, type ListRead, type UnreadableRows } from "@shared/unreadable-rows";
import { rowEngaged } from "@shared/kill-switch-flag";
import { MIN_PASSWORD_LENGTH, TOO_SHORT } from "@shared/password-rules";
import { notInForceDetail, type StopAcceptance } from "@shared/stop-acceptance";
import { BAD_CURSOR } from "@shared/observed-effect";
import { DECLARABLE_KINDS, EVIDENCE_MOST, ITEMS_MOST, REASON_MOST } from "@shared/scope-declaration";
import { withoutTrailingSlashes } from "@shared/trim";
import { deploymentSummary } from "./summary";
import * as lifecycle from "./findings";
import type { ClientRemoval, RetestFiling } from "./storage";
import type { ClientHoldingsAnswer, ClientRemoved } from "@shared/client-removal";
import {
  DAY_MS, hostOf, hostsOf, runsLosing, sameEntry, windowProblem,
  type AuthorityTaken, type ClientRun, type ClientSitesAndRuns, type EndedScans, type RunAfter, type RunAfterState,
} from "@shared/client-authority";
import type {
  AIControlSetting, BackendMirrorReading, BackendRecordSnapshot, CollectWatch, Finding, RetestWatch, Test, InsertTest,
} from "@shared/schema";
import type { BackendRecordView, RetestCheckRecordView } from "@shared/backend-record";
import { RetestCheckWatcher, backendStandingOf, type RetestCheckHooks } from "./retest-check-watch";
import {
  insertClientSchema, insertSiteSchema, createTestSchema,
  createDocumentSchema, insertAIHealthMetricSchema,
  insertUserSchema, insertAIControlSettingSchema, insertAIChatMessageSchema,
  updateConnectionSettingsSchema,
  insertClassifierSchema, USER_ROLES,
  type User, type PublicUser,
  SETTABLE_FINDING_STATUS,
  createApiKeySchema, type ApiKey, type PublicApiKey,
  acceptProviderIdentitySchema, createEmergencyAccountSchema, type EmergencyAccount, type PublicEmergencyAccount,
} from "@shared/schema";

/**
 * Attribution comes from the session, so these fields are not accepted from the
 * request body at all. Taking `data.executedBy ?? session` let the client win,
 * and in an audit product "who ran this test" is evidence.
 */
/**
 * When a test becomes completed, it completed now -- unless the caller says
 * when it did.
 *
 * Nothing stamped it. The Tests screen never sends a completion time, so a
 * pentest recorded as completed today kept completedAt null, and every
 * "latest completed test" rule fell back to when the row was created: a
 * pentest opened as pending last week and finished today ranked behind an
 * engine scan that finished yesterday, and that scan's clean result cleared
 * the pentest's reported criticals. Stamped on create with status
 * "completed", and on an update that moves a test to "completed" from
 * anything else. A test already completed keeps the time it has: an edit to
 * its summary is not a new completion.
 */
function completionStamp(
  data: { status?: string | null; completedAt?: Date | null },
  before: { status: string } | null,
): { completedAt?: Date } {
  const completing = data.status === "completed" && before?.status !== "completed";
  return completing && data.completedAt == null ? { completedAt: new Date() } : {};
}

/**
 * `isSample` marks a row the installer wrote, and nothing else may claim it.
 * A caller who could set it could hide real findings behind a label that says
 * "not real", or dress invented ones up as measured. It is stripped from
 * every schema the API parses; the seeder is the only writer.
 */
// The backend engagement id is the scan route's to write (shared/schema.ts
// clients.backendEngagementId): a caller may not supply or change it. The
// testing window stays a person's to set and renew.
const createClientSchema = insertClientSchema.omit({ isSample: true, backendEngagementId: true });
/** A testing window's renewal (POST /api/clients/:id/testing-window/renew): how many days from now; 90 unless said. */
const renewTestingWindowSchema = z.object({ days: z.number().int().min(1).max(365).optional() }).strict();
/** A testing window's two dates, as a person sets them (POST /api/clients/:id/testing-window); windowProblem has the rest. */
const instantSchema = z.string().datetime({ offset: true }).transform((at) => new Date(at));
const setTestingWindowSchema = z.object({ start: instantSchema, end: instantSchema }).strict();
/** What takes authority away names the engagement the page read, for when this dashboard's own record cannot be read in time. */
const knownEngagementSchema = z.number().int().positive().nullish();
const closeTestingWindowSchema = z.object({ backendEngagementId: knownEngagementSchema }).strict();
const withdrawHostsSchema = z.object({
  hosts: z.array(z.string().min(1).max(253)).min(1).max(200),
  /** The sites here that name them: their rows go once Athena-Backend has taken it. */
  siteIds: z.array(z.string().min(1).max(100)).max(200).optional(),
  /** The engagement's scope as the page read it: what lets the withdrawal go as a stop, with no read before it. */
  scope: z.array(z.string().max(253)).max(1000).nullish(),
  backendEngagementId: knownEngagementSchema,
}).strict();
const createSiteSchema = insertSiteSchema.omit({ isSample: true });

// What a scan needs before the engine is asked anything: a target, and the
// engagement it is being run under. The engagement is a client and, where
// there is one, a site -- both looked up rather than taken on trust, because
// a scan filed under an engagement nobody opened is a scan nobody authorised.

// Authenticated scanning, in the engine's TargetAuthConfig shape. Bounded so a
// launch request cannot smuggle an unbounded credential blob through; the
// engine validates the contents again and refuses a malformed block.
const authIdentitySchema = z.object({
  name: z.string().min(1).max(100),
  cookies: z.record(z.string(), z.string().max(4096)).optional(),
  headers: z.record(z.string(), z.string().max(4096)).optional(),
  login_fields: z.record(z.string(), z.string().max(4096)).optional(),
});

const scanAuthSchema = z.object({
  enabled: z.boolean(),
  login_url: z.string().max(2000).nullish(),
  login_method: z.enum(["GET", "POST"]).optional(),
  authenticated_marker: z.string().max(500).nullish(),
  identities: z.array(authIdentitySchema).max(8),
});

const startScanSchema = z.object({
  clientId: z.string().min(1),
  siteId: z.string().min(1).optional(),
  target: z.string().min(1).max(2000),
  testType: z.string().min(1).max(100).default("penetration_test"),
  // Optional: the test account this scan signs in with. It goes to Athena-Backend with
  // the launch and from there to the engine; it is stored, logged and answered nowhere
  // here. A backend that knows no such scan would drop it, so the start is refused then.
  auth: scanAuthSchema.optional(),
  /**
   * The person's consent to the scan, affirmed on the page (decision 10):
   * Athena-Backend refuses a launch without it, and so does this route, before
   * anything is sent. Never defaulted.
   */
  consent: z.boolean().optional(),
  /**
   * The address the backend e-mails the report to, only when the person opted
   * in on the page (decision 10): absent or empty, none is sent, and the backend
   * never defaults one.
   */
  recipientEmail: z.string().trim().email().max(254).or(z.literal("")).nullish(),
  /** What this scan may do of its own, where it differs from the Permissions page. The backend says whether this person may. */
  permissions: ownPermissionsSchema.optional(),
});

/**
 * Why a scan or a retest is not started where the AI Control page has its kind of testing
 * switched off; null where it is on. No settings stored yet reads as the page draws it: the
 * defaults.
 */
function systemOff(control: { activeSystems: string[] | null } | null | undefined, testType: string, what: "scan" | "retest") {
  const system = systemOfScan(testType);
  const active = control ? control.activeSystems ?? [] : DEFAULT_ACTIVE_SYSTEMS;
  if (active.includes(system)) return null;
  const label = AI_SYSTEMS.find((one) => one.id === system)!.label;
  return {
    error: `${label} is switched off on the AI Control page, so this ${what} was not started. Switch it on there to start it.`,
    reason: "system_off",
    system,
  };
}

/** The backend's own sentence for a launch without consent (athena-backend pentest/views.py), quoted as it is. */
const CONSENT_REQUIRED = "User consent required. Include 'consent': true.";
/** A start that signs in, at a backend from before it could: refused here, not run signed out. */
export const AUTH_NOT_CARRIED =
  "This version of Athena-Backend starts no scan that signs in: the account would be dropped and the scan would run " +
  "signed out. Nothing was sent.";

/** How long a client's testing window runs when the person set none: 90 days from the first launch (decision 2). */
const DEFAULT_TESTING_WINDOW_MS = 90 * 24 * 60 * 60_000;

/** The name the client's backend engagement is created under (plan, section 1 Q3). */
function engagementNameFor(client: { id: string; name: string; company: string }): string {
  return `${client.company} — ${client.name} [dashboard client ${client.id}]`;
}

/**
 * The backend's answer to a call that is not a launch -- a refusal in its own
 * words, a sign-in it does not have, or the backend not there -- as the page is
 * answered. A 503 is a fact about the deployment, never a 401: a 401 would send
 * the browser to this console's sign-in screen, away from the kill switch.
 */
function refuseForBackend(res: Response, cause: unknown, what: string, launch = true): boolean {
  const nothingStarted = launch ? " Nothing was started." : "";
  if (cause instanceof ControlPlaneSignInRequired) {
    res.status(503).json({ error: `${what} needs your Athena-Backend sign-in: ${cause.message}.${nothingStarted}`, reason: cause.code, code: cause.code });
    return true;
  }
  if (cause instanceof ControlPlaneRefused || cause instanceof backendScans.BackendRefused) {
    // The backend's refusal is the governance answer: its words, its status.
    res.status(cause.status).json({ error: cause.message, reason: "backend_refused", backendStatus: cause.status });
    return true;
  }
  if (cause instanceof ControlPlaneUnavailable) {
    res.status(503).json({
      error: `${what} could not be done: Athena-Backend, the governance gate every scan starts through, could not be reached ` +
        `(${cause.message}).${nothingStarted}`,
      reason: "backend_unavailable",
    });
    return true;
  }
  return false;
}

/**
 * The backend's answer to a READ of its record that could not be made, as the
 * page is answered: "could not be read", with the reason -- never as empty,
 * never as "none". A sign-in the person has not got is 503 with its code (never
 * 401, which would send the browser to this console's sign-in, away from the
 * kill switch); the backend's refusal is its status and its words; a backend
 * not there is 503.
 */
function refuseRecordRead(res: Response, cause: unknown, what: string): boolean {
  if (cause instanceof ControlPlaneSignInRequired) {
    res.status(503).json({
      error: `${what} could not be read: it needs your Athena-Backend sign-in (${cause.message})`,
      reason: cause.code, code: cause.code, couldNotBeRead: true,
    });
    return true;
  }
  if (cause instanceof ControlPlaneRefused || cause instanceof backendScans.BackendRefused) {
    res.status(cause.status).json({
      error: `${what} could not be read: Athena-Backend refused it (${cause.message})`,
      reason: "backend_refused", backendStatus: cause.status, couldNotBeRead: true,
    });
    return true;
  }
  if (cause instanceof ControlPlaneUnavailable) {
    res.status(503).json({ error: `${what} could not be read: ${cause.message}`, reason: "backend_unavailable", couldNotBeRead: true });
    return true;
  }
  return false;
}

/** A part of the record that could not be read, in words, for an answer whose other parts were: never null rows. */
function unreadBecause(cause: unknown): string {
  return `could not be read: ${causeOf(cause)}`;
}

/**
 * The client's backend engagement: created as the person the first time a
 * scan starts for the client (decision 2) -- running, scoped to every host of
 * the client's sites, with the client's testing window, or 90 days from now
 * when none is set, which is then recorded on the client -- and WIDENED by
 * PATCH when a site was added since. Never narrowed, and never re-dated, here:
 * both are a person's acts in the client's settings. An engagement the person
 * cannot see any more is the backend's refusal (ControlPlaneRefused), verbatim.
 */
async function ensureEngagement(
  client: { id: string; name: string; company: string; backendEngagementId: number | null; testingWindowStart: Date | null; testingWindowEnd: Date | null },
  hosts: string[],
): Promise<{ engagement: backendScans.BackendEngagement; created: boolean; widenedBy: string[] }> {
  if (client.backendEngagementId === null) {
    const start = client.testingWindowStart ?? new Date();
    const end = client.testingWindowEnd ?? new Date(start.getTime() + DEFAULT_TESTING_WINDOW_MS);
    const engagement = await backendScans.createEngagement({
      name: engagementNameFor(client), clientName: client.company, scopeHosts: hosts, testingWindowStart: start, testingWindowEnd: end,
    });
    // The engagement exists at the backend now; what this records is which one,
    // and the window it was given. A write that fails is the caller's 500, and
    // the next launch -- finding no id -- would create a second engagement: said
    // in the log, so an operator can set the id by hand rather than scan twice.
    try {
      await storage.updateClient(client.id, { backendEngagementId: engagement.id, testingWindowStart: start, testingWindowEnd: end });
    } catch (cause) {
      console.error(logLine(`[scan] backend engagement #${engagement.id} was created for client ${client.id} but could not be recorded on it: ${causeOf(cause)}`));
      throw cause;
    }
    return { engagement, created: true, widenedBy: [] };
  }
  const existing = await backendScans.getEngagement(client.backendEngagementId);
  const missing = hosts.filter((host) => !existing.scopeHosts.includes(host));
  if (missing.length === 0) return { engagement: existing, created: false, widenedBy: [] };
  const widened = await backendScans.patchEngagement(existing, { scopeHosts: [...existing.scopeHosts, ...missing] });
  return { engagement: widened, created: false, widenedBy: missing };
}

/**
 * The hosts taken out of each client since this server started, until one is added again. A scan's start
 * names the client's sites in its engagement: one whose row could not be deleted, or not yet, must not be
 * authorised again by that.
 */
const takenOut = new Map<string, Set<string>>();

/** The backend's refusal of a launch outside the engagement's window: the person renews it in the client's settings. */
const OUTSIDE_WINDOW = /outside its authorised testing window/;
const RENEW_WINDOW = "Renew the testing window in the client's settings.";

/** How far back the backend's list is searched for a launch whose answer was lost. */
const ADOPT_WITHIN_MS = 10 * 60_000;

/**
 * A launch whose answer was lost may have made a scan at the backend. Its own
 * list is read once, as the person, for a scan of this target, under this
 * engagement, made in the last ADOPT_WITHIN_MS and recorded by no row here; its
 * detail is read for the run it names. Null when none fits, or the backend
 * cannot be read: the caller then says the outcome is not known. (A row of the
 * list that could not be read is never taken for the one.)
 */
async function adoptLostLaunch(target: string, engagementId: number): Promise<backendScans.LaunchAnswer | null> {
  let rows: backendScans.BackendScanListRow[];
  try {
    ({ rows } = await backendScans.listScans());
  } catch {
    return null;
  }
  const since = Date.now() - ADOPT_WITHIN_MS;
  const known = new Set(
    (await storage.getAllTests().catch(() => [] as Test[])).map((one) => backendScanIdOf(one.findings)).filter((id): id is string => id !== null),
  );
  const candidates = rows.filter((row) => row.targetUrl === target && !known.has(row.uuid)
    && (row.createdAt === null || Date.parse(row.createdAt) >= since) && row.status !== "failed");
  for (const candidate of candidates) {
    let record: backendScans.BackendScanRecord;
    try {
      record = await backendScans.readScan(candidate.uuid);
    } catch {
      continue;
    }
    if (record.engagement?.id !== null && record.engagement?.id !== undefined && record.engagement.id !== engagementId) continue;
    const engineRunId = record.engineRunId;
    const stopId = stopIdFrom(record.raw.engine_run_id);
    if (record.status === "completed") {
      return { answer: "completed", scanId: record.uuid, result: record.engineResponse ?? {}, engineRunId, stopId, replayed: false };
    }
    // A pending scan the engine has not named a run for yet is not adopted: a
    // row with no run id could be neither polled nor stopped from here. The
    // press, sent again with its key, is answered from the backend's record
    // once the engine has named the run.
    if ((record.status === "pending" || record.status === "unknown") && stopId !== null) {
      return {
        answer: "pending", scanId: record.uuid, engineRunId, stopId,
        detail: "adopted from the backend's list: the launch's own answer was lost", statusUrl: null, collectUrl: null, replayed: false,
      };
    }
  }
  return null;
}

/**
 * The severity counts, taken from the findings the engine returned.
 *
 * Counted here rather than accepted from anywhere: these numbers are what a
 * client reads on a report, and the only honest source for them is the list
 * of findings they claim to summarise.
 *
 * The severity is the worst counted one -- or "info" when every result was
 * rated info. It used to be null then, beside a total of N, which is how a
 * record says "N results, severity never recorded": the screens drew a scan
 * whose every result the engine rated info as "Not rated" and listed it among
 * the highest risks.
 *
 * Each result's severity is read as every other reader reads it (shared/
 * latest-scans.ts ratingOf: any case, surrounding space trimmed). Read here by
 * lower-casing alone, a result the engine sent as " high" was counted as no
 * band, the record's severity was left null -- "recorded with no severity" --
 * while readScan read the same result as rated high.
 */
function countSeverities(findings: unknown[]): {
  vulnerabilitiesFound: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  severity: string | null;
} {
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  let total = 0;
  let info = 0;
  for (const finding of findings) {
    if (!finding || typeof finding !== "object") continue;
    const entry = finding as Record<string, unknown>;
    // The engine marks its own diagnostics `internal`. They are worth showing
    // and they are not vulnerabilities, so they are not counted as any. Any
    // truthy mark is one, as athena-engine's `engine/utils/scoring.py` reads it
    // (`if item.get("internal"):`), and as both scan screens list it.
    if (isEngineInternal(entry.internal)) continue;
    total += 1;
    const rating = ratingOf(entry.severity);
    if (rating === "info") info += 1;
    else if (rating !== null) counts[rating] += 1;
  }
  const worst = counts.critical ? "critical"
    : counts.high ? "high"
    : counts.medium ? "medium"
    : counts.low ? "low"
    : total > 0 && info === total ? "info"
    : null;
  return {
    vulnerabilitiesFound: total,
    criticalCount: counts.critical,
    highCount: counts.high,
    mediumCount: counts.medium,
    lowCount: counts.low,
    severity: worst,
  };
}

/** The engine run a test records, or null when it names none (shared/engine-record.ts). */
function runIdOf(test: { findings: unknown }): string | null {
  return engineRunIdOf(test.findings);
}

/** The fields of a finding the scan screens print as text. */
const RESULT_TEXT_FIELDS = ["type", "message", "details", "severity"] as const;

/**
 * Whether one of a run's results is a finding a screen can read: a record whose
 * text fields are text, or absent (null is absent). The screens print them as
 * they are, and a `message` that is an object threw "Objects are not valid as a
 * React child" and blanked the whole page.
 */
function isResultRow(row: unknown): boolean {
  if (row === null || typeof row !== "object" || Array.isArray(row)) return false;
  const entry = row as Record<string, unknown>;
  return RESULT_TEXT_FIELDS.every(
    (field) => entry[field] === undefined || entry[field] === null || typeof entry[field] === "string",
  );
}

/**
 * A run's results, when every one can be shown; null when they cannot be read:
 * not a list, or with a row that is not a readable finding. One row that cannot
 * be shown makes the list unread, said to be so, and never a shorter list.
 */
function readableResults(results: unknown): unknown[] | null {
  return Array.isArray(results) && results.every(isResultRow) ? results : null;
}

/**
 * Engine run states after which nothing more happens -- and NOT_KNOWN_STATUS,
 * a person's record that the engine does not know the run (shared/engine-record.ts),
 * read as an end here: no Stop is offered for it, a delete sends it no stop,
 * and Max Concurrent Tests does not count it. The kill switch still sends it
 * one by its id (sweptStopIdOf).
 */
const FINISHED_RUN_STATES = new Set(["completed", "aborted", "failed", "refused", NOT_KNOWN_STATUS]);

/** What a finished run whose results could not be read records as its counts: none, read as "not recorded". */
const UNREAD_COUNTS = {
  severity: null, vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0,
} as const;

/**
 * When the engine's 404 to a row's reads ("No such scan run") STANDS: after
 * `reads` reads in a row so answered, over at least `floorMs`. One 404 is an
 * engine that restarted, or a registry not yet caught up; a run of them, over
 * half a minute, is a run the engine does not have under this id -- it ended
 * and was forgotten, never ran, or runs under another id. What follows differs
 * by row, and neither writes a status: the engine has not said the run ended.
 *   - A hybrid row (a scan started through Athena-Backend, whose key launched
 *     the run): a run this dashboard's key cannot read (decision 7). Its record
 *     is asked for (the collect watch starts, WatchStart `run_not_readable`),
 *     and the record's end, when it comes, ends the row.
 *   - A legacy row (a scan this dashboard dispatched to the engine itself): the
 *     answer says so (`engineKnowsRun: false`, `notKnown`), and the row carries
 *     the reading (`findings.notKnown`, shared/engine-record.ts NotKnownMark),
 *     written at most every `persistEveryMs` and never awaited. Its end is a
 *     person's act (POST /api/scans/:testId/record-not-known), never this.
 * Any read the engine answers lets the count and the reading go. Exported for
 * tests, which shorten these.
 *
 * SAFETY: the count is memory, read and written synchronously on the status
 * read's path only, and the reading's write is never awaited; no stop reads
 * either, waits on either, or is offered or refused by either.
 */
export const notKnown = { reads: 5, floorMs: 30_000, persistEveryMs: 60_000 };

/** The 404s in a row a row's reads of its run have met: in memory, let go by any other answer. */
interface RunNotKnownCount {
  reads: number;
  /** When the first of these reads was answered 404 (ms since the epoch). */
  since: number;
  /** The engine's words, from the latest 404. */
  said: string;
  /** When the row's reading was last written (ms since the epoch); null while it was not. */
  markedAt?: number | null;
}
const runNotKnownCounts = new Map<string, RunNotKnownCount>();
/** The most rows counted at once; past it the oldest count is let go (a row read, ended or deleted is let go at once). */
const RUN_NOT_KNOWN_ROWS_CAP = 10_000;

/** One more read of `testId`'s run answered 404: the count so far, and whether it now stands (notKnown). */
function countRunNotKnown(testId: string, said: string, now = Date.now()): RunNotKnownCount & { standing: boolean } {
  let count = runNotKnownCounts.get(testId);
  if (!count) {
    if (runNotKnownCounts.size >= RUN_NOT_KNOWN_ROWS_CAP) {
      const oldest = runNotKnownCounts.keys().next().value;
      if (oldest !== undefined) runNotKnownCounts.delete(oldest);
    }
    count = { reads: 0, since: now, said };
    runNotKnownCounts.set(testId, count);
  }
  count.reads += 1;
  count.said = said;
  return { ...count, standing: count.reads >= notKnown.reads && now - count.since >= notKnown.floorMs };
}

/** The run was read, the engine answered anything but a 404, the row ended or is gone: its count starts over. */
function forgetRunNotKnown(testId: string): void {
  runNotKnownCounts.delete(testId);
}

/** A standing count as the row's reading (shared/engine-record.ts NotKnownMark). */
function notKnownMark(count: RunNotKnownCount, now = Date.now()): NotKnownMark {
  return { since: new Date(count.since).toISOString(), reads: count.reads, lastReadAt: new Date(now).toISOString(), said: count.said };
}

/**
 * Write a legacy row's reading of a run the engine does not know -- at most
 * once every notKnown.persistEveryMs -- WITHOUT being awaited: the status read
 * answers from memory whatever this write does. Written onto the row as it is
 * now, and only while the count still stands and the row is not at an end: a
 * read the engine answered meanwhile has let the count go, and its reading is
 * not written back. A write that fails is said on the console and changes
 * nothing else.
 */
function markRunNotKnown(testId: string, now = Date.now()): void {
  const count = runNotKnownCounts.get(testId);
  if (!count || (count.markedAt != null && now - count.markedAt < notKnown.persistEveryMs)) return;
  count.markedAt = now;
  void (async () => {
    // Onto the row as it is when the write lands (updateTestWith): another
    // writer's part of its findings written meanwhile stays.
    await storage.updateTestWith(testId, (latest) => {
      if (FINISHED_RUN_STATES.has(latest.status) || runNotKnownCounts.get(testId) !== count) return null;
      const findings = (latest.findings ?? {}) as Record<string, unknown>;
      return { findings: { ...findings, [NOT_KNOWN_KEY]: notKnownMark(count, now) } };
    });
  })().catch((cause) => {
    // Tried again on the next standing read.
    if (runNotKnownCounts.get(testId) === count) count.markedAt = null;
    console.error(logLine(`[scans] the reading that the engine does not know the run of test ${testId} could not be written: ${causeOf(cause)}`));
  });
}

/** Said of an engine scan the engine accepted without a run id, read before it is recorded as completed. */
const NO_RUN_ID_TO_ASK = "the engine accepted this scan without a run id, so the engine cannot be asked about it";

/**
 * Said when such a scan's own Stop is sent: nothing names it to the engine. The
 * kill switch reaches it only if the engine lists it by a run id; a run listed
 * with none is stopped by a failsafe, which stops the engine itself.
 */
const NO_RUN_ID_TO_STOP =
  "the engine accepted this scan without a run id, so its own stop has nothing to name it by; " +
  "the kill switch sends a stop to every run the engine lists by a run id, and a run it lists with none " +
  "cannot be stopped from here: pause, stand down or terminate the engine from the Failsafe console";

/** What one stop sent to the engine came to. */
interface ScanStop {
  testId: string;
  runId: string;
  target: string | null;
  /** A retest's run, of that test: a client's delete stops those too. */
  retest?: true;
  /** True only when the engine answered the stop 2xx: it accepted it, or -- with `answerUnread` -- its answer was not read. */
  stopped: boolean;
  /** The engine answered "not running": the run had already ended, and nothing was stopped. `stopped` is false. */
  alreadyFinished?: boolean;
  /** Stop sent, answer unread: the 2xx was read and the rest of the answer was not. Never counted as accepted. */
  answerUnread?: boolean;
  /** With `answerUnread`: the answer was too large to read, twice (StopOutcome.outcomeUnknown). */
  outcomeUnknown?: boolean;
  /** The engine answered "No such scan run" (StopOutcome.unknownRun). `stopped` is false. */
  unknownRun?: boolean;
  /** With `unknownRun`: no end, the run may still be running (StopOutcome.namedOnly). */
  namedOnly?: boolean;
  /** The engine has the stop and it is not in force yet (StopOutcome.notInForce). `stopped` is false. */
  notInForce?: boolean;
  /** Nobody answered it, or not that it was taken: it is owed, and this server sends it again (sendStop). */
  sentAgain?: boolean;
  /** Why not, in the engine's or the network's words; empty when stopped. */
  detail: string;
}

/** A cause, as the sentence a page can show. */
function causeOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/**
 * A line for the console, whose engine-supplied parts (run ids, the engine's
 * words) cannot forge another: every control character -- a newline, a
 * carriage return, an escape, and U+2028/U+2029 -- is written as its escape
 * (\n, \u001b), so one line is always one line.
 */
function logLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, (c) =>
    c === "\n" ? "\\n" : c === "\r" ? "\\r" : c === "\t" ? "\\t" : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/**
 * The id the kill switch stops a test's unfinished run by (shared/engine-record.ts
 * stopIdFrom): its run id, or a non-empty id blank after trimming, which no
 * screen offers a Stop for but a stop still reaches exactly. null otherwise.
 */
function unfinishedStopIdOf(test: { findings: unknown; status: string }): string | null {
  const stopId = stopIdOf(test);
  return stopId !== null && !FINISHED_RUN_STATES.has(test.status) ? stopId : null;
}

/**
 * The id a stop can address a test's engine run by exactly: its run id, or, for
 * an engine scan, a non-empty id blank after trimming (shared/engine-record.ts
 * stopIdFrom). Every stop -- the kill switch, a delete, the abort route -- is
 * sent by this, so none is sent fewer times than a stop can reach; only what a
 * screen offers (a Stop, or the failsafe panel) goes by the run id alone.
 */
function stopIdOf(test: { findings: unknown }): string | null {
  return runIdOf(test) ?? (isEngineRecord(test.findings) ? engineStopIdOf(test.findings) : null);
}

/** The run of a test whose engine run may still be running, or null. */
function unfinishedRunOf(test: { findings: unknown; status: string }): string | null {
  const runId = runIdOf(test);
  return runId !== null && !FINISHED_RUN_STATES.has(test.status) ? runId : null;
}

/** A record counted against Max Concurrent Tests that no stop can name, as the refusal names it. */
interface UnnamedRecord { testId: string; target: string | null }

/**
 * Why a scan was not started at Max Concurrent Tests, and what can stop each
 * run counted against it. A run with a run id is stopped by its Stop, where
 * this app recorded it, or by the kill switch. So is a run the engine lists
 * with no run id that this app recorded with one (`recordedById`): its Stop
 * names it by the recorded id. A run with none is stopped by neither -- no stop
 * can name it -- only by a failsafe, which stops the engine itself. "Stop one"
 * was said over runs no Stop could reach, and "no Stop can name it" over a run
 * whose own Stop worked.
 *
 * Counted from the recorded rows (the engine's list could not be read), a scan
 * with no run id stays recorded as running after the engine has stopped it:
 * this app cannot ask the engine about it. A failsafe stops the engine, not
 * the count. So the refusal names each such record (`unnamedRecords`), and says
 * that deleting it frees its place.
 */
function concurrencyRefusal(
  { running, unnamed, limit, unlisted, recordedById = 0, unnamedRecords = [] }: {
    running: number; unnamed: number; limit: number; unlisted: string | null;
    recordedById?: number; unnamedRecords?: UnnamedRecord[];
  },
): string {
  const named = running - unnamed;
  const counted = `${running} engine scan${running === 1 ? " is" : "s are"} ` +
    (unlisted === null
      ? "running"
      : `recorded as running (the engine's list of live runs could not be read: ${unlisted})`) +
    `, and Max Concurrent Tests on the AI Control page is ${limit}, so this scan was not started.` +
    (recordedById > 0
      ? ` ${recordedById} of them ${recordedById === 1 ? "is" : "are"} listed by the engine with no run id but ` +
        `recorded here with one, and ${recordedById === 1 ? "its" : "their"} Stop names ` +
        `${recordedById === 1 ? "it" : "them"} by that id.`
      : "");
  const byStop = "with its Stop where this app recorded it, or with the kill switch on the AI Control page";
  const byFailsafe = "pause, stand down or terminate the engine from the Failsafe console";
  const n = unnamedRecords.length;
  const stale = n === 0 ? "" :
    ` This app cannot ask the engine about a scan with no run id, so its record stays running after the engine ` +
    `has stopped it, and a failsafe stops the engine but does not clear the record. If ` +
    `${n === 1 ? "it has" : "they have"} stopped, delete ${n === 1 ? "its record" : "their records"} on the Tests ` +
    `screen to free ${n === 1 ? "its place" : "their places"}: ` +
    `${unnamedRecords.map((one) => `${one.target ?? "a scan with no target"} (test ${one.testId})`).join(", ")}.`;
  if (unnamed === 0) return `${counted} Stop one -- ${byStop} -- or raise the limit, to start another.${stale}`;
  const them = (k: number) => (k === 1 ? "it" : "them");
  const noId = (k: number) => `no run id, so no Stop and no kill switch can name ${them(k)}: to stop ` +
    `${k === 1 ? "it" : "one"}, ${byFailsafe}`;
  if (named === 0) {
    return `${counted} ${running === 1 ? "It has" : "They have"} ${noId(running)}.${stale} ` +
      "Or raise the limit, to start another.";
  }
  return `${counted} ${named} of them ${named === 1 ? "has" : "have"} a run id: stop ${named === 1 ? "it" : "one"} ${byStop}. ` +
    `${unnamed} ${unnamed === 1 ? "has" : "have"} ${noId(unnamed)}.${stale} Or raise the limit, to start another.`;
}

/** What one stop came to, before anything about it is written. */
interface StopOutcome {
  /** Why it is not sent again though nothing was stopped: the engine refused the stop itself, or there is no engine to send it to. */
  notSentAgain?: string;
  /** True only when the engine took the stop: it is stopping the run. */
  stopped: boolean;
  /**
   * The engine answered "not running": the run had ended before the stop
   * arrived, and nothing was stopped -- `stopped` is false, and it is said and
   * logged as not running, never as stopped or accepted.
   */
  alreadyFinished?: boolean;
  /**
   * The engine answered the stop 2xx, but the rest of its answer -- whether it
   * was stopping the run, or had found it already ended -- was not read
   * within engineTimeouts.abortBodyMs: "stop sent, answer unread". `stopped`
   * is true (the 2xx is all that was read), and it is never counted, logged
   * or noted as accepted.
   */
  answerUnread?: boolean;
  /**
   * With `answerUnread`: the rest of the answer was larger than this dashboard
   * reads, and the stop sent once more did not settle it (engine.abortRun): what
   * came of the stop is not known, so no delete takes its run to have ended.
   */
  outcomeUnknown?: boolean;
  /**
   * The engine answered 404 "No such scan run": it does not know the run --
   * it has ended and been forgotten, or never ran. `stopped` is false: nothing
   * was stopped, and it is said as that, never as a stop taken or refused.
   */
  unknownRun?: boolean;
  /**
   * With `unknownRun`: the id the engine does not know was named by an answer
   * this dashboard did not read (a start's unread 2xx, stalled 2xx, or 5xx
   * naming a run by its body's `run_id` or its X-Run-Id), never issued by the
   * engine in an answer that was read. Its 404 proves only that the named id
   * is not a run the engine has: the run that start began may be live under
   * another id. So it is never an end -- the run may still be running
   * (mayRunAfter), its Stop is kept, and it is said as exactly that
   * (UNKNOWN_NAMED_RUN), never "ended or never ran".
   */
  namedOnly?: boolean;
  /**
   * The engine has the stop and says it is not in force yet: the process that
   * answered does not hold the run, and the write that stops it has not
   * completed. `stopped` is false -- the run may still be running (mayRunAfter)
   * -- and it is said as exactly that, never as a stop taken or refused.
   */
  notInForce?: boolean;
  /** What the engine said of when it took the stop into force, by its own clock; absent when its answer said nothing of it. */
  acceptance?: StopAcceptance;
  /** Why not, in the engine's or the network's words; for an ended run, that it had ended; for a stop whose answer's body never arrived, that. */
  detail: string;
}

/** A stop the engine took, as far as its answer was read: never one whose answer was not read. */
const acceptedStop = (outcome: { stopped: boolean; answerUnread?: boolean }): boolean =>
  outcome.stopped && outcome.answerUnread !== true;

/** How many of the stops sent were answered 2xx with the rest of the answer unread; "" for none. */
function unreadSentence(stops: Array<{ answerUnread?: boolean }>): string {
  const unread = stops.filter((one) => one.answerUnread === true).length;
  return unread === 0 ? "" : ` ${unread} other run${unread === 1 ? " was" : "s were"} sent a stop whose answer was not read ` +
    "(stop sent, answer unread): whether the engine is stopping " + (unread === 1 ? "it" : "them") + " is not known.";
}

/** Whether a stop leaves its run not running: the engine took it, or the run had already ended. */
const notRunningAfter = (outcome: { stopped: boolean; alreadyFinished?: boolean }): boolean =>
  outcome.stopped || outcome.alreadyFinished === true;

const SENT_AGAIN = "The stop is owed: this server sends it again until the engine answers";
/** What else is said of a stop the engine did not accept: that it is sent again, or why it is not. */
const furtherOf = ({ notSentAgain }: StopOutcome, { sentAgain }: { sentAgain?: boolean }): string =>
  (sentAgain ? `. ${SENT_AGAIN}` : notSentAgain !== undefined ? `. It is not sent again: ${notSentAgain}` : "");
const ALREADY_FINISHED = "already finished: the engine answered that the run was no longer running, so there was nothing to stop";
const UNKNOWN_RUN = "the engine does not know this run -- it has ended or never ran -- so there was nothing to stop";
/** A 404 "No such scan run" to a stop for a run an unread answer named (StopOutcome.namedOnly): no end, and said as none. */
const UNKNOWN_AND_UNRECORDED = "the engine does not know a run of this id, and this console has no record of it, so whether it has ended is not known";
const UNKNOWN_NAMED_RUN = "the engine does not know the run this answer named; a run it started may still be running under " +
  "another id -- the kill switch or a failsafe pause stops it";
/**
 * The same 404 answered to the kill switch's stop, once the engine's own list
 * of live runs was read and every run on it was sent a stop: a run that start
 * began under another id was on that list, and its stop is reported with it.
 */
const KILL_SWITCH_SWEPT = "the kill switch sent a stop to every run the engine listed as live, where a run that start began " +
  "under another id would be";
const UNKNOWN_NAMED_RUN_SWEPT = `the engine does not know the run an answer this dashboard did not read had named; ${KILL_SWITCH_SWEPT}`;
/**
 * The refusals of a person's act recording a run as not known to the engine
 * (POST /api/scans/:testId/record-not-known): the engine took its stop, or
 * answered that the run had ended; the row is a hybrid one; the engine gave it
 * no run id to ask by.
 */
const ENGINE_KNOWS_THIS_RUN = "the engine knows this run; its own end will be read";
const HYBRID_END_IS_THE_RECORDS = "this scan was started through Athena-Backend, so its end is the backend's record of it, " +
  "which is read when the backend collects it; it is not recorded here";
const NO_RUN_ID_TO_RECORD = "the engine accepted this scan without a run id, so it cannot be asked whether it knows the run; " +
  "pause, stand down or terminate the engine from the Failsafe console";
/** How a verdict that came after a stop whose answer was not read is marked: never "despite a stop request". */
const AFTER_UNREAD_STOP = "Completed after a stop whose answer was not read";
const ANSWER_UNREAD =
  "the engine answered the stop 2xx, but the rest of its answer did not arrive in time, so whether it stopped the run " +
  "or found it already ended was not read";

/** A stop's outcome from the engine's answer to it. */
function outcomeOf(outcome: engine.AbortOutcome): StopOutcome {
  const acceptance = outcome.acceptance ? { acceptance: outcome.acceptance } : {};
  if (outcome.alreadyFinished) return { stopped: false, alreadyFinished: true, detail: ALREADY_FINISHED, ...acceptance };
  if (outcome.unknownRun) return { stopped: false, unknownRun: true, detail: UNKNOWN_RUN };
  if (outcome.notInForce) return { stopped: false, notInForce: true, detail: notInForceDetail(outcome.notInForce.why), ...acceptance };
  if (!outcome.accepted) {
    return {
      stopped: false, detail: "the engine did not accept the stop; the scan may still be running",
      ...(outcome.refusedWith === undefined ? {} : { notSentAgain: `the engine refused it (${outcome.refusedWith}) and would refuse it again` }),
    };
  }
  if (outcome.answerTooLarge !== undefined) {
    return {
      stopped: true, answerUnread: true, outcomeUnknown: true, ...acceptance,
      detail: `${outcome.answerTooLarge}. Whether the run is stopping, had ended, or is still going is not known`,
    };
  }
  if (outcome.answerUnread) return { stopped: true, answerUnread: true, detail: ANSWER_UNREAD, ...acceptance };
  return { stopped: true, detail: "", ...acceptance };
}

/**
 * A stop's outcome for a run an answer this dashboard did not read named:
 * the engine's "No such scan run" is no end there (StopOutcome.namedOnly).
 * Every other outcome is as the engine answered it.
 */
function namedByUnreadAnswer(stop: StopOutcome): StopOutcome {
  return stop.unknownRun === true ? { stopped: false, unknownRun: true, namedOnly: true, detail: UNKNOWN_NAMED_RUN } : stop;
}

/** A 404 "No such scan run" to a stop for a run this dashboard's engine key could never read (`stop: "backend"`): no end. */
const UNKNOWN_TO_THIS_KEY = "the engine answered \"No such scan run\" to this dashboard's engine key, which could not read " +
  "this run (Athena-Backend started it with its own key), so that is no end and it may still be running -- " +
  "Athena-Backend's Stop on the scan's record reaches it, and so do the failsafes";

/**
 * A scan's stop outcome, by the row it was sent for: the retest Stop's rule.
 * The engine's "No such scan run" ends the run where that is definite -- the
 * row's run id is one the engine gave this dashboard's key in an answer that
 * was read, as a watched retest's id is. It does not for a row whose run this
 * key could never read (`stop: "backend"`, shared/engine-record.ts
 * stoppedOnlyAtBackend): there the 404 says only that this key cannot see the
 * run, which may still be running, and it is said as a stop that did not take.
 * Every other outcome is as the engine answered it.
 */
function scanStopOutcome(findings: unknown, stop: StopOutcome): StopOutcome {
  return stop.unknownRun === true && stoppedOnlyAtBackend(findings) ? { stopped: false, detail: UNKNOWN_TO_THIS_KEY } : stop;
}

/** A 404 "No such scan run" from an engine that is not the one the run was started at: no end. */
const UNKNOWN_AT_THIS_ADDRESS = "the engine at the address set now does not know this run, which was at another address, so that is no end";

/** What the engine answered to the stop of a run whose record here goes or never was, by what is kept with it (AboutRun). */
function readAs(about: AboutRun, stop: StopOutcome): StopOutcome {
  if (stop.unknownRun !== true) return stop;
  if (about.at !== null && about.at !== engine.addressMark()) return { stopped: false, detail: UNKNOWN_AT_THIS_ADDRESS };
  return about.unknown === "ended" ? stop : about.unknown === "named_only" ? namedByUnreadAnswer(stop) : { stopped: false, detail: UNKNOWN_TO_THIS_KEY };
}

/** A mark of Athena-Backend's address as it is set now. */
const backendMark = (): string | null => engine.markOf(controlPlaneAddress());

/** What is kept with the stop of a scan whose row goes; `at` the backend for its own Stop. */
function aboutScan(why: AboutRun["why"], test: { id: string; findings: unknown }, at = markOfRow(test.findings) ?? engine.addressMark()): AboutRun {
  const target = (test.findings as { target?: unknown } | null)?.target;
  return { why, at, testId: test.id, target: typeof target === "string" ? target : null, retest: false, unknown: stoppedOnlyAtBackend(test.findings) ? "not_this_key" : "ended" };
}
/** The mark of the engine a scan was started at, as its row keeps it; null for a row that keeps none. */
const markOfRow = (findings: unknown): string | null => {
  const mark = (findings as { engineMark?: unknown } | null)?.engineMark;
  return typeof mark === "string" ? mark : null;
};

/**
 * Send one run the abort its own Stop sends. Reads and writes nothing here.
 * `written`: called once the stop's request has been written (engine.abortRun).
 */
async function sendAbort(runId: string, written?: () => void): Promise<StopOutcome> {
  try {
    return outcomeOf(await engine.abortRun(runId, written));
  } catch (cause) {
    return unsentOf(cause);
  }
}

/** A stop that got no answer, or that had nowhere to go: nothing is owed to an engine this console has no address of. */
const unsentOf = (cause: unknown): StopOutcome => (
  { stopped: false, detail: causeOf(cause), ...(cause instanceof engine.EngineNotConfigured ? { notSentAgain: "this console has no engine to send it to" } : {}) });

/** Who a stop was sent by, read once from the request -- in memory -- before the stop goes. */
type Who = ReturnType<typeof actor>;

/**
 * Settles once a Stop's answer has gone out whole, its last byte included (or
 * its connection closed). The session middleware (express-session) sends all
 * but the last byte of an answer at once and the last byte a turn of the loop
 * later, once its store has noted the session; and better-sqlite3 runs each
 * statement on the loop for as long as the disk takes. So a record written
 * right after res.json held that last byte, and the answer with it, for as
 * long as a slow or stalled disk held the write: with the store held for 3 s,
 * a retest's Stop was answered after 3 s. A Stop's records wait for this.
 */
function answerGone(res: Response): Promise<void> {
  if (res.writableFinished || res.destroyed) return Promise.resolve();
  return new Promise<void>((gone) => {
    res.once("finish", () => gone());
    res.once("close", () => gone());
  });
}

/**
 * Write what a stop came to. Only ever run after the stop was sent -- for the
 * kill switch, after every stop was -- and never awaited by one. A write that
 * failed does not unsend the stop or hide its outcome; it is counted and said.
 */
async function writeStopRecord(
  who: Who,
  run: { runId: string; target: string | null; testId: string | null },
  via: "kill_switch" | "delete" | "start_not_recorded" | "authority_taken" | "stop" | "retest_stop" | "record_not_known",
  outcome: StopOutcome,
  note?: string,
  /** Where an answer this dashboard did not read named the run (engine.RunNamedBy), for a stop sent because of one. */
  namedBy?: engine.RunNamedBy,
): Promise<string | null> {
  try {
    await storage.createActivityLog({
      // A stop whose answer was not read is recorded as sent, its answer
      // unread -- never as aborted.
      // A 404 to a stop for an id an unread answer named is no end: recorded
      // as that (abort_named_run_unknown), never as a run that ended.
      action: outcome.alreadyFinished ? "abort_not_needed"
        : outcome.unknownRun && outcome.namedOnly ? "abort_named_run_unknown"
        : outcome.unknownRun ? "abort_run_unknown"
        // Nor is a stop the engine has and does not have in force yet: its run goes on.
        : outcome.notInForce ? "abort_not_in_force"
        : outcome.answerUnread ? "abort_sent_answer_unread"
          : outcome.stopped ? "aborted" : "abort_failed",
      // Against its test when one records it; against the run when none does.
      entityType: run.testId !== null ? "test" : "engine_run",
      entityId: run.testId ?? run.runId,
      details: {
        runId: run.runId, via,
        ...(run.testId === null ? { target: run.target } : {}),
        ...(outcome.detail ? { detail: outcome.detail } : {}),
        // When the engine says it took the stop into force, by its own clock, or that it states no time.
        ...(outcome.acceptance ? { acceptance: outcome.acceptance } : {}),
        ...(note ? { note } : {}),
        ...(namedBy ? { namedBy } : {}),
      },
      ...who,
    });
    return null;
  } catch (cause) {
    return `the record of the stop sent to run ${run.runId} could not be written: ${causeOf(cause)}`;
  }
}

/**
 * Send one run its stop, and start the write of what came of it. The outcome
 * is returned as soon as the engine has answered: the record is written
 * beside it and never awaited here, so a slow or stalled write holds back no
 * delete's answer and no start's. A record that could not be written is said
 * in the log.
 *
 * Nobody answers it: it is owed, and sent again without any row of the run
 * (keepUntilAnswered, `about`), and what waits for this waits no longer than
 * productStopTiming.answerMs. It is on its way to the record before the row
 * goes. A late answer is recorded as it comes, and ends what is owed.
 */
async function sendStop(req: Request, runId: string, about: AboutRun, note?: string, namedBy?: engine.RunNamedBy): Promise<OwedStop> {
  const who = actor(req);
  const run = { runId, target: about.target, testId: about.testId };
  const sending = sendAbort(runId);
  const kept = (said: StopOutcome) => keptOfStop(readAs(about, said), runId, about.testId === null || about.retest ? undefined : storage.peekTest(about.testId));
  keepUntilAnswered({ ...run, retest: about.retest, about }, presserOf(req), sending.then(kept));
  // The answer to a start that was not recorded says what the engine said in its own words.
  const read = (said: StopOutcome) => (about.why === "start_not_recorded" && about.unknown === "not_this_key" ? said : readAs(about, said));
  void sending.then((said) => {
    if (about.retest) noteHandleStop(runId, namedByUnreadAnswer(said));
    return writeStopRecord(who, run, about.why === "kill_switch_start" || about.why === "client_deleted" ? "kill_switch" : about.why, read(said), note, namedBy);
  }).then((failed) => { if (failed) console.error(logLine(`[stop] ${failed}`)); });
  let late: ReturnType<typeof setTimeout> | undefined;
  const said = await Promise.race([sending, new Promise<StopOutcome>((over) => {
    late = setTimeout(() => over({ stopped: false, detail: `no answer came within ${productStopTiming.answerMs / 1_000} s` }), productStopTiming.answerMs);
  })]);
  clearTimeout(late);
  return { ...read(said), ...(kept(said).state === "not_known" ? { sentAgain: true } : {}) };
}

/** A stop and whether it is owed: nobody answered it, or not that it was taken, and this server sends it again. */
type OwedStop = StopOutcome & { sentAgain?: boolean };

/** Keep a stop the kill switch sent to a run as it started, on no row yet or on none at all. */
function keepStartStop(req: Request, runId: string, about: Omit<AboutRun, "why" | "at">, sent: Promise<StopOutcome>): void {
  const kept: AboutRun = { ...about, why: "kill_switch_start", at: engine.addressMark() };
  keepUntilAnswered({ runId, testId: about.testId, target: about.target, retest: about.retest, about: kept }, presserOf(req),
    sent.then((said) => keptOfStop(readAs(kept, said), runId)));
}

/**
 * Mirror a Stop this dashboard sent the engine into Athena-Backend's record of
 * a hybrid scan (server/backend-scans.ts mirrorStop; decision 6), then record
 * what came of it on the row (`findings.backendMirror`, shared/schema.ts
 * BackendMirrorReading) and in the log (`abort_mirrored` / `abort_mirror_failed`).
 *
 * SAFETY: only ever called AFTER the stop was sent to the engine and its
 * answer went out, and never awaited by anything that answers a stop: a
 * mirror that fails, or takes its full bound, changes no stop's answer and
 * delays none. It presents the failsafe service token and waits on no
 * sign-in, and only when that attempt fails is it sent once more as the
 * person. Nothing is mirrored for a row that names no backend scan (a scan
 * this dashboard dispatched itself), and nothing for a run the engine said
 * had already ended or did not know: nothing was stopped, and the backend's
 * own collector records the run's end. A stop the engine refused IS
 * mirrored: the backend's own stop may reach the run. Never throws.
 */
async function mirrorStopToBackend(
  who: Who, test: { id: string; findings: unknown }, outcome: StopOutcome, via: "stop" | "kill_switch" | "delete" | "authority_taken",
): Promise<void> {
  const backendScanId = backendScanIdOf(test.findings);
  if (backendScanId === null || outcome.alreadyFinished === true) return;
  // "No such scan run" is an end for a run this dashboard's key can read. For a
  // row marked `stop: "backend"` -- the key could never read the run -- it is
  // not: the backend's own stop is what reaches it, so the mirror goes.
  if (outcome.unknownRun === true && !stoppedOnlyAtBackend(test.findings)) return;
  const answered = acceptedStop(outcome) ? "the engine accepted the stop"
    : outcome.answerUnread ? "the engine answered the stop 2xx and the rest of its answer was not read"
      : outcome.notInForce ? outcome.detail
      : `the engine did not accept the stop (${outcome.detail})`;
  await askBackendToStop(who, test, backendScanId, `${STOPPED_BY[via]}: ${answered}`, via);
}

/** What sent a scan its stop, as the backend's record of it says. */
const STOPPED_BY = {
  stop: "the scan's own Stop on the Athena dashboard",
  kill_switch: "the Athena dashboard's kill switch",
  delete: "the scan's deletion on the Athena dashboard, which stops its run first",
  authority_taken: "a site taken out or a testing window closed on the Athena dashboard, which stops its runs",
} as const;

/**
 * Of these scans, whose stops were just sent to the engine, ask Athena-Backend for
 * its own of each that is stopped there too (shared/engine-record.ts
 * stoppedAtBackendToo: this dashboard's key could never read it, it was adopted
 * from the backend's record, or the engine gave no id to stop it by), in the same
 * turn. `asked` takes each: asked once, and not mirrored again after.
 *
 * SAFETY: such a run may be reached by the backend's own stop alone, and a second
 * way to stop waits for no first: asked after the engine had
 * answered, it was held back by an engine that never did for as long as this
 * waits for one. It holds nothing either: called after the engine's stops are on
 * their way, awaited by nothing, and its records are written only once
 * `mayRecord` has settled.
 */
function askTheBackendToo(
  who: Who, tests: Array<{ id: string; findings: unknown }>, asked: Set<string>, via: keyof typeof STOPPED_BY, mayRecord?: Promise<unknown>,
): void {
  for (const test of tests) {
    const backendScanId = stoppedAtBackendToo(test.findings);
    if (backendScanId === null || asked.has(test.id)) continue;
    asked.add(test.id);
    void askBackendToStop(who, test, backendScanId, `${STOPPED_BY[via]}, sent to the engine at the same moment`, via, mayRecord);
  }
}

/**
 * Ask Athena-Backend for its own stop of a scan it launched, record what it
 * said on the row and in the log, and answer with it. Never throws. The
 * reading keeps what the backend said of the run's stop -- carried out, or
 * still owed -- apart from whether it took the request: a stop it owes is not
 * one that has happened. Its records wait for `mayRecord`, when it is given; the
 * answer does not. Where the backend's stop is one of the two a scan has, one that did
 * not arrive is owed, and sent again until the backend answers (keepUntilAnswered).
 */
async function askBackendToStop(
  who: Who, test: { id: string; findings: unknown }, backendScanId: string, reason: string, via: "stop" | "kill_switch" | "delete" | "authority_taken" | "backend_stop",
  mayRecord?: Promise<unknown>,
): Promise<BackendMirrorReading> {
  const asking = backendScans.mirrorStop(backendScanId, reason);
  const keeps = assurance.isConfigured() && (via === "backend_stop" || stoppedAtBackendToo(test.findings) !== null);
  const goes = via === "delete" || via === "authority_taken" ? { about: aboutScan(via, test, backendMark()) } : {};
  if (keeps) keepUntilAnswered({ ...backendRunOf(test, backendScanId), ...goes }, who, asking.then(keptOfMirror), mayRecord);
  const mirror = await asking;
  const reading: BackendMirrorReading = {
    ...readingOfMirror(mirror), ...(keeps && keptOfMirror(mirror).state === "not_known" ? { sentAgain: true } : {}),
  };
  void Promise.resolve(mayRecord).then(() => recordBackendStop(who, test, backendScanId, reason, via, mirror, reading));
  return reading;
}

const readingOfMirror = (mirror: backendScans.MirrorOutcome): BackendMirrorReading => (
  { at: new Date().toISOString(), mirrored: mirror.mirrored, via: mirror.via, detail: mirror.detail, stop: mirror.stop ?? null });

/** Athena-Backend's own stop of a scan, as a stop that is kept until it is answered. */
const backendRunOf = (test: { id: string; findings: unknown } | undefined, backendScanId: string): RunToStop => {
  const target = (test?.findings as { target?: unknown } | null | undefined)?.target;
  return { runId: engineStopIdOf(test?.findings) ?? backendScanId, testId: test?.id ?? null, target: typeof target === "string" ? target : null, retest: false, backendScanId };
};

/** What the backend answered to its own stop, for a stop that is kept: taken is not carried out, and says which it is. */
function keptOfMirror(mirror: backendScans.MirrorOutcome): KeptOutcome {
  if (mirror.mirrored) {
    const words = mirror.stop?.state === "delivered" ? "It carried out its stop."
      : mirror.stop?.state === "owed" ? "It took the stop and still owes it, so the run may still be going."
        : "It took the request, and did not say what came of its stop.";
    return { state: "taken", since: new Date().toISOString(), count: null, notes: [words] };
  }
  return mirror.refused ? { state: "refused", status: mirror.status ?? 400, why: mirror.detail } : { state: "not_known", why: mirror.detail };
}

/** The same for the withdrawal of a deleted client's engagement. */
const keptOfWithdrawal = (mirror: backendScans.MirrorOutcome): KeptOutcome => (mirror.mirrored
  ? { state: "taken", since: null, count: null, notes: ["Athena-Backend marked its engagement completed, so it authorizes nothing any more."] } : keptOfMirror(mirror));

/**
 * What this console's record says a run ended as, or null: the row or the watch of that
 * very run. A row that has another run by now says nothing of this one.
 */
function endedOnRecord(runId: string, test: Test | undefined, watch: RetestWatch | undefined): string | null {
  if (watch !== undefined && watch.engineRunId === runId && retests.ENDED.has(watch.state)) return watch.state;
  return test !== undefined && stopIdOf(test) === runId && sweptStopIdOf(test) === null ? test.status : null;
}

/**
 * What the engine answered to the stop of a run, for a stop that is kept until it is
 * answered. `outcome` as the run's row reads it (scanStopOutcome), or a retest's
 * (namedByUnreadAnswer).
 */
function keptOfStop(outcome: StopOutcome, runId: string, test?: Test, watch?: RetestWatch): KeptOutcome {
  const ended = (words: string): KeptOutcome => ({ state: "taken", since: null, count: null, notes: [words] });
  if (acceptedStop(outcome)) return { state: "taken", since: outcome.acceptance?.engineAcceptedAt ?? new Date().toISOString(), count: null, notes: [] };
  if (outcome.alreadyFinished) return ended("It had ended already, so there was nothing to stop.");
  if (outcome.unknownRun && !outcome.namedOnly) return ended("The engine does not know this run: it has ended, or it never ran.");
  if (outcome.namedOnly || outcome.detail === UNKNOWN_TO_THIS_KEY) return { state: "refused", status: 404, why: outcome.detail };
  // Its end is on the record: nothing is left to stop, whatever the engine answers.
  const recorded = endedOnRecord(runId, test, watch);
  if (recorded !== null) return ended(`Its record says that it has ended (${recorded}).`);
  if (outcome.notSentAgain !== undefined) return { state: "refused", status: 502, why: `${outcome.detail}: ${outcome.notSentAgain}` };
  return { state: "not_known", why: outcome.detail };
}

/** The records of that: on the row, and in the log. After the answer, and awaited by nothing. */
async function recordBackendStop(
  who: Who, test: { id: string }, backendScanId: string, reason: string, via: string, mirror: backendScans.MirrorOutcome, reading: BackendMirrorReading,
): Promise<void> {
  try {
    // Onto the row as it is when the write lands, in one storage step -- the
    // live poll and the collect watch write its findings too, and a read taken
    // before this write would put back the row as it was before theirs. A row
    // deleted since keeps no reading.
    await storage.updateTestWith(test.id, (current) => ({
      findings: { ...((current.findings ?? {}) as Record<string, unknown>), backendMirror: reading },
    }));
  } catch (cause) {
    console.error(logLine(`[abort] the reading of the stop mirror for backend scan ${backendScanId} could not be written: ${causeOf(cause)}`));
  }
  try {
    await storage.createActivityLog({
      action: mirror.mirrored ? "abort_mirrored" : "abort_mirror_failed",
      entityType: "test",
      entityId: test.id,
      details: {
        backendScanId, via, reason, mirrored: mirror.mirrored, credential: mirror.via, status: mirror.status,
        ...(mirror.stop ? { stop: mirror.stop.state } : {}),
        ...(mirror.detail ? { detail: mirror.detail } : {}),
      },
      ...who,
    });
  } catch (cause) {
    console.error(logLine(`[abort] the log of the stop mirror for backend scan ${backendScanId} could not be written: ${causeOf(cause)}`));
  }
  if (!mirror.mirrored) console.error(logLine(`[abort] the stop of backend scan ${backendScanId} was not mirrored to its record: ${mirror.detail}`));
}

/**
 * Mirror the stops the kill switch or a delete sent, one row each, after every
 * stop's answer went out (afterAnswer). `rows` are the tests as the route held
 * them -- a delete's rows are gone from storage by then. Not those the backend
 * was `asked` about as they were sent (askTheBackendToo). Never awaited
 * by them; never throws.
 */
function mirrorStopsToBackend(
  who: Who, stops: ScanStop[], via: "kill_switch" | "delete" | "authority_taken", asked: ReadonlySet<string>, rows: Array<{ id: string; findings: unknown }> = [],
): void {
  for (const stop of stops) {
    if (asked.has(stop.testId)) continue;
    void (async () => {
      const test = rows.find((one) => one.id === stop.testId) ?? storage.peekTest(stop.testId) ?? (await patiently(storage.getTest(stop.testId)));
      if (test) await mirrorStopToBackend(who, test, stop, via);
    })().catch((cause) => console.error(logLine(`[abort] the stop mirror for test ${stop.testId} could not be sent: ${causeOf(cause)}`)));
  }
}

/**
 * Run `fn` once this response has gone out (or its connection closed), and
 * never before: for what follows a stop -- its mirror to the backend's record
 * -- and must neither delay nor change the stop's answer, whichever way the
 * route answers.
 */
function afterAnswer(res: Response, fn: () => void): void {
  let ran = false;
  const once = () => {
    if (ran) return;
    ran = true;
    try {
      fn();
    } catch (cause) {
      console.error(logLine(`[after-answer] ${causeOf(cause)}`));
    }
  };
  res.once("finish", once);
  res.once("close", once);
}

/**
 * Whether a run may still be going after its stop: the engine did not take it
 * (or its answer was not read), and did not say the run had ended, or that it
 * knows no such run -- where that is definite: a 404 to a stop for an id an
 * unread answer named is not (StopOutcome.namedOnly).
 */
const mayRunAfter = (stop: StopOutcome): boolean => !acceptedStop(stop) && stop.alreadyFinished !== true
  && (stop.unknownRun !== true || stop.namedOnly === true);

/** Where an unread answer named a run, said for the record of its stop. */
function namedBySentence(namedBy: engine.RunNamedBy | undefined): string {
  return namedBy === undefined ? "" : ` It was named by the answer's ${namedBy}.`;
}

/** What one stop sent to a run an unread answer named came to, in a sentence. */
function unreadAnswerStopSentence(runId: string, stop: StopOutcome): string {
  return stop.answerUnread
    ? `Run ${runId} was sent a stop, and the engine answered it 2xx, but the rest of its answer was not read ` +
      "(stop sent, answer unread): whether it is stopping is not known."
    : stop.stopped
      ? `Run ${runId} was sent a stop, and the engine accepted it.`
      : stop.alreadyFinished
        ? `Run ${runId} was sent a stop, and the engine answered that it had already ended.`
        : stop.unknownRun && stop.namedOnly
          ? `Run ${runId} was sent a stop, and the engine answered "No such scan run": ${UNKNOWN_NAMED_RUN}.`
          : stop.unknownRun
          ? `Run ${runId} was sent a stop, and the engine answered that it does not know this run: it has ended or never ran.`
          : stop.notInForce
          ? `Run ${runId} was sent a stop, and ${stop.detail}. It may still be running -- stop it with the kill switch or a failsafe pause.`
          : `Run ${runId} was sent a stop and it did not take (${stop.detail}): it may still be running -- ` +
          "stop it with the kill switch or a failsafe pause.";
}

/**
 * A run a retest's unread answer named whose automatic stop did not take --
 * refused (a 503, a 429), unreachable, or answered 2xx with the rest of its
 * answer unread: it may still be running, so it keeps a Stop. The retest's
 * panel lists it by its run id with that Stop (GET /api/tests/:testId/retests,
 * GET /api/retests/:runId), the Stop sends it again (POST
 * /api/retests/:runId/abort, for its requester, the test's owner or an
 * admin), and the kill switch sends it one without reading anything. It is
 * never a watch: nothing is read from the run, and nothing is filed from it
 * -- the answer that named it was not read, so which retest it is is not
 * known. It ends when a stop is taken, when the engine answers the run had
 * ended, or when an admin clears it (POST /api/retests/:runId/clear). The
 * engine's "No such scan run" ends it only where that is definite: the id
 * was one the engine issued in an answer that was read (a watch's), or the
 * kill switch answered so had read the engine's list of live runs and sent
 * every run on it a stop. To a Stop for an id only an unread answer named it
 * is no end (StopOutcome.namedOnly): the run that start began may be live
 * under another id, so the Stop is kept and its slot held. A cleared handle
 * is still sent the kill switch's stop by its id while it is kept (the Stop is
 * hidden, the run is not forgotten), and a stop the engine answers after a
 * clear -- taken, or the run ended -- is what the handle then says (the
 * engine's word over the clear). After retestWatch.keepUnwatchedMs it is
 * forgotten. Kept per test and run (handleKey): one test's answer naming a
 * run never overwrites another test's handle for it. In memory: a restart
 * loses it (the engine's list, the kill switch and a failsafe pause still
 * reach the run).
 */
interface UnreadRunHandle {
  runId: string;
  testId: string;
  twinId: number;
  requestedBy: string | null;
  since: Date;
  /** Where the unread answer named the run. */
  namedBy: engine.RunNamedBy | null;
  /** What the stop sent when the answer came, came to. */
  firstStop: string;
  /** The engine answered a stop to this id "No such scan run", and the id only an unread answer named: no end (StopOutcome.namedOnly). */
  namedUnknown?: boolean;
  /**
   * How it ended: a stop taken; the engine's word that the run had ended, or
   * -- where definite -- that it knows no such run (`note` says why that is
   * definite, when the kill switch made it so); or an admin clearing it. Null
   * while it may be running.
   */
  ended: {
    how: "stopped" | "already_finished" | "not_known" | "cleared"; at: Date; by?: string | null; note?: string;
  } | null;
}
const unreadRunHandles = new Map<string, UnreadRunHandle>();

/** A handle's key: its test and its run, so one test's handle never overwrites another's. */
function handleKey(testId: string, runId: string): string {
  return JSON.stringify([testId, runId]);
}

/** The handles still kept (retestWatch.keepUnwatchedMs); older ones are forgotten here. */
function keptUnreadRunHandles(): UnreadRunHandle[] {
  const since = Date.now() - retests.retestWatch.keepUnwatchedMs;
  for (const [key, one] of Array.from(unreadRunHandles.entries())) {
    if (one.since.getTime() < since) unreadRunHandles.delete(key);
  }
  return Array.from(unreadRunHandles.values());
}

/** The handles whose run may still be going: each keeps its Stop. */
function openUnreadRunHandles(): UnreadRunHandle[] {
  return keptUnreadRunHandles().filter((one) => one.ended === null);
}

/**
 * The handles the kill switch sends a stop to by their run id: each still
 * open, and each an admin cleared -- clearing hides a Stop and frees a slot,
 * and never takes a run out of the kill switch's reach while it is kept.
 */
function sweptUnreadRunHandles(): UnreadRunHandle[] {
  return keptUnreadRunHandles().filter((one) => one.ended === null || one.ended.how === "cleared");
}

/** The kept handles for one run: those still open first, then those that ended; the newest first in each. */
function handlesForRun(runId: string): UnreadRunHandle[] {
  const all = keptUnreadRunHandles().filter((one) => one.runId === runId)
    .sort((a, b) => b.since.getTime() - a.since.getTime());
  return [...all.filter((one) => one.ended === null), ...all.filter((one) => one.ended !== null)];
}

/**
 * Told when a handle ends (registerRoutes sets it): the slot its unread answer
 * held is freed once no run that answer named may still be running.
 */
let onHandleEnded: (handle: UnreadRunHandle) => void = () => undefined;

/**
 * End every open handle for a run, and say so (onHandleEnded). A handle an
 * admin cleared takes the engine's word when one comes after -- a stop taken,
 * the run ended, or (where definite) not known: what the engine answered is
 * what happened to the run, and a clear sent nothing.
 */
function endHandles(runId: string, ended: NonNullable<UnreadRunHandle["ended"]>): void {
  for (const handle of handlesForRun(runId)) {
    if (handle.ended !== null) {
      if (handle.ended.how === "cleared" && ended.how !== "cleared") handle.ended = ended;
      continue;
    }
    handle.ended = ended;
    onHandleEnded(handle);
  }
}

/**
 * Note what a stop sent to a handle's run came to: it ends when the stop was
 * taken, the run had ended, or -- only where that is definite (namedOnly
 * unset: the kill switch answered so once it had read the engine's list and
 * sent every run on it a stop, `note`) -- the engine knows no such run. A run
 * that may still be running (mayRunAfter) keeps its Stop. Callers pass a
 * handle's own 404 through namedByUnreadAnswer: an unread answer named it.
 */
function noteHandleStop(runId: string, stop: StopOutcome, note?: string): void {
  if (mayRunAfter(stop)) {
    if (stop.unknownRun === true) for (const one of handlesForRun(runId)) one.namedUnknown = true;
    return;
  }
  const how = acceptedStop(stop) ? "stopped" : stop.alreadyFinished === true ? "already_finished"
    : stop.unknownRun === true ? "not_known" : null;
  if (how !== null) endHandles(runId, { how, at: new Date(), ...(note ? { note } : {}) });
}

/** A handle's phase as the retest panel reads it: running while it may be, then how it ended -- never "stopped" for a run nothing stopped. */
function handlePhase(handle: UnreadRunHandle): "running" | "stopped" | "already_finished" | "not_known" | "cleared" {
  return handle.ended === null ? "running" : handle.ended.how;
}

/** What a handle's run came to, said. */
function handleSentence(handle: UnreadRunHandle): string {
  const named = `run ${handle.runId}, which an answer this dashboard does not read had named`;
  const unchanged = "Nothing was filed, and the finding is unchanged.";
  switch (handlePhase(handle)) {
    case "running":
      if (handle.namedUnknown) {
        return `The engine answered this retest in a shape this dashboard does not read, naming run ${handle.runId}` +
          (handle.namedBy ? ` (by its ${handle.namedBy})` : "") + `, and answered a stop to that run "No such scan run": ` +
          `${UNKNOWN_NAMED_RUN}. Its Stop is kept, and this finding cannot be retested again until an admin clears it or ` +
          "the kill switch runs. Nothing is read or filed from it, and the finding is unchanged.";
      }
      return `The engine answered this retest in a shape this dashboard does not read, naming run ${handle.runId}` +
        (handle.namedBy ? ` (by its ${handle.namedBy})` : "") + `, and the stop sent to it did not take (${handle.firstStop}). ` +
        "It may still be running against the target: Stop sends it the stop again, and the kill switch on the AI Control " +
        "page, or a failsafe pause, stops it too. Nothing is read or filed from it, and the finding is unchanged.";
    case "stopped":
      return `The engine accepted the stop sent to ${named}. ${unchanged}`;
    case "already_finished":
      return `Already finished: the engine answered that ${named}, had already ended -- nothing was stopped. ${unchanged}`;
    case "not_known":
      return handle.ended?.note
        ? `The engine does not know ${named}, so nothing was stopped by its id: ${handle.ended.note}. ${unchanged}`
        : `The engine does not know ${named} -- it has ended or never ran -- so nothing was stopped. ${unchanged}`;
    case "cleared":
      return `An admin cleared the Stop kept for ${named}; nothing was sent to the engine by clearing it. The kill switch ` +
        `on the AI Control page, or a failsafe pause, stops it if it is still running. ${unchanged}`;
  }
}

/** A handle as the retest panel reads a retest: a status, never a verdict, with its Stop while it may be running. */
function unreadRunView(handle: UnreadRunHandle) {
  const phase = handlePhase(handle);
  return {
    answer: "status" as const,
    phase,
    engineRunId: handle.runId,
    testId: handle.testId,
    twinId: handle.twinId,
    findingId: null,
    state: "unknown",
    reason: null,
    error: null,
    requestedBy: handle.requestedBy,
    startedAt: handle.since,
    lastReadAt: null,
    lastReadError: null,
    stopAcceptedAt: handle.ended?.how === "stopped" ? handle.ended.at : null,
    stopUnreadAt: null,
    stoppable: phase === "running",
    unreadAnswer: true as const,
    namedBy: handle.namedBy,
    detail: handleSentence(handle),
  };
}

/** Stop a test's engine run, reported against the test. */
async function stopScan(req: Request, test: { id: string; findings: unknown }, runId: string, via: "delete" | "authority_taken"): Promise<ScanStop> {
  const about = aboutScan(via, test);
  return { testId: test.id, runId, target: about.target, ...(await sendStop(req, runId, about)) };
}

/** A run the engine listed as live that no running test here recorded, and what its stop came to. */
interface EngineRunStop {
  runId: string;
  target: string | null;
  /** The test that records this run, when one does (its status says it ended); null when no row does. */
  testId: string | null;
  stopped: boolean;
  alreadyFinished?: boolean;
  detail: string;
}

/**
 * The stops sent to the scans recorded as running, or why they could not all
 * be listed. `scans` on an unlisted answer are the ones this dashboard held in
 * memory, each sent its stop all the same: the list is incomplete, not empty.
 */
type RecordedStops = { listed: true; scans: ScanStop[] } | { listed: false; detail: string; scans?: ScanStop[] };
/**
 * The stops sent to the other runs the engine listed as live, or why its list
 * could not be read. `unnamed`, present only when there are any, counts the
 * live runs it listed with no run id: no stop can name them, so none was sent,
 * and they may still be running.
 */
type EngineSweep =
  | { listed: true; runs: EngineRunStop[]; unnamed?: number }
  /**
   * The list could not be read. `retests`, present only when there are any, are
   * the retests this dashboard knows may still be running (server/retests.ts):
   * each was sent a stop by its engine run id all the same, since that needs no
   * read. `retestsUnlisted`, present only when it is so, says that the
   * retests on record have not been read either (RetestWatcher.resumeState),
   * so no list of them could be made: a retest may still be running that no
   * stop here named.
   */
  | { listed: false; detail: string; retests?: EngineRunStop[]; retestsUnlisted?: string };

type Settled<T> = { ok: true; value: T } | { ok: false; detail: string };
function settle<T>(pending: Promise<T>): Promise<Settled<T>> {
  return pending.then((value) => ({ ok: true as const, value }), (cause) => ({ ok: false as const, detail: causeOf(cause) }));
}

/**
 * The id the kill switch sends a test's run a stop by: every run that may still
 * be running (unfinishedStopIdOf), and every run a person recorded as not known
 * to the engine (NOT_KNOWN_STATUS) -- the engine did not know it by this id
 * then, and a stop costs nothing if it still does not. Only ever MORE rows
 * than unfinishedStopIdOf: nothing else in the kill switch reads this.
 */
function sweptStopIdOf(test: { findings: unknown; status: string }): string | null {
  const stopId = stopIdOf(test);
  return stopId !== null && (!FINISHED_RUN_STATES.has(test.status) || test.status === NOT_KNOWN_STATUS) ? stopId : null;
}

/** Those that may be running and that the engine gave no id a stop can name: only Athena-Backend's own stop names them. */
const unnamedAtBackend = (rows: Test[]): Test[] =>
  rows.filter((test) => stopIdOf(test) === null && !FINISHED_RUN_STATES.has(test.status) && backendScanIdOf(test.findings) !== null);

/** The engine scans recorded in these rows as running -- or as not known to the engine -- by the id a stop names them by. */
function runningScansOf(rows: Test[]): Array<{ test: Test; runId: string }> {
  return rows
    .map((test) => ({ test, runId: sweptStopIdOf(test) }))
    .filter((one): one is { test: Test; runId: string } => one.runId !== null);
}

/**
 * Send a stop to everything that may still be running -- every retest this
 * dashboard knows may be (running, or no longer watched), every engine scan
 * recorded as running, and every run the ENGINE lists as live by a run id --
 * and only then write down what came of them.
 *
 * Every stop goes before any write, each run is sent one stop (whichever list
 * names it first), and the stops go concurrently:
 *   - the retests' stops go first, by the ids held in memory;
 *   - the recorded scans' stops go next, from the tests this process holds in
 *     memory (storage.peekAllTests);
 *   - the engine's list is asked for alongside, and each run on it that
 *     nothing above covered is sent its stop as soon as the list is in;
 *   - the tests on the database are read once every stop above has left this
 *     process (stopsLeft: its request written), never in the turn that sent
 *     them -- a statement in that turn holds them all for as long as a
 *     stalled disk holds it -- and each scan the database records as running
 *     that nothing above covered, another dashboard's among them, is sent its
 *     stop as soon as the database is read, whatever the engine's list is
 *     doing (an engine whose worker threads are all busy may not answer that
 *     list for 20 s).
 * No stop waits on a read another list needs, and none on this dashboard's
 * store. `storeMayWrite` settles once the database's read is in and every
 * stop sent by then has left: the flag's write waits for it. Neither the read
 * nor the flag waits for the stops to leave past STOPS_LEAVE_WAIT_MS after
 * the press (a stop whose connection never opens leaves only at its call
 * deadline); a stop not left by then can be held by them on a stalled disk. The records of
 * the stops -- a log line each, and the watches' notes -- are handed back
 * (`records`), not written: the route starts them as it answers, once every
 * stop has been answered, and awaits none of them (writeKillSwitchRecords). So
 * no write, however slow or failed, delays another run's stop, or the answer.
 * A write that failed is said on the next read of the switch's state.
 *
 * Whom it stops is as before: the same lists, each run claimed once. Only
 * when the database is read has moved, from the press's own turn to the
 * moment its stops have left -- a few milliseconds.
 */
function stopEverythingRunning(
  req: Request, watcher: retests.RetestWatcher, press: KillPress,
): {
  swept: Promise<{ stops: RecordedStops; engineRuns: EngineSweep; records: KillSwitchRecord[] }>;
  storeMayWrite: Promise<void>;
  /** The scans whose own stop the backend was asked for as this sent theirs (askTheBackendToo). */
  askedAtBackend: ReadonlySet<string>;
} {
  // This press's own store work waits for its stops to leave, but for at most STOPS_LEAVE_WAIT_MS from now.
  let leaveTimer: ReturnType<typeof setTimeout> | undefined;
  const leaveWaitOver = new Promise<void>((over) => {
    leaveTimer = setTimeout(over, STOPS_LEAVE_WAIT_MS);
    leaveTimer.unref?.();
  });
  const stopsLeftOrWaitOver = () => Promise.race([stopsLeft(press), leaveWaitOver]);
  const who = actor(req);
  const records: KillSwitchRecord[] = [];
  /**
   * Every run id a stop was sent to (press.claimed): one stop per run,
   * whichever list names it first -- or a start this press caught in flight
   * (stopForPress), whose stop is its own to report.
   */
  const claim = (runId: string): boolean => {
    if (press.claimed.has(runId)) return false;
    press.claimed.add(runId);
    return true;
  };
  const sendAbort = (runId: string): Promise<StopOutcome> => stopForPress(press, runId);

  // What came of a stop is written once every stop sent has left: as the flag is.
  let mayBeWritten!: () => void;
  const recordsMayBeWritten = new Promise<void>((settle) => { mayBeWritten = settle; });
  /** A stop of this press nobody answers is owed, and sent again. Called once it is on its way; `outcome` as its record reads it. */
  const kept = <Outcome extends StopOutcome>(run: RunToStop, sent: Promise<Outcome>, test?: Test): Promise<Outcome> => {
    const read = (said: StopOutcome) => keptOfStop(said, run.runId, test, watcher.peek(run.runId));
    keepUntilAnswered(run, who, sent.then(read), recordsMayBeWritten);
    return sent.then((said) => (read(said).state === "not_known" ? { ...said, sentAgain: true } : said));
  };

  const knownRetests = watcher.running();
  // With them, every run a retest's unread answer named whose own stop did
  // not take (unreadRunHandles) -- and each an admin cleared, which is still
  // the kill switch's to reach while it is kept: held in memory, sent its
  // stop by id.
  const handled = sweptUnreadRunHandles().map((one) => ({ engineRunId: one.runId, testId: one.testId, handle: true }));
  /**
   * A handle's run the engine answered "No such scan run" (namedOnly): no end
   * by itself. Settled once the engine's list is in (below): read, every run
   * on it was sent a stop, and the handle ends with that said; unread, it
   * keeps its Stop.
   */
  const unknownNamed = new Map<string, StopOutcome>();
  /** Every run id whose kept Stops the engine's "No such scan run" left open (a watch's of the same id too): settled as above. */
  const unsettled = new Set<string>();
  const retestStops = Promise.all([...knownRetests, ...handled].filter((one) => claim(one.engineRunId)).map(async (one): Promise<EngineRunStop> => {
    // A watch's id the engine issued in an answer that was read: its 404 is
    // definite. A handle's only an unread answer named: its 404 is not.
    const outcome = await kept({ runId: one.engineRunId, testId: one.testId, target: null, retest: true },
      sendAbort(one.engineRunId).then((sent) => ("handle" in one ? namedByUnreadAnswer(sent) : sent)));
    const run = { runId: one.engineRunId, target: null, testId: one.testId };
    // Every Stop kept for this run (unreadRunHandles) -- by a watch of the
    // same id too -- ends when this stop took or the engine answered the run
    // had ended. Its "No such scan run" is no end for a handle: an unread
    // answer named that id (settled below, once the engine's list is in).
    noteHandleStop(one.engineRunId, namedByUnreadAnswer(outcome));
    if (outcome.namedOnly) unknownNamed.set(one.engineRunId, outcome);
    if (outcome.unknownRun) unsettled.add(one.engineRunId);
    // The watch's note that its stop was accepted -- only when it was -- and
    // the log line, both after every stop has been answered. A handle is no
    // watch: nothing is noted on one.
    if (!("handle" in one)) {
      if (outcome.answerUnread) records.push(() => watcher.stopSentUnread(one.engineRunId));
      else if (outcome.stopped) records.push(() => watcher.stopAccepted(one.engineRunId));
    }
    records.push(() => writeStopRecord(who, run, "kill_switch", unknownNamed.get(one.engineRunId) ?? outcome));
    return { ...run, ...outcome };
  }));

  const stopScan = async ({ test, runId }: { test: Test; runId: string }): Promise<ScanStop> => {
    const recorded = test.findings as Record<string, unknown>;
    const target = typeof recorded.target === "string" ? recorded.target : null;
    // As the scan's own Stop reads it: "No such scan run" is no end for a run this key could never read (scanStopOutcome).
    const outcome = await kept({ runId, testId: test.id, target, retest: false }, sendAbort(runId).then((said) => scanStopOutcome(test.findings, said)), test);
    records.push(() => writeStopRecord(who, { runId, target, testId: test.id }, "kill_switch", outcome));
    return { testId: test.id, runId, target, ...outcome };
  };

  // The scans this process holds in memory as running: sent their stops now.
  const peeked = storage.peekAllTests();
  const memoryStops = Promise.all(runningScansOf(peeked ?? []).filter((one) => claim(one.runId)).map(stopScan));

  // The engine's list, asked for alongside; the database's tests once every stop above has left (stopsLeft),
  // or STOPS_LEAVE_WAIT_MS after the press -- waited out however long the store takes (patiently): a read refused
  // for its time would leave a scan only the database records without its stop.
  const engineRead = settle(engine.activeRuns());
  const askedAtBackend = new Set<string>();
  const askBackend = (tests: Test[]) => askTheBackendToo(who, [...runningScansOf(tests).map((one) => one.test), ...unnamedAtBackend(tests)], askedAtBackend, "kill_switch", recordsMayBeWritten);
  askBackend(peeked ?? []);
  const rowsRead = stopsLeftOrWaitOver().then(() => settle(new Promise<Test[]>((read) => read(patiently(storage.getAllTests())))));

  // Each run the engine lists that no stop named yet, as soon as the list is in.
  let unnamed = 0;
  let listedAt = new Map<string | null, string | null>();
  const sweepStops: Promise<Array<Omit<EngineRunStop, "testId">>> = engineRead.then((listed) => {
    if (!listed.ok) return [];
    // Every run a stop can address exactly is sent one (stopIdFrom): a
    // blank-looking id too, which the screens read as no run id but a stop
    // still reaches. Only a run no stop can address is left unnamed.
    const named = listed.value
      .filter((run): run is engine.ActiveRun & { stopId: string } => run.stopId !== null)
      .map((run) => ({ ...run, runId: run.stopId }));
    unnamed = listed.value.length - named.length;
    listedAt = new Map(listed.value.map((run) => [run.stopId, run.target]));
    return Promise.all(named.filter((run) => claim(run.runId)).map(async (run) => {
      const outcome = await kept({ runId: run.runId, testId: null, target: run.target, retest: false }, sendAbort(run.runId));
      return { runId: run.runId, target: run.target, ...outcome };
    }));
  });

  // The database's running scans -- another dashboard's among them -- as soon
  // as they are read, whatever the engine's list is doing: never after it,
  // and never only once it failed. Each is claimed against the stops already
  // sent, so a run the memory list or the engine's list reached first is not
  // sent a second stop, and the engine's sweep skips what this sent.
  const rowStopsSent: Promise<{ answered: Promise<ScanStop[]> }> = rowsRead.then((rows) => {
    const answered = rows.ok ? Promise.all(runningScansOf(rows.value).filter((one) => claim(one.runId)).map(stopScan)) : Promise.resolve([]);
    if (rows.ok) askBackend(rows.value);
    return { answered };
  });
  const rowStops: Promise<ScanStop[]> = rowStopsSent.then((sent) => sent.answered);
  // The flag's write: once the database's scans were sent their stops, and every stop sent by then has left --
  // or STOPS_LEAVE_WAIT_MS after the press.
  const storeMayWrite = rowStopsSent.then(stopsLeftOrWaitOver, stopsLeftOrWaitOver).then(() => { clearTimeout(leaveTimer); mayBeWritten(); });

  const answered = (async () => {
    // Every stop has been sent; wait for their answers.
    const [retestsAnswered, memoryDone, sweepDone, rowsDone] = await Promise.all([retestStops, memoryStops, sweepStops, rowStops]);
    const listed = await engineRead;
    // A handle's run the engine does not know, once its list was read and every
    // run on it sent a stop: the run that start began, under whatever id, was
    // on that list and is reported with it -- the handle ends, said as that.
    // With the list unread, or listing a live run with no id no stop could
    // name, it keeps its Stop and its slot (UNKNOWN_NAMED_RUN).
    if (listed.ok && unnamed === 0) {
      const swept: StopOutcome = { stopped: false, unknownRun: true, detail: UNKNOWN_NAMED_RUN_SWEPT };
      for (const runId of Array.from(unsettled)) noteHandleStop(runId, swept, KILL_SWITCH_SWEPT);
      for (const runId of Array.from(unknownNamed.keys())) unknownNamed.set(runId, swept);
    }
    const retestsDone = retestsAnswered.map((one) => {
      const settled = unknownNamed.get(one.runId);
      return settled ? { runId: one.runId, target: one.target, testId: one.testId, ...settled } : one;
    });
    // Whether the scans stopped make a complete list: the database's read is
    // needed for that only when this process never held the tests, or the
    // engine's list could not be read (then the database is the only place
    // another dashboard's scan is recorded).
    const needRows = peeked === null || !listed.ok;
    const read = await rowsRead;
    const rows: Settled<Test[]> = needRows ? read : { ok: true, value: read.ok ? read.value : (peeked ?? []) };
    const tests = rows.ok ? rows.value : (peeked ?? []);
    const recordedBy = new Map<string, Test>();
    for (const test of tests) {
      const runId = stopIdOf(test);
      if (runId !== null) recordedBy.set(runId, test);
    }
    // A run the engine's list reached first that a test records as running is
    // that test's scan, and is said as one.
    const scans: ScanStop[] = [...memoryDone, ...rowsDone];
    const others: EngineRunStop[] = [];
    for (const run of sweepDone) {
      const test = recordedBy.get(run.runId);
      if (test && unfinishedStopIdOf(test) === run.runId) {
        scans.push({ ...run, testId: test.id });
        records.push(() => writeStopRecord(who, { runId: run.runId, target: run.target, testId: test.id }, "kill_switch", run));
      } else {
        others.push({ ...run, testId: test?.id ?? null });
        records.push(() => writeStopRecord(who, { runId: run.runId, target: run.target, testId: test?.id ?? null }, "kill_switch", run));
      }
    }

    // The records are not written here: the route starts them as it answers (writeKillSwitchRecords).
    const resumed = watcher.resumeState();
    const engineRuns: EngineSweep = listed.ok
      ? {
        listed: true,
        runs: [...others, ...retestsDone.map((one) => ({ ...one, target: listedAt.get(one.runId) ?? null }))],
        ...(unnamed > 0 ? { unnamed } : {}),
      }
      : {
        listed: false,
        detail: listed.detail,
        ...(retestsDone.length > 0 ? { retests: retestsDone } : {}),
        ...(!resumed.loaded
          ? {
            retestsUnlisted: "the retests on record could not be read either" +
              (resumed.lastError ? ` (${resumed.lastError})` : " (the read is still in progress)") +
              ", so no list of the retests could be made: a retest this dashboard has not read may still be running",
          }
          : {}),
      };
    const stops: RecordedStops = rows.ok
      ? { listed: true, scans }
      : {
        listed: false,
        detail: peeked !== null
          ? `the scans recorded on the database could not be read (${rows.detail}); the ${scans.length} this dashboard held as running were sent a stop`
          : rows.detail,
        ...(scans.length > 0 ? { scans } : {}),
      };
    return { stops, engineRuns, records };
  })();
  return { swept: answered, storeMayWrite, askedAtBackend };
}

/**
 * Stop the unfinished engine runs of tests about to be deleted, before they go.
 *
 * Deleting a running scan's row -- directly, or by deleting its client --
 * told the engine nothing. The run went on against the customer's system,
 * and with the row went its Stop (the abort route answered 404) and the kill
 * switch's view of it. So each run is sent a stop first, and a row is deleted
 * once the engine has accepted its stop, or once the stop is owed: nobody
 * answered, and it is sent again without the row (sendStop). `asked` takes those the backend was
 * asked to stop itself as theirs were sent: what it says of them deletes nothing.
 */
function stopBeforeDeleting(req: Request, tests: Array<{ id: string; findings: unknown; status: string }>, asked: Set<string>): Promise<ScanStop[]> {
  // By any id a stop can address exactly, blank-looking ones included.
  const running = tests.flatMap((test) => {
    const runId = unfinishedStopIdOf(test);
    return runId === null ? [] : [{ test, runId }];
  });
  const stops = Promise.all(running.map(({ test, runId }) => stopScan(req, test, runId, "delete")));
  askTheBackendToo(actor(req), running.map((one) => one.test), asked, "delete");
  return stops;
}

/**
 * Whether a delete's stop leaves its run not running: the engine took it, the
 * run had already ended, or the engine does not know the run where that is
 * definite (scanStopOutcome: never for a row this dashboard's key could not
 * read, and never for an id only an unread answer named). Never a stop whose
 * outcome is unknown: its run may still be going.
 */
const endedForDelete = (stop: ScanStop): boolean => stop.outcomeUnknown !== true
  && (notRunningAfter(stop) || (stop.unknownRun === true && stop.namedOnly !== true));

/** A stop that nobody answered, and that is owed: not one the engine has and does not have in force yet, or whose answer was only in part read. */
const unanswered = (stop: ScanStop): boolean => stop.sentAgain === true && !stop.stopped && stop.notInForce !== true;

/** The stops of a delete that nobody answered, in words, for its answer; "" when there are none. */
function owedSentence(stops: ScanStop[]): string {
  const owed = stops.filter((one) => one.sentAgain === true);
  return owed.length === 0 ? "" : `${owed.map((one) => `${one.retest ? "Retest run" : "Scan run"} ${one.runId}${one.target ? ` (${one.target})` : ""} was ` +
    `not confirmed stopped and may still be running: ${one.detail || "the engine did not say that it took the stop"}.`).join(" ")} ` +
    `${owed.length === 1 ? "Its stop is" : "Their stops are"} owed: this server sends ${owed.length === 1 ? "it" : "them"} again until the engine answers, and the Stops page shows how ${owed.length === 1 ? "it stands" : "they stand"}.`;
}

/**
 * Refuse a delete while a stop of one of its runs was refused, or could not be sent: such a stop is not sent again, so
 * the row is what the run is stopped by. One that nobody answered is owed, and holds up no test's delete; a client's it
 * does, as a client goes only once each of its runs has ended. Nothing is deleted, and the stops are reported.
 */
function refuseUnstoppedDelete(res: Response, what: string, stops: ScanStop[]): boolean {
  const failed = stops.filter((one) => !endedForDelete(one) && !(what === "the test" && unanswered(one)));
  if (failed.length === 0) return false;
  const accepted = stops.filter(acceptedStop).length;
  res.status(409).json({
    message:
      `Nothing was deleted. ${failed.map((one) => `Engine run ${one.runId}${one.target ? ` (${one.target})` : ""} ` +
        `may still be running${one.notInForce || one.outcomeUnknown ? "" : " and could not be stopped"}: ${one.detail}.`).join(" ")} ` +
      (failed.some((one) => one.sentAgain === true) ? `${what === "the test" ? "The test" : "The client"} stays until the end of its runs is known. ${SENT_AGAIN}. ` : "") +
      `Stop ${failed.length === 1 ? "it" : "them"} first -- the scan's Stop on the Tests screen, the kill switch, ` +
      `or a failsafe pause -- then delete ${what}.` +
      (accepted > 0 ? ` ${accepted} other run${accepted === 1 ? " was" : "s were"} stopped: the engine accepted the stop.` : "") +
      unreadSentence(stops.filter((one) => !failed.includes(one))) + endedSentence(stops) + unknownSentence(stops),
    stops,
  });
  return true;
}

/**
 * Refuse a client's delete while a run of it was sent its stop and is not known to have ended: the engine took the stop,
 * or its answer was not read. What is left after refuseUnstoppedDelete, so each run here has its stop.
 */
function refuseWhileEnding(res: Response, stops: ScanStop[]): boolean {
  const ending = stops.filter((one) => one.alreadyFinished !== true && one.unknownRun !== true);
  if (ending.length === 0) return false;
  const one = ending.length === 1;
  const unread = ending.filter((each) => each.answerUnread === true).length;
  const names = ending.map((each) => `${each.retest ? "retest run" : "scan run"} ${each.runId}${each.target ? ` (${each.target})` : ""}`).join(", ");
  res.status(409).json({
    message: `Nothing is deleted yet. ${one ? "A run" : `${ending.length} runs`} of this client ${one ? "was" : "were"} sent a stop and ` +
      `${one ? "has" : "have"} not been seen to end: ${names}. Until a run has ended, its record here is what it is stopped by. ` +
      "Delete the client again in a moment." +
      (unread === 0 ? "" : ` The answer to ${unread} of these stops was not read (stop sent, answer unread): whether the engine took ${unread === 1 ? "it" : "them"} is not known.`) +
      endedSentence(stops) + unknownSentence(stops),
    reason: "still_ending",
    stops,
  });
  return true;
}

/** Stop a retest of a client about to be deleted, and note what came of it where its own Stop does. */
async function stopRetestBeforeDeleting(
  req: Request, watcher: retests.RetestWatcher, { runId, testId, watched, at }: { runId: string; testId: string; watched: boolean; at?: string | null },
  why: "delete" | "authority_taken" = "delete",
): Promise<ScanStop> {
  const outcome = await sendStop(req, runId, { why, at: at ?? engine.addressMark(), testId, target: null, retest: true, unknown: watched ? "ended" : "named_only" });
  noteHandleStop(runId, namedByUnreadAnswer(outcome));
  if (watched && outcome.stopped) {
    void (outcome.answerUnread ? watcher.stopSentUnread(runId) : watcher.stopAccepted(runId))
      .then((failed) => { if (failed) console.error(logLine(`[retest] ${failed}`)); });
  }
  return { testId, runId, target: null, retest: true, ...outcome };
}

/** How many of the runs sent a stop the engine answered it does not know, where that is an end; "" for none. */
function unknownSentence(stops: ScanStop[]): string {
  const unknown = stops.filter((one) => one.unknownRun === true && one.namedOnly !== true).length;
  return unknown === 0 ? "" : ` ${unknown} other run${unknown === 1 ? " was" : "s were"} not known to the engine: it answered ` +
    "\"No such scan run\" (ended or never ran), so nothing was stopped.";
}

/** How many of the runs sent a stop the engine answered were not running; "" for none. */
function endedSentence(stops: Array<{ alreadyFinished?: boolean }>): string {
  const ended = stops.filter((one) => one.alreadyFinished).length;
  return ended === 0 ? "" : ` ${ended} other run${ended === 1 ? " had" : "s had"} already ended: the engine answered "not running", so nothing was stopped.`;
}

/** What the deletes' stops came to, for the log: the runs stopped, and the runs the engine answered were not running. */
function stopsForLog(stops: ScanStop[]): Record<string, string[]> {
  const stopped = stops.filter(acceptedStop).map((one) => one.runId);
  const unread = stops.filter((one) => one.answerUnread === true).map((one) => one.runId);
  const ended = stops.filter((one) => one.alreadyFinished).map((one) => one.runId);
  const unknown = stops.filter((one) => one.unknownRun === true && one.namedOnly !== true).map((one) => one.runId);
  return {
    ...(stopped.length > 0 ? { stopped } : {}),
    ...(unread.length > 0 ? { stopSentAnswerUnread: unread } : {}),
    ...(ended.length > 0 ? { notRunning: ended } : {}),
    ...(unknown.length > 0 ? { notKnownToEngine: unknown } : {}),
  };
}

/** An engine scan that may still be running and that no stop can name: the engine gave it no run id a stop can address. */
function unfinishedWithoutRunId(test: { findings: unknown; status: string }): boolean {
  return !FINISHED_RUN_STATES.has(test.status) && isEngineRecord(test.findings) && stopIdOf(test) === null;
}

/**
 * Refuse, unless forced (`?force=1`), a delete that takes with it a scan that
 * may still be running and that no stop can name.
 *
 * Such a scan was deleted at once (200): no stop was sent -- none can name it --
 * and no warning given, and a run that may still be scanning disappeared from
 * this app. It is deleted now only when asked in so many words, and the answer
 * says no stop was sent. This refuses a delete, never a stop: every stop the
 * delete could send was sent before this is asked.
 */
function refuseUnforcedDeleteWithoutStop(
  req: Request, res: Response, what: string, tests: Array<{ id: string; findings: unknown; status: string }>, stops: ScanStop[],
): boolean {
  if (req.query.force === "1" || req.query.force === "true") return false;
  const unnamed = tests.filter(unfinishedWithoutRunId);
  if (unnamed.length === 0) return false;
  const targets = unnamed.map((one) => {
    const target = (one.findings as { target?: unknown }).target;
    return typeof target === "string" ? target : `test ${one.id}`;
  });
  const n = unnamed.length;
  const accepted = stops.filter(acceptedStop).length;
  res.status(409).json({
    message:
      `Nothing was deleted. ${n === 1 ? "A scan" : `${n} scans`} (${targets.join(", ")}) may still be running, and the ` +
      `engine gave ${n === 1 ? "it" : "them"} no run id a stop can name, so no stop can be sent. Stop ` +
      `${n === 1 ? "it" : "them"} from the Failsafe console first (pause, stand down or terminate the engine), or ` +
      `delete ${what} with force: ${n === 1 ? "its record goes" : "their records go"}, and no stop is sent.` +
      (accepted > 0
        ? ` ${accepted} other run${accepted === 1 ? " was" : "s were"} sent a stop, and the engine accepted ${accepted === 1 ? "it" : "each"}.`
        : "") + unreadSentence(stops) + endedSentence(stops),
    reason: "no_stop_possible",
    noStop: unnamed.map((one, index) => ({ testId: one.id, target: targets[index] })),
    stops,
  });
  return true;
}
const updateClientSchema = createClientSchema.partial();
const updateSiteSchema = createSiteSchema.partial();
// Derived from the create schemas, so attribution is excluded on update too.
// It was stripped on create and left open on update, which meant any
// authenticated user could rewrite "who ran this test" to anyone.
const updateTestSchema = createTestSchema.partial();
const updateDocumentSchema = createDocumentSchema.partial();

/**
 * Refuse a body that tries to set attribution, rather than quietly dropping it.
 *
 * Omitting the field from the schema keeps the forged value out of the record,
 * but zod strips unknown keys silently, so the write answered 200 and the
 * caller had every reason to believe "executed by" now said what they sent.
 * In an audit product that is the difference between a rejected forgery and an
 * apparently accepted one.
 */
const ATTRIBUTION_FIELDS = ["executedBy", "createdBy"] as const;

function forgedAttribution(res: Response, body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const named = ATTRIBUTION_FIELDS.filter((field) => field in (body as Record<string, unknown>));
  if (named.length === 0) return false;
  res.status(400).json({
    message: `${named.join(" and ")} is recorded from the signed-in session and cannot be supplied`,
  });
  return true;
}
/**
 * What of an engine scan's test row the engine owns, and so no edit may change.
 *
 * The Tests screen's Edit dialog sent `findings: { details: <the textarea> }`,
 * and for an engine test the textarea held the JSON of {runId, target,
 * results}. Fixing a typo in a running scan's summary wrote over the run id:
 * its Stop answered "no engine run recorded, nothing to stop" while the engine
 * went on scanning the customer's system, the status route stopped asking the
 * engine, and whatever it found was never filed. On a completed scan, the
 * findings summary began flagging a filed critical as untracked.
 *
 * So for a test with an engine run behind it:
 *   - the run's own keys in `findings` (runId, target, results, and any
 *     other the engine writes) are KEPT whatever the body says; only
 *     `details`, a person's notes, is taken from it, and a body that tries to
 *     change one of the run's keys is refused like the fields below;
 *   - a change to anything else the engine or the scan route decided -- the
 *     engagement it ran under, its status, its counts and severity, when it
 *     completed -- is REFUSED (409), naming the fields. Sending them back
 *     unchanged is fine, so a form that sends every field still saves.
 * The summary, the test type and the notes stay a person's to edit. A test no
 * engine run stands behind may not be given one here: a run id is recorded by
 * the scan route that started the run, never supplied.
 */
const ENGINE_OWNED_TEST_FIELDS = [
  "clientId", "siteId", "status", "severity", "completedAt",
  "vulnerabilitiesFound", "criticalCount", "highCount", "mediumCount", "lowCount",
] as const;
/** The one key of an engine test's `findings` a person writes; every other key is the run's. */
const HUMAN_FINDINGS_KEY = "details";

/**
 * The keys of `findings` that only the scan route writes, from the run it
 * started: a run id, a target and results are what makes a row an engine scan
 * to every other part of the app (shared/engine-record.ts), and `coverage` --
 * the engine's manifest of what the run checked and what it did not
 * (shared/scan-coverage.ts) -- is the run's as much as its results are. With
 * them, the keys of the Athena-Backend record a hybrid scan carries
 * (shared/engine-record.ts BACKEND_RECORD_KEYS): the backend scan and
 * engagement ids, the collected record, a stop's mirror reading, and the mark
 * that only the backend's Stop reaches the run. A person may supply none of
 * them. Nor the keys of a row adopted from the backend's record (ADOPTION_KEYS:
 * its source and when it was adopted): the adoption alone writes those. Nor
 * `notKnown` (shared/engine-record.ts NOT_KNOWN_KEY): the reading of a run the
 * engine does not know, and a person's act that recorded it, are the status
 * route's and the act's to write.
 */
const ENGINE_FINDINGS_KEYS = ["runId", "engineMark", "target", "results", "coverage", "scanVerdict", ...BACKEND_RECORD_KEYS, ...ADOPTION_KEYS, NOT_KNOWN_KEY] as const;

/**
 * Refuse a person's test whose findings carry a run's keys, on create as on
 * update.
 *
 * The rule was enforced on PATCH only. POST /api/tests took `findings` as
 * free JSON, so a test created with `findings: { runId: "run-1" }` became an
 * engine scan: the Tests screen called it "recorded by the engine", the
 * status route asked the engine for run-1 and filed another client's results
 * under this one, and the run keys were then engine-owned, so the forgery
 * could not be edited away. A key sent as null supplies nothing and is not
 * refused.
 */
function suppliedEngineKeys(res: Response, findings: unknown): boolean {
  if (!findings || typeof findings !== "object" || Array.isArray(findings)) return false;
  const sent = findings as Record<string, unknown>;
  const named = ENGINE_FINDINGS_KEYS.filter((key) => sent[key] !== undefined && sent[key] !== null);
  if (named.length === 0) return false;
  res.status(400).json({
    message: `${named.map((key) => `findings.${key}`).join(", ")} ${named.length === 1 ? "is" : "are"} recorded ` +
      "by the scan that started an engine run and cannot be supplied",
  });
  return true;
}

/**
 * Refuse a status of NOT_KNOWN_STATUS sent by a person, on create as on
 * update: it is written by one act alone (POST /api/scans/:testId/record-not-known),
 * on an engine scan whose run the engine answered a stop it does not know.
 * Sending back the status a row already holds is fine.
 */
function suppliedNotKnownStatus(res: Response, data: { status?: unknown }, before: { status: string } | null): boolean {
  if (data.status !== NOT_KNOWN_STATUS || before?.status === NOT_KNOWN_STATUS) return false;
  res.status(400).json({
    message: `status "${NOT_KNOWN_STATUS}" is recorded only by a person's act on an engine scan whose run the engine ` +
      "answered a stop it does not know (Record as not known to the engine), and cannot be supplied",
  });
  return true;
}

/** Whether a value sent back is the one on record: null and absent alike, a date by its instant. */
function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function engineRecordEdited(
  res: Response,
  before: { findings: unknown } & Record<string, unknown>,
  data: { findings?: unknown } & Record<string, unknown>,
): boolean {
  const sent = data.findings && typeof data.findings === "object" && !Array.isArray(data.findings)
    ? (data.findings as Record<string, unknown>)
    : null;
  // An engine scan by the one rule the status route and the Tests screen use
  // (shared/engine-record.ts): a run id, a target or a run's results. Guarded by
  // its run id alone, a run the engine finished inline without one could have
  // its counts edited to disagree with the findings the scan screens list.
  if (!isEngineRecord(before.findings)) return suppliedEngineKeys(res, data.findings);

  const recorded = before.findings as Record<string, unknown>;
  const changed: string[] = ENGINE_OWNED_TEST_FIELDS.filter(
    (field) => data[field] !== undefined && !sameValue(data[field], before[field]),
  );
  for (const key of Object.keys(sent ?? {})) {
    if (key !== HUMAN_FINDINGS_KEY && !sameValue(sent![key], recorded[key])) changed.push(`findings.${key}`);
  }
  if (changed.length > 0) {
    res.status(409).json({
      message: `${changed.join(", ")} of an engine scan ${changed.length === 1 ? "is" : "are"} recorded from ` +
        "the engine and cannot be edited; the summary, the test type and the notes can",
    });
    return true;
  }

  if (data.findings !== undefined) {
    const { [HUMAN_FINDINGS_KEY]: _notes, ...kept } = recorded;
    const notes = sent?.[HUMAN_FINDINGS_KEY];
    data.findings = typeof notes === "string" && notes.trim() !== "" ? { ...kept, [HUMAN_FINDINGS_KEY]: notes } : kept;
  }
  return false;
}

/**
 * A person's edit, as written onto the row as it is when the write lands
 * (updateTestWith), after engineRecordEdited checked it against the row read
 * before. An engine scan's run keeps writing its row meanwhile -- the live
 * poll, a Stop's mirror, the collect watch, the not-known reading -- so for
 * one, nothing the check read from that earlier row is written back: its
 * findings are the row's own, as they are now, with the person's notes; and
 * the fields the engine owns, which the edit could only send back unchanged,
 * are not written at all. Any other test is written as edited.
 */
function editOnto(row: Test, edit: Partial<InsertTest>): Partial<InsertTest> {
  if (!isEngineRecord(row.findings)) return edit;
  const onto: Record<string, unknown> = { ...edit };
  for (const field of ENGINE_OWNED_TEST_FIELDS) delete onto[field];
  if (edit.findings !== undefined) {
    const { [HUMAN_FINDINGS_KEY]: _notes, ...kept } = row.findings as Record<string, unknown>;
    const notes = (edit.findings as Record<string, unknown> | null)?.[HUMAN_FINDINGS_KEY];
    onto.findings = notes !== undefined ? { ...kept, [HUMAN_FINDINGS_KEY]: notes } : kept;
  }
  return onto as Partial<InsertTest>;
}

/**
 * What an AI Control change may set.
 *
 * Auto-Shutdown Threshold ("system load threshold for automatic safety
 * shutdown") and Override Mode ("bypass safety protocols") were stored and
 * read by nothing: no load is measured, nothing shuts down on one, and there
 * is no protocol here to bypass. A control that does nothing, offered as a
 * safety control, is worse than none -- someone relies on it. They are no
 * longer offered, and a change that sets one is refused, naming it
 * (refusedAIControlFields) -- unless it engages the kill switch, which is
 * never refused (engagingAIControlChange); the columns stay, unread, so no
 * stored install breaks. Max Concurrent Tests is enforced when a scan starts, so it is a
 * real limit of at least one.
 */
const updateAIControlSettingSchema = insertAIControlSettingSchema
  .omit({ overrideMode: true, autoShutdownThreshold: true })
  .extend({ maxConcurrentTests: z.number().int().min(MIN_CONCURRENT_TESTS).max(MAX_CONCURRENT_TESTS) })
  .partial();

const UNENFORCED_AI_CONTROL_FIELDS = ["overrideMode", "autoShutdownThreshold"] as const;

function refusedAIControlFields(res: Response, body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const named = UNENFORCED_AI_CONTROL_FIELDS.filter((field) => field in (body as Record<string, unknown>));
  if (named.length === 0) return false;
  res.status(400).json({
    message: `${named.join(" and ")} ${named.length === 1 ? "is" : "are"} not enforced by this build -- nothing ` +
      "measures load or shuts down on it, and there is no protocol to bypass -- so it cannot be set",
  });
  return true;
}

/**
 * What an engaging change stores. Engaging the kill switch is never refused
 * over the other fields sent with it: a field this build does not take (an
 * unenforced one, or a value the schema refuses) is left out and named, and
 * the switch is engaged and the stops sent all the same.
 */
function engagingAIControlChange(body: Record<string, unknown>): {
  data: z.infer<typeof updateAIControlSettingSchema>;
  ignored: string[];
} {
  const ignored = new Set<string>(UNENFORCED_AI_CONTROL_FIELDS.filter((field) => field in body));
  const without = () => Object.fromEntries(Object.entries(body).filter(([key]) => !ignored.has(key)));
  let parsed = updateAIControlSettingSchema.safeParse(without());
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.path.length > 0) ignored.add(String(issue.path[0]));
    }
    parsed = updateAIControlSettingSchema.safeParse(without());
  }
  return { data: parsed.success ? parsed.data : { killSwitchEnabled: true }, ignored: Array.from(ignored) };
}
const updateClassifierSchema = insertClassifierSchema.partial();

/**
 * Users may only have these fields changed after creation. Username is
 * immutable, and the schema is strict so unknown keys are rejected rather
 * than silently accepted.
 */
const updateUserSchema = z
  .object({
    email: z.string().email().max(254).nullable(),
    role: z.enum(USER_ROLES),
    isActive: z.boolean(),
    password: z.string().min(MIN_PASSWORD_LENGTH, TOO_SHORT).max(256),
  })
  .partial()
  .strict();

/** Refused sign-ins of one reason are said once, then counted for this long. */
const REFUSALS_COUNTED_MS = 10 * 60 * 1000;

const emergencySignInSchema = z.object({ code: z.string().trim().min(1).max(256), drill: z.boolean().optional() });
const loginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
});

/** POST /api/auth/backend-sign-in: the signed-in person's password on Athena-Backend (T6). */
const backendSignInSchema = z.object({
  password: z.string().min(1).max(256),
});

/** POST /api/auth/change-password. The rules a new password must meet are password.ts newPasswordRefusal. */
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(1).max(256),
}).strict();

/** The change of one account's password in flight, by account: the next waits for it (N2). */
const passwordChanges = new Map<string, Promise<void>>();

/** Runs ``change`` once every earlier change of this account's password has finished. */
async function changingPasswordOf(userId: string, change: () => Promise<void>): Promise<void> {
  const before = passwordChanges.get(userId) ?? Promise.resolve();
  const mine = before.catch(() => undefined).then(change);
  const settled = mine.catch(() => undefined);
  passwordChanges.set(userId, settled);
  try {
    await mine;
  } finally {
    if (passwordChanges.get(userId) === settled) passwordChanges.delete(userId);
  }
}

/**
 * Revokes every live API key the account minted, and names each revoked
 * (its name and prefix: never the secret, which is not stored). A key
 * authenticates as the account that created it (auth.ts), so a key minted
 * under a password others could know outlives that password unless it goes
 * too. Throws when a key could not be revoked.
 */
async function revokeApiKeysOf(userId: string): Promise<string[]> {
  const live = (await storage.getAllApiKeys()).filter((key) => key.createdBy === userId && key.revokedAt == null);
  const revoked: string[] = [];
  for (const key of live) {
    const done = await storage.revokeApiKey(key.id);
    if (!done) throw new Error(`the API key ${key.prefix} could not be revoked`);
    revoked.push(`${key.name} (${key.prefix})`);
  }
  return revoked;
}

// The renderer is same-origin now, so no cross-origin browser client is
// expected. The set is kept empty rather than removed so that adding one
// later is a one-line change rather than a rediscovery.
/**
 * Reject a child record whose parent does not exist.
 *
 * There are no foreign keys, and nothing validated these, so a test could be
 * created against any client id at all. It also narrows the window in which a
 * create racing a client deletion leaves an orphan behind.
 */
async function parentMissing(res: Response, clientId?: string | null, siteId?: string | null): Promise<boolean> {
  if (clientId && !(await storage.getClient(clientId))) {
    res.status(400).json({ message: "No such client" });
    return true;
  }
  if (siteId && !(await storage.getSite(siteId))) {
    res.status(400).json({ message: "No such site" });
    return true;
  }
  return false;
}


/**
 * Refuse mutations while the kill switch is on.
 *
 * The switch was persisted, shown in the UI, and enforced nowhere: with
 * killSwitchEnabled true and systemStatus "shutdown", every write still
 * succeeded. An emergency stop that stops nothing is worse than none, because
 * someone will rely on it.
 *
 * The AI control route itself is exempt, or the switch could never be turned
 * back off.
 */
// Changing a password writes nothing an AI system or a scan acts on, and an
// account made to change one (a legacy default, a first-run password) must be
// able to secure itself while the switch is engaged -- an emergency may be
// the very takeover that password invited.
const killSwitchExempt = new Set([
  "/api/ai-control", "/api/auth/login", "/api/auth/logout", "/api/auth/change-password",
  // Signing in to Athena-Backend starts nothing: it is how a person reads as themselves (T6).
  "/api/auth/backend-sign-in",
  // An emergency account's code opens the stops and nothing else (server/emergency.ts).
  "/api/auth/emergency",
]);

/**
 * The failsafe actions that stop an engine, and the two that put one back to
 * work. Only the first kind is ever let past an engaged kill switch.
 */
const FAILSAFE_STOP_ACTIONS = new Set(["pause", "stand_down", "terminate"]);
const FAILSAFE_RECOVER_ACTIONS = new Set(["resume", "release"]);

/**
 * What a write is, as far as the kill switch is concerned.
 *
 * The switch refused every write but its own, so the moment an admin engaged
 * it every OTHER stop went out of reach: a running scan's Stop, and drafting
 * or co-signing a failsafe pause, stand-down or terminate, all answered 503 --
 * while the scan kept running, because the switch told the engine nothing.
 * An emergency stop that takes the other stops away at exactly the moment
 * someone reaches for them is worse than none.
 *
 *   "stop"    -- a scan's Stop, a failsafe draft whose action is a stop, and
 *                revoking an API key, a file's admission or a yes to a
 *                handover (it only takes away). Never
 *                refused, and decided without reading anything, so no failed
 *                read can stand in its way either.
 *   "command" -- a signature for, or the withdrawal of, a failsafe command.
 *                Whether it may pass depends on the command's action, so it
 *                is decided in the route's own handler
 *                (killSwitchRefusesCommand), from the uuid Express decoded
 *                for it -- exactly the one that handler relays.
 *   null      -- an ordinary write: refused while the switch is engaged.
 *
 * Case-insensitive, as Express's own routing is, so a spelling that reaches a
 * stop's handler is a stop here too.
 */
type KillSwitchClass = { kind: "stop" | "command" } | null;

function killSwitchClass(method: string, fullPath: string, body: unknown): KillSwitchClass {
  // A scan's Stop, sent to the engine; and Athena-Backend's own of the same scan.
  if (method === "POST" && /^\/api\/scans\/[^/]+\/(abort|backend-stop)$/i.test(fullPath)) return { kind: "stop" };
  // A retest's Stop, by the engine run id it runs under: a scan's Stop by another route.
  if (method === "POST" && /^\/api\/retests\/[^/]+\/abort$/i.test(fullPath)) return { kind: "stop" };
  if (method === "DELETE" && /^\/api\/api-keys\/[^/]+$/i.test(fullPath)) return { kind: "stop" };
  // The Stop of every scan, and of all replicas; a customer's at Achilles, and every one's (server/product-stops.ts).
  if (method === "POST" && /^\/api\/((scans|replicas)\/stop-all|achilles\/(stop-all|customers\/[^/]+\/stop))$/i.test(fullPath)) return { kind: "stop" };
  // So does letting go of somebody the identity provider knows.
  if (method === "DELETE" && /^\/api\/provider-identities\/[^/]+$/i.test(fullPath)) return { kind: "stop" };
  // An emergency account withdrawn only takes access away, as a key revoked does; its route reads the administrator's account.
  if (method === "DELETE" && /^\/api\/emergency-accounts\/[^/]+$/i.test(fullPath)) return { kind: "stop" };
  // A file's admission taken back, and an assistant's entry taken out, only take away as well: neither waits for the switch.
  if (method === "POST" && /^\/api\/engine\/(admissions\/withdraw|known-assistants\/remove)$/i.test(fullPath)) return { kind: "stop" };
  // What the assistant is told, turned off (server/assistant-switches.ts): it only takes away too.
  if (method === "POST" && /^\/api\/assistant\/(alerts|deployment)\/off$/i.test(fullPath)) return { kind: "stop" };
  // A yes to a handover taken back, while nobody fetched it, only takes away too; Athena-Backend judges whether it still can (server/handovers.ts).
  // So does a customer's yes to be learned from (server/learned.ts), whose address is `.../handovers/learned/take-back`.
  if (method === "POST" && /^\/api\/assurance\/deployments\/[^/]+\/handovers\/[^/]+\/take-back$/i.test(fullPath)) return { kind: "stop" };
  // What a customer takes back of its contract (server/customer-contracts.ts): in force at once, whatever the switch says.
  if (method === "POST" && /^\/api\/assurance\/contracts\/take-back$/i.test(fullPath)) return { kind: "stop" };
  if (method === "POST" && /^\/api\/failsafe\/commands$/i.test(fullPath)) {
    const action = body && typeof body === "object" ? (body as { action?: unknown }).action : undefined;
    return typeof action === "string" && FAILSAFE_STOP_ACTIONS.has(action) ? { kind: "stop" } : null;
  }
  if (method === "POST" && /^\/api\/failsafe\/commands\/[^/]+\/(signatures|cancel)$/i.test(fullPath)) {
    return { kind: "command" };
  }
  return null;
}

/** A command's action as a signature relay or a withdrawal learns it (failsafe.readActionWithin): at most one bounded read. */
type ActionRead = Awaited<ReturnType<typeof failsafe.readActionWithin>>;

/** The one read of a request's command's action: its guard and its handler share it, so the command is never read twice. */
const actionReads = new WeakMap<Request, Promise<ActionRead>>();
function actionOfRequest(req: Request, kind: "relay" | "cancel"): Promise<ActionRead> {
  let read = actionReads.get(req);
  if (!read) {
    read = failsafe.readActionWithin(req.params.uuid, failsafe.failsafeTimeouts.commandReadMs, kind);
    actionReads.set(req, read);
  }
  return read;
}

const KILL_SWITCH_REFUSAL =
  "The AI kill switch is engaged. Writes are disabled, except stops: a scan's Stop, and a failsafe " +
  "pause, stand-down or terminate, stay available.";

// ==== The kill switch, as this dashboard pressed it ====
//
// The switch's flag is stored in the settings row, and that write can wait
// for a lock (storage-sqlite.ts withBusyRetry) while the engage's stops go
// out. Until it landed, every read of the row said the switch was off: a scan
// started 100 ms after the press passed the switch, reached the engine and
// ran on, never sent a stop. So the press is held in memory, set
// synchronously when the engage is authorised -- before anything is awaited
// or any write queued -- and every check reads memory first: the switch is
// engaged when memory OR the stored row says so.

/**
 * One press of the kill switch: the stops it sent, by run id -- each run is
 * sent one stop per press, whichever of its lists (or a start caught in
 * flight) names it first -- and each stop's outcome.
 */
interface KillPress {
  seq: number;
  claimed: Set<string>;
  stops: Map<string, Promise<StopOutcome>>;
  /**
   * The stops sent for this press whose request is not yet written whole to
   * its connection: each settles once it is (its `finish`), or once the stop
   * is answered or has failed, whichever is first (stopsLeft).
   */
  leaving: Set<Promise<void>>;
}

/** A press with nothing sent yet. */
function aPress(seq: number): KillPress {
  return { seq, claimed: new Set(), stops: new Map(), leaving: new Set() };
}

/**
 * Settles once every stop this press has sent so far has left this process:
 * its request written whole (engine.abortRun's `written`), or the stop
 * answered or failed. A stop sent while this waits is waited for too.
 *
 * SAFETY: Node opens a request's connection, and writes its bytes, only once
 * the turn of the event loop that made the request is over -- and
 * better-sqlite3 runs each statement on the loop, for as long as the disk
 * takes. A statement started in the turn that sent the kill switch's stops
 * held every one of them in this process: with the disk stalling as it was
 * pressed, they reached the engine after 3 s. The kill switch's own store
 * work -- its read of the tests table, and the write of its flag -- waits for
 * this, so a stalled disk delays none of the stops already sent; but for at
 * most STOPS_LEAVE_WAIT_MS after the press.
 */
async function stopsLeft(press: KillPress): Promise<void> {
  while (press.leaving.size > 0) await Promise.all(Array.from(press.leaving));
}

/**
 * The longest the kill switch's own store work -- its read of the tests table,
 * and the write of its flag -- waits after the press for its stops to leave
 * (stopsLeft): it starts once every stop sent so far has left, or this long
 * after the press, whichever is first. A stop whose connection never opens
 * (an engine host that drops connections) leaves only at its call deadline
 * (engineTimeouts.callMs, 20 s), and held the database's read -- with it the
 * stops of the scans only the database records, another dashboard's -- and
 * the flag that must survive a restart, for all of that.
 *
 * What is left: a stop that has not left by then -- one still connecting
 * after 1 s, or one sent after it (a database-only scan's, once the read is
 * in) -- can be held by a statement of this store work for as long as a
 * stalled disk holds that statement.
 */
const STOPS_LEAVE_WAIT_MS = 1_000;

/**
 * The switch as this dashboard pressed it. `engaged` is set when an engage is
 * authorised, and cleared only by a write of the flag at least as late as it
 * (its own, once stored -- from then on the stored row decides, so another
 * dashboard's disengage is honoured -- or a later disengage's). An engage
 * whose flag could not be stored stays engaged here (`notStored` says why)
 * until it is, by itself, as soon as the store takes a write (keepStoring), or
 * a disengage is stored from this dashboard: meanwhile its writes are refused,
 * though another dashboard does not see it, and a restart forgets it, which
 * the log says as the process ends (held-in-memory.ts).
 *
 * SAFETY: never the reverse. Only an engage is written again; a disengage that
 * could not be stored is refused, and one not known to be stored is followed
 * by the engage it did not end (writeAIControl).
 */
const killSwitchMemory: { engaged: boolean; seq: number; notStored: string | null; at: Date; who: Who } = {
  engaged: false, seq: 0, notStored: null, at: new Date(0), who: { userId: null, ipAddress: null },
};
/** The first press since the switch was last off, as far as this process saw it: for the line that says since when (server/stopped.ts). */
let killSwitchFirstPress: FirstPress | null = null;
/** The last engage stored after its press could not be: when each was, while the stored row is still the one it wrote. */
let killSwitchStoredLate: { pressedAt: Date; storedAt: Date } | null = null;
/** Tests shorten these: how long until the flag is first written again, and the most between two tries (each doubles it). */
export const killSwitchStoreTiming = { retryMs: 1_000, retryMostMs: 5_000 };

/** The switch is engaged in this process's memory, and its flag not stored: said as the process ends, if it still is then. */
function heldEngaged(seq: number, at: Date, who: Who, notStored: string | null): void {
  Object.assign(killSwitchMemory, { engaged: true, seq, at, who, notStored });
  killSwitchFirstPress ??= { at, userId: who.userId };
  killSwitchStoredLate = null;
  heldInMemory("kill switch", () => `the kill switch, engaged at ${killSwitchMemory.at.toISOString()}: its flag was never stored` +
    `${killSwitchMemory.notStored === null ? "" : ` (${killSwitchMemory.notStored})`}; engage it again on the server that starts next`);
}

/** Whether this dashboard holds the switch engaged in memory (a press whose flag is not stored yet, or could not be). */
export function killSwitchEngagedInMemory(): boolean {
  return killSwitchMemory.engaged;
}

/** One record of a kill switch press: its write, resolving to null once written or to why it could not be. */
type KillSwitchRecord = () => Promise<string | null>;

/** How many record failures the read of the switch's state lists; any past that are counted, never dropped silently. */
const KILL_SWITCH_FAILURES_LISTED = 100;

/**
 * The records of the kill switch's presses (the owner's ruling of 1 Dec: the
 * answer goes first). The press answers once every stop is answered, and its
 * records -- each stop's log line, the watches' notes, the press's own log
 * line -- are written after, awaited by nothing. What they came to is said on
 * every read of the switch's state (GET /api/ai-control): how many are still
 * being written, never read as written, and each that could not be written,
 * kept for as long as this dashboard runs, and logged as it fails.
 */
const killSwitchRecords: { beingWritten: number; failures: string[]; notListed: number } = {
  beingWritten: 0, failures: [], notListed: 0,
};

/**
 * Start writing a press's records, in this turn, and await none of them: the
 * answer is sent right after, and no record holds it. Each in-memory note (a
 * watch's accepted stop) is made at once, as each write starts. Returns how
 * many were started.
 */
function writeKillSwitchRecords(records: KillSwitchRecord[]): number {
  for (const write of records) {
    killSwitchRecords.beingWritten += 1;
    let written: Promise<string | null>;
    try {
      written = write();
    } catch (cause) {
      written = Promise.resolve(`a record of the kill switch could not be written: ${causeOf(cause)}`);
    }
    void written.then((failure) => failure, (cause) => `a record of the kill switch could not be written: ${causeOf(cause)}`)
      .then((failure) => {
        if (failure !== null) {
          console.warn(logLine(`[kill switch] ${failure}`));
          killSwitchRecords.failures.push(failure);
          if (killSwitchRecords.failures.length > KILL_SWITCH_FAILURES_LISTED) {
            killSwitchRecords.failures.shift();
            killSwitchRecords.notListed += 1;
          }
        }
        killSwitchRecords.beingWritten -= 1;
      });
  }
  return records.length;
}

/** What the press's records came to, for a read of the switch's state: said only when there is something to say. */
function killSwitchRecordsRead(): { killSwitchRecordsBeingWritten?: number; writeFailures?: string[]; writeFailuresNotListed?: number } {
  return {
    ...(killSwitchRecords.beingWritten > 0 ? { killSwitchRecordsBeingWritten: killSwitchRecords.beingWritten } : {}),
    ...(killSwitchRecords.failures.length > 0 ? { writeFailures: [...killSwitchRecords.failures] } : {}),
    ...(killSwitchRecords.notListed > 0 ? { writeFailuresNotListed: killSwitchRecords.notListed } : {}),
  };
}

/**
 * A scan's or a retest's start, from the moment it arrives until it is
 * answered. A press marks every one in flight (`press`): one not yet sent to
 * the engine is not sent, and one the engine accepted after the press is
 * stopped at once, by its run id.
 */
interface StartTicket {
  kind: "scan" | "retest";
  press: KillPress | null;
  /** The stop this start's run was sent because of `press`, once sent. */
  stopped: Promise<StopOutcome> | null;
}
const startsInFlight = new Set<StartTicket>();
const startTickets = new WeakMap<Request, StartTicket>();

/** Every scan or retest start is registered the moment it arrives, before anything is read or awaited. */
function trackStart(kind: StartTicket["kind"]): RequestHandler {
  return (req, res, next) => {
    const ticket: StartTicket = { kind, press: null, stopped: null };
    startsInFlight.add(ticket);
    startTickets.set(req, ticket);
    const done = () => { startsInFlight.delete(ticket); };
    res.once("finish", done);
    res.once("close", done);
    next();
  };
}

/**
 * Press the switch: synchronously, as soon as the engage is authorised. Held
 * engaged in memory (unless a later write of the flag already overtook this
 * press), and every start in flight is marked.
 */
function pressKillSwitch(seq: number, who: Who, flagWrittenLaterThan: (seq: number) => boolean): KillPress {
  const press = aPress(seq);
  if (!flagWrittenLaterThan(seq)) heldEngaged(Math.max(killSwitchMemory.seq, seq), new Date(), who, null);
  startsInFlight.forEach((ticket) => { ticket.press = press; });
  return press;
}

/** A write of the flag (either way) with this sequence number was stored: memory lets go of every press it is at least as late as. */
function killSwitchFlagStored(seq: number): void {
  if (killSwitchMemory.engaged && seq >= killSwitchMemory.seq) {
    killSwitchMemory.engaged = false;
    killSwitchMemory.notStored = null;
    heldInMemory("kill switch", null);
  }
  killSwitchStoredLate = null;
}

/** An engage's flag could not be stored: it stays engaged in memory, and this says why. */
function killSwitchFlagNotStored(seq: number, why: string): void {
  if (killSwitchMemory.engaged && seq === killSwitchMemory.seq) killSwitchMemory.notStored = why;
}

/**
 * Send a run its stop for a press: one per run per press, shared with whichever
 * list named it first. Until its request is written, it is one of the press's
 * stops still leaving (KillPress.leaving, stopsLeft).
 */
function stopForPress(press: KillPress, runId: string): Promise<StopOutcome> {
  let sent = press.stops.get(runId);
  if (!sent) {
    press.claimed.add(runId);
    let left!: () => void;
    const leaving = new Promise<void>((resolve) => { left = resolve; });
    press.leaving.add(leaving);
    void leaving.then(() => { press.leaving.delete(leaving); });
    sent = sendAbort(runId, left);
    // sendAbort never rejects: a stop answered, or failed before it was written, has left all the same.
    void sent.then(left, left);
    press.stops.set(runId, sent);
  }
  return sent;
}

/**
 * The stop sent to a run the engine accepted for a start the kill switch
 * caught in flight (its ticket was marked by a press), or null when there is
 * none to send: no press since it arrived, a run the engine finished or
 * refused, or no id a stop can name. Sent once per start (the ticket keeps
 * it), and once per run per press (stopForPress).
 */
function stoppedByKillSwitch(
  ticket: StartTicket | null, started: { state: string; runId: string | null; stopId?: string | null },
  /** Called once with a stop this sends: nobody answers it, and it is owed (keepStartStop). */
  keep?: (runId: string, sent: Promise<StopOutcome>) => void,
): Promise<StopOutcome> | null {
  if (ticket === null) return null;
  if (ticket.stopped !== null) return ticket.stopped;
  if (ticket.press === null || started.state === "completed" || started.state === "refused") return null;
  const runId = started.stopId ?? started.runId;
  if (!runId) return null;
  // One the press's own sweep sent first is kept there.
  const first = !ticket.press.stops.has(runId);
  ticket.stopped = stopForPress(ticket.press, runId);
  if (first) keep?.(runId, ticket.stopped);
  return ticket.stopped;
}

/**
 * A start's ticket marked when ANOTHER dashboard on this database engaged the
 * switch -- its press cannot mark this dashboard's starts -- read from the
 * stored row now: before a start is sent, and once the engine has answered
 * it. A read that fails marks nothing (the entry check already read it, and
 * the run, once recorded, is on the row every sweep reads).
 */
async function markIfEngagedElsewhere(ticket: StartTicket | null): Promise<void> {
  if (ticket === null || ticket.press !== null) return;
  // A stored flag that is not exactly false reads as engaged (shared/kill-switch-flag.ts).
  const stored = await storage.getKillSwitchState().then((one) => rowEngaged(one), () => false);
  if (stored && ticket.press === null) ticket.press = aPress(0);
}

const KILL_SWITCH_START_NOTE = "started while the kill switch was being pressed: stopped as soon as the engine answered the start";

/** What a start the kill switch caught in flight came to, in words. */
function killSwitchStartSentence(runId: string, stop: StopOutcome): string {
  return `Engine run ${runId} was stopped by the kill switch pressed while it was starting: ` + (
    stop.answerUnread ? "the engine answered its stop 2xx, but the rest of the answer was not read (stop sent, answer unread)."
      : stop.stopped ? "the engine accepted the stop."
        : stop.alreadyFinished ? "the engine answered that it had already ended."
          : stop.notInForce ? `${stop.detail}. It may still be running -- press the kill switch again, or use a failsafe pause.`
          : `the stop did not take (${stop.detail}): it may still be running -- press the kill switch again, or use a failsafe pause.`);
}

/** Whether the switch is engaged now: in memory, or on the stored row (read only when memory does not already say so). */
async function killSwitchEngagedNow(): Promise<{ engaged: boolean; systemStatus: string | null }> {
  if (killSwitchMemory.engaged) return { engaged: true, systemStatus: "shutdown" };
  const state = await storage.getKillSwitchState();
  // "true", 1, null or a record stored as the flag reads as engaged, never off (shared/kill-switch-flag.ts).
  return { engaged: rowEngaged(state), systemStatus: state?.systemStatus ?? null };
}

/**
 * Whether the engaged kill switch refuses this signature relay or withdrawal,
 * from the action its request already learnt (actionOfRequest: never a
 * second read).
 *
 *   relay  -- a stop's signature, or one whose action could not be learnt in
 *             time (it may be a stop's), is never refused, and nothing is
 *             read for it. A resume's or a release's is refused while the
 *             switch is engaged -- in memory from the instant it was pressed,
 *             or on the stored row; when the row cannot be read, it is
 *             refused too (it is not a stop). One relayed as a possible stop
 *             that turns out to be a resume's or a release's is withdrawn
 *             once that is learnt (withdrawPossibleStop).
 *   cancel -- withdrawing a resume or a release is let through (it keeps an
 *             engine stopped); withdrawing a stop is refused, and so is one
 *             whose command could not be read.
 *
 * Called by the route's handler with req.params.uuid, the uuid Express
 * decoded and the handler relays: one reading of the uuid, as its guard's.
 */
async function killSwitchRefusesCommand(res: Response, kind: "relay" | "cancel", read: ActionRead): Promise<boolean> {
  const action = read.action;
  if (kind === "relay" && (action === null || !FAILSAFE_RECOVER_ACTIONS.has(action))) return false;
  if (kind === "cancel" && action !== null && FAILSAFE_RECOVER_ACTIONS.has(action)) return false;
  let now: { engaged: boolean; systemStatus: string | null };
  try {
    now = await killSwitchEngagedNow();
  } catch (cause) {
    res.status(503).json({
      message: `Whether the AI kill switch is engaged could not be read (${causeOf(cause)}), and this is not a stop. ` +
        "Nothing was done; try again.",
    });
    return true;
  }
  if (!now.engaged) return false;
  res.status(503).json({ message: KILL_SWITCH_REFUSAL, systemStatus: now.systemStatus });
  return true;
}

export const enforceKillSwitch: RequestHandler = (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    next();
    return;
  }
  // Mounted under "/api", so req.path is relative to that mount: the AI
  // control route arrives here as "/ai-control", not "/api/ai-control".
  // Comparing the full path silently exempted nothing, which would have left
  // no way to switch the kill switch back off.
  const fullPath = withoutTrailingSlashes(`${req.baseUrl}${req.path}`) || req.path;
  // A question about records handed in writes nothing and starts nothing (server/asked.ts), and is asked after an incident.
  if (killSwitchExempt.has(fullPath) || isAsked(req.method, fullPath)) {
    next();
    return;
  }
  const kind = killSwitchClass(req.method, fullPath, req.body);
  // Before the settings are read: a stop does not wait on that read, or fail
  // with it; and a command's handler decides for itself. Every stop the request
  // itself says is one goes by the one list of them (auth.ts isStopFromTheRequest):
  // a deployment's pause, a claim taken down and the gateway's blocking off among them.
  if (kind !== null || isStopFromTheRequest(req)) {
    next();
    return;
  }

  // Engaged in memory from the instant it was pressed: refused at once, with
  // no read -- the stored row may not say so yet.
  if (killSwitchMemory.engaged) {
    res.status(503).json({ message: KILL_SWITCH_REFUSAL, systemStatus: "shutdown" });
    return;
  }
  (async () => {
    const state = await storage.getKillSwitchState();
    // Only a flag that is exactly false lets a write through (shared/kill-switch-flag.ts): a null one held nothing.
    if (!rowEngaged(state) && !killSwitchMemory.engaged) return void next();
    res.status(503).json({ message: KILL_SWITCH_REFUSAL, systemStatus: state?.systemStatus ?? "shutdown" });
  })().catch(next);
};

/**
 * Whether a request path is aimed at the API, whatever spelling it arrived in.
 *
 * Decodes once, collapses repeated slashes, and resolves dot segments, so
 * "/./api/x", "/y/../api/x", "//api/x" and "/%61pi/x" all read as API paths.
 */
function looksLikeApiPath(rawPath: string): boolean {
  let path = rawPath;
  try {
    path = decodeURIComponent(rawPath);
  } catch {
    // A malformed escape cannot be decoded; test what we were given.
  }

  const segments: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }

  return segments[0]?.toLowerCase() === "api";
}

/** Refuse a query parameter that was supplied more than once. */
function badQueryParam(res: Response, value: unknown): boolean {
  if (value !== undefined && typeof value !== "string") {
    res.status(400).json({ message: "Query parameters must be supplied once" });
    return true;
  }
  return false;
}

/** Whether a parsed update actually carries a change worth recording. */
function hasChanges(data: object): boolean {
  return Object.values(data).some((value) => value !== undefined);
}

/**
 * The origins besides this server's own whose pages may call the API with a
 * person's cookies: none. The browser and the desktop window both load the app
 * from this server (electron-main.cjs), so neither is another origin.
 */
const ALLOWED_ORIGINS = new Set<string>([]);

/**
 * Password checks. How fast one account's may be tried from one address is
 * sign-in-pace.ts. Each is a slow hash (password.ts), run off the loop, so how
 * many run at once for one address is bounded here: past that a try is told to
 * come back in a second, whatever it is for, and none of it is counted.
 */
const CHECKS_AT_ONCE_PER_ADDRESS = 50;
const checksOut = new Map<string, number>();

/** The account's name is not lowercased: the lookup is case sensitive, and a casing no account has must not slow the one that has. */
const signInKey = (req: Request, username: string): string => `${placeOf(req.ip)}|${username}`;
/** One's current password, checked to change it, is paced apart: failed sign-ins as a person never keep them from it. */
const changePasswordKey = (req: Request, username: string): string => `change|${signInKey(req, username)}`;

/** Not now: when it may be sent again, for a person and for whatever sends it (`Retry-After`, `tryAgainInSeconds`). */
function comeBack(res: Response, inMs: number, why: (seconds: string) => string): void {
  const seconds = Math.max(1, Math.ceil(inMs / 1_000));
  res.setHeader("Retry-After", String(seconds));
  res.status(429).json({ message: why(seconds === 1 ? "1 second" : `${seconds} seconds`), tryAgainInSeconds: seconds });
}

/**
 * A turn at checking a password, or null when this has answered the request
 * itself: its turn is too far off to be held for, or too many are being checked
 * for its address, or whoever sent it has gone. The turn is taken before anything
 * is awaited, and the caller ends the one it is given exactly once.
 */
async function turnAtPassword(req: Request, res: Response, key: string, whose: string): Promise<((how: HowItEnded) => void) | null> {
  const turn = takeTurn(key);
  if (!turn.in) {
    comeBack(res, turn.inMs, (time) => `Several wrong passwords for ${whose} came from this address, so the next answer takes longer: it can be tried ` +
      `again in ${time}. No other account is held by this, and nobody who is signed in.`);
    return null;
  }
  if (turn.waitMs > 0) {
    const gone = await new Promise<boolean>((done) => {
      const left = () => { clearTimeout(timer); done(true); };
      const timer = setTimeout(() => { res.off("close", left); done(false); }, turn.waitMs);
      res.once("close", left);
    });
    if (gone) {
      turn.end("not_checked");
      return null;
    }
  }
  const place = placeOf(req.ip);
  const out = checksOut.get(place) ?? 0;
  if (out >= CHECKS_AT_ONCE_PER_ADDRESS) {
    turn.end("not_checked");
    comeBack(res, 1_000, (time) => `Many passwords are being checked for this address at once. Try again in ${time}.`);
    return null;
  }
  checksOut.set(place, out + 1);
  return (how) => {
    turn.end(how);
    const others = (checksOut.get(place) ?? 1) - 1;
    if (others > 0) checksOut.set(place, others);
    else checksOut.delete(place);
  };
}

/** Exported for tests, which need a clean slate between cases. */
export function resetLoginThrottle(): void {
  _forgetTriesForTests();
}

function publicUser(user: User): PublicUser {
  const { password: _password, ...rest } = user;
  return rest;
}

/** An API key as it is safe to return: the hash never leaves the server. */
function publicApiKey(key: ApiKey): PublicApiKey {
  const { keyHash: _keyHash, ...rest } = key;
  return rest;
}

function notFound(res: Response, what: string): void {
  res.status(404).json({ message: `${what} not found` });
}

function regenerateSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

function destroySession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => (err ? reject(err) : resolve()));
  });
}

// ==== RETEST: filing a verdict, and answering a status ====

/** Who asked for a retest. A verdict collected later is filed as theirs, and says it was collected. */
interface RetestAsker {
  userId: string | null;
  actor: { userId: string | null; ipAddress: string | null };
  /** The signed-in session, lent to the retest-check asking (server/retest-check-watch.ts adopt); null for no person. */
  sessionId: string | null;
}

interface RetestContext {
  test: { id: string; findings: unknown };
  client: { id: string };
  twinId: number;
  who: RetestAsker;
}

/**
 * The finding a retested twin is about, found from the twin's own recorded
 * place, fetched from the engine -- not from anything the caller sent. A caller
 * who could name the finding to mark fixed could mark any finding fixed, which
 * is the one thing this lifecycle exists to prevent. Throws EngineUnavailable
 * when the engine cannot be asked.
 */
async function findingOfTwin(
  test: { findings: unknown }, clientId: string, twinId: number,
): Promise<{ finding: Finding } | { missing: string }> {
  const runId = runIdOf(test);
  if (!runId) return { missing: "this test has no engine run recorded, so its finding cannot be found" };
  const listed = await engine.listDecisions(runId);
  const twin = listed.decisions.find((one) => one.id === twinId);
  if (!twin) return { missing: `the engine no longer lists decision ${twinId} for this test's run` };
  const key = lifecycle.fingerprint(clientId, {
    type: twin.findingType,
    severity: null, message: null,
    target: twin.target,
    endpoint: twin.endpoint,
    header: null,
  });
  const finding = await storage.findFindingByFingerprint(clientId, key);
  return finding ? { finding } : { missing: "no finding on record matches this decision" };
}

/**
 * What a VERDICT changes: the finding's status, a fix on `closed` only, and
 * an appended check -- filed against the scan record the retest produced
 * (`result.runId`: `scan_record_id` on athena-engine #71), never against the
 * registry id a stop names, which the check keeps as `engineRunId`.
 */
function retestFiling(
  finding: Finding,
  result: engine.RetestResult,
  how: {
    requestedBy: string | null; requestedAt: Date; filedVia: "retest_request" | "retest_watch";
    /** The engine accepted a stop for this run, and it completed with this verdict anyway. */
    completedDespiteStop?: boolean;
    /** A stop was sent for this run, its answer unread, and it completed with this verdict after it. */
    completedAfterUnreadStop?: boolean;
    /** The run ended stopped after its check was recorded, by a stop this dashboard sent and the engine took. */
    stopTakenHere?: boolean;
    /** The run ended stopped after its check was recorded; this dashboard had sent a stop whose answer was not read. */
    stopSentUnreadHere?: boolean;
  },
): { filing: RetestFiling; applied: retests.Applied } {
  const decided = lifecycle.statusFromVerdict(result.verdict, finding.status);
  // A run the engine ended ABORTED after its check was filed: the verdict
  // stands, and is filed -- marked, on the check and the finding, as stopped
  // after its check was recorded, never as a run that finished (anyway).
  // Otherwise a run stopped too late to stop it: the engine did finish, and
  // did decide, so the verdict is filed -- and says so.
  const despite = result.stoppedAfterRecording
    ? ` ${stoppedAfterRecordingSentence(result.stoppedAfterRecording, how)}`
    : how.completedDespiteStop
      ? " Completed despite a stop request."
      : how.completedAfterUnreadStop ? ` ${AFTER_UNREAD_STOP}.` : "";
  // Said on the finding as well as on the check: a verdict the watch collected
  // is the requester's retest, filed when the engine finished it -- not a
  // status they set by hand at that moment.
  const note = how.filedVia === "retest_watch"
    ? `${decided.detail} (Filed by the dashboard when the engine ${result.stoppedAfterRecording ? "ended" : "finished"} ` +
      `the retest requested at ${how.requestedAt.toISOString()}.${despite})`
    : `${decided.detail}${despite}`;
  return {
    filing: {
      findingId: finding.id,
      findingPatch: {
        status: decided.status,
        statusNote: note,
        statusChangedBy: how.requestedBy,
        statusChangedAt: new Date(),
        // Only a `closed` verdict writes these, and they are what makes
        // the claim checkable afterwards.
        ...(decided.fixed
          ? {
            fixedAt: new Date(), fixedByRunId: result.runId, fixedVerdict: result.verdict,
            fixedScanWord: result.scanVerdict?.word ?? null,
          }
          : { fixedAt: null, fixedByRunId: null, fixedVerdict: null, fixedScanWord: null }),
      },
      // Appended, never replaced. The answer given today does not erase
      // the answer given last month: a client asking whether March's
      // findings are gone is owed the sequence, not the last word.
      check: {
        findingId: finding.id,
        verdict: result.verdict,
        scanVerdict: result.scanVerdict ?? null,
        detail: (result.detail || decided.detail) + despite,
        runId: result.runId,
        inventoryDigest: result.inventoryDigest,
        checkedBy: how.requestedBy,
        engineRunId: result.engineRunId,
        filedVia: how.filedVia,
        requestedAt: how.requestedAt,
      },
    },
    applied: { findingId: finding.id, status: decided.status, detail: decided.detail },
  };
}

/**
 * How a verdict whose run ended stopped after its check was recorded is
 * marked, on the check and the finding: with the engine's reason, and whether
 * the stop this dashboard sent was the one taken.
 */
function stoppedAfterRecordingSentence(reason: string, how: { stopTakenHere?: boolean; stopSentUnreadHere?: boolean }): string {
  return `Stopped after its check was recorded (${reason}): the engine filed this verdict's check, then a stop landed ` +
    "and the run ended stopped. The verdict stands." +
    (how.stopTakenHere ? " The stop sent from this dashboard was taken."
      : how.stopSentUnreadHere ? " A stop was sent from this dashboard; its answer was not read." : "");
}

/**
 * Carry a verdict the engine answered to the Retest request itself into the
 * finding it is about. Only ever called with a verdict
 * (engine.RetestAnswer `answer: "verdict"`), never with a status.
 */
async function fileRetestVerdict(
  { test, client, twinId, who }: RetestContext,
  result: engine.RetestResult,
  requestedAt: Date,
): Promise<{ applied: retests.Applied | null; notFiled: string | null }> {
  try {
    const found = await findingOfTwin(test, client.id, twinId);
    if ("missing" in found) return { applied: null, notFiled: found.missing };
    const { filing, applied } = retestFiling(found.finding, result, {
      requestedBy: who.userId, requestedAt, filedVia: "retest_request",
    });
    await storage.updateFinding(filing.findingId, filing.findingPatch);
    await storage.recordCheck(filing.check);
    return { applied, notFiled: null };
  } catch (cause) {
    // The retest itself succeeded; failing to file it is worth saying but
    // is not worth throwing away the verdict the operator asked for.
    if (!(cause instanceof engine.EngineUnavailable)) throw cause;
    return { applied: null, notFiled: cause.message };
  }
}

/**
 * How a watch (server/retests.ts) finds a finding, files a verdict and
 * records its end. A verdict is filed as the user who pressed Retest --
 * `checkedBy` on the check, `statusChangedBy` on the finding -- and says
 * it was collected: `filedVia: "retest_watch"` and `requestedAt` on the
 * check, a sentence on the finding, and a `retest_collected` log entry
 * naming the requester and when they asked.
 */
/**
 * After the dashboard's own filing: a verdict's recording at Athena-Backend as a
 * RETEST CHECK (owner decision 8; server/retest-check-watch.ts). Only for a
 * watch that ENDED with a verdict -- endRetestWatch has filed what this dashboard
 * files -- and only where the retested scan names a backend scan; a retest of a
 * scan this dashboard recorded directly from the engine is noted as not in the
 * backend record, and nothing is sent for it. Called from the watch hook's
 * recordEnd, off every request path: no stop, no 202 and no kill switch awaits
 * it, and a failure here changes nothing about the verdict already filed.
 */
async function askBackendToRecordCheck(checks: RetestCheckWatcher, watch: RetestWatch): Promise<void> {
  if (watch.state !== "verdict") return;
  const test = await storage.getTest(watch.testId);
  if (!test) return;
  const twinRunId = runIdOf(test);
  const backendScanId = backendScanIdOf(test.findings);
  if (backendScanId === null) {
    await checks.noteDashboardDirect(watch, twinRunId);
    return;
  }
  if (twinRunId === null) {
    // No run to name as the twin's: the backend cannot tell the finding. Said on the row as not in the record, nothing sent.
    await storage.noteRetestCheckBackend(watch.engineRunId, {
      state: "not_in_record", recorded: false, reason: null, status: null, findingUuid: null, checkId: null, check: null,
      lastAnswer: null, lastAskedAt: null, lastReadError: null, startedAt: new Date().toISOString(), deadlineAt: new Date().toISOString(),
      endedAt: new Date().toISOString(), twinRunId: null, backendScanId,
      detail: "the scan this retest looked again at names no engine run, so no scan run can be named to Athena-Backend as the twin's; nothing was sent",
    } satisfies RetestCheckRecordView).catch((cause) => console.error(logLine(`[retest-check] ${causeOf(cause)}`)));
    return;
  }
  const result = watch.result as { findingType?: unknown } | null;
  checks.start({
    engineRunId: watch.engineRunId, testId: watch.testId, twinRunId, backendScanId,
    backendEngagementId: backendEngagementIdOf(test.findings),
    findingType: typeof result?.findingType === "string" ? result.findingType : null,
    sessionId: null,
  }, watch);
}

/** How a retest-check asking records its end: a log line naming what the backend said, filed by the asking, never as a person's act now. */
const retestCheckHooks: RetestCheckHooks = {
  async recordEnd(watch, backend) {
    await storage.createActivityLog({
      action: backend.state === "recorded" ? "retest_check_recorded" : backend.state === "not_in_record" ? "retest_check_not_in_record" : "retest_check_unwatched",
      entityType: "test",
      entityId: watch.testId,
      details: {
        engineRunId: watch.engineRunId,
        twinId: watch.twinId,
        twinRunId: backend.twinRunId,
        backendScanId: backend.backendScanId,
        findingUuid: backend.findingUuid,
        checkId: backend.checkId,
        status: backend.status,
        lastAnswer: backend.lastAnswer,
        detail: backend.detail,
        // Asked by the dashboard, as the requester, after the engine finished: not an act of theirs at this moment.
        filedBy: "retest_check_watch",
        requestedBy: watch.requestedBy,
        // A retest check, never closure evidence: the backend's closure standing is untouched by it.
        closureEvidence: false,
      },
      userId: null,
      ipAddress: null,
    });
  },
};

/**
 * How a watch (server/retests.ts) finds a finding, files a verdict and
 * records its end. A verdict is filed as the user who pressed Retest --
 * `checkedBy` on the check, `statusChangedBy` on the finding -- and says
 * it was collected: `filedVia: "retest_watch"` and `requestedAt` on the
 * check, a sentence on the finding, and a `retest_collected` log entry
 * naming the requester and when they asked. After that record -- and only
 * after endRetestWatch has filed -- the backend is asked to record the
 * verdict as a retest check (askBackendToRecordCheck).
 */
const retestWatchHooksFor = (checks: RetestCheckWatcher): retests.WatchHooks => ({
  ...retestWatchHooks,
  async recordEnd(watch) {
    try {
      await retestWatchHooks.recordEnd(watch);
    } finally {
      // Nothing above waits on this, and nothing here can undo the filing above.
      try {
        await askBackendToRecordCheck(checks, watch);
      } catch (cause) {
        console.error(logLine(`[retest-check] retest run ${watch.engineRunId}: the backend could not be asked to record its check: ${causeOf(cause)}`));
      }
    }
  },
});

const retestWatchHooks: retests.WatchHooks = {
  async resolveFinding(watch) {
    const test = await storage.getTest(watch.testId);
    if (!test) return { missing: "the test this retest was run from is no longer on record" };
    const found = await findingOfTwin(test, watch.clientId, watch.twinId);
    return "missing" in found ? found : { findingId: found.finding.id };
  },
  async filingFor(watch, findingId, result) {
    const finding = await storage.getFinding(findingId);
    if (!finding) return { missing: "the finding this retest was about is no longer on record" };
    return retestFiling(finding, result, {
      requestedBy: watch.requestedBy, requestedAt: watch.startedAt, filedVia: "retest_watch",
      // Never "completed despite a stop" for a run the engine ended aborted
      // after recording (retests.stopMarkingOf).
      ...retests.stopMarkingOf(watch, result),
    });
  },
  async recordEnd(watch) {
    const result = (watch.result ?? null) as (engine.RetestResult & { applied?: unknown; notFiled?: unknown }) | null;
    await storage.createActivityLog({
      action: watch.state === "verdict" ? "retest_collected" : `retest_${watch.state}`,
      entityType: "test",
      entityId: watch.testId,
      details: {
        twinId: watch.twinId,
        engineRunId: watch.engineRunId,
        engagementRef: watch.engagementRef,
        state: watch.engineState,
        // Filed on the requester's behalf, by the dashboard, when the engine
        // finished: not an act of theirs at this moment.
        filedBy: "retest_watch",
        requestedBy: watch.requestedBy,
        requestedAt: watch.startedAt.toISOString(),
        ...(result
          ? { verdict: result.verdict, findingType: result.findingType, target: result.target,
            applied: result.applied ?? null, notFiled: result.notFiled ?? null,
            completedDespiteStop: (result as { completedDespiteStop?: unknown }).completedDespiteStop === true,
            completedAfterUnreadStop: (result as { completedAfterUnreadStop?: unknown }).completedAfterUnreadStop === true,
            stoppedAfterRecording: result.stoppedAfterRecording || null,
            stopTakenHere: (result as { stopTakenHere?: unknown }).stopTakenHere === true,
            stopSentUnreadHere: (result as { stopSentUnreadHere?: unknown }).stopSentUnreadHere === true }
          : { reason: watch.reason, error: watch.error }),
      },
      userId: watch.requestedBy,
      ipAddress: watch.requestedFrom,
    });
  },
};

// ==== The backend's record of a hybrid scan (server/collect-watch.ts) ====

/** A row's `findings.backend`, when it is a snapshot (shared/schema.ts BackendRecordSnapshot). */
function backendSnapshotOf(value: unknown): BackendRecordSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const one = value as Record<string, unknown>;
  return typeof one.status === "string" ? (one as unknown as BackendRecordSnapshot) : null;
}

/** A row's `findings.backendMirror`, when it is a reading (shared/schema.ts BackendMirrorReading). */
function backendMirrorOf(value: unknown): BackendMirrorReading | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const one = value as Record<string, unknown>;
  return typeof one.mirrored === "boolean" ? (one as unknown as BackendMirrorReading) : null;
}

/** An ISO 8601 text of a stored time, which storage hands back as a Date or as text; null for none. */
function isoOf(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

/**
 * The snapshot a collected record leaves on the scan's row (`findings.backend`),
 * beside the record's own results and coverage. `direct` is what this
 * dashboard's own poll recorded for the run, to say whether the record's
 * bytes differ from it.
 */
function snapshotOfRecord(record: backendScans.BackendScanRecord, direct: { results: unknown; coverage: unknown }): BackendRecordSnapshot {
  const results = backendScans.recordResults(record);
  const coverage = backendScans.recordCoverage(record);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return {
    status: record.status,
    verdict: record.verdict,
    verdictLabel: record.verdictLabel,
    collectedAt: record.collectedAt,
    detail: record.errorMessage ?? "",
    pdfUrl: record.pdfUrl,
    engagement: record.engagement,
    engineRunId: record.engineRunId,
    differsFromDirect: {
      results: results === null || direct.results == null ? null : !same(results, direct.results),
      coverage: coverage === null || direct.coverage == null ? null : !same(coverage, direct.coverage),
    },
  };
}

/**
 * File the backend's record into a scan's row: the snapshot the list screens
 * read, and the RECORD's results and coverage -- the backend's record is the
 * record of a hybrid scan -- with the counts recounted from them. A row not at
 * an end here takes the record's end as its status and completedAt
 * (server/backend-adoption.ts recordEnd: the one mapping, STATUS_HERE --
 * completed, stopped as aborted, failed); a row a direct read already ended
 * keeps the engine's own word, the record's end beside it in the snapshot. The
 * one path a record is filed by: the collect watch, the status read that finds
 * a record the watch collected but could not file, and the adoption sync's
 * backstop. A hybrid scan is never filed into this dashboard's own findings
 * ledger. Answers the end it wrote, or null when it wrote none.
 *
 * Written onto the row as it is when the write lands, in one storage step
 * (updateTestWith): a Stop's mirror and the live poll write the row's findings
 * too, and a read taken before an await would write back the row as it was
 * before theirs.
 */
async function fileRecordIntoRow(testId: string, record: backendScans.BackendScanRecord): Promise<{ status: string; completedAt: Date } | null> {
  const results = backendScans.recordResults(record);
  const coverage = backendScans.recordCoverage(record);
  const scanVerdict = backendScans.recordScanVerdict(record);
  const wrote: { end: { status: string; completedAt: Date } | null } = { end: null };
  const test = await storage.updateTestWith(testId, (row) => {
    const recorded = (row.findings ?? {}) as Record<string, unknown>;
    const snapshot = snapshotOfRecord(record, { results: recorded.results, coverage: recorded.coverage });
    const end = FINISHED_RUN_STATES.has(row.status) ? null : endOfRecord(record, new Date());
    wrote.end = end;
    return {
      findings: {
        ...recorded,
        backend: snapshot,
        ...(results !== null ? { results } : {}),
        ...(coverage !== null ? { coverage } : {}),
        ...(scanVerdict !== null ? { scanVerdict } : {}),
      },
      ...(results !== null ? countSeverities(results) : {}),
      ...(end !== null ? { status: end.status, completedAt: end.completedAt } : {}),
    };
  });
  if (!test) return null;
  // Ended: the row's reads of its run are counted no more.
  if (wrote.end !== null) forgetRunNotKnown(test.id);
  return wrote.end;
}

/**
 * How a collect watch files the backend's record into the scan's row
 * (fileRecordIntoRow), and records its end. Filed once, by the dashboard whose
 * claim on the watch succeeded (server/collect-watch.ts).
 */
const collectWatchHooks: CollectHooks = {
  async fileRecord(watch, record) {
    await fileRecordIntoRow(watch.testId, record);
  },
  async recordEnd(watch) {
    const record = backendScans.readRecord(watch.record);
    await storage.createActivityLog({
      action: watch.state === "collected" ? "backend_record_collected" : "backend_record_unwatched",
      entityType: "test",
      entityId: watch.testId,
      details: {
        backendScanId: watch.backendScanId,
        engineRunId: watch.engineRunId,
        // Filed by the dashboard when the backend had the record: not an act of any person at this moment.
        filedBy: "collect_watch",
        startedAt: isoOf(watch.startedAt),
        endedAt: isoOf(watch.endedAt),
        lastAnswer: watch.lastAnswer,
        lastReadError: watch.lastReadError,
        ...(record ? { status: record.status, verdict: record.verdict, collectedAt: record.collectedAt, errorMessage: record.errorMessage } : {}),
      },
      userId: null,
      ipAddress: null,
    });
  },
};

// The shape of `backend` in the status answer: shared/backend-record.ts BackendRecordView.

const NOT_ASKED_YET = "Athena-Backend has not been asked to collect this run's record yet: it is asked when the run ends";

/** Where a running collect watch stands, from its last answer, in words. */
function collectingSentence(watch: CollectWatch): string {
  const why = watch.lastReadError ? ` (${watch.lastReadError})` : "";
  switch (watch.lastAnswer) {
    case null: return "Athena-Backend is being asked to collect this run's record";
    case "pending": return "Athena-Backend read the run and it was not over yet; it is asked again";
    case "conflict": return `Athena-Backend says the record already stands; it is being read${why}`;
    case "unavailable": return `Athena-Backend could not collect the record yet${why}; it is asked again`;
    case "refused": return `Athena-Backend refused the collect for the person asking${why}; it is asked again on the next read by a person it allows`;
    case "sign_in_required": return `the collect waits on a person signed in to Athena-Backend reading this scan${why}`;
    default: return `Athena-Backend last answered ${watch.lastAnswer}${why}; it is asked again`;
  }
}

/** The view of a collected record, from the row's snapshot. */
function collectedView(
  test: { id: string },
  base: { scanId: string; engagementId: number | null; mirror: BackendMirrorReading | null },
  snapshot: BackendRecordSnapshot,
): BackendRecordView {
  return {
    ...base,
    collected: true,
    watch: "collected",
    status: snapshot.status,
    verdict: snapshot.verdict,
    verdictLabel: snapshot.verdictLabel,
    detail: snapshot.detail,
    collectedAt: snapshot.collectedAt,
    pdfUrl: snapshot.pdfUrl ? `/api/scans/${encodeURIComponent(test.id)}/backend-pdf` : null,
    engagement: snapshot.engagement ?? null,
    engineRunId: snapshot.engineRunId ?? null,
    differsFromDirect: snapshot.differsFromDirect ?? null,
    lastAnswer: "collected",
    lastReadAt: null,
    lastReadError: null,
  };
}

/**
 * Why a status read starts a hybrid row's collect watch, said in so many words:
 *   finished          -- this read saw the run's end on the engine;
 *   run_not_readable  -- the engine's 404 to this row's reads stands (notKnown):
 *                        this dashboard's key cannot read the run Athena-Backend's
 *                        key launched (decision 7), or the engine has lost it.
 *                        Nothing here saw an end: the backend, whose key can read
 *                        the run, is asked for its record (pending while the run
 *                        goes on), and the record's end ends the row
 *                        (fileRecordIntoRow). Logged as
 *                        `collect_watch_started_run_not_readable`.
 */
type WatchStart =
  | { engineRunId: string | null; because: "finished" }
  | { engineRunId: string | null; because: "run_not_readable"; count: RunNotKnownCount };

/**
 * The `backend` of a status answer for a row naming backend scan `scanId`, from
 * the app's collect watcher (server/collect-watch.ts). Reads storage only -- no
 * backend call is made on a page read's path. When `start` is given, the
 * collect watch is started if none exists, for the reason it names
 * (WatchStart), asking as the person of `sessionId` (null for no person: the
 * watch then waits for a signed-in read); a scan already watched is not watched
 * twice. Every signed-in read while the watch runs lends it its person. A
 * record the watch collected but could not file into the row is filed here,
 * from the watch's record.
 */
async function backendRecordView(
  collectWatcher: CollectWatcher, test: Test, scanId: string, sessionId: string | null, start: WatchStart | null,
): Promise<BackendRecordView> {
  const findings = (test.findings ?? {}) as Record<string, unknown>;
  const base = { scanId, engagementId: backendEngagementIdOf(findings), mirror: backendMirrorOf(findings.backendMirror) };
  const snapshot = backendSnapshotOf(findings.backend);
  if (snapshot !== null) return collectedView(test, base, snapshot);

  let watch = await collectWatcher.view(scanId);
  if (!watch) {
    if (start === null) {
      return {
        ...base, collected: null, watch: null, status: null, verdict: null, verdictLabel: null, detail: NOT_ASKED_YET,
        collectedAt: null, pdfUrl: null, engagement: null, engineRunId: null, differsFromDirect: null,
        lastAnswer: null, lastReadAt: null, lastReadError: null,
      };
    }
    watch = collectWatcher.start({ backendScanId: scanId, testId: test.id, engineRunId: start.engineRunId, sessionId });
    if (start.because === "run_not_readable") {
      // On the record, so the row's end -- when the watch files it -- is seen
      // to come from the backend's record of a run this key never read. Never
      // awaited by the answer: a line that could not be written changes nothing.
      void storage.createActivityLog({
        action: "collect_watch_started_run_not_readable",
        entityType: "test",
        entityId: test.id,
        details: {
          backendScanId: scanId, engineRunId: start.engineRunId, filedBy: "status_route",
          reads: start.count.reads, since: new Date(start.count.since).toISOString(), said: start.count.said,
        },
        userId: null,
        ipAddress: null,
      }).catch((cause) => console.error(logLine(`[collect] the start of the watch for backend scan ${scanId} could not be logged: ${causeOf(cause)}`)));
    }
  } else if (watch.state === "running") {
    collectWatcher.adopt(scanId, sessionId);
  }

  if (watch.state === "collected") {
    const record = backendScans.readRecord(watch.record);
    const filed = record === null
      ? { status: "unknown", verdict: null, verdictLabel: null, collectedAt: isoOf(watch.endedAt), detail: "the record the watch collected could not be read here" }
      : snapshotOfRecord(record, { results: findings.results, coverage: findings.coverage });
    // Claimed and collected, but not on the row yet (a write that did not land): filed now.
    if (record !== null) await fileRecordIntoRow(test.id, record).catch(() => undefined);
    return collectedView(test, base, filed);
  }

  const running = watch.state === "running";
  return {
    ...base,
    collected: false,
    watch: running ? "running" : "unwatched",
    status: "pending",
    verdict: null,
    verdictLabel: null,
    detail: running
      ? collectingSentence(watch)
      : `this dashboard stopped asking Athena-Backend to collect the record at ${isoOf(watch.endedAt) ?? "its deadline"}` +
        `${watch.lastReadError ? ` (${watch.lastReadError})` : ""}; the backend's own collector records the run's end, and the record is read there`,
    collectedAt: null,
    pdfUrl: null,
    engagement: null,
    engineRunId: watch.engineRunId,
    differsFromDirect: null,
    lastAnswer: watch.lastAnswer,
    lastReadAt: isoOf(watch.lastReadAt),
    lastReadError: watch.lastReadError,
  };
}

/** Engine run states in which a retest is still doing something to the target. */
const LIVE_RETEST_STATES = new Set(["queued", "running", "aborting"]);

/**
 * A retest this dashboard stopped waiting for -- the engine did not answer
 * within engineTimeouts.callMs -- keeps its in-flight slot, because engine
 * main runs a retest to its end on one of its worker threads whoever is
 * waiting: freeing the slot at the timeout let a dashboard hold twice its cap
 * of engine threads, then three times, every 20 s. The slot is held until the
 * engine's list of live runs, read every `pollMs`, lists no live retest on
 * that retest's scope (the status poll) -- or, when the engine keeps listing
 * one or its list cannot be read, until `ceilingMs` have passed (the hard
 * ceiling). Which of the two freed it is logged. Tests shorten these.
 */
export const retestSlots = { pollMs: 5_000, ceilingMs: 30 * 60_000 };

/** The most retests one dashboard asks of the engine at once (ATHENA_MAX_INFLIGHT_RETESTS, default 4). */
function maxInflightRetests(): number {
  const set = Number.parseInt(process.env.ATHENA_MAX_INFLIGHT_RETESTS ?? "", 10);
  return Number.isSafeInteger(set) && set >= 1 ? set : 4;
}

/** A watch as the page reads it: its phase, in words, and what stops it. */
function retestView(watched: RetestWatch) {
  const phase = watched.state as retests.RetestPhase;
  const stoppable = phase === "running" || phase === "unwatched";
  return {
    answer: phase === "verdict" ? "verdict" as const : "status" as const,
    phase,
    engineRunId: watched.engineRunId,
    testId: watched.testId,
    twinId: watched.twinId,
    findingId: watched.findingId,
    state: watched.engineState ?? "unknown",
    reason: watched.reason,
    error: watched.error,
    requestedBy: watched.requestedBy,
    startedAt: watched.startedAt,
    lastReadAt: watched.lastReadAt,
    lastReadError: watched.lastReadError,
    stopAcceptedAt: watched.stopAcceptedAt,
    stopUnreadAt: watched.stopUnreadAt ?? null,
    stoppable,
    detail: retestPhaseSentence(phase, {
      ...watched,
      completedDespiteStop: (watched.result as { completedDespiteStop?: unknown } | null)?.completedDespiteStop === true,
      completedAfterUnreadStop: (watched.result as { completedAfterUnreadStop?: unknown } | null)?.completedAfterUnreadStop === true,
      stoppedAfterRecording: (watched.result as { stoppedAfterRecording?: unknown } | null)?.stoppedAfterRecording ?? null,
      stopTakenHere: (watched.result as { stopTakenHere?: unknown } | null)?.stopTakenHere === true,
      stopSentUnreadHere: (watched.result as { stopSentUnreadHere?: unknown } | null)?.stopSentUnreadHere === true,
    }),
    ...(watched.result ? { result: watched.result } : {}),
  };
}

/** What a retest's phase means, said so a status is never read as a verdict. */
function retestPhaseSentence(
  phase: retests.RetestPhase | "refused",
  about: {
    reason: string | null; error: string | null; stopAcceptedAt?: Date | string | null; stopUnreadAt?: Date | string | null;
    completedDespiteStop?: boolean; completedAfterUnreadStop?: boolean; stoppedAfterRecording?: unknown;
    stopTakenHere?: boolean; stopSentUnreadHere?: boolean;
  },
): string {
  switch (phase) {
    case "running":
      return about.stopAcceptedAt
        ? "The engine accepted a stop for this retest and is stopping it. It has not reached a verdict, and nothing has been filed."
        : about.stopUnreadAt
          ? "A stop was sent for this retest, but the engine's answer to it was not read (stop sent, answer unread), so " +
            "whether it is stopping is not known. It has not reached a verdict, and nothing has been filed."
          : "The engine is still running this retest against the target. It has not reached a verdict, and nothing has been filed.";
    case "verdict":
      if (typeof about.stoppedAfterRecording === "string" && about.stoppedAfterRecording !== "") {
        return `The retest reached a verdict and the engine filed its check; a stop (${about.stoppedAfterRecording}) ` +
          "landed while that check was being written, so the run ended stopped. The verdict stands and was filed." +
          (about.stopTakenHere ? " The stop sent from this dashboard was taken."
            : about.stopSentUnreadHere ? " A stop was sent from this dashboard; its answer was not read." : "");
      }
      return about.completedDespiteStop
        ? "The engine accepted a stop for this retest, but the run completed anyway, with a verdict. The verdict was " +
          "filed, marked as completed despite a stop request."
        : about.completedAfterUnreadStop
          ? "A stop was sent for this retest, but the engine's answer to it was not read, and the run completed with a " +
            `verdict. The verdict was filed, marked as ${AFTER_UNREAD_STOP.toLowerCase()}.`
          : "The retest finished with a verdict.";
    case "stopped":
      return "Stopped" + (about.reason ? ` (${about.reason})` : "") +
        " before it reached a verdict. Nothing was filed, and the finding is unchanged.";
    case "failed":
      return "The engine recorded this retest as failed" + (about.error ? `: ${about.error}` : " and gave no reason") +
        ". It reached no verdict; nothing was filed, and the finding is unchanged.";
    case "no_verdict":
      return "The engine finished this retest without a verdict. Nothing was filed, and the finding is unchanged.";
    case "unwatched":
      return "This dashboard stopped waiting for the retest before the engine finished it. It may still be running: stop it " +
        "here or with the kill switch. Its verdict, when it comes, is in the engine's remediation record and was not filed here.";
    case "refused":
      return "The engine's worker queue is full, so the retest was not started" + (about.error ? ` (${about.error})` : "") +
        ". Nothing was sent to the target and nothing was filed. Try again once a running scan has finished.";
  }
}

/**
 * Answer a retest the engine answered with a status, and watch it if it is
 * still running. Nothing here files anything or touches a finding.
 */
async function answerRetestStatus(
  res: Response,
  watcher: retests.RetestWatcher,
  checks: RetestCheckWatcher,
  ctx: RetestContext & { engagementRef: string },
  status: engine.RetestStatus,
): Promise<void> {
  const { test, client, twinId, engagementRef, who } = ctx;
  const log = async (action: string, extra: Record<string, unknown>) => {
    try {
      await storage.createActivityLog({
        action, entityType: "test", entityId: test.id,
        details: { twinId, engagementRef, engineRunId: status.engineRunId, state: status.state, ...extra },
        ...who.actor,
      });
    } catch {
      // The answer -- and a running retest's Stop -- matters more than the log line.
    }
  };

  if (status.httpStatus === 429) {
    await log("retest_refused", { error: status.error });
    return void res.status(429).json({
      error: retestPhaseSentence("refused", status),
      answer: "status", phase: "failed", engineRunId: status.engineRunId, state: status.state,
      reason: status.reason, stoppable: false,
    });
  }

  // A 202 is a run the engine has not finished answering for, whatever state
  // it names: it is watched. A state that already reads ended -- the run
  // finished between the engine's wait and its answer -- is read at once, and
  // its verdict, if it has one, filed. So is a 500 that names a run whose
  // work started (athena-engine #71: the engine failed after registering it,
  // and it is running): watched, with its Stop (engine.retestMayBeRunning).
  if (engine.retestMayBeRunning(status)) {
    if (status.engineRunId !== null) {
      // In memory, synchronously: the answer -- and the Stop's run id in it --
      // goes back without waiting on the watch's row, the log, or the finding.
      watcher.start({
        engineRunId: status.engineRunId, testId: test.id, clientId: client.id, twinId, engagementRef,
        requestedBy: who.userId, requestedFrom: who.actor.ipAddress, engineState: status.state,
      });
      // The requester's session, lent in memory to the retest-check asking that
      // may follow the verdict (server/retest-check-watch.ts): synchronous, reads nothing.
      checks.adopt(status.engineRunId, who.sessionId);
    }
    res.status(202).json({
      answer: "status", phase: "running", engineRunId: status.engineRunId, testId: test.id, twinId, state: status.state,
      reason: status.reason, error: status.error, stoppable: status.engineRunId !== null,
      detail: status.engineRunId !== null
        ? retestPhaseSentence("running", status)
        : "The engine is running this retest but gave it no run id, so no Stop and no kill switch here can name it: " +
          "only the Failsafe console reaches it (pause, stand down or terminate the engine).",
    });
    if (status.engineRunId !== null) void watcher.noteFinding(status.engineRunId).catch(() => undefined);
    await log("retest_started", {});
    return;
  }

  const phase: retests.RetestPhase =
    status.state === "aborted" ? "stopped" : status.state === "failed" ? "failed" : "no_verdict";
  await log(`retest_${phase}`, { reason: status.reason, error: status.error });
  res.json({
    answer: "status", phase, engineRunId: status.engineRunId, testId: test.id, twinId, state: status.state,
    reason: status.reason, error: status.error, stoppable: false,
    detail: retestPhaseSentence(phase, status),
  });
}

/**
 * The relay reads, other than the control plane's, that the read deadline bounds
 * (server/read-deadline.ts): each reads the engine, or the assistant, for display.
 * The engine client's own limits still end its read (engineTimeouts); the
 * deadline frees the browser's connection at its own, shorter, bound.
 */
export const ENGINE_RELAY_READS = [
  "/api/engine/status",
  "/api/engine/runs",
  "/api/engine/kept",
  "/api/engine/value-sources",
  "/api/engine/ai-routes",
  "/api/engine/exposed-persons",
  "/api/engine/assistant-reach",
  "/api/engine/alert-policy",
  "/api/engine/acting-alone",
  "/api/engine/acting-alone/cases",
  "/api/engine/log-batches",
  "/api/engine/admissions",
  "/api/engine/known-assistants",
  "/api/engine/looked-for",
  "/api/scans/:testId",
  "/api/tests/:testId/decisions",
  "/api/compliance/:clientId",
];
export const ASSISTANT_RELAY_READS = ["/api/assistant/status"];

export function registerRoutes(app: Express): void {
  // This app's retest watches, resumed from the record in the background:
  // a restart loses no verdict, and holds up no start-up and no stop.
  // The retest-check askings (server/retest-check-watch.ts): after a watch has
  // ended with a verdict, Athena-Backend is asked to record it as a retest check.
  // Resumed from the record in the background; on no stop's path.
  const checks = new RetestCheckWatcher(storage, retestCheckHooks);
  app.locals.retestCheckWatcher = checks;
  const watcher = new retests.RetestWatcher(storage, retestWatchHooksFor(checks));
  app.locals.retestWatcher = watcher;
  // For tests that reuse one engine run id across cases (as retestWatcher.reset()).
  app.locals.unreadRunHandles = unreadRunHandles;
  watcher.resume();
  checks.resume();
  // This app's collect watches (server/collect-watch.ts): every scan started
  // through Athena-Backend whose run has ended, asked about until the backend
  // has its record. Resumed from the record in the background; on no stop's path.
  const collectWatcher = new CollectWatcher(storage, collectWatchHooks);
  app.locals.collectWatcher = collectWatcher;
  collectWatcher.resume();
  // The tests, read once in the background so a Stop finds its run in memory
  // (storage.peekTest) without asking the database. Holds up nothing.
  setImmediate(() => void storage.getAllTests().catch(() => undefined));
  // And every live API key, with the account behind it, so a Stop presented with one goes from memory
  // (auth.ts apiKeyStopHolder) without asking the database. Holds up nothing.
  setImmediate(() => void learnApiKeys().catch(() => undefined));
  // And the deployments there are to pause, as last read (server/stop-list.ts). Holds up nothing.
  setImmediate(() => void learnKnownDeployments().catch(() => undefined));
  // And the emergency accounts, so a code is known without asking the database (server/emergency.ts). Holds up nothing.
  setImmediate(keepEmergencyAccountsLearnt);
  /** The retests being asked of the engine right now, by test and twin. */
  const retestsInFlight = new Set<string>();
  /**
   * A retest of a finding between its one-at-a-time check and its send: taken
   * in memory, before anything is awaited, so two presses at once cannot both
   * pass the check.
   */
  const retestsReserved = new Set<string>();
  /** Retests the engine may still be running after this dashboard stopped waiting for them (retestSlots). */
  const retestsHeld = new Map<string, { scope: string[]; since: number; runs?: string[] }>();
  // Read by tests, to see which slots are held (as retestWatcher is).
  app.locals.retestsHeld = retestsHeld;
  // A slot held for an unread answer (`runs`, the runs it named) is freed once
  // none of them may still be running: every Stop kept for them has ended --
  // a stop taken, the run ended or unknown to the engine, or cleared by an
  // admin. A slot held for a start that was not answered (no `runs`) is not.
  onHandleEnded = (handle) => {
    const key = `${handle.testId}:${handle.twinId}`;
    const held = retestsHeld.get(key);
    if (!held?.runs) return;
    if (openUnreadRunHandles().some((one) => one.testId === handle.testId && one.twinId === handle.twinId)) return;
    retestsHeld.delete(key);
    console.log(logLine(`[retest] the in-flight slot of retest ${key} is free: every run its unread answer named that kept ` +
      `a Stop (${held.runs.map((one) => JSON.stringify(one)).join(", ")}) has ended here (${handle.ended?.how}).`));
  };
  let heldPoll = false;
  const pollHeldRetests = (): void => {
    if (heldPoll || retestsHeld.size === 0) return;
    heldPoll = true;
    const timer = setTimeout(() => {
      void (async () => {
        let live: engine.ActiveRun[] | null = null;
        try {
          const watched = new Set(watcher.running().map((one) => one.engineRunId));
          live = (await engine.activeRuns()).filter((run) =>
            (run.kind === null || run.kind === "retest") && (LIVE_RETEST_STATES.has(run.state) || run.state === "unknown")
            && !(run.stopId !== null && watched.has(run.stopId)));
        } catch {
          live = null;
        }
        const now = Date.now();
        for (const [key, held] of Array.from(retestsHeld.entries())) {
          const listed = live === null || live.some((run) => {
            const host = run.target === null ? null : hostOf(run.target);
            return host === null || held.scope.includes(host);
          });
          if (!listed) {
            retestsHeld.delete(key);
            console.log(`[retest] the in-flight slot of retest ${key} is free: the engine lists no live retest on ` +
              `${held.scope.join(", ")} any more (status poll).`);
          } else if (now - held.since >= retestSlots.ceilingMs) {
            retestsHeld.delete(key);
            console.error(`[retest] the in-flight slot of retest ${key} is free at the hard ceiling ` +
              `(${Math.round(retestSlots.ceilingMs / 60_000)} min): ` +
              (live === null ? "the engine's list of live runs could not be read" : "the engine still lists a live retest on its scope") +
              ", so it may still be running.");
          }
        }
        heldPoll = false;
        pollHeldRetests();
      })();
    }, retestSlots.pollMs);
    (timer as { unref?: () => void }).unref?.();
  };
  // Another origin's page is told it may call the API only when it is on ALLOWED_ORIGINS, which names none.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Asks nothing of the store and needs no session: how the store answered the calls it was sent (store-health.ts).
  // Always 200 while this server answers: started again for a full disk, it would lose the sessions and the kill
  // switch's flag it holds in memory.
  app.get("/health", (_req, res) => {
    const store = storeHealth();
    res.json(store === null ? { status: "ok" } : { status: "degraded", store });
  });

  // ==== AUTHENTICATION (public) ====
  /** Record that an account signed in or out, or had a session ended, in the background: a line that cannot be written is said in the log, and refuses nobody. */
  const logSession = (
    action: "login" | "logout" | "session_ended", who: { userId: string; ipAddress: string | null }, details: Record<string, unknown> | null = null,
  ): void => {
    const written = (async () => storage.createActivityLog({ action, entityType: "user", entityId: who.userId, details, ...who }))();
    written.catch((cause: unknown) => {
      console.error(`[auth] the ${action} of account ${who.userId} could not be recorded (it went on): ${cause instanceof Error ? cause.message : String(cause)}`);
    });
  };
  /**
   * This account has just signed in, with a password or through its provider. Past its cap, its least recently used
   * session ends (session-cap.ts): its stops still go for a while, and its sign-in to Athena-Backend ends now.
   */
  const endPastTheCap = (req: Request, userId: string): void => {
    for (const { sid, lastUsedAt } of signedInOnceMore(userId, req.sessionID, (gone) => req.sessionStore.destroy(gone))) {
      forgetPerson(sid);
      logSession("session_ended", { userId, ipAddress: req.ip ?? null },
        { why: "the account's cap on sessions", cap: sessionCap.perAccount, lastUsedAt: new Date(lastUsedAt).toISOString() });
    }
  };
  const failed = new FailedSignIns(storage);
  app.locals.failedSignIns = failed;
  const recordFailedSignIn = async (address: string | null, typed: string): Promise<void> => {
    try {
      const account = await storage.getUserByUsername(typed);
      failed.note({
        address, account: account ? { id: account.id, username: account.username } : null,
        why: !account ? "no such account" : account.isActive ? "wrong password" : "this account may not sign in",
      });
    } catch {
      failed.note({ address, account: null, why: "the accounts could not be read again to say why" });
    }
  };
  app.post(
    "/api/auth/login",
    asyncHandler(async (req, res) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ message: "User name and password are required" });
        return;
      }
      // SAFETY: slowed for this account from this address alone, and never refused for long: nobody's wrong passwords
      // keep anybody else from signing in, which is the way to every Stop (sign-in-pace.ts).
      const endTurn = await turnAtPassword(req, res, signInKey(req, parsed.data.username), "this account");
      if (endTurn === null) return;

      let user: User | undefined;
      let ended: HowItEnded = "not_checked";
      try {
        user = await storage.validateUser(parsed.data.username, parsed.data.password);
        // An account that may not sign in counts as a wrong password whatever was
        // sent: a count that told the two apart would say which password was right.
        ended = user?.isActive ? "right" : "wrong";
      } catch (cause) {
        // SAFETY: with its accounts unread nobody is signed in, whatever was sent; and nobody signed in means no Stop
        // from this console, so the answer says what stops without it.
        const why = whyTheStoreFailed(cause);
        if (why === null) throw cause;
        console.error(`[auth] a sign-in was refused: the accounts could not be read: ${cause instanceof Error ? cause.message : String(cause)}`);
        res.status(503).json({ message: `This server cannot read its accounts, so nobody can sign in: ${why}. ${STOPS_WITHOUT_THIS_CONSOLE}` });
        return;
      } finally {
        endTurn(ended);
      }
      if (!user || !user.isActive) {
        res.status(401).json({ message: "Invalid user name or password" });
        // After the answer, and waited for by nothing: which of them it was is for the record, and never in the answer.
        void recordFailedSignIn(req.ip ?? null, parsed.data.username);
        return;
      }

      // Signed in with a default an earlier release shipped with, which anyone
      // who has read the public repository knows: the account must set a new
      // password before it does anything but sign out and send stops. The
      // startup check (init-data.ts flagLegacyDefaultPasswords) finds the same
      // accounts; this also catches one signed in before that check ran.
      // When the mark cannot be written to the account it is held in the
      // session instead (auth.ts loadSessionUser reads it as the account's):
      // let in unmarked, the account would have everything the default's
      // publisher could take; refused, an admin on a legacy default could not
      // reach the kill switch or a scan's Stop while the database was failing.
      // (For an account renamed from "admin", this check is the only one that
      // finds it.)
      // The password this sign-in verified: the session holds nothing once the
      // account's password is another (auth.ts passwordStamp).
      const verifiedHash = user.password;
      let markedInSession = false;
      if (!user.mustChangePassword && isLegacyDefaultPassword(parsed.data.password)) {
        let marked: User | undefined;
        try {
          marked = await storage.updateUser(user.id, { mustChangePassword: true });
        } catch (cause) {
          console.error(`[auth] The account "${user.username}" signed in with a legacy default password, ` +
            `and could not be marked to change it (the mark is held in its session): ${
              cause instanceof Error ? cause.message : String(cause)}`);
        }
        if (marked?.mustChangePassword === true) {
          user = marked;
        } else {
          user = { ...user, mustChangePassword: true };
          markedInSession = true;
        }
        console.warn(`[auth] The account "${user.username}" signed in with a legacy default password: it must set a new one.`);
      }

      await regenerateSession(req);
      req.session.userId = user.id;
      req.session.username = user.username;
      req.session.role = user.role;
      req.session.passwordStamp = passwordStamp(verifiedHash);
      req.session.signedInAt = Date.now();
      if (markedInSession) req.session.mustChangePassword = true;
      // The account as it is now: what this session's stops are authorised by (auth.ts).
      noteAccount(user);
      // T6: the same username and password to Athena-Backend, so this person reads
      // and acts there as themselves. In the background: this sign-in is answered
      // now and never waits on the backend, so no backend fault keeps a person
      // from the kill switch or a Stop (server/person-credential.ts).
      void signInPerson(req.sessionID, user.username, parsed.data.password);

      // SAFETY: a record of the sign-in, not a condition of it. Waited for, its failure on a full disk refused the
      // sign-in, and with it every Stop, pause and kill switch of whoever was signing in.
      logSession("login", { userId: user.id, ipAddress: req.ip ?? null });
      endPastTheCap(req, user.id);

      res.json({ user: publicUser(user) });
    }),
  );

  // ==== PROVIDER SIGN-IN (server/oidc.ts, server/saml.ts) ====
  // Beside the password sign-in, and off until it is configured. The provider says who a person is; an administrator
  // here has said which account that is, or they get nothing. On no stop's path.
  loadProvider();
  loadSaml();
  const attemptCookie = { httpOnly: true, sameSite: "lax" as const, secure: process.env.COOKIE_SECURE === "true", path: "/api/auth/oidc" };
  /** Back to this app's own page, always the same one, with one word of a fixed list for it to say. */
  const backFromProvider = (res: Response, said: SignInReason | "linked" | null): void => {
    res.clearCookie(ATTEMPT_COOKIE, attemptCookie);
    // Whom a SAML provider named here a moment ago is not whom this one did.
    if (said === "no_role") res.clearCookie(UNLINKED_COOKIE, unlinkedCookie);
    res.setHeader("Cache-Control", "no-store");
    // What came of linking is said on the page that began it; the rest on the sign-in page.
    const page = said === "linked" || said === "already_linked" ? "/link-sign-in" : "/";
    res.redirect(302, said === null ? "/" : `${page}?signin=${said}`);
  };
  /** Sign-ins through the provider that were refused, by reason: the first is said and recorded, the rest counted into the next. */
  const refusals = new Map<string, { since: number; unsaid: number }>();
  const providerRefused = (req: Request, reason: SignInReason, detail: string, who: ProviderPerson | null = null, how: "oidc" | "saml" = "oidc"): void => {
    const now = Date.now();
    const last = refusals.get(`${how} ${reason}`);
    if (last && now - last.since < REFUSALS_COUNTED_MS) {
      last.unsaid += 1;
      return;
    }
    refusals.set(`${how} ${reason}`, { since: now, unsaid: 0 });
    const before = last?.unsaid ?? 0;
    console.warn(logLine(`[${how}] a sign-in through the provider was refused: ${detail}${before > 0 ? `; ${before} more since the line before this one` : ""}`));
    void Promise.resolve().then(() => storage.createActivityLog({
      action: "login_refused", entityType: "user", entityId: null, userId: null, ipAddress: req.ip ?? null,
      details: { how, reason, refusedSinceTheLastRecord: before, ...(who ? { issuer: who.issuer, subject: who.subject } : {}) },
    })).catch((cause: unknown) => console.error(`[${how}] a refused sign-in could not be recorded: ${causeOf(cause)}`));
  };
  const attemptOf = (req: Request): string | null => /(?:^|;\s*)athena\.oidc=([\w-]{20,100})(?:;|$)/.exec(req.headers.cookie ?? "")?.[1] ?? null;
  /** What is recorded of a sign-in: who and how, in the provider's words, and a digest of its statement. Never the statement. */
  const providerDetails = (person: ProviderPerson) => ({
    how: "oidc", issuer: person.issuer, subject: person.subject, tokenDigest: person.tokenDigest, providerSaid: { signedInAt: person.signedInAt, methods: person.methods },
  });

  /** The account of whoever a provider says signed in, by its own name for them: an administrator here has said which it is, or there is none. */
  const accountOf = async (person: ProviderPerson): Promise<{ user: User } | { reason: "no_role" | "not_active"; detail: string }> => {
    const seen = await storage.noteProviderSeen(person);
    const user = seen?.userId ? await storage.getUser(seen.userId) : undefined;
    if (!user) return { reason: "no_role", detail: "the provider knows them, and nobody here has given them an account" };
    return user.isActive ? { user } : { reason: "not_active", detail: "their account here is not active" };
  };
  /** A new session, of `user`, whom a provider says signed in. */
  const openFor = async (req: Request, user: User, person: ProviderPerson, how?: "saml"): Promise<void> => {
    await regenerateSession(req);
    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.role = user.role;
    req.session.passwordStamp = passwordStamp(user.password);
    req.session.signedInAt = Date.now();
    req.session.provider = { issuer: person.issuer, subject: person.subject, signedInAt: Date.now(), ...(how ? { how } : {}) };
    noteAccount(user);
  };

  // From memory: the sign-in page waits for no provider and no backend to be drawn.
  app.get("/api/auth/providers", (_req, res) => {
    const label = providerLabel();
    const saml = samlForThePage();
    res.json({ oidc: label === null ? null : { label }, ...(saml === null ? {} : { saml }) });
  });

  app.get("/api/auth/oidc/start", asyncHandler(async (req, res) => {
    try {
      const { attempt, url } = await beginSignIn();
      res.cookie(ATTEMPT_COOKIE, attempt, { ...attemptCookie, maxAge: OIDC_TIMING.attemptMs });
      res.setHeader("Cache-Control", "no-store");
      res.redirect(302, url);
    } catch (cause) {
      const reason = cause instanceof SignInRefused ? cause.reason : "not_accepted";
      providerRefused(req, reason, codeOf(cause));
      backFromProvider(res, reason);
    }
  }));

  app.get("/api/auth/oidc/callback", asyncHandler(async (req, res) => {
    const refuse = (reason: SignInReason, detail: string, who: ProviderPerson | null = null) => {
      providerRefused(req, reason, detail, who);
      backFromProvider(res, reason);
    };
    let came: Awaited<ReturnType<typeof finishSignIn>>;
    try {
      const at = req.originalUrl.indexOf("?");
      came = await finishSignIn(attemptOf(req), at < 0 ? "" : req.originalUrl.slice(at));
    } catch (cause) {
      return refuse(cause instanceof SignInRefused ? cause.reason : "not_accepted", codeOf(cause));
    }
    const { person, link, refresh, statement } = came;
    if (link !== null) {
      // Linking: only for the session that asked, and only while it holds its account.
      const account = req.session?.userId === link ? await accountNow(req) : undefined;
      if (!account) return refuse("not_signed_in", "the session that began linking is not signed in now", person);
      const linked = await storage.linkProviderIdentity(person, account.id, account.username);
      if (!linked) return refuse("already_linked", "the person, or the account, is linked to another", person);
      await storage.createActivityLog({ action: "provider_linked", entityType: "user", entityId: account.id, details: providerDetails(person), ...actor(req) });
      return backFromProvider(res, "linked");
    }
    const theirs = await accountOf(person);
    if (!("user" in theirs)) return refuse(theirs.reason, theirs.detail, person);
    const { user } = theirs;
    await openFor(req, user, person);
    watchProviderSession(req.sessionID, person.subject, refresh, Date.now() + PROVIDER_SESSION_MS);
    // To Athena-Backend by the provider's own statement, as a password sign-in goes there with the password: in the
    // background, so this sign-in never waits on the backend, nor on whether it takes such a statement.
    void signInPersonByStatement(req.sessionID, user.username, statement);
    logSession("login", { userId: user.id, ipAddress: req.ip ?? null }, providerDetails(person));
    endPastTheCap(req, user.id);
    backFromProvider(res, null);
  }));

  // By SAML (server/saml.ts). Athena-Backend checks the provider's statement and says whose it is; which account that is
  // here, and with it the role, is said here, as above.
  /** Back to a page of this console, by a GET whatever the browser came with (303). */
  const backFromSaml = (res: Response, to: string): void => {
    res.clearCookie(SAML_COOKIE, samlCookie);
    res.setHeader("Cache-Control", "no-store");
    res.redirect(303, to);
  };
  const saidOfSaml = (said: SignInReason | "linked"): string => `${said === "linked" || said === "already_linked" ? "/link-sign-in" : "/"}?signin=${said}`;

  app.get("/api/auth/saml/start", asyncHandler(async (req, res) => {
    try {
      const { cookie, url } = await beginSaml(req.query.next);
      res.cookie(SAML_COOKIE, cookie, { ...samlCookie, maxAge: SAML_TIMING.attemptMs });
      res.setHeader("Cache-Control", "no-store");
      res.redirect(302, url);
    } catch (cause) {
      const reason = cause instanceof SignInRefused ? cause.reason : "not_finished";
      providerRefused(req, reason, codeOf(cause), null, "saml");
      backFromSaml(res, saidOfSaml(reason));
    }
  }));

  // The one route that takes a form from another site. It asks for no token of this console's: the attempt this browser
  // began, by a cookie nobody else can send, and the provider's signed answer to that very attempt stand for it.
  app.post(PROVIDER_RETURN, asyncHandler(async (req, res) => {
    const refuse = (reason: SignInReason, detail: string, who: ProviderPerson | null = null) => {
      providerRefused(req, reason, detail, who, "saml");
      if (reason === "no_role" && who !== null) res.cookie(UNLINKED_COOKIE, keepUnlinked(who), { ...unlinkedCookie, maxAge: SAML_TIMING.attemptMs });
      backFromSaml(res, saidOfSaml(reason));
    };
    let came: CameBack | null = null;
    let held = false;
    try {
      came = await finishSaml(req, res);
      const { person, link, next } = came;
      const details = { ...providerDetails(person), how: "saml", providerSaid: null };
      // Nobody is there any more to be signed in.
      if (req.socket.destroyed) return void providerRefused(req, "not_finished", "the browser hung up before Athena-Backend answered", null, "saml");
      if (link !== null) {
        // Linking: only for the session that asked, and only while it holds its account. A form from another site does not
        // bring that session's cookie, so it is found by the id this browser's attempt was begun with.
        const session = await new Promise<Parameters<typeof accountOfSession>[1] | null>((found, failed) =>
          req.sessionStore.get(link.sessionId, (cause, one) => (cause ? failed(cause) : found(one ?? null))));
        const account = session?.userId === link.userId ? await accountOfSession(link.sessionId, session) : undefined;
        if (!account) return refuse("not_signed_in", "the session that began linking is not signed in now", person);
        if (!await storage.linkProviderIdentity(person, account.id, account.username)) return refuse("already_linked", "the person, or the account, is linked to another", person);
        await storage.createActivityLog({ action: "provider_linked", entityType: "user", entityId: account.id, details, userId: account.id, ipAddress: req.ip ?? null });
        return backFromSaml(res, saidOfSaml("linked"));
      }
      const theirs = await accountOf(person);
      if (!("user" in theirs)) return refuse(theirs.reason, theirs.detail, person);
      const { user } = theirs;
      await openFor(req, user, person, "saml");
      came.hold(req.sessionID, user.username);
      held = true;
      logSession("login", { userId: user.id, ipAddress: req.ip ?? null }, details);
      endPastTheCap(req, user.id);
      backFromSaml(res, next);
    } catch (cause) {
      refuse(cause instanceof SignInRefused ? cause.reason : "not_finished", codeOf(cause));
    } finally {
      if (!held) came?.drop();
    }
  }));

  // The two values an administrator links somebody by, for the browser that person has just come back in, and no other.
  app.get(UNLINKED_PATH, (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ person: unlinkedOf(req) });
  });

  // What Athena-Backend says of the service, for a provider that reads that from an address: handed on as it is.
  app.get("/api/auth/saml/metadata", asyncHandler(async (_req, res) => {
    const metadata = await samlMetadata().catch((cause: unknown) => {
      if (!(cause instanceof SignInRefused)) throw cause;
      return cause;
    });
    res.setHeader("Cache-Control", "no-store");
    if (metadata === null || metadata instanceof SignInRefused) {
      const off = metadata !== null && (metadata.reason === "off" || metadata.reason === "no_https");
      return void res.status(off ? 404 : 503).json({
        message: off ? "Signing in through a SAML provider is not set up here." : "Athena-Backend, which describes this service to a SAML provider, gave no description. Try again shortly.",
      });
    }
    // A file for a provider, and never a page of this console.
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.type("application/samlmetadata+xml").send(metadata);
  }));

  // ==== AN EMERGENCY CODE (server/emergency.ts) ====
  // SAFETY: the way to the stops when nobody can sign in the ordinary way. It reads no store and asks no other
  // server: the code is known, or not, from memory. It counts no failures: nobody is kept out by another's guesses.
  app.post(
    "/api/auth/emergency",
    asyncHandler(async (req, res) => {
      const parsed = emergencySignInSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ message: "The emergency code is required" });
        return;
      }
      const from = req.ip ?? null;
      const account = emergencyAccountFor(parsed.data.code);
      if (!account) {
        if (!emergencyAccountsKnown()) {
          res.status(503).json({ message: "This server has not been able to read its emergency accounts since it started, so it does not know this code yet. It keeps trying: send it again shortly." });
          return;
        }
        emergencyRefused(from);
        res.status(401).json({ message: "This code opens no emergency account" });
        return;
      }
      await regenerateSession(req);
      req.session.emergency = { id: account.id, holder: account.holder, until: Date.now() + EMERGENCY_TIMING.sessionMs };
      emergencyUsed(account, from, parsed.data.drill === true);
      res.json({ emergency: { holder: account.holder } });
    }),
  );

  app.post(
    "/api/auth/logout",
    asyncHandler(async (req, res) => {
      const who = actor(req);
      if (req.session) {
        await destroySession(req);
      }
      res.clearCookie("athena.sid");
      if (who.userId) logSession("logout", { ...who, userId: who.userId });
      res.json({ success: true });
    }),
  );

  app.get(
    "/api/auth/check",
    asyncHandler(async (req, res) => {
      // From memory: this page is the one left when the store does not answer.
      const emergency = emergencySession(req);
      if (emergency) {
        res.json({ authenticated: true, emergency: { holder: emergency.holder } });
        return;
      }
      const ended = endedByCap(req.session?.userId ? req.sessionID : undefined);
      if (ended !== null) {
        res.json({ authenticated: false, signedOut: ended.signedOut });
        return;
      }
      if (req.session?.userId) {
        const stored = await storage.getUser(req.session.userId);
        const user = stored && stored.isActive ? asTheSessionHoldsIt(req, stored) : undefined;
        if (user) {
          res.json({ authenticated: true, user: publicUser(user) });
          return;
        }
        // Opened through the provider, and too old or no longer vouched for: its stops are still there, and the page that has them.
        const why = whyStopsOnly(req);
        if (stored?.isActive && req.session.passwordStamp === passwordStamp(stored.password) && why !== null) {
          res.json({ authenticated: true, user: publicUser(stored), stopsOnly: why, ...(req.session.provider?.how ? { through: req.session.provider.how } : {}) });
          return;
        }
      }
      res.json({ authenticated: false });
    }),
  );

  // Everything below requires a session.
  // A change to the AI Control settings takes its place in line the moment it
  // arrives -- before the session guard, or anything else, is awaited -- so
  // its write is ordered by when it was pressed, not by how long its
  // authorisation took (the writes, and `superseded`, below at PATCH
  // /api/ai-control).
  let aiControlArrivals = 0;
  const aiControlSeq = new WeakMap<Request, number>();
  app.patch("/api/ai-control", (req, _res, next) => {
    aiControlArrivals += 1;
    aiControlSeq.set(req, aiControlArrivals);
    next();
  });
  // Every scan and retest start is registered as it arrives, so a kill switch
  // pressed while it is starting catches it (trackStart, pressKillSwitch).
  app.post("/api/scans", trackStart("scan"));
  app.post("/api/tests/:testId/retest", trackStart("retest"));

  app.use("/api", requireAuth);

  // One press for all three on the server's own page (server/stop-page.ts): the other two products' stops and every scan's leave now, before
  // the kill switch's own handler asks who may engage it, and that handler goes on without waiting for either.
  app.patch("/api/ai-control", (req, res, next) => {
    if (res.locals.stopEveryProduct === true) res.locals.others = pressEveryOther(req);
    next();
  });

  // Every request from here on is served as its signed-in person: whatever it
  // sends Athena-Backend that is not a stop goes with their own sign-in (T6,
  // server/person-credential.ts). Synchronous and reads nothing, so a stop
  // passes through it at once; no stop ever goes as the person.
  app.use("/api", asThePerson);

  // What weakens a guard is noted once it was answered, and nothing waits for the note (server/weakened-guards.ts).
  for (const [method, path] of weakened.WATCHED_ROUTES) app[method.toLowerCase() as "post" | "patch" | "delete"](path, weakened.noteWeakened(method, path));

  // An account that must change its password may do that, sign out, read
  // itself and send every stop; everything else answers 403 (auth.ts).
  app.use("/api", requirePasswordChanged);

  // ...and, for writes, that the kill switch is not engaged.
  app.use("/api", enforceKillSwitch);

  // ==== RELAY READS: ONE TOTAL DEADLINE (SAFETY) ====
  //
  // Every read this server relays from a backend, other than a stop's, holds the
  // browser's connection for at most one total deadline, headers and body
  // (server/read-deadline.ts): past it the browser is answered 504 or cut, and a
  // control-plane read is cancelled with it. A browser keeps few connections to
  // this server, and a stop needs one, so no stalled read may keep one. GETs only:
  // no stop, pause, stand-down, terminate or revoke is a GET, and a control-plane
  // stop is never given a read's signal (control-plane.ts readSignalFor). The
  // failsafe console's reads, which the control plane judges stops, are not
  // mounted here: server/failsafe.ts bounds each itself. Economics is bounded in
  // its own relay (server/economics.ts), by the same deadline.
  app.use("/api/assurance", boundedRelayRead({ who: "Athena-Backend", what: "this assurance read" }));
  // The record's reads (the Engagements page, a client's backend findings, a
  // report by its backend uuid): GETs, bounded like every other relay read. The
  // adoption sync is a POST and bounds itself (server/backend-adoption.ts).
  app.use("/api/record", boundedRelayRead({ who: "Athena-Backend", what: "this record read" }));
  app.get(ENGINE_RELAY_READS, boundedRelayRead({ who: "the engine", what: "this engine read" }));
  app.get(ASSISTANT_RELAY_READS, boundedRelayRead({ who: "the assistant", what: "its status" }));

  // ==== SIGNING IN TO ATHENA-BACKEND (T6) ====
  // A person whose password on Athena-Backend is not the one they use here, or
  // whose backend could not be reached when they signed in, or whose backend
  // sign-in has ended, signs in to it with this: their own username, and the
  // password the backend knows. Only from a signed-in session -- an API key has
  // no backend sign-in of its own. The backend limits these sign-ins itself.
  // Never needed for a stop, which goes as the stop credential.
  app.post(
    "/api/auth/backend-sign-in",
    asyncHandler(async (req, res) => {
      const parsed = backendSignInSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ message: "password is required" });
        return;
      }
      const user = req.currentUser;
      if (!user || !req.session?.userId || req.session.userId !== user.id) {
        res.status(403).json({ message: "Athena-Backend is signed in to from a signed-in session, not with an API key" });
        return;
      }
      if (!assurance.isConfigured()) {
        res.status(503).json({ error: "no Athena control plane is configured, so there is nothing to sign in to", code: "backend_unavailable" });
        return;
      }
      const backend = await signInPerson(req.sessionID, user.username, parsed.data.password);
      const { refused, ...state } = backend;
      if (state.state === "signed_in") {
        res.json({ backend: state });
        return;
      }
      res.status(refused ? 403 : 503).json({ error: state.detail, code: SIGN_IN_REQUIRED, backend: state });
    }),
  );

  // ==== LINKING ONE'S OWN PROVIDER SIGN-IN (server/oidc.ts, server/saml.ts) ====
  // An account that was here before is linked by its holder, signed in to it and giving its password: never by an email
  // address or a username that happens to match, which would hand an account to whoever is given that address next.
  app.get("/api/auth/oidc/mine", asyncHandler(async (req, res) => {
    const mine = (await storage.getProviderIdentities()).find((one) => one.userId === req.currentUser?.id);
    const saml = samlLabel();
    res.json({
      label: providerLabel(), linked: mine ? { name: mine.name, linkedAt: mine.linkedAt, ...(mine.issuer.startsWith("saml:") ? { how: "saml" } : {}) } : null,
      ...(saml === null ? {} : { saml }),
    });
  }));

  /** Send the holder of an account, by its password, to a provider to link it: `begin` keeps the attempt and says where they go. */
  const askToLink = async (req: Request, res: Response, begin: (link: { userId: string; sessionId: string }) => Promise<string>): Promise<void> => {
    const parsed = backendSignInSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).json({ message: "password is required" });
    const user = req.currentUser;
    if (!user || !req.session?.userId || req.session.userId !== user.id) {
      return void res.status(403).json({ message: "A sign-in is linked from a signed-in session, not with an API key" });
    }
    const endTurn = await turnAtPassword(req, res, changePasswordKey(req, user.username), "this account's current password");
    if (endTurn === null) return;
    let ended: HowItEnded = "not_checked";
    try {
      ended = (await verifyPassword(parsed.data.password, user.password)).ok ? "right" : "wrong";
    } finally {
      endTurn(ended);
    }
    if (ended !== "right") return void res.status(400).json({ message: "Nothing was linked: the password is incorrect." });
    try {
      res.json({ url: await begin({ userId: user.id, sessionId: req.sessionID }) });
    } catch (cause) {
      res.status(503).json({ message: `Nothing was linked: the identity provider could not be asked (${codeOf(cause)}). Try again shortly.` });
    }
  };

  app.post("/api/auth/oidc/link", asyncHandler((req, res) => askToLink(req, res, async ({ userId }) => {
    const { attempt, url } = await beginSignIn(userId);
    res.cookie(ATTEMPT_COOKIE, attempt, { ...attemptCookie, maxAge: OIDC_TIMING.attemptMs });
    return url;
  })));

  app.post("/api/auth/saml/link", asyncHandler((req, res) => askToLink(req, res, async (link) => {
    const { cookie, url } = await beginSaml("/", link);
    res.cookie(SAML_COOKIE, cookie, { ...samlCookie, maxAge: SAML_TIMING.attemptMs });
    return url;
  })));

  // ==== CHANGING ONE'S OWN PASSWORD ====
  // The one write an account that must change its password may make. The
  // current password is verified (and failures counted as a sign-in's are, under
  // a counter of its own);
  // the new one must meet newPasswordRefusal. Setting it clears
  // mustChangePassword, and ends the account's other sessions: one signed in
  // with the old password -- by whoever else knew it -- holds nothing after.
  app.post(
    "/api/auth/change-password",
    asyncHandler(async (req, res) => {
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ message: "currentPassword and newPassword are required" });
        return;
      }
      const user = req.currentUser;
      if (!user || !req.session?.userId || req.session.userId !== user.id) {
        res.status(403).json({ message: "A password is changed from a signed-in session, not with an API key" });
        return;
      }
      const endTurn = await turnAtPassword(req, res, changePasswordKey(req, user.username), "this account's current password");
      if (endTurn === null) return;
      const { currentPassword, newPassword } = parsed.data;
      // One change at a time per account, verified against the password as it is
      // when this change takes its turn: two changes sent together with the same
      // current password both verified it and both wrote, and the one written last
      // stood while the other was told it had changed (#65 review round 2, N2).
      // (In this process: dashboards sharing a database each serialise their own.)
      await changingPasswordOf(user.id, async () => {
        let account: User | undefined;
        let ended: HowItEnded = "not_checked";
        try {
          account = await storage.getUser(user.id);
          if (account?.isActive) ended = (await verifyPassword(currentPassword, account.password)).ok ? "right" : "wrong";
        } finally {
          endTurn(ended);
        }
        if (!account || !account.isActive) {
          refuseNotSignedIn(req, res);
          return;
        }
        if (ended !== "right") {
          res.status(400).json({ message: "The password was not changed: the current password is incorrect." });
          return;
        }
        const refusal = newPasswordRefusal(newPassword, currentPassword, account.username);
        if (refusal !== null) {
          res.status(400).json({ message: `The password was not changed: ${refusal}.` });
          return;
        }
        // A change the account was made to make -- marked on the account, or in this
        // session when the mark could not be written: its password was one others
        // could know, so an API key minted under it is a standing grant of the same
        // takeover. Its keys are revoked before the password is written; when that
        // fails, nothing is changed and the account stays marked.
        const required = account.mustChangePassword === true || req.session.mustChangePassword === true;
        let revokedKeys: string[] = [];
        if (required) {
          try {
            revokedKeys = await revokeApiKeysOf(account.id);
          } catch (cause) {
            res.status(503).json({
              message: `The password was not changed: this account's API keys could not be revoked (${causeOf(cause)}). Try again.`,
            });
            return;
          }
        }
        const updated = await storage.updateUser(account.id, { password: newPassword, mustChangePassword: false });
        if (!updated) {
          notFound(res, "User");
          return;
        }
        // This session goes on under the new password; every other one holds nothing
        // but its stops (auth.ts passwordStamp), whenever it was saved.
        req.session.passwordStamp = passwordStamp(updated.password);
        delete req.session.mustChangePassword;
        noteAccount(updated);
        endOtherSessions(req.sessionStore, account.id, req.sessionID);
        await storage.createActivityLog({
          action: "password_changed", entityType: "user", entityId: account.id,
          details: { required, ...(required ? { apiKeysRevoked: revokedKeys } : {}) }, ...actor(req),
        });
        res.json({ user: publicUser(updated) });
      });
    }),
  );

  // ==== CLIENTS ====
  app.get("/api/clients", asyncHandler(async (_req, res) => {
    res.json(await storage.getAllClients());
  }));

  app.get("/api/clients/:id", asyncHandler(async (req, res) => {
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    res.json(client);
  }));

  app.post("/api/clients", requireClientChanger, asyncHandler(async (req, res) => {
    const data = createClientSchema.parse(req.body);
    const client = await storage.createClient(data);
    await storage.createActivityLog({
      action: "created", entityType: "client", entityId: client.id,
      details: { name: client.name, company: client.company }, ...actor(req),
    });
    res.status(201).json(client);
  }));

  app.patch("/api/clients/:id", requireClientChanger, asyncHandler(async (req, res) => {
    const data = updateClientSchema.parse(req.body);
    // Here alone it would differ from what Athena-Backend authorises, and an end moved forward would stop nothing.
    if ((data.testingWindowStart !== undefined || data.testingWindowEnd !== undefined) &&
      ((await storage.getClient(req.params.id))?.backendEngagementId ?? null) !== null) {
      return void res.status(409).json({ message: "This client has an engagement at Athena-Backend: set or close its testing window on the client's page, which asks there first.", reason: "window_at_the_backend" });
    }
    const client = await storage.updateClient(req.params.id, data);
    if (!client) return notFound(res, "Client");
    if (hasChanges(data)) {
      await storage.createActivityLog({ action: "updated", entityType: "client", entityId: client.id, details: null, ...actor(req) });
    }
    res.json(client);
  }));

  /**
   * The client's backend engagement, read from Athena-Backend as the person
   * when the client names one (decision 2): its name, status, scope and window
   * as the backend holds them, beside what this dashboard recorded -- the id,
   * the testing window, and the hosts of the client's sites (the scope the
   * next launch widens the engagement to). Asked for, never on a page's load.
   */
  app.get("/api/clients/:id/backend-engagement", boundedRelayRead({ who: "Athena-Backend", what: "this engagement read" }), asyncHandler(async (req, res) => {
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    const sites = await storage.getSitesByClient(client.id);
    const recorded = {
      backendEngagementId: client.backendEngagementId,
      testingWindowStart: client.testingWindowStart,
      testingWindowEnd: client.testingWindowEnd,
      hosts: hostsOf(sites),
    };
    if (client.backendEngagementId === null) return void res.json({ ...recorded, engagement: null });
    try {
      res.json({ ...recorded, engagement: await backendScans.getEngagement(client.backendEngagementId) });
    } catch (cause) {
      if (refuseForBackend(res, cause, "reading the client's backend engagement", false)) return;
      throw cause;
    }
  }));

  /**
   * Renew the client's testing window: to `days` from now (90 unless said), and from now unless it is open already,
   * on the client's backend engagement first -- re-dated as the person, so the
   * backend's own refusal stands and the window here is never ahead of the
   * authority there -- and then on the client's record. A person's act, pressed
   * and confirmed on the Clients page; never done on its own (decision 2).
   */
  app.post("/api/clients/:id/testing-window/renew", requireClientChanger, asyncHandler(async (req, res) => {
    const data = renewTestingWindowSchema.parse(req.body ?? {});
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    const days = data.days ?? DEFAULT_TESTING_WINDOW_MS / DAY_MS;
    const now = new Date();
    let start = now;
    const end = new Date(now.getTime() + days * DAY_MS);
    let engagement: backendScans.BackendEngagement | null = null;
    if (client.backendEngagementId !== null) {
      try {
        const current = await backendScans.getEngagement(client.backendEngagementId);
        // A window that is open keeps its start. Moved to now, it would begin in the future of a backend whose clock is a
        // moment behind this one, and the backend stops the open scans of a window that has not begun.
        const from = new Date(current.testingWindowStart ?? NaN);
        if (from <= now && now <= new Date(current.testingWindowEnd ?? NaN)) start = from;
        engagement = await backendScans.patchEngagement(current, { testingWindowStart: start, testingWindowEnd: end });
      } catch (cause) {
        if (refuseForBackend(res, cause, "renewing the testing window", false)) return;
        throw cause;
      }
    }
    const updated = await storage.updateClient(client.id, { testingWindowStart: start, testingWindowEnd: end });
    if (!updated) return notFound(res, "Client");
    await storage.createActivityLog({
      action: "testing_window_renewed", entityType: "client", entityId: client.id,
      details: {
        days, testingWindowStart: start.toISOString(), testingWindowEnd: end.toISOString(),
        backendEngagementId: client.backendEngagementId, ...(engagement === null ? { backendEngagementRedated: false } : { backendEngagementRedated: true }),
      },
      ...actor(req),
    });
    res.json({ client: updated, engagement, days });
  }));

  /** The retests of a client that may still be running, as this process holds them: read from memory, waited for by nothing. */
  const retestsHere = (clientId: string, testIds: ReadonlySet<string>): Array<{ runId: string; testId: string; watched: boolean; at?: string | null }> => [
    ...watcher.running().filter((one) => one.clientId === clientId).map((one) => ({ runId: one.engineRunId, testId: one.testId, watched: true, at: one.engineMark })),
    ...openUnreadRunHandles().filter((one) => testIds.has(one.testId)).map((one) => ({ runId: one.runId, testId: one.testId, watched: false })),
  ];
  /** Those another dashboard on this database watches too. */
  const retestsOnRecord = async (clientId: string) =>
    (await storage.getOpenRetestWatches(new Date(Date.now() - retests.retestWatch.keepUnwatchedMs)))
      .filter((one) => one.clientId === clientId).map((one) => ({ runId: one.engineRunId, testId: one.testId, watched: true, at: one.engineMark }));
  /** The retests of these tests that are being asked of the engine, or that it never answered for: no stop can name them yet. */
  const retestsStarting = (testIds: ReadonlySet<string>): number => {
    const unanswered = Array.from(retestsHeld.entries()).filter(([, held]) => held.runs === undefined).map(([key]) => key);
    return new Set([...Array.from(retestsInFlight), ...Array.from(retestsReserved), ...unanswered]
      .filter((key) => testIds.has(key.slice(0, key.lastIndexOf(":"))))).size;
  };

  /** A client's scans and retests that may be running, from this server's memory; `runs` null when its recorded scans were never read. */
  const runsOfClient = (clientId: string): { runs: ClientRun[] | null; starting: number } => {
    const tests = storage.peekAllTests()?.filter((one) => one.clientId === clientId) ?? null;
    if (tests === null) return { runs: null, starting: 0 };
    const targetOf = (test: Test | undefined) => {
      const target = (test?.findings as { target?: unknown } | null | undefined)?.target;
      return typeof target === "string" ? target : null;
    };
    const at = (value: Date | null | undefined) => (value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : null);
    const ids = new Set(tests.map((one) => one.id));
    const begun = new Map(watcher.running().map((one) => [one.engineRunId, one.startedAt]));
    return {
      runs: [
        ...tests.filter((one) => unfinishedStopIdOf(one) !== null || unfinishedWithoutRunId(one)).map((one): ClientRun => ({
          kind: "scan", testId: one.id, runId: unfinishedStopIdOf(one), target: targetOf(one), startedAt: at(one.startedAt),
        })),
        ...retestsHere(clientId, ids).map((one): ClientRun => ({
          kind: "retest", testId: one.testId, runId: one.runId, target: targetOf(tests.find((test) => test.id === one.testId)), startedAt: at(begun.get(one.runId)),
        })),
      ],
      starting: retestsStarting(ids),
    };
  };

  /** One client as its page lists it: its sites with the host each names, its window, and what may be running. Nothing is asked of anybody. */
  app.get("/api/clients/:id/sites-and-runs", asyncHandler(async (req, res) => {
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    const sites = await storage.getSitesByClient(client.id);
    const answer: ClientSitesAndRuns = {
      client: {
        id: client.id, name: client.name, company: client.company, email: client.email, phone: client.phone, notes: client.notes,
        backendEngagementId: client.backendEngagementId,
        testingWindowStart: client.testingWindowStart?.toISOString() ?? null, testingWindowEnd: client.testingWindowEnd?.toISOString() ?? null,
      },
      sites: sites.map((one) => ({ id: one.id, name: one.name, url: one.url, environment: one.environment, host: hostOf(one.url) })),
      ...runsOfClient(client.id),
    };
    res.setHeader("Cache-Control", "no-store");
    res.json(answer);
  }));

  /** Whether the person's account at Athena-Backend may give authority from here, as a scan's start asks it (decision 3); answers the request when not. */
  async function mayGiveAuthority(res: Response): Promise<boolean> {
    const { role, username } = await backendScans.whoAmI();
    if (role === "admin") return true;
    res.status(403).json({
      error: `Your Athena-Backend account${username ? ` (${username})` : ""} has the role ${role ?? "none this dashboard reads"}. Only an admin's ` +
        "account adds to what an engagement authorizes from this dashboard, as only an admin's starts a scan. Nothing was sent.",
      reason: "backend_role_not_admin",
    });
    return false;
  }

  /**
   * Make the client's engagement at Athena-Backend now, or name in it the sites it does not name:
   * what the first scan, and every one after it, does by itself (ensureEngagement). It gives
   * authority, so it is refused while the kill switch is engaged and when the backend cannot be
   * asked. It starts nothing and takes nothing away.
   */
  app.post("/api/clients/:id/backend-engagement", requireClientChanger, asyncHandler(async (req, res) => {
    z.object({}).strict().parse(req.body ?? {});
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    const hosts = hostsOf(await storage.getSitesByClient(client.id));
    if (hosts.length === 0) {
      return void res.status(409).json({ error: "This client has no site whose host can be read. Add one first: an engagement authorizes hosts.", reason: "no_sites" });
    }
    try {
      if (!await mayGiveAuthority(res)) return;
      const { engagement, created, widenedBy } = await ensureEngagement(client, hosts);
      takenOut.delete(client.id);
      if (created || widenedBy.length > 0) {
        await storage.createActivityLog({
          action: created ? "backend_engagement_created" : "backend_engagement_widened", entityType: "client", entityId: client.id,
          details: { backendEngagementId: engagement.id, hosts: created ? hosts : widenedBy }, ...actor(req),
        });
      }
      res.status(created ? 201 : 200).json({ engagement, created, widenedBy });
    } catch (cause) {
      if (refuseForBackend(res, cause, "The client's engagement", false)) return;
      throw cause;
    }
  }));

  /**
   * Set the client's testing window to two dates: on its engagement first, as the person, and then
   * here, so the window here is never ahead of the authority there. It may give authority, so it is
   * an ordinary write. The backend asks the open scans the new window does not hold to stop; what it
   * says of them is passed on.
   */
  app.post("/api/clients/:id/testing-window", requireClientChanger, asyncHandler(async (req, res) => {
    const { start, end } = setTestingWindowSchema.parse(req.body);
    const problem = windowProblem(start, end);
    if (problem !== null) return void res.status(400).json({ message: problem });
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    let changed: backendScans.ChangedEngagement = { engagement: null, ended: null };
    if (client.backendEngagementId !== null) {
      try {
        changed = await backendScans.dateEngagement(client.backendEngagementId, start, end);
      } catch (cause) {
        if (refuseForBackend(res, cause, "Setting the testing window", false)) return;
        throw cause;
      }
    }
    const updated = await storage.updateClient(client.id, { testingWindowStart: start, testingWindowEnd: end });
    if (!updated) return notFound(res, "Client");
    await storage.createActivityLog({
      action: "testing_window_set", entityType: "client", entityId: client.id,
      details: {
        testingWindowStart: start.toISOString(), testingWindowEnd: end.toISOString(), backendEngagementId: client.backendEngagementId,
        ...(changed.ended?.scans ? { scansAskedToStop: changed.ended.scans.map((one) => one.scanId) } : {}),
      },
      ...actor(req),
    });
    res.json({ client: updated, ...changed });
  }));

  // ---- Taking authority away ----
  //
  // SAFETY: closing a window, taking hosts out and deleting a site are stops. Each is authorised from the
  // session in memory (auth.ts takesAuthorityAway) and passes an engaged kill switch. What is read first --
  // which engagement it is, and its scope as it stands -- has STORE_FOR_A_STOP_MS, all of it together: past
  // that, what the page read is used. Every run that loses its authority is sent its own Stop from here at
  // the same moment the withdrawal goes, neither waiting for the other: Athena-Backend stops the scans it
  // knows, and knows no retest. What is written here comes after both, and is not waited for longer than that.

  const STORE_FOR_A_STOP_MS = 250;
  /** How long the answer waits for what the engine says of the Stops. They have been sent; a run it has not answered for reads "not known". */
  const ENGINE_SAYS_WITHIN_MS = 5_000;
  const inTime = <T,>(work: Promise<T>, ms = STORE_FOR_A_STOP_MS): Promise<{ value: T } | null> => new Promise((done) => {
    const timer = setTimeout(() => done(null), ms);
    work.then((value) => done({ value }), () => done(null)).finally(() => clearTimeout(timer));
  });

  /** Send each of these runs its Stop, now. What comes of each, once the engine has answered or its time is over. */
  function stopThese(req: Request, res: Response, runs: ClientRun[]): Promise<Array<{ run: ClientRun; stop: ScanStop | null }>> {
    const rows = runs.flatMap((run) => (run.kind === "scan" ? [storage.peekTest(run.testId)] : [])).filter((one): one is Test => one !== undefined);
    const askedThere = new Set<string>();
    const watched = new Set(watcher.running().map((one) => one.engineRunId));
    const sent = runs.map((run): { run: ClientRun; answer: Promise<ScanStop | null> } => {
      const row = rows.find((one) => one.id === run.testId);
      return {
        run,
        answer: run.runId === null ? Promise.resolve(null)
          : run.kind === "retest" ? stopRetestBeforeDeleting(req, watcher, { runId: run.runId, testId: run.testId, watched: watched.has(run.runId), at: watcher.peek(run.runId)?.engineMark }, "authority_taken")
            : row ? stopScan(req, row, run.runId, "authority_taken") : Promise.resolve(null),
      };
    });
    askTheBackendToo(actor(req), rows, askedThere, "authority_taken");
    const all = Promise.all(sent.map(({ run, answer }) => inTime(answer, ENGINE_SAYS_WITHIN_MS).then((said) => ({ run, stop: said?.value ?? null }))));
    void all.then((done) => afterAnswer(res, () => mirrorStopsToBackend(
      actor(req), done.flatMap((one) => (one.run.kind === "scan" && one.stop ? [one.stop] : [])), "authority_taken", askedThere, rows,
    )));
    return all;
  }

  /** What is known of one run: from the engine's answer to its Stop, and from what Athena-Backend said of the scan. */
  function runAfter(run: ClientRun, stop: ScanStop | null, there: string | null): RunAfter {
    const as = (state: RunAfterState, detail: string): RunAfter => ({ ...run, state, detail });
    if (stop?.alreadyFinished) return as("stopped", "The engine says that it is not running.");
    if (stop?.unknownRun && !stop.namedOnly) return as("stopped", "The engine knows no such run: it has ended, or never ran.");
    if (there === "stopped") return as("stopped", "Athena-Backend says that the engine confirmed its Stop.");
    if (stop?.stopped && !stop.answerUnread) return as("asked", "The engine took its Stop. That it has ended is not confirmed yet.");
    if (stop?.stopped || stop?.notInForce) return as("asked", `${stop.detail || "Its Stop was sent. The engine's answer was not read"}${stop.sentAgain ? `. ${SENT_AGAIN}.` : ""}`);
    if (there === "owed") return as("asked", "Athena-Backend sends its Stop again by itself until the engine confirms it.");
    if (run.runId === null) return as("not_known", "The engine gave this run no id, so no Stop can name it. The kill switch, or the Failsafe console, reaches it.");
    return as("not_known", stop ? `Its Stop did not take: ${stop.detail}${stop.sentAgain ? `. ${SENT_AGAIN}.` : ""}` : "The engine has not answered its Stop.");
  }

  /** The runs and Athena-Backend's own words about them, put together as the page shows them. */
  async function saidOfRuns(runs: ClientRun[] | null, stops: ReturnType<typeof stopThese>, ended: EndedScans | null) {
    const there = new Map((ended?.scans ?? []).map((one) => [one.scanId, one]));
    const named = new Set<string>();
    const after = (await stops).map(({ run, stop }) => {
      const id = run.kind === "scan" ? backendScanIdOf(storage.peekTest(run.testId)?.findings) : null;
      if (id !== null) named.add(id);
      return runAfter(run, stop, id === null ? null : there.get(id)?.state ?? null);
    });
    return {
      runs: runs === null ? null : after,
      elsewhere: Array.from(there.values()).filter((one) => !named.has(one.scanId)),
      backendSaid: ended?.detail ?? null,
      backendNamed: ended !== null && ended.scans !== null && ended.unreadable === 0,
    };
  }

  /**
   * Who may take authority away: whoever may change or delete the client, from the session in memory. An emergency
   * session sends stops, and holds no account that may. Asked before anything of the request is read.
   */
  const byAnAccount: RequestHandler = (req, res, next) => (emergencySession(req) ? refuseNotSignedIn(req, res) : next());

  /** The engagement an act takes authority from; null once the request has been answered. */
  async function engagementToNarrow(req: Request, res: Response, clientId: string, asRead: number | null | undefined, until: number): Promise<{ id: number | null } | null> {
    const found = await inTime(storage.getClient(clientId), until - Date.now());
    if (found !== null && !found.value) {
      notFound(res, "Client");
      return null;
    }
    if (found !== null) return { id: found.value!.backendEngagementId };
    if (asRead !== undefined) return { id: asRead };
    res.status(503).json({ error: `This dashboard's record of the client could not be read in time, and the request named no engagement. ${NOTHING_SENT}`, reason: "store_unread" });
    return null;
  }
  const NOTHING_SENT = "Nothing was sent and nothing was stopped: press it again, or stop each run on the Stops page.";
  const NOT_TAKEN = "Athena-Backend did not confirm it, so the testing may still be authorized there. Press it again.";

  /**
   * Delete these sites of the client: only its own, and only ones whose host was just taken out (or, with
   * none taken, the one site asked for). Any other would leave a host authorised with no site that says so.
   * Whether none of them is on record any more.
   */
  async function dropSites(clientId: string, ids: string[], hosts: string[]): Promise<boolean> {
    const own = await storage.getSitesByClient(clientId);
    const others = await Promise.all(ids.filter((id) => !own.some((one) => one.id === id)).map((id) => storage.getSite(id)));
    const mine = own.filter((one) => ids.includes(one.id));
    const go = mine.filter((one) => {
      const host = hostOf(one.url);
      return hosts.length === 0 || (host !== null && hosts.some((taken) => sameEntry(taken, host)));
    });
    await Promise.all(go.map((one) => storage.deleteSite(one.id)));
    return go.length === mine.length && others.every((one) => one === undefined);
  }

  /** Take hosts out of a client's engagement, stop what ran on them, and drop the sites that name them; then answer. */
  async function takeHostsOut(
    req: Request, res: Response, of: { clientId: string; engagementId: number | null; hosts: string[]; siteIds: string[]; scope: string[] | null },
    until: number, reading?: Promise<backendScans.BackendEngagement>,
  ): Promise<void> {
    const { clientId, engagementId, hosts } = of;
    // As it stands now, if that is known in time; else as the page read it.
    const read = engagementId === null || hosts.length === 0 ? null
      : await inTime(reading ?? backendScans.getEngagement(engagementId), until - Date.now());
    const fresh = read?.value.id === engagementId ? read : null;
    const scope = fresh?.value.scopeHosts ?? of.scope;
    const held = takenOut.get(clientId) ?? new Set<string>();
    takenOut.set(clientId, held);
    for (const host of hosts) held.add(host);
    const { runs } = runsOfClient(clientId);
    const stops = stopThese(req, res, runs === null ? [] : runsLosing(runs, hosts, scope));
    const out = engagementId === null || hosts.length === 0 ? null : await backendScans.withdrawHosts(engagementId, hosts, scope);
    const taken = out === null ? null : out.taken;
    // The row stays while the authority may stand: it is what this is pressed on again.
    const gone = taken === false ? null : await inTime(dropSites(clientId, of.siteIds, hosts));
    if (taken === false) for (const host of hosts) held.delete(host);
    const answer: AuthorityTaken = {
      taken, detail: out?.detail ?? "", hosts, scopeLeft: out?.scopeLeft ?? null,
      ...(await saidOfRuns(runs, stops, out?.ended ?? null)), recordedHere: gone?.value === true,
    };
    if (taken === false) res.status(502).json({ ...answer, error: `${hosts.join(", ")} was not taken out. ${NOT_TAKEN} (${out!.detail})`, reason: "not_withdrawn" });
    else res.json({ success: true, ...answer });
    const about = of.siteIds.length > 0 ? of.siteIds.map((id) => ({ entityType: "site", entityId: id })) : [{ entityType: "client", entityId: clientId }];
    await Promise.all(about.map((one) => storage.createActivityLog({
      action: taken === false ? "backend_engagement_not_narrowed" : of.siteIds.length > 0 ? "deleted" : "backend_engagement_narrowed", ...one,
      details: {
        clientId, hosts, backendEngagementId: engagementId, via: out?.via ?? null, runsSentAStop: answer.runs?.map((run) => run.runId) ?? null,
        ...(out?.detail ? { detail: out.detail } : {}), ...(gone?.value !== true && taken !== false ? { stillRecordedHere: true } : {}),
      },
      ...actor(req),
    }))).catch((cause: unknown) => console.error(logLine(`[clients] taking hosts out of client ${clientId} could not be logged: ${causeOf(cause)}`)));
  }

  app.post("/api/clients/:id/testing-window/close", byAnAccount, asyncHandler(async (req, res) => {
    const data = closeTestingWindowSchema.parse(req.body ?? {});
    const named = await engagementToNarrow(req, res, req.params.id, data.backendEngagementId, Date.now() + STORE_FOR_A_STOP_MS);
    if (named === null) return;
    const { runs } = runsOfClient(req.params.id);
    const stops = stopThese(req, res, runs ?? []);
    const closed = named.id === null ? null : await backendScans.closeWindow(named.id);
    const taken = closed === null ? null : closed.taken;
    const recorded = taken === false ? null : await inTime(storage.updateClient(req.params.id, { testingWindowEnd: closed?.end ?? new Date() }));
    const answer: AuthorityTaken = {
      taken, detail: closed?.detail ?? "", hosts: [], scopeLeft: closed?.engagement?.scopeHosts ?? null,
      ...(await saidOfRuns(runs, stops, closed?.ended ?? null)), recordedHere: recorded !== null && recorded.value !== undefined,
    };
    if (taken === false) res.status(502).json({ ...answer, error: `The testing window was not closed. ${NOT_TAKEN} (${closed!.detail})`, reason: "not_withdrawn" });
    else res.json({ success: true, ...answer });
    await storage.createActivityLog({
      action: taken === false ? "testing_window_not_closed" : "testing_window_closed", entityType: "client", entityId: req.params.id,
      details: {
        backendEngagementId: named.id, via: closed?.via ?? null, runsSentAStop: answer.runs?.map((run) => run.runId) ?? null,
        ...(closed?.detail ? { detail: closed.detail } : {}),
      },
      ...actor(req),
    }).catch((cause: unknown) => console.error(logLine(`[clients] closing the testing window of client ${req.params.id} could not be logged: ${causeOf(cause)}`)));
  }));

  app.post("/api/clients/:id/backend-engagement/withdraw-hosts", byAnAccount, asyncHandler(async (req, res) => {
    const data = withdrawHostsSchema.parse(req.body);
    const until = Date.now() + STORE_FOR_A_STOP_MS;
    const reading = data.backendEngagementId ? backendScans.getEngagement(data.backendEngagementId) : undefined;
    reading?.catch(() => undefined);
    const named = await engagementToNarrow(req, res, req.params.id, data.backendEngagementId, until);
    if (named === null) return;
    await takeHostsOut(req, res, {
      clientId: req.params.id, engagementId: named.id, hosts: data.hosts, siteIds: data.siteIds ?? [], scope: data.scope ?? null,
    }, until, reading);
  }));

  /** What deleting a client takes and what stays, counted, for the page to say before anybody presses it. */
  app.get("/api/clients/:id/holdings", asyncHandler(async (req, res) => {
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    const [{ goes, activityLines }, tests, open] = await Promise.all([
      storage.getClientHoldings(client.id), storage.getTestsByClient(client.id), retestsOnRecord(client.id),
    ]);
    const testIds = new Set(tests.map((one) => one.id));
    const running = new Set([...retestsHere(client.id, testIds), ...open].map((one) => one.runId));
    const answer: ClientHoldingsAnswer = {
      goes, activityLines, backendEngagementId: client.backendEngagementId,
      running: { scans: tests.filter((one) => unfinishedStopIdOf(one) !== null).length, retests: running.size + retestsStarting(testIds) },
    };
    res.json(answer);
  }));

  /**
   * Delete a client, and everything here that hangs on it.
   *
   * SAFETY: every running scan and retest of it is sent its stop first, each as soon as its run is known,
   * and no stop sent from anywhere waits for this. The rows go only once the engine has said that each run has
   * ENDED: a stop it accepted is not an end, and until there is one the row is that run's Stop, and what
   * the run finds would be filed for a client that is gone. Pressed again then, the delete goes through.
   */
  app.delete("/api/clients/:id", requireClientChanger, asyncHandler(async (req, res) => {
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    const tests = await storage.getTestsByClient(client.id);
    const testIds = new Set(tests.map((one) => one.id));
    const asked = new Set<string>();
    const scansStopping = stopBeforeDeleting(req, tests, asked);
    const retestsStopping = new Map<string, Promise<ScanStop>>();
    const stopRetests = (of: ReturnType<typeof retestsHere>) => {
      for (const one of of) if (!retestsStopping.has(one.runId)) retestsStopping.set(one.runId, stopRetestBeforeDeleting(req, watcher, one));
    };
    stopRetests(retestsHere(client.id, testIds));
    const open = await settle(retestsOnRecord(client.id));
    if (open.ok) stopRetests(open.value);
    const scanStops = await scansStopping;
    const retestStops = await Promise.all(Array.from(retestsStopping.values()));
    const stops = [...scanStops, ...retestStops];
    // Decision 6: each scan's stop on its record at the backend, once this answer has gone out, whichever way it goes.
    // A retest has none there: its stop is not its scan's.
    afterAnswer(res, () => mirrorStopsToBackend(actor(req), scanStops, "delete", asked, tests));
    if (refuseUnstoppedDelete(res, "the client", stops)) return;
    if (refuseUnforcedDeleteWithoutStop(req, res, "the client", tests, stops)) return;
    if (refuseWhileEnding(res, stops)) return;
    const starting = retestsStarting(testIds);
    if (!open.ok || starting > 0) {
      return void res.status(open.ok ? 409 : 503).json({
        message: `Nothing was deleted. ${!open.ok
          ? `The retests on record could not be read (${open.detail}), so whether one of this client's is running is not known.`
          : `${starting} retest${starting === 1 ? " of this client is" : "s of this client are"} being started, or may be running with no answer read.`} ` +
          "Delete the client again in a moment.", stops,
      });
    }
    const withoutStop = tests.filter(unfinishedWithoutRunId).map((one) => one.id);

    // The delete's line in the log names the rows: read before they are gone.
    const cascaded = {
      tests: tests.map((t) => t.id),
      sites: (await storage.getSitesByClient(client.id)).map((s) => s.id),
      documents: (await storage.getDocumentsByClient(client.id)).map((d) => d.id),
    };
    let outcome: ClientRemoval;
    try {
      outcome = await storage.deleteClient(client.id, {
        tests: cascaded.tests, runsEnded: retestStops.map((one) => one.runId),
        unwatchedSince: new Date(Date.now() - retests.retestWatch.keepUnwatchedMs),
      });
    } catch (cause) {
      if (stops.length === 0) throw cause;
      return void res.status(500).json({
        message: `Every run of this client has ended (the engine answered "not running", or that it does not know the run), ` +
          `but the client could not be deleted: ${causeOf(cause)}`,
        stops,
      });
    }
    if (outcome.removed === null) {
      if (outcome.appeared === 0) return notFound(res, "Client");
      return void res.status(409).json({
        message: `Nothing was deleted. ${outcome.appeared} scan${outcome.appeared === 1 ? "" : "s"} or retest${outcome.appeared === 1 ? "" : "s"} of this ` +
          "client began while this was asked for. Delete the client again to send each its stop.", stops,
      });
    }
    watcher.forgetClient(client.id);
    collectWatcher.forgetTests(testIds);

    const answer: ClientRemoved = {
      success: true, removed: outcome.removed, activityLines: outcome.activityLines, backendEngagementId: client.backendEngagementId,
    };
    try {
      await storage.createActivityLog({
        action: "deleted", entityType: "client", entityId: client.id,
        details: {
          cascaded, removed: outcome.removed,
          ...stopsForLog(stops),
          ...(withoutStop.length > 0 ? { deletedWithoutStop: withoutStop } : {}),
        }, ...actor(req),
      });
    } catch (cause) {
      // It is deleted: that is what is answered, and that its line is missing.
      answer.notRecorded = true;
      console.error(logLine(`[clients] client ${client.id} was deleted, and its line in the activity log could not be written: ${causeOf(cause)}`));
    }
    res.json(stops.length > 0 ? { ...answer, stops } : answer);

    // The client's backend engagement outlives the client here: its authority
    // is withdrawn (moved to `completed`, a stop by the backend's own judgement,
    // sent as every stop is), never deleted -- the record of what was authorised
    // is kept. After the answer, best-effort, and never awaited.
    if (client.backendEngagementId !== null) {
      const engagementId = client.backendEngagementId;
      const who = actor(req);
      const withdrawing = backendScans.withdrawEngagement(engagementId, "completed");
      // Nobody answers it: owed as a stop is, or the engagement went on authorizing a client that is gone.
      if (assurance.isConfigured()) {
        keepUntilAnswered({
          ...engagementRun(engagementId),
          about: { why: "client_deleted", at: backendMark(), testId: null, target: null, retest: false, unknown: "ended" },
        }, presserOf(req), withdrawing.then(keptOfWithdrawal));
      }
      void withdrawing.then(async (outcome) => {
        try {
          await storage.createActivityLog({
            action: outcome.mirrored ? "backend_engagement_withdrawn" : "backend_engagement_not_withdrawn",
            entityType: "client", entityId: client.id,
            details: { backendEngagementId: engagementId, via: outcome.via, ...(outcome.detail ? { detail: outcome.detail } : {}) },
            ...who,
          });
        } catch {
          // Said in the log line below; the client is gone either way.
        }
        if (!outcome.mirrored) {
          console.error(logLine(`[clients] backend engagement #${engagementId} of deleted client ${client.id} could not be marked completed: ${outcome.detail}`));
        }
      });
    }
  }));

  // ==== SITES ====
  app.get("/api/sites", asyncHandler(async (req, res) => {
    const clientId = typeof req.query.clientId === "string" ? req.query.clientId : undefined;
    res.json(clientId ? await storage.getSitesByClient(clientId) : await storage.getAllSites());
  }));

  /**
   * Record a site. Where its client has an engagement at Athena-Backend, the site's host is named in
   * that engagement first, as the person: it gives authority, so it is refused while the kill switch is
   * engaged and when the backend cannot be asked, and then nothing is recorded. A client with no
   * engagement gets one with its first scan, or on its own page; until then a site authorises nothing.
   */
  app.post("/api/sites", requireClientChanger, asyncHandler(async (req, res) => {
    const data = createSiteSchema.parse(req.body);
    if (await parentMissing(res, (data as { clientId?: string }).clientId, (data as { siteId?: string | null }).siteId)) return;
    const client = await storage.getClient(data.clientId);
    const host = hostOf(data.url);
    if (client && client.backendEngagementId !== null && host !== null) {
      try {
        if (!await mayGiveAuthority(res)) return;
        const { engagement, widenedBy } = await ensureEngagement(client, [host]);
        if (widenedBy.length > 0) {
          await storage.createActivityLog({
            action: "backend_engagement_widened", entityType: "client", entityId: client.id,
            details: { backendEngagementId: engagement.id, hosts: widenedBy }, ...actor(req),
          });
        }
      } catch (cause) {
        if (refuseForBackend(res, cause, "Adding the site", false)) return;
        throw cause;
      }
    }
    if (host !== null) takenOut.get(data.clientId)?.delete(host);
    const site = await storage.createSite(data);
    await storage.createActivityLog({
      action: "created", entityType: "site", entityId: site.id,
      details: { url: site.url, clientId: site.clientId }, ...actor(req),
    });
    res.status(201).json(site);
  }));

  app.patch("/api/sites/:id", requireClientChanger, asyncHandler(async (req, res) => {
    const data = updateSiteSchema.parse(req.body);
    // Another host, or another client, would leave the old host authorised at Athena-Backend with no site here that says so.
    if (data.url !== undefined || data.clientId !== undefined) {
      const before = await storage.getSite(req.params.id);
      const moved = before !== undefined && ((data.clientId !== undefined && data.clientId !== before.clientId)
        || (data.url !== undefined && hostOf(data.url) !== hostOf(before.url)));
      if (moved && ((await storage.getClient(before.clientId))?.backendEngagementId ?? null) !== null) {
        return void res.status(409).json({
          message: "This site's host is authorized at Athena-Backend. Take the site out, which ends that, and add the new one.", reason: "host_authorised",
        });
      }
    }
    const site = await storage.updateSite(req.params.id, data);
    if (!site) return notFound(res, "Site");
    if (hasChanges(data)) {
      await storage.createActivityLog({ action: "updated", entityType: "site", entityId: site.id, details: null, ...actor(req) });
    }
    res.json(site);
  }));

  /**
   * Delete a site: a stop. Its host is taken out of the client's engagement at Athena-Backend first
   * (takeHostsOut), and the row goes once that was taken. A host that another site of the client names
   * stays authorised, and only the row goes. It told Athena-Backend nothing before, and a host nobody
   * had on record here any more went on being authorised there.
   */
  app.delete("/api/sites/:id", byAnAccount, asyncHandler(async (req, res) => {
    const until = Date.now() + STORE_FOR_A_STOP_MS;
    const found = await inTime(storage.getSite(req.params.id), until - Date.now());
    if (found === null) {
      return void res.status(503).json({ error: `This dashboard's record of the site could not be read in time. ${NOTHING_SENT}`, reason: "store_unread" });
    }
    const site = found.value;
    if (!site) return notFound(res, "Site");
    const [named, others] = await Promise.all([engagementToNarrow(req, res, site.clientId, undefined, until), inTime(storage.getSitesByClient(site.clientId), until - Date.now())]);
    if (named === null) return;
    const host = hostOf(site.url);
    const shared = (others?.value ?? []).some((one) => one.id !== site.id && hostOf(one.url) === host);
    await takeHostsOut(req, res, {
      clientId: site.clientId, engagementId: named.id, hosts: host === null || shared ? [] : [host], siteIds: [site.id], scope: null,
    }, until);
  }));

  // ==== TESTS ====
  //
  // A row's status is written when its run is read (readScanRow), and that was
  // only while somebody kept the scan's own page open: every list went on saying
  // "running" of a run that had ended. So a read of the list has the runs it
  // calls running looked for in the engine's own list, off the request's path
  // and once every FOLLOW_RUNS_MS at most, and reads each one that is no longer
  // there as its page would. The list read next has its end.
  //
  // `engineReadAt` is on every row still called running: when this server last
  // heard the engine name that run, null when it has not since it started. The
  // lists say from when an old "running" is (client lib/engineRuns.ts).
  //
  // SAFETY: nothing awaits this, and it sends no stop and holds none: a read of
  // the engine's list, then one bounded read a run, one at a time.
  const FOLLOW_RUNS_MS = 5_000;
  const FOLLOW_RUNS_AT_ONCE = 20;
  const runReadAt = new Map<string, string>();
  let runsFollowed: { at: number; from: number; going: boolean } = { at: -Infinity, from: 0, going: false };
  const followed = (row: Test): boolean => isEngineRecord(row.findings) && unfinishedRunOf(row) !== null;
  function followRunsLeftRunning(rows: Test[], sessionId: string | null): void {
    if (runsFollowed.going || performance.now() - runsFollowed.at < FOLLOW_RUNS_MS || !engine.isConfigured()) return;
    const open = rows.filter(followed);
    if (open.length === 0) return;
    runsFollowed = { ...runsFollowed, at: performance.now(), going: true };
    void (async () => {
      const live = new Set((await engine.activeRuns()).map((run) => run.runId));
      const now = new Date().toISOString();
      const gone = open.filter((row) => {
        if (!live.has(unfinishedRunOf(row))) return true;
        runReadAt.set(row.id, now);
        return false;
      });
      // More than are read at once: the next look goes on after them, so none waits for good.
      const from = runsFollowed.from < gone.length ? runsFollowed.from : 0;
      runsFollowed.from = from + FOLLOW_RUNS_AT_ONCE;
      for (const row of gone.slice(from, from + FOLLOW_RUNS_AT_ONCE)) await readScanRow(row, sessionId);
    })().catch((cause) => {
      // The rows stay as they were, and say from when they are; the engine's own state is said by its health.
      if (!(cause instanceof engine.EngineUnavailable)) console.warn(`[scans] the runs left running could not be followed: ${causeOf(cause)}`);
    }).finally(() => { runsFollowed.going = false; });
  }

  app.get("/api/tests", asyncHandler(async (req, res) => {
    const clientId = typeof req.query.clientId === "string" ? req.query.clientId : undefined;
    const siteId = typeof req.query.siteId === "string" ? req.query.siteId : undefined;
    const rows = clientId ? await storage.getTestsByClient(clientId)
      : siteId ? await storage.getTestsBySite(siteId) : await storage.getAllTests();
    res.json(rows.map((row) => followed(row) ? { ...row, engineReadAt: runReadAt.get(row.id) ?? null } : row));
    followRunsLeftRunning(rows, req.session?.userId ? req.sessionID : null);
  }));

  app.get("/api/tests/:id", asyncHandler(async (req, res) => {
    const test = await storage.getTest(req.params.id);
    if (!test) return notFound(res, "Test");
    res.json(test);
  }));

  app.post("/api/tests", asyncHandler(async (req, res) => {
    // Attribution is evidence in an audit product, so it comes from the
    // session and is not part of the input schema at all. The spread below
    // already overrode it, but a schema that still accepted the field is how
    // the update path came to allow forging it.
    if (forgedAttribution(res, req.body)) return;
    const data = createTestSchema.parse(req.body);
    // A person's test: a run's keys are the scan route's to write, never this one's.
    if (suppliedEngineKeys(res, data.findings)) return;
    if (suppliedNotKnownStatus(res, data, null)) return;
    if (await parentMissing(res, data.clientId, data.siteId)) return;
    const test = await storage.createTest({
      ...data,
      ...completionStamp(data, null),
      executedBy: req.session.userId ?? null,
    });
    await storage.createActivityLog({
      action: "created", entityType: "test", entityId: test.id,
      details: { testType: test.testType, clientId: test.clientId }, ...actor(req),
    });
    res.status(201).json(test);
  }));

  app.patch("/api/tests/:id", asyncHandler(async (req, res) => {
    if (forgedAttribution(res, req.body)) return;
    const data = updateTestSchema.parse(req.body);
    const before = await storage.getTest(req.params.id);
    if (!before) return notFound(res, "Test");
    if (engineRecordEdited(res, before, data)) return;
    if (suppliedNotKnownStatus(res, data, before)) return;
    // Stamped and written onto the row as it is when the write lands
    // (updateTestWith): whether the edit completes the test is the row's
    // status then, not the status `before` read -- a write made meanwhile that
    // completed it keeps the time it has.
    const test = await storage.updateTestWith(req.params.id, (row) => editOnto(row, { ...data, ...completionStamp(data, row) }));
    if (!test) return notFound(res, "Test");
    if (hasChanges(data)) {
      await storage.createActivityLog({ action: "updated", entityType: "test", entityId: test.id, details: null, ...actor(req) });
    }
    res.json(test);
  }));

  app.delete("/api/tests/:id", asyncHandler(async (req, res) => {
    const test = await storage.getTest(req.params.id);
    if (!test) return notFound(res, "Test");
    // A running engine scan is stopped first, and deleted only once the engine
    // accepted the stop (stopBeforeDeleting): its row is its Stop.
    const asked = new Set<string>();
    const stops = await stopBeforeDeleting(req, [test], asked);
    // Decision 6: the stop's record at the backend, once this answer has gone out, whichever way it goes.
    afterAnswer(res, () => mirrorStopsToBackend(actor(req), stops, "delete", asked, [test]));
    if (refuseUnstoppedDelete(res, "the test", stops)) return;
    if (refuseUnforcedDeleteWithoutStop(req, res, "the test", [test], stops)) return;
    const withoutStop = unfinishedWithoutRunId(test);

    let success: boolean;
    try {
      success = await storage.deleteTest(req.params.id);
    } catch (cause) {
      if (stops.length === 0) throw cause;
      return void res.status(500).json({
        message: `Engine run ${stops[0].runId} ${stops[0].alreadyFinished ? "had already ended (the engine answered \"not running\")"
          : stops[0].unknownRun ? "was sent a stop, and the engine answered that it does not know the run (\"No such scan run\")"
          : stops[0].answerUnread ? "was sent a stop whose answer was not read (stop sent, answer unread)"
          : stops[0].sentAgain ? "was sent a stop that nobody has confirmed, and it is sent again until the engine answers" : "was stopped (the engine accepted the stop)"}, ` +
          `but the test could not be deleted: ${causeOf(cause)}`,
        stops,
      });
    }
    if (!success) return notFound(res, "Test");
    collectWatcher.forgetTests(new Set([test.id]));
    try {
      await storage.createActivityLog({
        action: "deleted", entityType: "test", entityId: req.params.id,
        details: stops.length > 0 ? stopsForLog(stops)
          : withoutStop ? { deletedWithoutStop: true } : null,
        ...actor(req),
      });
    } catch (cause) {
      if (stops.length === 0 && !withoutStop) throw cause;
    }
    res.json({
      success: true,
      ...(stops.length > 0 ? { stops } : {}),
      ...(owedSentence(stops) !== "" ? { detail: owedSentence(stops) } : {}),
      ...(withoutStop ? { detail: "deleted with force: the engine gave this scan no run id a stop can name, so no stop was sent" } : {}),
    });
  }));

  // ==== SCANS: the engine, and what it found ====
  //
  // A test row is the record; the engine is what makes it true. These two
  // routes are the only place the two meet, and they are deliberately thin:
  // Athena decides who may ask and under which engagement, the engine decides
  // whether the target may be reached, and neither pretends to do the other's
  // job. A refusal from the engine is passed through with its reason intact,
  // because "the target is a loopback address" is the sentence the operator
  // needs and "scan failed" is not.

  app.get("/api/engine/status", asyncHandler(async (_req, res) => {
    res.json(await engine.status());
  }));

  app.post("/api/scans", asyncHandler(idempotency.releasing(async (req, res) => {
    const data = startScanSchema.parse(req.body);
    // The press's Idempotency-Key (server/idempotency.ts): one that is not a key
    // is a bug in the page, refused before anything is read or sent.
    const pressed = idempotency.keyOf(req);
    if (pressed !== null && "refused" in pressed) {
      return void res.status(400).json({ error: pressed.refused, reason: "idempotency_key_invalid" });
    }

    const client = await storage.getClient(data.clientId);
    if (!client) return notFound(res, "Client");
    const site = data.siteId ? await storage.getSite(data.siteId) : null;
    if (data.siteId && !site) return notFound(res, "Site");
    // A site that belongs to another client is not a site of this engagement.
    if (site && site.clientId !== data.clientId) {
      return void res.status(400).json({
        error: "that site belongs to a different client",
      });
    }

    // The engagement the engine will record against every effect. It is the
    // client and the site, not something the caller composes, so a scan
    // cannot be filed under an engagement nobody opened.
    const engagementRef = site ? `${client.id}:${site.id}` : client.id;

    // The hosts this engagement authorises, taken from the sites somebody
    // recorded against the client. One site if one was chosen, otherwise all
    // of the client's.
    //
    // This is the half of the scope check the engine cannot do. Given no
    // scope it falls back to the target's own host, and a check whose only
    // possible answer is "yes" is not a check -- so the side holding the site
    // list is the side that has to send it.
    const engagementSites = site ? [site] : await storage.getSitesByClient(client.id);
    const scope = engagementSites
      .map((one) => hostOf(one.url))
      .filter((host): host is string => host !== null);

    if (scope.length === 0) {
      // No recorded site means nothing on record authorises any host, and
      // scanning on the strength of the target the caller just typed is the
      // unfalsifiable check again, one layer up. Refuse and say what is
      // missing.
      return void res.status(400).json({
        error:
          `no site is recorded for ${client.name}, so nothing on record ` +
          `authorises scanning ${data.target}. Add the site to the client first.`,
      });
    }

    // What the AI Control page says about starting scans, enforced here --
    // at the start, and only there: nothing on that page can hold back a
    // stop. Its system switches and Max Concurrent Tests were stored and
    // read by nothing, so switching scanning off stopped no scan from
    // starting. A settings read that fails refuses the start (asyncHandler's
    // 500); it never touches a stop.
    const control = await storage.getAIControlSettings();
    // Whether a kind of scan may start is a permission at Athena-Backend now, asked by
    // its launch. The old switch holds until a default is stored there.
    const gate = await scanPermissions.gateOf(data.testType, systemOff(control, data.testType, "scan"), false);
    if (!gate.goes) return void res.status(gate.status).json(gate.body);
    // Counted from the engine's own list of live runs: a row reads
    // "running" until someone polls its status, so rows alone would count
    // scans that finished long ago and refuse every start once enough pages
    // were left -- and would miss a live run that has no row. Only when that
    // list cannot be read are the rows recorded as running counted instead.
    // A run with no run id is live all the same, and counts either way: listed
    // by the engine with none, or recorded here as an unfinished engine scan
    // (shared/engine-record.ts) that has none. The recorded rows were counted
    // by run id alone, so the same running scan counted while the engine's
    // list could be read and did not while it could not.
    const limit = control?.maxConcurrentTests ?? 5;
    let running: number;
    let unnamed: number;
    let unlisted: string | null = null;
    let live: engine.ActiveRun[] = [];
    let unnamedRecords: UnnamedRecord[] = [];
    try {
      live = await engine.activeRuns();
      running = live.length;
      // Unnamed: a run no stop can address, so neither a Stop nor the kill
      // switch reaches it (stopIdFrom). A blank-looking id is reached by the
      // kill switch, and counted as one it names.
      unnamed = live.filter((run) => run.stopId === null).length;
    } catch (cause) {
      if (!(cause instanceof engine.EngineUnavailable)) throw cause;
      unlisted = cause.message;
      const recorded = (await storage.getAllTests())
        .filter((test) => !FINISHED_RUN_STATES.has(test.status) && isEngineRecord(test.findings));
      running = recorded.length;
      unnamedRecords = recorded.filter((test) => unfinishedRunOf(test) === null).map((test) => {
        const target = (test.findings as { target?: unknown }).target;
        return { testId: test.id, target: typeof target === "string" ? target : null };
      });
      unnamed = recorded.filter((test) => unfinishedStopIdOf(test) === null).length;
    }
    if (running >= limit) {
      // A run the engine lists with no run id, at the target of a scan recorded
      // here as running with a run id the engine did not list: that scan's own
      // Stop names it by the recorded id, so it is stoppable, and said so. Only
      // read when refusing, and a read that fails matches nothing.
      let recordedById = 0;
      if (unlisted === null && unnamed > 0) {
        const listedIds = new Set(live.map((run) => run.stopId).filter((id): id is string => id !== null));
        let rows: Awaited<ReturnType<typeof storage.getAllTests>> = [];
        try {
          rows = await storage.getAllTests();
        } catch {
          rows = [];
        }
        const unlistedTargets = rows
          .filter((test) => { const id = unfinishedRunOf(test); return id !== null && !listedIds.has(id); })
          .map((test) => (test.findings as { target?: unknown }).target)
          .filter((target): target is string => typeof target === "string");
        for (const run of live) {
          if (run.stopId !== null || run.target === null) continue;
          const at = unlistedTargets.indexOf(run.target);
          if (at === -1) continue;
          unlistedTargets.splice(at, 1);
          recordedById += 1;
        }
        unnamed -= recordedById;
      }
      return void res.status(409).json({
        error: concurrencyRefusal({ running, unnamed, limit, unlisted, recordedById, unnamedRecords }),
        reason: "concurrency_limit",
        running,
        unnamed,
        ...(recordedById > 0 ? { recordedById } : {}),
        ...(unnamedRecords.length > 0 ? { unnamedRecords } : {}),
        counted: unlisted === null ? "engine" : "recorded",
        limit,
      });
    }

    // The kill switch pressed since this start arrived -- while its settings
    // or the engine's list were being read -- or held engaged in memory:
    // nothing is sent to the engine.
    const ticket = startTickets.get(req) ?? null;
    await markIfEngagedElsewhere(ticket);
    if (ticket?.press || killSwitchMemory.engaged) {
      return void res.status(503).json({
        message: KILL_SWITCH_REFUSAL,
        error: "the kill switch was engaged while this scan was starting, so it was not started: nothing was sent to the engine",
        reason: "kill_switch",
      });
    }

    // Every check above ran first, a press sent again included (the engine
    // judges it the same way). Then its key: the same press still being
    // answered here sends nothing -- its first send is recording what it
    // started -- and otherwise goes to the engine with the key, scoped to this
    // account, which answers a press it has already answered from its record.
    const forwarded = pressed === null ? undefined : idempotency.forwardedKey(actor(req).userId ?? "", pressed.key);
    if (forwarded !== undefined && !idempotency.hold(res, forwarded)) {
      return void res.status(409).json({
        error: idempotency.stillBeingAnswered("the scans list"),
        reason: "idempotency_in_flight",
        idempotency: { state: "in_flight" },
      });
    }

    // Decision 11: every person-initiated scan launches through Athena-Backend
    // -- the governance gate (consent, the engagement's scope and window, the
    // engine's own preflight) and the record -- and never through this
    // dashboard's own `engine.startScan`, which nothing below falls back to.
    // The live poll and the Stop stay direct to the engine, so with no engine
    // configured here nothing could watch or stop the run: refused as it always
    // was, before anything is sent anywhere.
    if (!engine.isConfigured()) {
      return void res.status(503).json({ error: engine.notConfiguredRefusal(), reason: "engine_not_configured" });
    }
    // The person's consent, affirmed on the page (decision 10): the backend's
    // own refusal, said here before any backend call.
    if (data.consent !== true) {
      return void res.status(400).json({
        error: `Athena-Backend requires the person's consent on every launch -- "${CONSENT_REQUIRED}" -- and the page did not ` +
          "affirm it. Nothing was sent.",
        reason: "consent_required",
      });
    }
    // A backend that does not know the permission to sign in would drop the account
    // and run the scan signed out while the page said otherwise.
    const auth = data.auth?.enabled === true ? data.auth : undefined;
    let carried = true;
    try {
      if (auth !== undefined) carried = await scanPermissions.signsIn();
    } catch (cause) {
      if (refuseForBackend(res, cause, "Starting a scan that signs in")) return;
      if (!(cause instanceof PermissionRefused)) throw cause;
      return void res.status(cause.status).json({ error: `${cause.message} Nothing was sent.`, reason: "backend_refused", backendStatus: cause.status });
    }
    if (!carried) {
      return void res.status(409).json({
        error: AUTH_NOT_CARRIED,
        reason: "auth_not_carried_by_backend",
      });
    }
    // Decision 3: only an admin's backend account launches from this dashboard.
    // The backend shows an engagement and its scans to their creator and to
    // admins (athena-backend pentest/views.py engagements_visible_to,
    // scans_visible_to), so a scan another role started could be seen, collected
    // or stopped at the backend by nobody else here. The role is the backend's
    // own word for the person (GET /api/accounts/users/me/), never guessed here.
    let person: backendScans.BackendPerson;
    try {
      person = await backendScans.whoAmI();
    } catch (cause) {
      if (refuseForBackend(res, cause, "Starting a scan")) return;
      throw cause;
    }
    if (person.role !== "admin") {
      return void res.status(403).json({
        error: `Your Athena-Backend account${person.username ? ` (${person.username})` : ""} has the role ` +
          `${person.role ?? "none this dashboard reads"}; only an admin's account may start a scan from this dashboard. ` +
          "Athena-Backend shows an engagement and its scans to their creator and to admins, so a scan started by another " +
          "role could be seen or stopped by nobody else here. Nothing was sent.",
        reason: "backend_role_not_admin",
        role: person.role,
      });
    }
    // The client's backend engagement: created as the person on the first
    // launch, widened when a site was added since, never narrowed here (decision 2).
    // Never by a host that is being taken out, whose site may still be on record.
    const clientHosts = hostsOf(await storage.getSitesByClient(client.id)).filter((host) => !takenOut.get(client.id)?.has(host));
    let ensured: Awaited<ReturnType<typeof ensureEngagement>>;
    try {
      ensured = await ensureEngagement(client, clientHosts);
    } catch (cause) {
      if (refuseForBackend(res, cause, "The client's backend engagement")) return;
      throw cause;
    }
    const { engagement } = ensured;

    // The launch, as the person, with the press's key: the backend answers a
    // press it has already answered from its record (its idempotency layer),
    // and `wait_seconds: 0` means it answers as soon as the engine names the run.
    const recipientEmail = data.recipientEmail ? data.recipientEmail : null;
    let launched: backendScans.LaunchAnswer;
    let adopted = false;
    try {
      launched = await backendScans.launchScan({
        url: data.target, engagementId: engagement.id, consent: true, recipientEmail, idempotencyKey: forwarded,
        testType: data.testType, permissions: data.permissions, auth,
      });
    } catch (cause) {
      if (cause instanceof backendScans.BackendLaunchUnanswered) {
        // The backend creates the scan's row before it launches, so a launch
        // sent and not answered may have started a run. Its own list is read
        // once to adopt the row it made; failing that, said so -- never
        // "refused", never "did not start" -- and never sent again with a new key.
        const found = await adoptLostLaunch(data.target, engagement.id);
        if (found === null) {
          return void res.status(409).json({
            error: `We don't know whether this scan started: ${cause.message}. Check the scans list before starting it ` +
              "again. Nothing was recorded here for it, so no Stop is offered for it here: the kill switch on the AI Control " +
              "page, or a failsafe pause, stops it.",
            reason: "scan_outcome_unknown",
            idempotency: { state: cause.state },
            mayStillBeRunning: true,
          });
        }
        launched = found;
        adopted = true;
      } else if (cause instanceof backendScans.BackendKeyRefused) {
        return void res.status(500).json({ error: cause.message, reason: "idempotency_bug" });
      } else {
        if (refuseForBackend(res, cause, "The launch")) return;
        throw cause;
      }
    }

    if (launched.answer === "refused") {
      // The backend's refusal is the governance answer, in its words; a closed
      // window adds the one thing a person can do about it here.
      const renew = OUTSIDE_WINDOW.test(launched.detail);
      return void res.status(launched.status).json({
        error: renew ? `${launched.detail} ${RENEW_WINDOW}` : launched.detail,
        reason: "backend_refused",
        backendStatus: launched.status,
        ...(renew ? { renewTestingWindow: true } : {}),
      });
    }
    if (launched.answer === "failed" && launched.engineRunId === null) {
      // The backend recorded the scan failed -- the engine refused the launch,
      // could not be reached, or answered in a shape the backend did not take
      // -- and named no run for it: nothing is recorded here, and no Stop is
      // offered, since nothing a stop can name is known to be running. The
      // backend's own words are the detail; a run the engine started without
      // naming is the kill switch's or a failsafe pause's to stop, as always.
      return void res.status(409).json({
        error: `Athena-Backend recorded this scan as failed (${launched.error}), and the engine named no run for it: nothing ` +
          "was recorded here. If the engine started work it did not name, the kill switch on the AI Control page, or a " +
          "failsafe pause, stops it.",
        detail: launched.error,
        reason: "launch_failed",
        backendScanId: launched.scanId,
      });
    }

    // What the backend answered, read as the engine's own launch answer was
    // read: a 200 is the finished run (`final`); a 202 names the run and is
    // never done, whatever the engine's state was when the backend read it.
    const backendScanId = launched.scanId;
    if (backendScanId === null) {
      // A 502 naming a run but no scan: not the contract's shape (the backend's
      // row is made before the engine is asked), so nothing is recorded from it.
      return void res.status(409).json({
        error: "Athena-Backend recorded this scan as failed but named no record for it, so nothing was recorded here; " +
          `the engine named run ${launched.engineRunId}, which the kill switch on the AI Control page, or a failsafe pause, stops`,
        detail: launched.answer === "failed" ? launched.error : null,
        reason: "launch_failed",
        runId: launched.engineRunId,
        mayStillBeRunning: true,
      });
    }
    if (launched.answer === "completed" && launched.engineRunId === null) {
      // A 200 carries the result and not the run's id (the contract's shape);
      // the record names the run. Read once, as the person, so the row keeps
      // the run the backend ran -- best-effort: a finished run needs no Stop.
      try {
        const record = await backendScans.readScan(backendScanId);
        launched = { ...launched, engineRunId: record.engineRunId, stopId: stopIdFrom(record.raw.engine_run_id) };
      } catch {
        // Recorded without its run id; the collect watch reads the record again.
      }
    }
    const started: engine.EngineScan = launched.answer === "completed"
      ? {
        runId: launched.engineRunId, stopId: launched.stopId, state: "completed",
        findings: launched.result.results === undefined ? [] : Array.isArray(launched.result.results) ? launched.result.results : null,
        detail: "the backend's record holds the finished run", final: true, coverage: coverageOf(launched.result.coverage),
        scanVerdict: scanVerdictOf(launched.result.scan_verdict, "scan"),
        ...(launched.replayed ? { replayed: true } : {}),
      }
      : launched.answer === "failed"
        ? {
          // The backend recorded the scan failed, yet the engine named a run for
          // it (athena-backend keeps the id "whatever else went wrong"): the
          // engine failed after it registered the run, or the run ended inside
          // the launch's read. Its work may be running, so it is recorded here
          // as running, with its Stop, and read from the engine until it ends --
          // as the engine's own 500 naming a run always was. The backend's words
          // are the warning the screens show beside that Stop.
          runId: launched.engineRunId, stopId: stopIdFrom(launched.engineRunId), state: "running", findings: [],
          detail: "the backend recorded the scan failed; the run it names is read from the engine",
          warning: `Athena-Backend recorded this scan as failed (${launched.error}), yet the engine named run ` +
            `${launched.engineRunId} for it, and its work may be running: it is recorded as running, with its Stop, ` +
            "and read from the engine until it ends",
          final: false, coverage: null,
          ...(launched.replayed ? { replayed: true } : {}),
        }
        : {
          runId: launched.engineRunId, stopId: launched.stopId, state: "running", findings: [],
          detail: launched.detail || "the backend accepted the scan and the engine named its run", final: false, coverage: null,
          ...(launched.replayed ? { replayed: true } : {}),
        };

    // The engine answered this press from its record of the first: the same
    // run. When the first send recorded it here, that record is the answer --
    // no second row, no second filing, no second log line. When nothing here
    // recorded it (the first send's answer never arrived, or its row could not
    // be written), it is recorded now, once, as the first would have been.
    const replayedRun = started.replayed === true ? started.stopId ?? started.runId : null;
    if (started.replayed === true) {
      // The press's own record: the backend scan it made, or that run for the client and site it was started for.
      const recorded = (await storage.getAllTests()).find((one) =>
        backendScanIdOf(one.findings) === backendScanId
        || (replayedRun !== null && stopIdOf(one) === replayedRun && one.clientId === data.clientId && (one.siteId ?? null) === (data.siteId ?? null)));
      if (recorded) {
        return void res.status(201).json({
          test: recorded, runId: started.runId, state: started.state, replayed: true,
          detail: "the engine answered this press from its record of the first: nothing new was started or recorded",
        });
      }
    }

    // The kill switch pressed while the engine was being asked: the run it
    // accepted is stopped now, by its run id, before anything is written --
    // this press's sweep could not have named it (stoppedByKillSwitch).
    if (started.state !== "completed" && started.state !== "refused") await markIfEngagedElsewhere(ticket);
    const keepIt = (runId: string, sent: Promise<StopOutcome>) =>
      keepStartStop(req, runId, { testId: null, target: data.target, retest: false, unknown: "not_this_key" }, sent);
    const pressedStop = stoppedByKillSwitch(ticket, started, keepIt);
    if (pressedStop !== null) await pressedStop;

    // A run the engine finished inline has its results now, and its row is
    // written as finished: counted from what came back and dated. It used to
    // be written with zero counts and no completion time, and the status
    // route never revisits a completed row -- so a scan that returned a
    // critical read as "0 reported" on every screen that reads the test.
    // Only an answer that is the run's end (a 200): a 202 is never done,
    // whatever state it names (engine.EngineScan.final), and its results are
    // collected on the status route.
    const completedInline = started.final === true && started.state === "completed";
    let test;
    try {
      test = await storage.createTest({
        clientId: data.clientId,
        siteId: data.siteId ?? null,
        testType: data.testType,
        status: completedInline ? "completed" : "running",
        completedAt: completedInline ? new Date() : null,
        summary: `${data.target} — engine run ${started.runId ?? "unknown"}`,
        // The id as a stop can address it (stopIdFrom): the run id, or a
        // non-empty id blank after trimming. The screens read the latter as no
        // run id (runIdFrom); the kill switch still sends it its stop.
        findings: {
          runId: started.stopId ?? started.runId, target: data.target, results: started.findings,
          // The engine's coverage manifest, for a run it finished inline
          // (shared/scan-coverage.ts): none is recorded for a run still going,
          // and none is ever made up.
          ...(started.coverage ? { coverage: started.coverage } : {}),
          ...(started.scanVerdict ? { scanVerdict: started.scanVerdict } : {}),
          // The backend's record this row points at (shared/engine-record.ts
          // BACKEND_RECORD_KEYS): what is collected, mirrored to, and read by.
          backendScanId, backendEngagementId: engagement.id,
          // Which engine it is at: another one that does not know the run says nothing of it (readAs).
          engineMark: engine.addressMark(),
        },
        // Results the engine sent that could not be read (null) count as
        // nothing here; the status route answers them as unread, never as none.
        ...(completedInline
          ? countSeverities(started.findings ?? [])
          : { severity: null, vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0 }),
        executedBy: req.session.userId ?? null,
      });
    } catch (cause) {
      // The engine is scanning, and the row that is this run's Stop -- and
      // the kill switch's view of it -- could not be written. Answering "the
      // start failed" left the run going with nothing here able to stop it.
      // So the run just started is stopped, and the answer says what came of
      // that.
      // By any id a stop can address exactly, blank-looking ones included.
      const stopId = started.stopId ?? started.runId;
      if (!stopId || completedInline) throw cause;
      const byKillSwitch = stoppedByKillSwitch(ticket, started, keepIt);
      if (byKillSwitch !== null) {
        // Already stopped by the kill switch pressed while it was starting.
        const stop = await byKillSwitch;
        void writeStopRecord(actor(req), { runId: stopId, target: data.target, testId: null }, "kill_switch", stop,
          KILL_SWITCH_START_NOTE).then((failed) => { if (failed) console.error(logLine(`[scan] ${failed}`)); });
        return void res.status(409).json({
          error: `${killSwitchStartSentence(stopId, stop)} It could not be recorded here either (${causeOf(cause)}).`,
          reason: "kill_switch", runId: stopId, stopped: stop.stopped,
          ...(stop.alreadyFinished ? { alreadyFinished: true } : {}), ...(stop.answerUnread ? { answerUnread: true } : {}),
        ...(stop.notInForce ? { notInForce: true } : {}),
        });
      }
      const about: AboutRun = { why: "start_not_recorded", at: engine.addressMark(), testId: null, target: data.target, retest: false, unknown: "not_this_key" };
      const stopping = sendStop(req, stopId, about);
      // Athena-Backend started it, with its own key: its own Stop reaches a run this console's key may not, and waits for nothing.
      const theirs = backendScans.mirrorStop(backendScanId, `the start of this scan could not be recorded on the Athena dashboard, which sent run ${stopId} its stop at the same moment`).then(keptOfMirror);
      keepUntilAnswered({ runId: stopId, testId: null, target: data.target, retest: false, backendScanId, about: { ...about, at: backendMark() } }, presserOf(req), theirs);
      const stop = await stopping;
      return void res.status(500).json({
        error: `the engine started run ${stopId} but it could not be recorded here (${causeOf(cause)}); ` +
          (stop.answerUnread
            ? "the run was sent a stop, and the engine answered it 2xx, but the rest of its answer was not read " +
              "(stop sent, answer unread): whether it is stopping is not known"
            : stop.stopped
            ? "the run was sent a stop, and the engine accepted it"
            : stop.alreadyFinished
              ? "the run was sent a stop, and the engine answered that it had already ended"
              : stop.notInForce
              ? `the run was sent a stop, and ${stop.detail}; it may still be running -- stop it with the kill switch or a failsafe pause`
              : `the run was sent a stop and it did not take (${stop.detail}): it may still be running -- ` +
                "stop it with the kill switch or a failsafe pause") + (stop.sentAgain ? `. ${SENT_AGAIN}` : ""),
        runId: stopId,
        stopped: stop.stopped, ...(stop.sentAgain ? { sentAgain: true } : {}),
        ...(stop.alreadyFinished ? { alreadyFinished: true } : {}), ...(stop.notInForce ? { notInForce: true } : {}),
      });
    }

    // Stopped by the kill switch pressed while it was starting -- before the
    // engine answered, or since, before its row was in: recorded, and said.
    const killed = stoppedByKillSwitch(ticket, started, keepIt);
    if (killed !== null) {
      const stop = await killed;
      const runId = started.stopId ?? started.runId!;
      const failed = await writeStopRecord(actor(req), { runId, target: data.target, testId: test.id }, "kill_switch", stop,
        KILL_SWITCH_START_NOTE);
      if (failed) console.error(logLine(`[scan] ${failed}`));
      return void res.status(409).json({
        error: killSwitchStartSentence(runId, stop),
        reason: "kill_switch", test, runId, stopped: stop.stopped,
        ...(stop.alreadyFinished ? { alreadyFinished: true } : {}), ...(stop.answerUnread ? { answerUnread: true } : {}),
        ...(stop.notInForce ? { notInForce: true } : {}),
      });
    }

    // From here the row -- and so the run's Stop -- exists. Nothing after it
    // may answer "the start failed" over a run that is scanning: a read or a
    // log write that fails is reported, and the page still gets its test.
    //
    // A hybrid scan's findings are not filed into this dashboard's own ledger
    // (`findings`, `findingSightings`): Athena-Backend's record is the record
    // of this scan, collected when the run ends (server/collect-watch.ts), and
    // the same run filed in both would be counted twice. Legacy rows -- scans
    // this dashboard dispatched to the engine itself -- keep their ledger.

    // Decision 7: the first direct read, now, by the engine key this dashboard
    // polls and stops with. The engine scopes a run's read to its credential's
    // tenant, and the backend launched with ITS key: a 404 here means this
    // dashboard cannot read the run, and may not reach it with a direct Stop:
    // the screens say so, beside that Stop and the backend's own, until
    // a direct read succeeds (the status route clears the mark). Any other
    // failure says nothing of the kind: the Stop stays, and the live poll reads
    // again. Bounded by the engine client's own deadline; not a stop path.
    let directRead: { ok: true; state: string } | { ok: false; notFound: boolean; detail: string } | null = null;
    if (!completedInline && started.runId !== null) {
      try {
        const current = await engine.runState(started.runId);
        directRead = { ok: true, state: current.state };
      } catch (cause) {
        if (!(cause instanceof engine.EngineUnavailable)) throw cause;
        directRead = { ok: false, notFound: cause instanceof engine.EngineRunNotFound, detail: cause.message };
        if (cause instanceof engine.EngineRunNotFound) {
          // Onto the row as it is when the mark lands, not `test` as the
          // start wrote it before this read: a write made meanwhile stays.
          const marked = await storage.updateTestWith(test.id, (row) => ({
            findings: { ...((row.findings ?? {}) as Record<string, unknown>), stop: "backend" },
          })).catch(() => undefined);
          if (marked) test = marked;
        }
      }
    }

    try {
      await storage.createActivityLog({
        action: "started", entityType: "test", entityId: test.id,
        details: {
          target: data.target, engagementRef, runId: started.runId, backendScanId, backendEngagementId: engagement.id,
          ...(ensured.created ? { backendEngagementCreated: true } : {}),
          ...(ensured.widenedBy.length > 0 ? { backendEngagementWidenedBy: ensured.widenedBy } : {}),
          ...(adopted ? { adoptedFromBackendList: true } : {}),
          ...(directRead !== null && !directRead.ok ? { firstDirectRead: directRead } : {}),
          ...(started.warning ? { warning: started.warning } : {}),
        },
        ...actor(req),
      });
    } catch {
      // The run started and its row exists; the page needs its test id more than the log line.
    }

    res.status(201).json({
      test, runId: started.runId, state: started.state, filed: null,
      // Results the engine sent for a run it finished inline that the screens
      // cannot read: recorded as unread (null), counted as nothing, and said so.
      ...(completedInline && started.findings === null
        ? { detail: "the engine's results for this run could not be read, so nothing is counted from them" }
        : {}),
      ...(started.replayed ? { replayed: true } : {}),
      ...(adopted ? { adopted: true } : {}),
      // Where the backend holds this scan, and the engagement it ran under.
      backend: {
        scanId: backendScanId, engagementId: engagement.id,
        engagement: { id: engagement.id, name: engagement.name, clientName: engagement.clientName, status: engagement.status },
        ...(ensured.created ? { engagementCreated: true } : {}),
        ...(ensured.widenedBy.length > 0 ? { engagementWidenedBy: ensured.widenedBy } : {}),
        directRead,
      },
      // A run the engine started without a run id a stop can name breaks the
      // engine's contract: no Stop can reach it, and the screens say what can
      // (the Failsafe console) in place of a Stop that would answer 409.
      ...(started.runId === null && !completedInline ? { stop: "failsafe" as const } : {}),
      // A run this dashboard's engine key cannot read: the backend's Stop and
      // the failsafes reach it; a direct Stop may not, and is offered beside them.
      ...(directRead !== null && !directRead.ok && directRead.notFound ? { stop: "backend" as const } : {}),
      ...(started.warning ? { warning: started.warning } : {}),
    });
  })));

  /**
   * Stop a scan that is going wrong.
   *
   * The engine has had a stop button since the abort registry landed, and the
   * client here has had `abort` since the engine was first wired up. Nothing
   * called it: there was no route, so there was no button, and an operator
   * watching a scan they wanted to halt could revoke the whole API key or
   * nothing. Making the stop fast is worth little while it is unreachable.
   */
  app.post("/api/scans/:testId/abort", asyncHandler(async (req, res) => {
    // The test from memory when this process has seen it -- it wrote every
    // scan it started, and reads every test list -- so the stop goes to the
    // engine without asking the database first. Only a test this process has
    // never seen is read, and that read is all that comes before its stop:
    // waited out however long the store takes (patiently), never refused for
    // its time, which would drop the stop.
    const test = storage.peekTest(req.params.testId) ?? (await patiently(storage.getTest(req.params.testId)));
    if (!test) return notFound(res, "Test");
    const who = actor(req);

    // By any id a stop can address exactly: a blank-looking id the screens
    // offer no Stop for is still sent this stop, if asked (stopIdOf).
    const runId = stopIdOf(test);
    if (!runId && isEngineRecord(test.findings)) {
      // An engine scan the engine accepted without a run id: a stop has nothing
      // to name it by. It is not "no engine run". It is pointed at the kill
      // switch, which stops every run the engine lists by a run id, and at the
      // failsafes, which stop the engine whatever it lists.
      // Athena-Backend has a stop of its own for a scan it started, by its own id: asked for now.
      askTheBackendToo(who, unnamedAtBackend([test]), new Set(), "stop", answerGone(res));
      return void res.status(409).json({ error: NO_RUN_ID_TO_STOP, stop: "failsafe", ...(unnamedAtBackend([test]).length > 0 ? { backendAsked: true } : {}) });
    }
    if (!runId) {
      return void res.status(409).json({
        error: "this test has no engine run recorded against it, so there is nothing to stop",
      });
    }

    /**
     * The record of a stop that did not take (the engine unreachable, or the
     * stop not accepted): written once the answer has gone out whole
     * (answerGone), and never awaited by it. A write that is slow, never
     * finishes or fails changes nothing about the answer; a failure is said
     * in the log.
     */
    const recordFailedStop = (failedStop: StopOutcome): void => {
      void answerGone(res)
        .then(() => writeStopRecord(who, { runId, target: null, testId: test.id }, "stop", failedStop))
        .then((failed) => { if (failed) console.error(logLine(`[abort] ${failed}`)); });
    };

    // SAFETY: a scan with a stop at the backend too (stoppedAtBackendToo) has that asked for in this same turn, after the
    // engine's is on its way. This route answers as the engine did, and what the backend said is on the row. Each of the
    // two that did not arrive is owed, and sent again until it is answered.
    const asked = new Set<string>();
    const both = stoppedAtBackendToo(test.findings) !== null;
    const mirror = (stopped: StopOutcome): void => {
      if (!asked.has(test.id)) void mirrorStopToBackend(who, test, stopped, "stop");
    };
    let outcome: engine.AbortOutcome;
    try {
      const sent = engine.abortRun(runId);
      askTheBackendToo(who, [test], asked, "stop");
      // What is owed is written once this answer has gone out, as every record of a stop is.
      keepUntilAnswered(recordedRun(test, runId), who,
        sent.then(outcomeOf, unsentOf).then((said) => keptOfStop(scanStopOutcome(test.findings, said), runId, test)), answerGone(res));
      outcome = await sent;
    } catch (cause) {
      if (cause instanceof engine.EngineUnavailable) {
        const nowhere = cause instanceof engine.EngineNotConfigured;
        res.status(503).json({
          error: nowhere && !both ? cause.message : [
            cause.message.replace(/\.$/, ""), nowhere ? "So no direct Stop was sent" : SENT_AGAIN,
            ...(both ? ["Athena-Backend was asked for its own Stop of this scan at the same moment"] : []),
          ].join(". "),
          ...(nowhere ? {} : { sentAgain: true }),
        });
        const unreached: StopOutcome = { stopped: false, detail: cause.message };
        recordFailedStop(unreached);
        // Decision 6, after the answer and never awaited by it: the backend's
        // record of the stop asked for -- and the backend's own stop, which
        // may reach a run this dashboard could not.
        mirror(unreached);
        return;
      }
      throw cause;
    }

    // When this server read the engine's answer (ISO), served with it: a clock read after the stop was sent and
    // answered, so nothing is added to the stop's path. The engine's own time of taking the stop into force, where
    // its answer's headers state one, is served beside it as sent (`acceptance`), and is never this one.
    const readAt = new Date().toISOString();

    // The engine's answer, not an assumption. Recording "aborted" on a stop
    // the engine did not accept would be the record saying a scan halted when
    // it is still running against somebody's system -- and a run that had
    // already ended was not aborted by this either.
    //
    // The engine's 404 "No such scan run" is read as the retest Stop reads it
    // for a watched id: an end where it is definite -- the row's run id is one
    // the engine gave this dashboard's key in an answer that was read -- and no
    // end for a row whose run this key could never read (`stop: "backend"`),
    // which is answered as a stop that did not take (scanStopOutcome). Any
    // other 404 is a stop the engine did not accept, as before.
    const stopOutcome = scanStopOutcome(test.findings, outcomeOf(outcome));
    const again = keptOfStop(stopOutcome, runId, test).state === "not_known" ? { sentAgain: true } : {};
    if (!outcome.accepted && !outcome.alreadyFinished && !outcome.notInForce && stopOutcome.unknownRun !== true) {
      res.status(502).json({ error: `the engine did not accept the stop; the scan may still be running${furtherOf(stopOutcome, again)}`, ...again });
      // As above: the records of a stop asked for, after the answer, never awaited by it.
      recordFailedStop(stopOutcome);
      mirror(stopOutcome);
      return;
    }
    const accepted = outcome.acceptance ? { acceptance: outcome.acceptance } : {};
    res.json(outcome.alreadyFinished
      ? { stopped: false, alreadyFinished: true, runId, state: outcome.state, detail: ALREADY_FINISHED, ...accepted, readAt }
      : stopOutcome.unknownRun
        ? { stopped: false, unknownRun: true, runId, detail: UNKNOWN_RUN, readAt }
        : stopOutcome.notInForce
        ? { stopped: false, notInForce: true, mayStillBeRunning: true, runId, detail: stopOutcome.detail, ...accepted, ...again, readAt }
        : { stopped: true, runId, ...(outcome.answerUnread ? { answerUnread: true, detail: stopOutcome.detail } : {}), ...accepted, ...again, readAt });

    // After the stop and its answer -- the whole of it (answerGone) -- and
    // best-effort: a log write that failed (a full disk, a locked database)
    // neither unsends the stop nor delays it, and a slow one holds no answer.
    await answerGone(res);
    const failed = await writeStopRecord(who, { runId, target: null, testId: test.id }, "stop", stopOutcome);
    if (failed) console.error(logLine(`[abort] ${failed}`));
    // Decision 6: the stop's record at the backend -- after the engine's answer
    // has gone out and the stop's own record is written; never awaited by this
    // answer, which has already been sent, and never on the path of the next.
    mirror(stopOutcome);
  }));

  /**
   * Athena-Backend's own Stop of a scan it launched, by itself: the way that
   * reaches a run this dashboard's engine key cannot, asked for beside the
   * direct Stop above and waiting for nothing of it. A stop like any other: from
   * the session in memory, under an engaged kill switch, with the stop's own
   * credential. It answers what the backend said -- carried out, or owed -- and
   * never that the run has ended.
   */
  app.post("/api/scans/:testId/backend-stop", asyncHandler(async (req, res) => {
    const test = storage.peekTest(req.params.testId) ?? (await patiently(storage.getTest(req.params.testId)));
    if (!test) return notFound(res, "Test");
    const backendScanId = backendScanIdOf(test.findings);
    if (backendScanId === null) {
      return void res.status(409).json({ error: "Athena-Backend did not start this scan, so it has no stop of its own for it: use the scan's Stop." });
    }
    const said = await askBackendToStop(actor(req), test, backendScanId, "Athena-Backend's own Stop, asked for on the Athena dashboard", "backend_stop");
    if (!said.mirrored) return void res.status(502).json({
      error: `Athena-Backend did not take the stop: ${said.detail}${said.sentAgain ? ". It is owed: this server sends it again until Athena-Backend answers" : ""}`,
      readAt: said.at, ...(said.sentAgain ? { sentAgain: true } : {}),
    });
    res.json({ asked: true, state: said.stop?.state ?? null, detail: said.stop?.detail ?? null, readAt: said.at });
  }));

  /**
   * A PERSON's act: record that the engine does not know this scan's run. The
   * end of a legacy row -- a scan this dashboard dispatched to the engine
   * itself -- whose reads the engine answers 404 "No such scan run": the only
   * thing that writes NOT_KNOWN_STATUS (shared/engine-record.ts). No read, count
   * or mark ever does.
   *
   * In this order, and nothing written before the stop:
   *   1. the engine-record checks, as the abort route makes them;
   *   2. the run is sent its stop (sendAbort, bounded by engineTimeouts): a run
   *      still going under this id is stopped by it;
   *   3. what the stop came to is logged (writeStopRecord, via record_not_known);
   *   4. ONLY when the engine answered that stop 404 "No such scan run": the
   *      row's status is written `not_known`, with completedAt, and who recorded
   *      it, when, the stop's outcome and the engine's words
   *      (`findings.notKnown.recorded`); then `recorded_not_known` is logged.
   * The engine took the stop, or answered that the run had ended: 409, it knows
   * this run and its own end will be read. The engine could not be asked, or
   * did not take the stop and did not say it does not know the run: 503, and
   * nothing is recorded -- an end is never invented. The row could not be
   * written: 500, with the stop's outcome, which the failed write does not
   * change.
   *
   * Not a stop: an admin's act, refused while the kill switch is engaged
   * (enforceKillSwitch -- the switch has already sent this run a stop,
   * sweptStopIdOf), and behind the password guard. Held by its SCAN, not by a
   * press's key (no key is read here: tests/a-press-sent-again-with-its-key-
   * starts-one-scan-and-is-recorded-once.test.ts pins the three routes that
   * read one): while one press on a scan is answered, any other press on it
   * sends nothing (idempotency.hold, 409 idempotency_in_flight), and one sent
   * after it was recorded is answered from the record, with no second stop. A
   * hybrid row (one naming a backend scan) is refused 409: its end is its
   * record's (fileRecordIntoRow).
   */
  app.post("/api/scans/:testId/record-not-known", requireAdmin, asyncHandler(idempotency.releasing(async (req, res) => {
    const test = await storage.getTest(req.params.testId);
    if (!test) return notFound(res, "Test");

    // 1. The checks the abort route makes, and the act's own.
    const runId = stopIdOf(test);
    if (!runId && isEngineRecord(test.findings)) {
      return void res.status(409).json({ error: NO_RUN_ID_TO_RECORD, stop: "failsafe", reason: "no_run_id" });
    }
    if (!runId) {
      return void res.status(409).json({
        error: "this test has no engine run recorded against it, so there is no run for the engine to know", reason: "no_engine_run",
      });
    }
    if (backendScanIdOf(test.findings) !== null) {
      return void res.status(409).json({ error: HYBRID_END_IS_THE_RECORDS, reason: "hybrid_row" });
    }
    if (test.status === NOT_KNOWN_STATUS) {
      // Recorded already -- by this press's first send, or another's: nothing is sent again.
      return void res.json({ recorded: false, alreadyRecorded: true, status: NOT_KNOWN_STATUS, test, notKnown: notKnownRecordedOf(test.findings) });
    }
    if (FINISHED_RUN_STATES.has(test.status)) {
      return void res.status(409).json({
        error: `this scan's run is recorded as ended here (${test.status}), so there is nothing to record`, reason: "ended",
      });
    }
    // One press on a scan at a time, whoever sends it: held until this handler ends (idempotency.releasing).
    if (!idempotency.hold(res, `record-not-known:${test.id}`)) {
      return void res.status(409).json({
        error: idempotency.stillBeingAnswered("this scan's page"), reason: "idempotency_in_flight", idempotency: { state: "in_flight" },
      });
    }

    // 2. The stop, before anything is written.
    const who = actor(req);
    const outcome = await sendAbort(runId);
    // 3. What it came to, on the record. A line that could not be written changes nothing else.
    const unlogged = await writeStopRecord(who, { runId, target: null, testId: test.id }, "record_not_known", outcome);
    if (unlogged) console.error(logLine(`[record-not-known] ${unlogged}`));
    const stop = { runId, ...outcome };
    if (outcome.unknownRun !== true) {
      if (notRunningAfter(outcome) || outcome.answerUnread === true) {
        return void res.status(409).json({ error: ENGINE_KNOWS_THIS_RUN, reason: "engine_knows_run", stop });
      }
      return void res.status(503).json({
        error: `the engine did not answer that it does not know run ${runId} (${outcome.detail}), so nothing was recorded`,
        reason: "engine_not_asked", stop,
      });
    }

    // 4. The engine does not know the run: the person's act is recorded.
    const at = new Date();
    const recorded: NotKnownRecorded = {
      by: req.currentUser?.username ?? who.userId, at: at.toISOString(), stop: outcome.detail, said: engine.NO_SUCH_RUN,
    };
    let updated: Test | undefined;
    let reading: unknown;
    try {
      // Onto the row as it is when the record lands (updateTestWith): the
      // reading kept, and every other writer's part of its findings, are the
      // row's at that moment, not a read taken before the write.
      updated = await storage.updateTestWith(test.id, (latest) => {
        const findings = (latest.findings ?? {}) as Record<string, unknown>;
        reading = findings[NOT_KNOWN_KEY];
        const kept = reading && typeof reading === "object" && !Array.isArray(reading) ? (reading as Record<string, unknown>) : {};
        return {
          status: NOT_KNOWN_STATUS,
          completedAt: at,
          findings: { ...findings, [NOT_KNOWN_KEY]: { ...kept, recorded } },
        };
      });
    } catch (cause) {
      return void res.status(500).json({
        error: `run ${runId} was sent a stop and the engine answered that it does not know it, but that could not be recorded: ${causeOf(cause)}`,
        reason: "not_recorded", stop,
      });
    }
    if (!updated) return notFound(res, "Test");
    forgetRunNotKnown(test.id);
    try {
      await storage.createActivityLog({
        action: "recorded_not_known", entityType: "test", entityId: test.id,
        details: { runId, statusBefore: test.status, by: recorded.by, said: recorded.said, stop: outcome.detail, ...(reading !== undefined ? { reading } : {}) },
        ...who,
      });
    } catch (cause) {
      console.error(logLine(`[record-not-known] the record of test ${test.id} was written, but its log line could not be: ${causeOf(cause)}`));
    }
    res.json({ recorded: true, status: NOT_KNOWN_STATUS, test: updated, notKnown: recorded, stop });
  })));

  app.get("/api/scans/:testId", asyncHandler(async (req, res) => {
    const test = await storage.getTest(req.params.testId);
    if (!test) {
      forgetRunNotKnown(req.params.testId);
      runReadAt.delete(req.params.testId);
      return notFound(res, "Test");
    }
    res.json(await readScanRow(test, req.session?.userId ? req.sessionID : null));
  }));

  /** Read a scan's run where it can be read, write what was heard onto its row, and give the scan page's answer. */
  async function readScanRow(test: Test, sessionId: string | null): Promise<Record<string, unknown>> {
    const recorded = (test.findings ?? {}) as Record<string, unknown>;
    const runId = runIdOf(test);
    // The engine's coverage manifest the record carries (shared/scan-coverage.ts
    // coverageOf): what the run checked and what it did not. null when none was
    // recorded -- which is not "every check ran", and the screens say so.
    const carried = coverageOf(recorded.coverage);
    // What the engine said the scan came to (shared/scan-verdict.ts): null when it has not said.
    const cameTo = scanVerdictOf(recorded.scanVerdict, "scan");
    // The backend scan this row names: a scan started through Athena-Backend
    // (the hybrid), whose record the backend collects when the run ends. null
    // for a scan this dashboard dispatched to the engine itself, which keeps
    // today's answer to the letter.
    const backendScanId = backendScanIdOf(test.findings);
    /**
     * The answer for a row recorded at its end: the findings recorded when the
     * run completed, or -- for a hybrid row whose record is collected -- the
     * record's, in the shape the engine's own are. Findings that cannot be read
     * are said to be unread, never answered as none.
     */
    const recordedPayload = (row: Test, fromRecord: boolean): Record<string, unknown> => {
      const held = (row.findings ?? {}) as Record<string, unknown>;
      const coverage = coverageOf(held.coverage), scanVerdict = scanVerdictOf(held.scanVerdict, "scan");
      const results = readableResults(held.results);
      if (results === null) {
        return {
          test: row, state: row.status, engine: null,
          detail: fromRecord
            ? "the findings in the Athena-Backend record of this scan could not be read"
            : "the findings recorded for this scan could not be read",
          coverage, scanVerdict,
        };
      }
      const answered: engine.EngineScan = {
        runId, state: row.status, findings: results,
        detail: fromRecord ? "the findings in the Athena-Backend record of this scan" : "the findings recorded when the run completed",
      };
      return { test: row, state: row.status, engine: answered, coverage, scanVerdict };
    };
    /**
     * The answer, with the row's backend record beside it (`backend`: null for a
     * row that names none) and the mark of a run no direct Stop reaches
     * (`stop: "backend"`). `start` says why this read starts the collect watch
     * (WatchStart: it saw the run's end, or the engine's 404 to the row's reads
     * stands); the first such read starts it, and it asks the backend as this
     * person, off the request's path (backendRecordView).
     */
    const answer = async (row: Test, payload: Record<string, unknown>, start: WatchStart | null): Promise<Record<string, unknown>> => {
      const backend = backendScanId === null ? null
        : await backendRecordView(collectWatcher, row, backendScanId, sessionId, start);
      // A record the watch collected while this read was on its way was filed
      // into the row after this read took it (fileRecordIntoRow), its end with
      // it: answered from the row as it is now, as the next read would answer
      // it -- never "running" beside a collected record. So is a record this
      // read filed itself (backendRecordView: the watch collected it, and its
      // own write did not land): the row this read took has no record on it,
      // and the row as it is now does -- never a collected record beside a row
      // without it. A read of storage, on no stop's path.
      let current = row;
      let said = payload;
      const filedHere = backendSnapshotOf(((row.findings ?? {}) as Record<string, unknown>).backend) === null;
      if (backend?.collected === true && (!FINISHED_RUN_STATES.has(row.status) || filedHere)) {
        const latest = await storage.getTest(row.id);
        const ended = latest !== undefined && FINISHED_RUN_STATES.has(latest.status) && !FINISHED_RUN_STATES.has(row.status);
        const filed = latest !== undefined && filedHere && backendSnapshotOf(((latest.findings ?? {}) as Record<string, unknown>).backend) !== null;
        if (latest && (ended || filed)) {
          current = latest;
          said = recordedPayload(latest, true);
        }
      }
      return { ...said, backend, ...(stoppedOnlyAtBackend(current.findings) ? { stop: "backend" as const } : {}) };
    };
    /** This read saw the run's end: the watch's reason, when it starts one. */
    const sawTheEnd: WatchStart = { engineRunId: runId, because: "finished" };

    // A test no engine run stands behind -- a person's, or a sample row -- has
    // no findings of a run's to answer, completed or not. Decided by the one
    // rule the edit guard and the Tests screen use (shared/engine-record.ts):
    // only the scan route writes a run id, a target or a run's results.
    if (!isEngineRecord(test.findings)) {
      return {
        test, state: test.status, engine: null, detail: "this test has no engine run recorded against it",
        coverage: null,
      };
    }
    // A hybrid scan whose record the backend has collected is read from that
    // record, whatever state the engine ended the run in: the record's results
    // and coverage were filed into the row (collectWatchHooks.fileRecord), and
    // the engine is not asked about it again.
    const collected = backendScanId !== null && backendSnapshotOf(recorded.backend) !== null;
    if (test.status === "completed" || collected) {
      // The engine is not asked again about a run recorded as completed, so what
      // it returned is what was recorded then: the last poll's findings, or the
      // start's for a run the engine finished inline. They are answered in the
      // shape the engine's own are, `confidence_basis` and all. This answered
      // `engine: null`, and the scan screens read that as "returned no findings"
      // beside the counts those same findings were counted into. Findings that
      // cannot be read are said to be unread, never answered as none.
      return answer(test, recordedPayload(test, collected), sawTheEnd);
    }
    if (!runId) {
      // An engine scan the engine accepted without a run id, not recorded as
      // completed: the engine cannot be asked about it, and it is never told it
      // has no engine run. No Stop can reach it either: every read says so, so
      // the screens show what stops it in place of a Stop.
      return answer(test, {
        test, state: test.status, engine: null, detail: NO_RUN_ID_TO_ASK, coverage: carried,
        ...(FINISHED_RUN_STATES.has(test.status) ? {} : { stop: "failsafe" as const }),
      }, null);
    }

    let current;
    try {
      current = await engine.runState(runId);
    } catch (cause) {
      if (cause instanceof engine.EngineUnavailable) {
        // The record stands even when the engine has gone. Saying so beats
        // reporting the row's last known status as if it were current.
        //
        // A 404 ("No such scan run") to a row whose run may still be going is
        // counted (notKnown); any other failure starts the count over. Once
        // the 404 stands -- never on the first -- a hybrid row (a run
        // Athena-Backend's key launched that this key cannot read, decision
        // 7) has its record asked for: the collect watch starts for that
        // reason, and the record's end, when the backend collects it, ends
        // the row (fileRecordIntoRow). A legacy row is said to be not known to
        // the engine, from memory, and carries the reading (markRunNotKnown,
        // never awaited); its end is a person's act. No status is written
        // here, and the Stop is offered as before: nothing saw an end.
        const answered404 = cause instanceof engine.EngineRunNotFound && !FINISHED_RUN_STATES.has(test.status);
        const count = answered404 ? countRunNotKnown(test.id, cause.message) : null;
        if (count === null) forgetRunNotKnown(test.id);
        const standing = count !== null && count.standing;
        const askTheRecord = standing && backendScanId !== null;
        const reading = standing && backendScanId === null;
        if (reading) markRunNotKnown(test.id);
        return answer(test, {
          test, state: test.status, engine: null, detail: cause.message, coverage: carried,
          ...(reading
            ? { engineKnowsRun: false, notKnown: { since: new Date(count.since).toISOString(), reads: count.reads, said: count.said } }
            : {}),
        }, askTheRecord ? { engineRunId: runId, because: "run_not_readable", count } : null);
      }
      throw cause;
    }
    // The run was read: the engine knows it, whatever it answered before.
    forgetRunNotKnown(test.id);

    const finished = current.state === "completed" || current.state === "aborted"
      || current.state === "failed";
    if (finished) runReadAt.delete(test.id);
    else runReadAt.set(test.id, new Date().toISOString());
    // Counted from what came back, never from what was asked for. Results the
    // engine sent that could not be read (null: not a list) are recorded as
    // unread and not counted. While the run goes on, the counts stay as the last
    // readable poll left them. On the poll that finishes it they are cleared: a
    // count from a poll before is not what the run found, and left standing it
    // would be read as the finished scan's own. Zero beside unread results is
    // read as "not recorded", never as none (shared/latest-scans.ts).
    const counts = current.findings !== null
      ? countSeverities(current.findings)
      : finished ? UNREAD_COUNTS : {};

    // Written onto the row as it is when the write lands, in one storage step
    // (updateTestWith), never from the read this route began with: a Stop's
    // mirror reading (mirrorStopToBackend) and the backend's record (the
    // collect watch, fileRecordIntoRow) may have been written while the engine
    // was being read, and are kept, not written over by this poll.
    const polled = current;
    const updated = await storage.updateTestWith(test.id, (row) => {
      const now = (row.findings ?? {}) as Record<string, unknown>;
      // The record was filed meanwhile: it is the row's record of the run now
      // (the read above answers from it), and this poll writes nothing over it.
      if (backendScanIdOf(now) !== null && backendSnapshotOf(now.backend) !== null) return null;
      // A direct read that succeeded clears the mark of a run this dashboard's
      // engine key could not read on the first try (decision 7): the run is
      // readable by this key after all, so its direct Stop reaches it.
      const { stop: _marked, ...unmarked } = now;
      const readable = stoppedOnlyAtBackend(now) ? unmarked : now;
      // So does it clear the reading that the engine did not know the run
      // (markRunNotKnown): it has just answered for it.
      const { [NOT_KNOWN_KEY]: _reading, ...kept } = readable;
      return {
        status: polled.state,
        completedAt: finished ? new Date() : null,
        // The engine's coverage manifest rides with the run's end
        // (shared/scan-coverage.ts); a poll that sent none leaves what is recorded.
        findings: {
          ...kept, results: polled.findings, ...(polled.coverage ? { coverage: polled.coverage } : {}),
          ...(polled.scanVerdict ? { scanVerdict: polled.scanVerdict } : {}),
        },
        ...counts,
      };
    });

    // Filed once the run has stopped moving. Filing a scan still in flight
    // would record half a picture as the current state of the engagement,
    // and the next poll would file the same findings again.
    //
    // Only a scan this dashboard dispatched to the engine itself (a legacy row)
    // is filed here. A hybrid scan -- one started through Athena-Backend, which
    // names its backend record (shared/engine-record.ts backendScanIdOf) -- is
    // recorded by the backend, which collects the run when it ends; the same
    // run filed into this ledger as well would be counted twice.
    let filed: lifecycle.IngestResult | null = null;
    if (finished && current.findings !== null && backendScanId === null && test.clientId !== null) {
      const client = await storage.getClient(test.clientId);
      const site = test.siteId ? await storage.getSite(test.siteId) : null;
      if (client) {
        filed = await lifecycle.ingest(storage, current.findings, {
          clientId: client.id,
          siteId: test.siteId ?? null,
          engagementRef: site ? `${client.id}:${site.id}` : client.id,
          target: typeof recorded.target === "string" ? recorded.target : null,
          testId: test.id,
          runId,
        });
      }
    }

    // Findings the screens cannot show are said to be unread, with the reason,
    // and never answered as a list: not as none, and not as a row that blanks the
    // page. The same rule answers them once the run is recorded as completed.
    if (readableResults(current.findings) === null) {
      return answer(updated ?? test, {
        test: updated ?? test, state: current.state, engine: null, filed,
        detail: "the findings the engine sent for this run could not be read",
        coverage: current.coverage ?? carried, scanVerdict: current.scanVerdict ?? cameTo,
      }, finished ? sawTheEnd : null);
    }
    return answer(updated ?? test, {
      test: updated ?? test, state: current.state, engine: current, filed, coverage: current.coverage ?? carried, scanVerdict: current.scanVerdict ?? cameTo,
    }, finished ? sawTheEnd : null);
  }

  /**
   * The backend's PDF report of a hybrid scan, relayed as the person: the
   * backend's own visibility and role checks apply to them, and its answer is
   * passed on as it is -- the bytes for a completed scan, or its refusal in
   * its own words (a stopped or failed run has no report: 409). Bounded by the
   * read deadline, headers and body. A scan this dashboard dispatched itself
   * has no backend record, and so no report here.
   */
  app.get("/api/scans/:testId/backend-pdf", boundedRelayRead({ who: "Athena-Backend", what: "this report read" }), asyncHandler(async (req, res) => {
    const test = await storage.getTest(req.params.testId);
    if (!test) return notFound(res, "Test");
    const scanId = backendScanIdOf(test.findings);
    if (scanId === null) {
      return void res.status(409).json({
        error: "this scan has no Athena-Backend record: this dashboard dispatched it to the engine itself, and the backend holds no report of it",
        reason: "no_backend_record",
      });
    }
    await relayBackendPdf(res, scanId);
  }));

  /** The backend's report of scan `scanId`, relayed as the person, as it is (see GET /api/scans/:testId/backend-pdf). */
  async function relayBackendPdf(res: Response, scanId: string): Promise<void> {
    let relayed: Awaited<ReturnType<typeof backendScans.fetchPdf>>;
    try {
      relayed = await backendScans.fetchPdf(scanId);
    } catch (cause) {
      if (refuseForBackend(res, cause, "reading the report")) return;
      throw cause;
    }
    if (!relayed.ok) {
      const text = await bodyOf(relayed, MAX_ERROR_ANSWER_BYTES).then((read) => read.text, () => "");
      let object: Record<string, unknown> | null = null;
      try {
        const parsed = JSON.parse(text) as unknown;
        object = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
      } catch {
        object = null;
      }
      // The backend's words, whole: the pdf route refuses with its `error` and the
      // record's `error_message` as `detail` (a stopped or failed run has no report).
      const said = object === null ? null : [object.error, object.detail].filter((one): one is string => typeof one === "string" && one.trim() !== "");
      const words = said && said.length > 0 ? said.join(" ") : backendScans.refusalWords(object, text);
      return void res.status(relayed.status).json({
        error: `Athena-Backend answered ${relayed.status} to the report read: ${words}`,
        reason: "backend_refused", backendStatus: relayed.status,
      });
    }
    res.status(200);
    res.setHeader("Content-Type", relayed.headers.get("content-type") ?? "application/pdf");
    const disposition = relayed.headers.get("content-disposition");
    if (disposition) res.setHeader("Content-Disposition", disposition);
    // The report's bytes, passed on as they come and never held whole, however long it is: the read deadline bounds
    // headers and body alike, and one cut off closes the browser's connection, so half a report is never a whole one.
    if (relayed.body === null) return void res.end();
    const report = Readable.fromWeb(relayed.body as import("node:stream/web").ReadableStream<Uint8Array>);
    report.on("error", () => res.destroy());
    res.on("close", () => { if (!res.writableFinished) report.destroy(); });
    report.pipe(res);
  }

  // ==== THE RECORD: Athena-Backend's, read as the person ====
  //
  // The backend is the record of every scan started through it -- from this
  // dashboard or from anywhere else -- and of the findings and deployments its
  // ingest made of them (the Option 1 hybrid, owner decisions 1 and 4). These
  // reads show that record as it stands: the engagements the person can see,
  // every scan the backend lists for them (its list read whole, page by page),
  // the deployments with the engagement each was ingested under, and a client's
  // backend findings with the scan each came from. Every read goes as the
  // signed-in person (T6), is bounded by the read deadline (app.use above, which
  // cancels the backend reads with it), and is on no stop's path. A part that
  // could not be read is said to be unread, with the reason -- never answered
  // as none: an empty list is a measurement, and an unreadable one is not.
  //
  // Nothing here reconciles the two populations: a row this dashboard filed
  // directly from the engine before the hybrid is not in this record, and this
  // record is never summed with it (decision 1).

  /** The record of the scan a test row names, as the Engagements page links the two: the row's id, status and whether only the backend's Stop reaches its run. */
  function testPointerOf(test: Test): { id: string; status: string; clientId: string | null; stop: "backend" | null } {
    return { id: test.id, status: test.status, clientId: test.clientId, stop: stoppedOnlyAtBackend(test.findings) ? "backend" : null };
  }

  /** The tests that name a backend scan, by that scan's uuid. */
  async function testsByBackendScan(): Promise<Map<string, Test>> {
    const by = new Map<string, Test>();
    for (const test of await storage.getAllTests()) {
      const scanId = backendScanIdOf(test.findings);
      if (scanId !== null && !by.has(scanId)) by.set(scanId, test);
    }
    return by;
  }

  app.get("/api/record/engagements", asyncHandler(async (_req, res) => {
    // The engagements first: with none readable there is no record to show,
    // and the page is told why rather than shown an empty one.
    let engagements: ListRead<backendScans.BackendEngagement>;
    try {
      engagements = await backendScans.listEngagements();
    } catch (cause) {
      if (refuseRecordRead(res, cause, "The engagements")) return;
      throw cause;
    }
    const clients = await storage.getAllClients();
    const clientByEngagement = new Map(
      clients.filter((one) => one.backendEngagementId !== null).map((one) => [one.backendEngagementId as number, one]),
    );
    // The scans and the deployments, read alongside, each whole or said to be unread.
    const [scansRead, deploymentsRead] = await Promise.all([settle(backendScans.listScanRows()), settle(assurance.listDeployments())]);
    const testByScan = await testsByBackendScan();
    res.json({
      readAt: new Date().toISOString(),
      engagements: engagements.rows.map((one) => {
        const client = clientByEngagement.get(one.id);
        return { ...one, client: client ? { id: client.id, name: client.name, company: client.company } : null };
      }),
      scans: scansRead.ok
        ? scansRead.value.rows.map((row) => {
          const test = testByScan.get(row.uuid);
          return { ...row, test: test ? testPointerOf(test) : null };
        })
        : null,
      scansUnread: scansRead.ok ? null : unreadBecause(scansRead.detail),
      deployments: deploymentsRead.ok ? deploymentsRead.value.rows : null,
      deploymentsUnread: deploymentsRead.ok ? null : unreadBecause(deploymentsRead.detail),
      // The rows of each list that could not be read: counted, never left out unsaid.
      ...withUnreadable({
        ...engagements.unreadable,
        ...(scansRead.ok ? scansRead.value.unreadable : {}),
        ...(deploymentsRead.ok ? deploymentsRead.value.unreadable : {}),
      }),
    });
  }));

  /**
   * A client's findings in the backend's record: the findings of every
   * deployment ingested under the client's backend engagement, each with the
   * scan it came from -- and the row here that scan was adopted into or
   * started from, when there is one, so the Risks page can open it. A client
   * with no engagement at the backend has nothing in that record, and nothing
   * is read for it: said as that, never as "no findings".
   */
  app.get("/api/record/clients/:id/findings", asyncHandler(async (req, res) => {
    const client = await storage.getClient(req.params.id);
    if (!client) return notFound(res, "Client");
    const readAt = new Date().toISOString();
    if (client.backendEngagementId === null) {
      return void res.json({ clientId: client.id, engagementId: null, deployments: [], findings: [], readAt });
    }
    try {
      const listed = await assurance.listDeployments();
      const deployments = listed.rows.filter((one) => one.engagementId === client.backendEngagementId);
      const perDeployment = await Promise.all(deployments.map((one) => assurance.listFindings({ deployment: one.uuid })));
      // Rows of either list that could not be read: which engagement such a deployment is under is not known, so it is said here too.
      const unreadable: UnreadableRows = { ...listed.unreadable };
      for (const { unreadable: { findings: unread } } of perDeployment) {
        if (unread === NOT_A_LIST) unreadable.findings = NOT_A_LIST;
        else if (unread !== undefined && unreadable.findings !== NOT_A_LIST) unreadable.findings = (unreadable.findings ?? 0) + unread;
      }
      const testByScan = await testsByBackendScan();
      const findings = perDeployment.flatMap((one) => one.rows).map((one) => {
        const test = one.scanUuid === null ? undefined : testByScan.get(one.scanUuid);
        return { ...one, test: test ? testPointerOf(test) : null };
      });
      res.json({ clientId: client.id, engagementId: client.backendEngagementId, deployments, findings, readAt, ...withUnreadable(unreadable) });
    } catch (cause) {
      if (refuseRecordRead(res, cause, `The backend findings of ${client.name}`)) return;
      throw cause;
    }
  }));

  // What the adoption sync works with (server/backend-adoption.ts): this
  // dashboard's rows, the scan route's own counting and snapshot of a record,
  // one bounded direct read of a run by this dashboard's engine key, which rows
  // are at an end here, the one path a record is filed into a row by
  // (fileRecordIntoRow), and the log.
  const adoptionDeps: AdoptionDeps = {
    storage,
    countSeverities,
    snapshotOf: (record) => snapshotOfRecord(record, { results: null, coverage: null }),
    hostOf,
    async readRun(runId) {
      try {
        await engine.runState(runId);
        return "read";
      } catch (cause) {
        return cause instanceof engine.EngineRunNotFound ? "not_found" : "unread";
      }
    },
    finishedHere: (status) => FINISHED_RUN_STATES.has(status),
    fileRecord: fileRecordIntoRow,
    async log(entry) {
      await storage.createActivityLog({
        action: entry.action, entityType: "test", entityId: entry.testId, details: entry.details,
        userId: entry.userId, ipAddress: entry.ipAddress,
      });
    },
  };

  /**
   * The adoption sync (server/backend-adoption.ts): every scan the backend lists
   * for the person that no row here names gets one, so the screens, the Stop
   * and the kill switch cover it. The pages ask on load (Tests, Engagements,
   * Overview); a sync within adoption.minIntervalMs of the last one for this
   * session answers that outcome, throttled. A POST, bounded by the read
   * deadline all the same (runBoundedRead: the backend reads are cancelled with
   * it). On no stop's path: never awaited by a stop, the kill switch, a launch's
   * answer or the abort route, and refused outright while the kill switch is
   * engaged (enforceKillSwitch, as every write is). A sync that fails changes
   * nothing and is answered "could not be read". The body is not read: the run
   * ids written are the record's alone.
   */
  app.post("/api/record/adopt", asyncHandler(async (req, res) => {
    const who = actor(req);
    const key = req.session?.userId ? req.sessionID : `api-key:${who.userId ?? "none"}`;
    let outcome: AdoptionOutcome;
    try {
      outcome = await runBoundedRead(res, { who: "Athena-Backend", what: "the adoption sync" }, () => adoptBackendScans(adoptionDeps, key, who));
    } catch (cause) {
      if (refuseRecordRead(res, cause, "The backend's scans list")) return;
      throw cause;
    }
    res.json(outcome);
    // Decision 7, PR-B's rule: the first direct read of each adopted running
    // run -- after this answer has gone out, never awaited by it.
    if (!outcome.throttled && outcome.adopted.length > 0) {
      afterAnswer(res, () => void firstDirectReads(adoptionDeps, outcome.adopted));
    }
  }));

  // ==== RETEST ====
  //
  // Whether a finding is still reported is the second of the six deliverables this product
  // advertises that the engine has always been able to answer and this app
  // never asked. The engine captures a decision twin per real finding during a
  // scan, and /api/remediation/retest goes back to the target and looks again.
  //
  // The verdict is the engine's own word and is passed through unchanged.
  // There are three, and they are not two: closed, still_open, inconclusive.
  // Measured against a live engine with the target simply switched off, the
  // answer is `inconclusive` with the connection error as its detail -- not
  // `closed`. A screen that renders this as fixed/not-fixed would report a
  // host that went down as a vulnerability remediated.

  /** The decisions the engine kept during this test's run. */
  app.get("/api/tests/:testId/decisions", asyncHandler(async (req, res) => {
    const test = await storage.getTest(req.params.testId);
    if (!test) return notFound(res, "Test");

    // By the one rule (shared/engine-record.ts), as every other route reads it.
    const runId = runIdOf(test);
    if (!runId && isEngineRecord(test.findings)) {
      // An engine scan the engine gave no run id -- one it finished inline, say.
      // It has an engine run behind it; nothing names that run to ask for its
      // decisions. It was told it had no engine run.
      return void res.json({
        decisions: [],
        truncated: false,
        detail: "the engine gave this scan no run id, so its decisions cannot be asked for, and nothing can be retested",
      });
    }
    if (!runId) {
      // A test with no engine run behind it -- a sample row, or one recorded
      // before the engine was wired up -- has nothing to retest. Said plainly
      // rather than returning an empty list, which reads as "the scan found
      // nothing worth keeping".
      return void res.json({
        decisions: [],
        truncated: false,
        detail: "this test has no engine run behind it, so there is nothing to retest",
      });
    }

    try {
      const listed = await engine.listDecisions(runId);
      res.json({ ...listed, detail: "" });
    } catch (cause) {
      if (cause instanceof engine.EngineUnavailable) {
        return void res.status(503).json({ error: cause.message });
      }
      throw cause;
    }
  }));

  // `auth`: the test account of this one retest, as a scan's start takes it (server/retest-sign-in.ts); `why` where the page has it off.
  const retestSchema = z.object({ twinId: z.number().int().nonnegative(), auth: scanAuthSchema.optional(), why: z.string().max(500).optional() });

  app.post("/api/tests/:testId/retest", asyncHandler(async (req, res) => {
    const data = retestSchema.parse(req.body);
    // The press's Idempotency-Key (server/idempotency.ts): one that is not a key
    // is a bug in the page, refused before anything is read or sent.
    const pressed = idempotency.keyOf(req);
    if (pressed !== null && "refused" in pressed) {
      return void res.status(400).json({ error: pressed.refused, reason: "idempotency_key_invalid" });
    }

    const test = await storage.getTest(req.params.testId);
    if (!test) return notFound(res, "Test");

    if (test.clientId === null) {
      // A scan adopted from the backend's record under an engagement no client
      // here names: no client's sites authorise a retest's scope from here.
      return void res.status(409).json({
        error: "this scan was adopted from the Athena-Backend record and its engagement is not linked to a dashboard client, " +
          "so no recorded site authorises a retest from here",
        reason: "not_linked_to_client",
      });
    }
    const client = await storage.getClient(test.clientId);
    if (!client) return notFound(res, "Client");
    const site = test.siteId ? await storage.getSite(test.siteId) : null;

    const signsInWith = data.auth?.enabled === true ? data.auth : undefined;
    const retestTarget = (test.findings as { target?: unknown } | null)?.target;
    const target = typeof retestTarget === "string" ? retestTarget : "";
    const misplaced = signsInWith === undefined ? null : notForThisTarget(signsInWith, target);
    if (misplaced !== null) return void res.status(400).json({ error: `Not started: ${misplaced}. Nothing was sent.`, reason: "sign_in_malformed" });

    // The hosts are the recorded sites', not taken from the twin. A retest
    // touches the customer's system, and the engine used to derive its scope
    // from the twin's own recorded target, which is a check whose only possible
    // answer is yes. The side holding the site list is the side that has to send it.
    const engagementSites = site ? [site] : await storage.getSitesByClient(client.id);
    const scope = engagementSites
      .map((one) => hostOf(one.url))
      .filter((host): host is string => host !== null);

    if (scope.length === 0) {
      return void res.status(400).json({
        error:
          `no site is recorded for ${client.name}, so nothing on record ` +
          `authorises going back to that target. Add the site to the client first.`,
      });
    }

    // What the AI Control page says about starting this kind of testing, as a
    // scan's start is held to it: at the start and only there, so no stop asks
    // it. A settings read that fails refuses the retest (asyncHandler's 500),
    // before a place is taken for it.
    // The old switch holds until a default is stored at Athena-Backend; the permission itself is asked below, with
    // the engagement (server/retest-authority.ts).
    const gate = await scanPermissions.gateOf(test.testType, systemOff(await storage.getAIControlSettings(), test.testType, "retest"), false);
    if (!gate.goes) return void res.status(gate.status).json(gate.body);

    // One retest of a finding at a time: a second, while the first is still
    // being asked for, watched, or run by an engine that stopped answering, is
    // refused and points at the one running. The check and the reservation
    // are one step in memory, before anything is awaited.
    const key = `${test.id}:${data.twinId}`;
    const runningHere = retestsInFlight.has(key) || retestsReserved.has(key) || retestsHeld.has(key)
      || watcher.knownForTest(test.id).some((one) => one.twinId === data.twinId && one.state === "running")
      || openUnreadRunHandles().some((one) => one.testId === test.id && one.twinId === data.twinId);
    const alreadyRunning = () => res.status(409).json({
      error: "a retest of this finding is already running; stop it, or wait for its verdict, before starting another",
      reason: "retest_running",
    });
    if (runningHere) return void alreadyRunning();
    retestsReserved.add(key);
    try {
      let running = false;
      try {
        // Another dashboard on this database may be watching one.
        const open = await storage.getOpenRetestWatches(new Date());
        running = open.some((one) => one.testId === test.id && one.twinId === data.twinId && one.state === "running");
      } catch {
        // The record could not be read: what this dashboard holds decides.
      }
      if (running) return void alreadyRunning();
      // At most maxInflightRetests() retests are being asked of the engine at
      // once from this dashboard, or held by one it stopped waiting for
      // (retestSlots). Engine main answers a retest only when it is over,
      // holding one of its worker threads -- the same threads its Stop is
      // served by -- the whole time; beyond the cap a retest is refused here
      // and never reaches the engine.
      const cap = maxInflightRetests();
      const busy = retestsInFlight.size + retestsHeld.size;
      if (busy >= cap) {
        const held = retestsHeld.size;
        return void res.status(429).json({
          error: `${busy} retest${busy === 1 ? " is" : "s are"} already being asked of the engine ` +
            `from this dashboard, the most it sends at once (${cap}, set by ATHENA_MAX_INFLIGHT_RETESTS)` +
            (held > 0
              ? `; ${held} of them the engine did not answer in time and may still be running, and ` +
                `${held === 1 ? "it keeps its" : "each keeps its"} place until the engine lists no live retest on its target ` +
                `(read every ${Math.round(retestSlots.pollMs / 1000)} s) or ${Math.round(retestSlots.ceilingMs / 60_000)} min pass`
              : "") +
            ". Nothing was sent; try again once one has answered.",
          reason: "retests_busy",
        });
      }
      retestsInFlight.add(key);
    } finally {
      retestsReserved.delete(key);
    }

    // What Athena-Backend asks of a scan's launch, asked of a retest: the
    // client's engagement is running, its window is open and its scope names
    // every host this goes to (server/retest-authority.ts). Refused, or not
    // known, nothing is sent and its slot is free at once.
    const ticket = startTickets.get(req) ?? null;
    let authority: RetestAnswerOfAuthority;
    try {
      authority = await retestAuthority.ask(client, scope, test.testType);
    } catch (cause) {
      retestsInFlight.delete(key);
      throw cause;
    }
    if ("refused" in authority) {
      retestsInFlight.delete(key);
      return void res.status(authority.refused.status).json(authority.refused.body);
    }
    const { engagementRef } = authority;

    // The kill switch pressed since this retest arrived, or held engaged in
    // memory: nothing is sent, and its slot is free at once.
    const killed = async (): Promise<NotSent | null> => {
      if (!ticket?.press && !killSwitchMemory.engaged) await markIfEngagedElsewhere(ticket);
      return ticket?.press || killSwitchMemory.engaged ? {
        refused: {
          status: 503,
          body: {
            message: KILL_SWITCH_REFUSAL,
            error: "the kill switch was engaged while this retest was starting, so it was not started: nothing was sent to the engine",
            reason: "kill_switch",
          },
        },
      } : null;
    };
    let pressedAlready: NotSent | null;
    try {
      pressedAlready = await killed();
    } catch (cause) {
      retestsInFlight.delete(key);
      throw cause;
    }
    if (pressedAlready !== null) {
      retestsInFlight.delete(key);
      return void res.status(pressedAlready.refused.status).json(pressedAlready.refused.body);
    }

    // When Retest was pressed: the check says so, however the verdict arrives.
    const requestedAt = new Date();
    let answered: engine.RetestAnswer;
    try {
      const pressKey = pressed === null ? undefined : idempotency.forwardedKey(actor(req).userId ?? "", pressed.key);
      const about = { twinId: data.twinId, engagementRef, scope };
      const send = async (set: scanPermissions.RetestSet | null) => {
        if (set === null) return engine.retest(about, pressKey);
        try {
          return withoutTheAccount(await engine.retest({ ...about, permissions: set.permissions, ...(signsInWith ? { auth: signsInWith } : {}) }, set.launch_id), signsInWith);
        } catch (cause) {
          if (cause instanceof Error) cause.message = withoutTheAccount(cause.message, signsInWith);
          throw cause;
        }
      };
      const of = {
        url: target, engagementId: Number(engagementRef), scan: backendScanIdOf(test.findings), testType: test.testType,
        ...(signsInWith ? { signIn: { why: data.why ?? "" } } : {}),
      };
      const permit = async () => {
        const set = await retestAuthority.permit(of);
        // With no signed set nothing says that this retest may sign in, and signed out it would be another one.
        return set === null && signsInWith !== undefined
          ? { refused: { status: 409, body: { error: "Not started: this version of Athena-Backend cannot say that a retest may sign in. Nothing was sent.", reason: "auth_not_carried_by_backend" } } }
          : set;
      };
      const outcome = await retestInTurn(permit, send, killed);
      if ("refused" in outcome) {
        retestsInFlight.delete(key);
        return void res.status(outcome.refused.status).json(outcome.refused.body);
      }
      answered = outcome.answered;
    } catch (cause) {
      const heldSaid = "It may still be running this retest: this finding cannot be retested again, and its place among the " +
        "retests sent at once stays taken, until the engine lists no live retest on its target or " +
        `${Math.round(retestSlots.ceilingMs / 60_000)} min pass. The kill switch stops it.`;
      if (cause instanceof engine.UnrecognisedRetestAnswer && cause.stopIds.length > 0) {
        // An answer this dashboard does not read that names a run: a 202 is a
        // live run, and so may any other be. Refused (nothing is filed) and
        // each run it named is sent its stop -- its slot stays taken until the
        // stop is answered, and after, unless every stop was taken or found
        // the run ended.
        const ids = cause.stopIds;
        let stops: OwedStop[] = [];
        try {
          const why = `sent because the engine answered a retest in a shape this dashboard does not read, naming this run: ${cause.message}`;
          stops = await Promise.all(ids.map((runId) =>
            sendStop(req, runId, { why: "start_not_recorded", at: engine.addressMark(), testId: test.id, target: null, retest: true, unknown: "named_only" },
              `${why}${namedBySentence(cause.namedBy[runId])}`, cause.namedBy[runId])));
        } finally {
          retestsInFlight.delete(key);
        }
        const free = stops.length === ids.length && stops.every((one) => !mayRunAfter(one));
        const logged = ids.map((one) => JSON.stringify(one)).join(", ");
        if (free) {
          console.log(logLine(`[retest] the in-flight slot of retest ${key} is free: the engine's answer was not read, and the stop ` +
            `sent to ${logged} was answered (taken, or the run had ended).`));
        } else {
          retestsHeld.set(key, { scope, since: Date.now(), runs: ids });
          console.error(logLine(`[retest] the in-flight slot of retest ${key} is held: the engine's answer was not read, and the ` +
            `stop sent to ${logged} was not taken, or its answer not read.`));
          pollHeldRetests();
        }
        // Each run whose stop did not take keeps a Stop: on this finding's
        // retest panel, by its run id, and in the kill switch's sweep
        // (unreadRunHandles). Nothing is read or filed from it.
        const handled = ids.filter((_runId, at) => mayRunAfter(stops[at]));
        for (const runId of handled) {
          const stop = stops[ids.indexOf(runId)];
          unreadRunHandles.set(handleKey(test.id, runId), {
            runId, testId: test.id, twinId: data.twinId, requestedBy: req.session.userId ?? null, since: new Date(),
            namedBy: cause.namedBy[runId] ?? null,
            firstStop: stop.answerUnread ? "stop sent, answer unread" : stop.detail || "not taken",
            ...(stop.namedOnly ? { namedUnknown: true } : {}),
            ended: null,
          });
        }
        const handleSaid = handled.length === 0 ? "" :
          ` ${handled.length === 1 ? `Run ${handled[0]} keeps its` : `Runs ${handled.join(" and ")} keep their`} Stop on ` +
          "this finding's retest panel: press it to send the stop again.";
        return void res.status(502).json({
          error: `${cause.message} ${ids.map((runId, at) => unreadAnswerStopSentence(runId, stops[at])).join(" ")}` +
            (free ? "" : ` ${heldSaid}`) + handleSaid,
          reason: "unrecognised_engine_answer",
          runId: ids[0],
          runIds: ids,
          stopped: stops.every((one) => one.stopped),
          stops: ids.map((runId, at) => ({ runId, ...stops[at], ...(cause.namedBy[runId] ? { namedBy: cause.namedBy[runId] } : {}) })),
          ...(free ? {} : { held: heldSaid, mayStillBeRunning: true }),
          ...(handled.length > 0 ? { stoppable: handled } : {}),
        });
      }
      retestsInFlight.delete(key);
      // Only a definite answer frees the slot at once: a refusal (4xx), no
      // engine to send to, or a connection the engine's host refused before
      // anything was sent (engine.EngineConnectionRefused: nothing reached it,
      // so nothing was started). A timeout, a reset or aborted connection, a
      // 5xx, an answer that could not be read or was not recognised -- the
      // request may have reached the engine, and engine main runs a retest to
      // its end whoever is waiting. Its slot is held (retestSlots) until the
      // engine lists no live retest on its scope, or the ceiling.
      if (cause instanceof engine.EngineConnectionRefused) {
        console.log(logLine(`[retest] the in-flight slot of retest ${key} is free at once: ${causeOf(cause)} (refused before anything was sent).`));
        return void res.status(503).json({
          error: `the engine refused the connection; the retest was not started (${causeOf(cause)})`,
          reason: "engine_refused_connection",
        });
      }
      // Definite only when nothing may have started (engine.mayHaveStarted).
      // An answer this dashboard did not read that named no run a stop can
      // address -- or more than one answer may name -- never is: the retest it
      // started may be running, and nothing here can stop it by id.
      const definite = cause instanceof engine.EngineUnavailable && !engine.mayHaveStarted(cause);
      if (!definite) {
        retestsHeld.set(key, { scope, since: Date.now() });
        console.error(logLine(`[retest] the in-flight slot of retest ${key} is held: ${causeOf(cause)}. The engine may still be ` +
          "running it; the slot is freed when the engine lists no live retest on " +
          `${scope.join(", ")}, or after ${Math.round(retestSlots.ceilingMs / 60_000)} min.`));
        pollHeldRetests();
      } else {
        console.log(logLine(`[retest] the in-flight slot of retest ${key} is free at once: ${causeOf(cause)} (a definite answer).`));
      }
      if (cause instanceof engine.UnrecognisedRetestAnswer) {
        return void res.status(502).json({
          error: cause.message, reason: "unrecognised_engine_answer", ...(definite ? {} : { held: heldSaid, mayStillBeRunning: true }),
        });
      }
      // The engine refused the press's key itself: a bug here, and nothing was started.
      if (cause instanceof engine.EngineKeyRefused) {
        return void res.status(500).json({ error: cause.message, reason: "idempotency_bug" });
      }
      return void res.status(503).json(definite ? { error: causeOf(cause) } : {
        error: `${causeOf(cause)}. ${heldSaid}`,
        reason: cause instanceof engine.EngineTimedOut ? "retest_unanswered" : "retest_unconfirmed",
        mayStillBeRunning: true,
      });
    }
    // A definite answer: the slot is free at once.
    retestsInFlight.delete(key);
    console.log(`[retest] the in-flight slot of retest ${key} is free at once: the engine answered with a ${answered.answer}.`);

    const who: RetestAsker = { userId: req.session.userId ?? null, actor: actor(req), sessionId: req.session?.userId ? req.sessionID : null };

    // The kill switch pressed while the engine was being asked, and the
    // engine answered with a retest still running: it is watched (its verdict,
    // if it comes to one, is filed as any is) and stopped now, by its run id.
    const liveRetest = answered.answer === "status" && answered.status.engineRunId !== null
      && engine.retestMayBeRunning(answered.status);
    if (liveRetest) await markIfEngagedElsewhere(ticket);
    if (liveRetest && answered.answer === "status" && ticket?.press) {
      const status = answered.status;
      const runId = status.engineRunId!;
      watcher.start({
        engineRunId: runId, testId: test.id, clientId: client.id, twinId: data.twinId, engagementRef,
        requestedBy: who.userId, requestedFrom: who.actor.ipAddress, engineState: status.state,
      });
      checks.adopt(runId, who.sessionId);
      if (ticket.stopped === null) {
        const first = !ticket.press.stops.has(runId);
        ticket.stopped = stopForPress(ticket.press, runId);
        if (first) keepStartStop(req, runId, { testId: test.id, target: null, retest: true, unknown: "ended" }, ticket.stopped);
      }
      const stop = await ticket.stopped;
      res.status(409).json({
        error: killSwitchStartSentence(runId, stop).replace(/^Engine run/, "Retest run"),
        reason: "kill_switch", answer: "status", phase: "running", engineRunId: runId, testId: test.id, twinId: data.twinId,
        state: status.state, stopped: stop.stopped, stoppable: true,
        ...(stop.alreadyFinished ? { alreadyFinished: true } : {}), ...(stop.answerUnread ? { answerUnread: true } : {}),
        ...(stop.notInForce ? { notInForce: true } : {}),
      });
      // After the answer: the watch's note, and the record of the stop.
      const noted = stop.answerUnread ? watcher.stopSentUnread(runId) : stop.stopped ? watcher.stopAccepted(runId) : Promise.resolve(null);
      const failed = [await noted.catch((cause) => causeOf(cause)),
        await writeStopRecord(who.actor, { runId, target: null, testId: test.id }, "kill_switch", stop, KILL_SWITCH_START_NOTE)]
        .filter((one): one is string => typeof one === "string" && one !== "");
      for (const one of failed) console.error(logLine(`[retest] ${one}`));
      return;
    }

    // A status is where the run is, never a verdict: nothing is filed, no
    // finding is changed, and nothing is called fixed or inconclusive from it
    // (athena-engine #71). Read before anything reads a verdict.
    if (answered.answer === "status") {
      return void (await answerRetestStatus(res, watcher, checks, { test, client, twinId: data.twinId, engagementRef, who }, answered.status));
    }
    const result = answered.result;

    // Carry the verdict into the finding it is about.
    const { applied } = await fileRetestVerdict({ test, client, twinId: data.twinId, who }, result, requestedAt);

    // A retest sends real requests to somebody's system, so it is an act and
    // belongs in the record with the authority it ran under.
    await storage.createActivityLog({
      action: "retested", entityType: "test", entityId: test.id,
      details: {
        twinId: data.twinId,
        engagementRef,
        verdict: result.verdict,
        findingType: result.findingType,
        target: result.target,
        applied,
        // A verdict whose run the engine ended aborted after its check was
        // filed: said so in the record, never as a clean run.
        stoppedAfterRecording: result.stoppedAfterRecording || null,
      },
      ...who.actor,
    });

    res.json({ answer: "verdict", ...result, applied });
  }));

  /**
   * A retest the engine answered 202 for, as its watcher last found it
   * (server/retests.ts). The page polls this until the phase is not
   * `running`; its Stop does not wait on it.
   */
  app.get("/api/retests/:runId", asyncHandler(async (req, res) => {
    const watched = await watcher.view(req.params.runId);
    // A run a retest's unread answer named, kept with its Stop (unreadRunHandles):
    // an open one first -- every handle for a run ends with it.
    const handles = watched ? [] : handlesForRun(req.params.runId);
    const owned: Array<{ requestedBy: string | null; testId: string }> = watched ? [watched] : handles;
    if (owned.length === 0) return notFound(res, "Retest");
    // Read as its Stop is pressed (POST /api/retests/:runId/abort): by an
    // admin, or the owner of the retest -- who pressed Retest, or who ran the
    // test it was run from. Anyone else is refused, and told nothing of it.
    const me = sessionUser(req) ?? (req.currentUser ? { id: req.currentUser.id, role: req.currentUser.role } : null);
    if (me?.role !== "admin") {
      let owner = false;
      for (const one of owned) {
        if (me === null) break;
        if (one.requestedBy === me.id) { owner = true; break; }
        let test = storage.peekTest(one.testId);
        if (test === undefined) test = await storage.getTest(one.testId).catch(() => undefined);
        if (test?.executedBy === me.id) { owner = true; break; }
      }
      if (!owner) {
        return void res.status(403).json({
          error: "only an admin, or the owner of the test this retest was run from, can read this retest here",
        });
      }
    }
    // A signed-in person read the retest: a retest-check asking for its run goes as them from now on (in memory; reads nothing).
    checks.adopt(req.params.runId, req.session?.userId ? req.sessionID : null);
    return void res.json(watched ? retestView(watched) : unreadRunView(handles[0]));
  }));

  /**
   * Stop a retest, by the engine run id the engine answered it with.
   *
   * Sent to the engine first, before anything is read or written: no read,
   * no watch and no log write stands in front of it. The kill switch lets it
   * through as a stop (killSwitchClass). Any run id is sent its stop -- a stop
   * is never refused for not being on record here.
   */
  app.post("/api/retests/:runId/abort", asyncHandler(async (req, res) => {
    const runId = req.params.runId;
    // Authorised from memory, never from a read: an admin, or the owner of the
    // retest -- who pressed Retest, or who ran the test it was run from. The
    // session's role is the account's now (auth.ts sessionUser).
    const signedIn = sessionUser(req) ?? req.apiKeyHolder ?? (req.currentUser ? { id: req.currentUser.id, role: req.currentUser.role } : null);
    let me = signedIn;
    const watched = watcher.peek(runId);
    // A run a retest's unread answer named, whose own stop did not take
    // (unreadRunHandles): its owner is who pressed that Retest, or ran the test
    // -- of any test whose answer named it.
    const handles = watched === undefined ? handlesForRun(runId) : [];
    const owned: Array<{ requestedBy: string | null; testId: string }> = watched !== undefined ? [watched] : handles;
    const owner = signedIn !== null
      && owned.some((one) => one.requestedBy === signedIn.id || storage.peekTest(one.testId)?.executedBy === signedIn.id);
    // Until the watches on record have been read (RetestWatcher.resume, which
    // tries until it can), who owns a retest this dashboard has not read is
    // not known here -- nor whether the run id is a retest's at all -- and
    // stopping is the safe direction. So the Stop is sent for anyone signed in
    // who may run retests (every signed-in user may), to whatever engine run
    // id it names, and the log says who sent it: "sent before watches loaded,
    // id not verified as a retest".
    const unverified = owned.length === 0 && me !== null && !watcher.resumeState().loaded;
    if (me?.role !== "admin" && !owner && !unverified && req.session?.userId) {
      // About to refuse on the role memory last knew: read the account first, for
      // a bounded time (auth.ts refreshAccount). An account promoted to admin on
      // another dashboard was refused this Stop, while the kill switch, through
      // requireAdmin, went (#65 review round 5, M1). A Stop memory allows waits on
      // nothing.
      await refreshAccount(req, ACCOUNT_REFRESH_MS);
      me = sessionUser(req) ?? me;
    }
    if (me?.role !== "admin" && !owner && !unverified) {
      return void res.status(403).json({
        error: "only an admin, or the owner of the test this retest was run from, can stop it here. " +
          "An admin's kill switch on the AI Control page stops every run the engine lists.",
      });
    }
    const who = actor(req);
    let outcome: engine.AbortOutcome;
    try {
      const sent = engine.abortRun(runId);
      // Nobody answers it: owed, and sent again, as a scan's own Stop is.
      keepUntilAnswered({ runId, testId: owned[0]?.testId ?? null, target: null, retest: owned.length > 0 }, who,
        sent.then(outcomeOf, unsentOf).then((said) => keptOfStop(watched === undefined && handles.length > 0 ? namedByUnreadAnswer(said) : said, runId, undefined, watcher.peek(runId))),
        answerGone(res));
      outcome = await sent;
    } catch (cause) {
      if (cause instanceof engine.EngineUnavailable) {
        const nowhere = cause instanceof engine.EngineNotConfigured;
        return void res.status(503).json(nowhere ? { error: cause.message } : { error: `${cause.message.replace(/\.$/, "")}. ${SENT_AGAIN}`, sentAgain: true });
      }
      throw cause;
    }
    // When this server read the engine's answer (ISO), served with it: a clock read after the stop was sent and
    // answered, so nothing is added to the stop's path. The engine's own time of taking the stop into force, where
    // its answer's headers state one, is served beside it as sent (`acceptance`), and is never this one.
    const readAt = new Date().toISOString();
    if (!outcome.accepted && !outcome.alreadyFinished && !outcome.notInForce && !outcome.unknownRun) {
      const refused = outcomeOf(outcome);
      const again = keptOfStop(refused, runId, undefined, watcher.peek(runId)).state === "not_known" ? { sentAgain: true } : {};
      return void res.status(502).json({ error: `the engine did not accept the stop; the retest may still be running${furtherOf(refused, again)}`, ...again });
    }
    // An id only an unread answer named (a kept Stop, no watch of it): the
    // engine's "No such scan run" proves only that the id is not its run --
    // the run that start began may be live under another id. No end: the
    // Stop stays, the slot stays held, and it is said as exactly that. For an
    // id the engine issued in an answer that was read (a watch's), it is.
    const namedOnly = watched === undefined && handles.length > 0;
    const stopOutcome = namedOnly ? namedByUnreadAnswer(outcomeOf(outcome)) : outcomeOf(outcome);
    // A Stop kept for this run ends: the stop taken, or the run ended --
    // said as each, never one for another. Every kept Stop's id was named by
    // an unread answer, so the engine's "No such scan run" ends none of them,
    // a watch of the same id or not (namedByUnreadAnswer).
    noteHandleStop(runId, namedByUnreadAnswer(stopOutcome));
    // Noted in memory at once (a watch's own read after this knows it), on
    // the record once the answer has gone out whole (answerGone): an accepted
    // stop only when the engine took it and said so; a 2xx whose answer was
    // not read as just that -- "stop sent, answer unread" -- never as accepted.
    const gone = answerGone(res);
    if (outcome.accepted) {
      const noted = outcome.answerUnread ? watcher.stopSentUnread(runId, gone) : watcher.stopAccepted(runId, gone);
      void noted.then((failed) => { if (failed) console.error(logLine(`[retest] ${failed}`)); });
    }
    const accepted = outcome.acceptance ? { acceptance: outcome.acceptance } : {};
    const again = keptOfStop(stopOutcome, runId, undefined, watcher.peek(runId)).state === "not_known" ? { sentAgain: true } : {};
    res.json(outcome.alreadyFinished
      ? { stopped: false, alreadyFinished: true, runId, state: outcome.state, detail: ALREADY_FINISHED, ...accepted, readAt }
      : stopOutcome.namedOnly
        ? { stopped: false, unknownRun: true, namedOnly: true, mayStillBeRunning: true, runId, detail: UNKNOWN_NAMED_RUN, readAt }
        : outcome.unknownRun
        ? { stopped: false, unknownRun: true, runId, detail: UNKNOWN_RUN, readAt }
        : stopOutcome.notInForce
        ? { stopped: false, notInForce: true, mayStillBeRunning: true, runId, detail: stopOutcome.detail, ...accepted, ...again, readAt }
        : { stopped: true, runId, ...(outcome.answerUnread ? { answerUnread: true, detail: stopOutcome.detail } : {}), ...accepted, ...again, readAt });
    // After the stop and its answer, the whole of it: a write that failed
    // unsends nothing, and a slow one holds no answer.
    await gone;
    const note = unverified && me?.role !== "admin"
      ? `sent before watches loaded, id not verified as a retest: sent by ${who.userId ?? "an unnamed session"} before ` +
        "this dashboard had read the retests on record, so neither whether this run id is a retest's nor whether they " +
        "own it was checked -- it is sent to any engine run id; stopping is the safe direction"
      : undefined;
    const failed = await writeStopRecord(who, {
      runId, target: null, testId: owned[0]?.testId ?? null,
    }, "retest_stop", stopOutcome, note);
    if (failed) console.error(logLine(`[retest] ${failed}`));
  }));

  /**
   * Clear the Stops kept for a run an unread retest answer named
   * (unreadRunHandles), for an admin: when the operator knows the run is gone
   * and its Stop cannot say so (the engine never answers it). Nothing is sent
   * to the engine -- the kill switch and a failsafe pause still stop whatever
   * it runs -- and the finding can be retested again. Logged.
   */
  app.post("/api/retests/:runId/clear", requireAdmin, asyncHandler(async (req, res) => {
    const runId = req.params.runId;
    const open = handlesForRun(runId).filter((one) => one.ended === null);
    if (open.length === 0) return notFound(res, "Kept Stop");
    const who = actor(req);
    endHandles(runId, { how: "cleared", at: new Date(), by: who.userId ?? null });
    res.json({ cleared: open.length, runId, detail: handleSentence(open[0]) });
    try {
      for (const one of open) {
        await storage.createActivityLog({
          action: "retest_stop_cleared",
          entityType: "test",
          entityId: one.testId,
          details: { runId, twinId: one.twinId, via: "admin_clear", note: "nothing was sent to the engine" },
          ...who,
        });
      }
    } catch (cause) {
      console.error(logLine(`[retest] the record of clearing the Stop kept for run ${JSON.stringify(runId)} could not be written: ${causeOf(cause)}`));
    }
  }));

  /** The retests this dashboard knows for a test, still open: a page opened again shows each running one with its Stop. */
  app.get("/api/tests/:testId/retests", asyncHandler(async (req, res) => {
    const testId = req.params.testId;
    const byRun = new Map<string, RetestWatch>();
    try {
      for (const one of await storage.getOpenRetestWatches(new Date(Date.now() - retests.retestWatch.keepUnwatchedMs))) {
        if (one.testId === testId) byRun.set(one.engineRunId, one);
      }
    } catch {
      // Answered from what this dashboard knows.
    }
    for (const one of watcher.knownForTest(testId)) {
      if (!byRun.has(one.engineRunId) && (one.state === "running" || one.state === "unwatched")) byRun.set(one.engineRunId, one);
    }
    // And each run a retest's unread answer named whose stop did not take: listed with its Stop (unreadRunHandles).
    const handles = openUnreadRunHandles().filter((one) => one.testId === testId && !byRun.has(one.runId));
    res.json({ retests: [...Array.from(byRun.values()).map((one) => retestView(one)), ...handles.map(unreadRunView)] });
  }));

  /**
   * The runs the engine lists as live right now, each with its kind. "Scans
   * running now" reads the retests from this: a retest is no test row, and
   * the engine's list is where it is.
   */
  app.get("/api/engine/runs", asyncHandler(async (_req, res) => {
    // No engine, no runs: said, not refused, so a page without one shows no error.
    if (!engine.isConfigured()) return void res.json({ runs: [], configured: false });
    try {
      const runs = await engine.activeRuns();
      // When this server read the engine's list (ISO): the page ages the list from this, not from when it got it.
      res.json({ runs, configured: true, readAt: new Date().toISOString() });
    } catch (cause) {
      if (cause instanceof engine.EngineUnavailable) {
        return void res.status(503).json({ error: cause.message });
      }
      throw cause;
    }
  }));

  // ==== THE ENGINE'S OWN LISTS ====
  // What is kept and until when, where confirmations lead, AI routes, notices about people, and what
  // assistants may open (server/engine-lists.ts). The engine sees this console's key and no person, so
  // the account's role is asked here. On no stop's path; the reads are bounded above (ENGINE_RELAY_READS).
  const peoplesLists = requireAdminOrOperator(PEOPLE_READ_REFUSED, "role_reads_no_people");
  app.get("/api/engine/kept", keptHandler);
  app.get("/api/engine/ai-routes", aiRoutesHandler);
  // What an alert may do by itself, and what came in of a log; and two questions about records a person hands in.
  app.get("/api/engine/alert-policy", alertPolicyHandler);
  app.get("/api/engine/log-batches", logBatchesHandler);
  // The files that came in, with who brought them: read, and an admission taken back, by an administrator or an operator.
  const filesThatCameIn = requireAdminOrOperator(FILES_REFUSED, "role_reads_no_files");
  app.get("/api/engine/admissions", filesThatCameIn, admissionsHandler);
  app.post("/api/engine/admissions/withdraw", filesThatCameIn, withdrawFileHandler);
  app.get("/api/engine/known-assistants", knownAssistantsHandler);
  app.post("/api/engine/known-assistants", requireAdmin, stateAssistantHandler);
  app.post("/api/engine/known-assistants/remove", requireAdmin, removeAssistantHandler);
  app.get("/api/engine/looked-for", lookedForHandler);
  app.post("/api/engine/alert-policy", requireAdmin, changePolicyHandler);
  app.post("/api/engine/alert-policy/take", requireAdmin, takePolicyHandler);
  app.post("/api/engine/alert-policy/leave", requireAdmin, leavePolicyHandler);
  app.post("/api/engine/alert-policy/waiting/:change", requireAdmin, agreePolicyHandler);
  // What Athena may do alone (server/acting-alone.ts): everybody reads, administrators and operators write.
  const actsAlone = requireAdminOrOperator(ACTING_ALONE_REFUSED, "role_changes_no_acting_alone");
  app.get("/api/engine/acting-alone", actingAloneHandler);
  app.get("/api/engine/acting-alone/cases", actingCasesHandler);
  for (const which of ACT_WRITES) app.post(`/api/engine/acting-alone/${which}`, actsAlone, actingWriteHandler(which));
  app.post("/api/engine/acting-alone/waiting/:change", actsAlone, actingSecondHandler);
  for (const which of CASE_WRITES) app.post(`/api/engine/acting-alone/cases/:case/${which}`, actsAlone, actingCaseHandler(which));
  app.post("/api/engine/ask/finding", askFindingHandler);
  app.post("/api/engine/ask/repair", askRepairHandler);
  // Questions about records handed in after something went wrong (server/asked.ts): nothing of them is kept.
  app.post("/api/engine/asked/:question", askedHandler);
  app.get("/api/engine/value-sources", peoplesLists, valueSourcesHandler);
  app.get("/api/engine/exposed-persons", peoplesLists, exposedPersonsHandler);
  app.get("/api/engine/assistant-reach", peoplesLists, assistantReachHandler);
  app.post("/api/engine/kept", requireAdmin, chooseKeptHandler);
  app.post("/api/engine/exposed-persons/owner", requireAdmin, protectionOwnerHandler);
  app.post("/api/engine/exposed-persons/:notice/taken-up", peoplesLists, takeUpNoticeHandler);

  // ==== DOCUMENTS ====
  app.get("/api/documents", asyncHandler(async (req, res) => {
    const clientId = typeof req.query.clientId === "string" ? req.query.clientId : undefined;
    res.json(clientId ? await storage.getDocumentsByClient(clientId) : await storage.getAllDocuments());
  }));

  app.post("/api/documents", asyncHandler(async (req, res) => {
    if (forgedAttribution(res, req.body)) return;
    const data = createDocumentSchema.parse(req.body);
    if (await parentMissing(res, (data as { clientId?: string }).clientId, (data as { siteId?: string | null }).siteId)) return;
    const document = await storage.createDocument({ ...data, createdBy: req.session.userId ?? null });
    await storage.createActivityLog({
      action: "created", entityType: "document", entityId: document.id,
      details: { title: document.title, clientId: document.clientId }, ...actor(req),
    });
    res.status(201).json(document);
  }));

  app.patch("/api/documents/:id", asyncHandler(async (req, res) => {
    if (forgedAttribution(res, req.body)) return;
    const data = updateDocumentSchema.parse(req.body);
    const document = await storage.updateDocument(req.params.id, data);
    if (!document) return notFound(res, "Document");
    if (hasChanges(data)) {
      await storage.createActivityLog({ action: "updated", entityType: "document", entityId: document.id, details: null, ...actor(req) });
    }
    res.json(document);
  }));

  app.delete("/api/documents/:id", asyncHandler(async (req, res) => {
    const success = await storage.deleteDocument(req.params.id);
    if (!success) return notFound(res, "Document");
    await storage.createActivityLog({ action: "deleted", entityType: "document", entityId: req.params.id, details: null, ...actor(req) });
    res.json({ success: true });
  }));

  // ==== ACTIVITY LOGS (read-only; entries are written by the server) ====
  // Admin-only: the log carries every user's id, IP address and sign-in
  // times, and the user administration it describes is itself admin-only.
  app.get("/api/logs", requireAdmin, asyncHandler(async (req, res) => {
    // A repeated or array-valued parameter used to fail the string test and be
    // dropped, so the filter silently disappeared and the endpoint returned
    // everything rather than refusing.
    if (badQueryParam(res, req.query.entityType) || badQueryParam(res, req.query.entityId)) return;
    const entityType = typeof req.query.entityType === "string" ? req.query.entityType : undefined;
    const entityId = typeof req.query.entityId === "string" ? req.query.entityId : undefined;
    if (entityType && entityId) {
      return void res.json(await storage.getActivityLogsByEntity(entityType, entityId));
    }
    res.json(await storage.getAllActivityLogs());
  }));

  // ==== AI HEALTH ====
  app.get("/api/ai-health/latest", asyncHandler(async (_req, res) => {
    // null rather than 404. "No reading has been taken yet" is a state of a
    // healthy deployment in its first minute, not a missing resource, and a
    // 404 made the screen render its error fallback on every fresh install.
    res.json((await storage.getLatestAIHealthMetric()) ?? null);
  }));

  app.get("/api/ai-health", asyncHandler(async (req, res) => {
    const raw = parseInt(String(req.query.limit ?? ""), 10);
    const limit = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 1000) : 50;
    res.json(await storage.getAIHealthMetrics(limit));
  }));

  app.post("/api/ai-health", requireAdmin, asyncHandler(async (req, res) => {
    const data = insertAIHealthMetricSchema.parse(req.body);
    const metric = await storage.createAIHealthMetric(data);
    await storage.createActivityLog({
      action: "created", entityType: "ai_health_metric", entityId: metric.id,
      details: null, ...actor(req),
    });
    res.status(201).json(metric);
  }));

  // ==== USERS (admin only) ====
  /**
   * Who a finding can be given to.
   *
   * Separate from /api/users, which is admin-only and returns the whole user
   * record. Assigning an owner is ordinary work for any operator, and this
   * returns only what a picker needs -- an id and a name. The findings list
   * already shows owners by name, so this discloses nothing it does not.
   */
  app.get("/api/users/assignable", asyncHandler(async (_req, res) => {
    const users = await storage.getAllUsers();
    res.json(users
      .filter((one) => one.isActive)
      .map((one) => ({ id: one.id, username: one.username })));
  }));

  app.get("/api/users", requireAdmin, asyncHandler(async (_req, res) => {
    const users = await storage.getAllUsers();
    res.json(users.map(publicUser));
  }));

  app.post("/api/users", requireAdmin, asyncHandler(async (req, res) => {
    const data = insertUserSchema.parse(req.body);
    // A new account's password meets the rules every password meets.
    const refusal = newPasswordRefusal(data.password, null, data.username);
    if (refusal !== null) {
      res.status(400).json({ message: `The account was not created: ${refusal}.` });
      return;
    }
    if (await storage.getUserByUsername(data.username)) {
      res.status(409).json({ message: "User name already exists" });
      return;
    }
    const user = await storage.createUser(data);
    await storage.createActivityLog({
      action: "created", entityType: "user", entityId: user.id,
      details: { username: user.username, role: user.role }, ...actor(req),
    });
    res.status(201).json(publicUser(user));
  }));

  app.patch("/api/users/:id", requireAdmin, asyncHandler(async (req, res) => {
    const parsedUpdate = updateUserSchema.parse(req.body);
    const isSelf = req.params.id === req.session.userId;
    if (isSelf && (parsedUpdate.role === "user" || parsedUpdate.isActive === false)) {
      res.status(400).json({ message: "You cannot demote or deactivate your own account" });
      return;
    }
    // A password is set here only for another account, and as a reset: it
    // meets the rules every password meets, and the account must set its own
    // at its next sign-in -- the admin knows this one. One's own password is
    // changed with the current one (POST /api/auth/change-password), never
    // without it.
    let data: typeof parsedUpdate & { mustChangePassword?: boolean } = parsedUpdate;
    if (parsedUpdate.password !== undefined) {
      if (isSelf) {
        res.status(400).json({
          message: "Your own password is changed with your current one (POST /api/auth/change-password), not here.",
        });
        return;
      }
      const target = await storage.getUser(req.params.id);
      if (!target) return notFound(res, "User");
      const refusal = newPasswordRefusal(parsedUpdate.password, null, target.username);
      if (refusal !== null) {
        res.status(400).json({ message: `The password was not set: ${refusal}.` });
        return;
      }
      data = { ...parsedUpdate, mustChangePassword: true };
    }
    const user = await storage.updateUser(req.params.id, data);
    if (!user) return notFound(res, "User");
    // Every live session of this account follows it at once: a stop is
    // authorised from memory, by the role it has now (auth.ts).
    noteAccount(user);
    reviseLiveSessions(req.sessionStore, user.id, user);
    const changed = Object.keys(data).filter((k) => k !== "password");
    await storage.createActivityLog({
      action: "updated", entityType: "user", entityId: user.id,
      details: { fields: data.password ? [...changed, "password"] : changed }, ...actor(req),
    });
    res.json(publicUser(user));
  }));

  app.delete("/api/users/:id", requireAdmin, asyncHandler(async (req, res) => {
    if (req.params.id === req.session.userId) {
      res.status(400).json({ message: "You cannot delete your own account" });
      return;
    }
    const success = await storage.deleteUser(req.params.id);
    if (!success) return notFound(res, "User");
    // Its live sessions authorise nothing from now on, stops included.
    noteAccountDeleted(req.params.id);
    reviseLiveSessions(req.sessionStore, req.params.id, null);
    await storage.createActivityLog({ action: "deleted", entityType: "user", entityId: req.params.id, details: null, ...actor(req) });
    res.json({ success: true });
  }));

  // ==== API KEYS ====
  //
  // Programmatic credentials for this dashboard's own API, owned by the same
  // server that owns auth. Minting, listing and revoking are all admin-only: an
  // API key is a standing grant of a real account's access, so handing one out is
  // an administrator's act. The plaintext secret is returned exactly once, at
  // creation, and is never stored or logged — only its SHA-256 hash is kept, so a
  // leaked database yields no working key. A key authenticates as the account
  // that created it (see auth.ts), and revoking retires it permanently.

  app.get("/api/api-keys", requireAdmin, asyncHandler(async (_req, res) => {
    const keys = await storage.getAllApiKeys();
    res.json(keys.map(publicApiKey));
  }));

  app.post("/api/api-keys", requireAdmin, asyncHandler(async (req, res) => {
    const { name } = createApiKeySchema.parse(req.body);
    const { key, secret } = await storage.createApiKey({ name, createdBy: req.session.userId ?? null });
    // Known here at once: its stops go from memory (auth.ts apiKeyStopHolder).
    noteApiKey(key);
    // The name and prefix are recorded; the secret is not — an audit log that
    // held the key would be a second place the credential lives.
    await storage.createActivityLog({
      action: "created", entityType: "api_key", entityId: key.id,
      details: { name: key.name, prefix: key.prefix }, ...actor(req),
    });
    // The one and only time the plaintext is on the wire. The client shows it
    // once and cannot ask for it again.
    res.status(201).json({ key: publicApiKey(key), secret });
  }));

  app.delete("/api/api-keys/:id", requireAdmin, asyncHandler(async (req, res) => {
    // Authorised from the session in memory (auth.ts isStopRequest) only for
    // a key of the session's own account. Another account's key is revoked
    // only by an admin whose account, read now, is one: a session this
    // process still holds as an admin's, whose account another dashboard
    // demoted or deleted, cannot take every other admin's automation away.
    if (req.authorisedFromSession === true) {
      const key = (await storage.getAllApiKeys()).find((one) => one.id === req.params.id);
      if (key && key.createdBy !== req.session.userId) {
        let account: User | undefined;
        try {
          account = await accountNow(req);
        } catch (cause) {
          return void res.status(503).json({
            message: `The account behind this session could not be read (${causeOf(cause)}), and revoking another ` +
              "account's key needs it. Nothing was revoked; try again.",
          });
        }
        if (!account) return void refuseNotSignedIn(req, res);
        if (account.role !== "admin") return void res.status(403).json({ message: "Admin role required" });
      }
    }
    // Forgotten here before the write: from now on its stops are authorised from the record, which the write revokes.
    noteApiKeyRevoked(req.params.id);
    const revoked = await storage.revokeApiKey(req.params.id);
    if (!revoked) return notFound(res, "API key");
    await storage.createActivityLog({
      action: "revoked", entityType: "api_key", entityId: revoked.id,
      details: { name: revoked.name, prefix: revoked.prefix }, ...actor(req),
    });
    res.json(publicApiKey(revoked));
  }));

  // ==== WHO THE PROVIDER KNOWS (server/oidc.ts, server/saml.ts) ====
  // An administrator gives somebody the provider knows an account here, by name, or lets go of them.
  app.get("/api/provider-identities", requireAdmin, asyncHandler(async (_req, res) => {
    const names = new Map((await storage.getAllUsers()).map((one) => [one.id, one.username]));
    const people = await storage.getProviderIdentities();
    res.json({
      label: [providerLabel(), samlLabel()].filter((one) => one !== null).join(" and ") || null,
      // An account deleted since is nobody's: they wait again.
      people: people.map((one) => ({ ...one, username: one.userId === null ? null : names.get(one.userId) ?? null })),
    });
  }));

  app.post("/api/provider-identities/:id/accept", requireAdmin, asyncHandler(async (req, res) => {
    const { username, role } = acceptProviderIdentitySchema.parse(req.body);
    const person = (await storage.getProviderIdentities()).find((one) => one.id === req.params.id);
    if (!person) return notFound(res, "Person");
    if (person.userId !== null && await storage.getUser(person.userId)) {
      return void res.status(409).json({ message: "They have an account here already" });
    }
    if (await storage.getUserByUsername(username)) {
      return void res.status(409).json({ message: "User name already exists. Its holder links their own sign-in to it, from their account menu." });
    }
    // Its password is one nobody has seen: they sign in through the provider.
    const user = await storage.createUser({
      username, role, email: null, isActive: true, mustChangePassword: false, password: randomBytes(32).toString("base64url"),
    });
    if (person.userId !== null) await storage.deleteProviderIdentity(person.id);
    const linked = await storage.linkProviderIdentity(person, user.id, req.currentUser?.username ?? "an administrator");
    if (!linked) {
      await storage.deleteUser(user.id);
      return void res.status(409).json({ message: "Somebody else has just given them an account" });
    }
    noteAccount(user);
    await storage.createActivityLog({
      action: "provider_accepted", entityType: "user", entityId: user.id,
      details: { username, role, issuer: person.issuer, subject: person.subject }, ...actor(req),
    });
    res.status(201).json({ user: publicUser(user) });
  }));

  // Letting go of somebody takes access away: never refused by an engaged kill switch, and their open sessions end, stops included.
  app.delete("/api/provider-identities/:id", requireAdmin, asyncHandler(async (req, res) => {
    const gone = await storage.deleteProviderIdentity(req.params.id);
    if (!gone) return notFound(res, "Person");
    if (gone.userId !== null) endOtherSessions(req.sessionStore, gone.userId, req.sessionID);
    await storage.createActivityLog({
      action: gone.userId === null ? "provider_dismissed" : "provider_unlinked", entityType: "user", entityId: gone.userId,
      details: { issuer: gone.issuer, subject: gone.subject }, ...actor(req),
    });
    res.json({ success: true });
  }));

  // ==== EMERGENCY ACCOUNTS (server/emergency.ts) ====
  /** An emergency account as it is shown to an administrator: never its hash. */
  const publicEmergencyAccount = ({ codeHash: _codeHash, ...rest }: EmergencyAccount): PublicEmergencyAccount => rest;

  // Every signed-in screen says a use nobody has acknowledged. From memory. The address is an administrator's to see.
  app.get("/api/emergency-notices", (req, res) => {
    const admin = req.currentUser?.role === "admin";
    res.json(emergencyNotices().map((one) => (admin ? one : { ...one, from: null })));
  });

  app.get("/api/emergency-accounts", requireAdmin, asyncHandler(async (_req, res) => {
    res.json((await storage.getAllEmergencyAccounts()).map(publicEmergencyAccount));
  }));

  app.post("/api/emergency-accounts", requireAdmin, asyncHandler(async (req, res) => {
    if (!req.session.userId) {
      return void res.status(403).json({ message: "An emergency account is made from a signed-in session, not with an API key" });
    }
    const { holder } = createEmergencyAccountSchema.parse(req.body);
    const code = generateEmergencyCode();
    const account = await storage.createEmergencyAccount({ holder, codeHash: hashEmergencyCode(code), createdBy: req.session.userId });
    noteEmergencyAccount(account);
    // Whose it is, never the code: it is on the wire this once, and stored nowhere.
    await storage.createActivityLog({
      action: "created", entityType: "emergency_account", entityId: account.id, details: { holder: account.holder }, ...actor(req),
    });
    res.status(201).json({ account: publicEmergencyAccount(account), code });
  }));

  app.post("/api/emergency-accounts/:id/acknowledge", requireAdmin, asyncHandler(async (req, res) => {
    const account = await storage.acknowledgeEmergencyUse(req.params.id, req.currentUser?.username ?? null);
    if (!account) return notFound(res, "Emergency account");
    noteEmergencyAccount(account);
    await storage.createActivityLog({
      action: "acknowledged", entityType: "emergency_account", entityId: account.id, details: { holder: account.holder }, ...actor(req),
    });
    res.json(publicEmergencyAccount(account));
  }));

  // Taking access away is never refused, the last account's included: how many are left is said.
  app.delete("/api/emergency-accounts/:id", requireAdmin, asyncHandler(async (req, res) => {
    forgetEmergencyAccount(req.params.id);
    const account = await storage.revokeEmergencyAccount(req.params.id);
    if (!account) return notFound(res, "Emergency account");
    noteEmergencyAccount(account);
    await storage.createActivityLog({
      action: "revoked", entityType: "emergency_account", entityId: account.id, details: { holder: account.holder }, ...actor(req),
    });
    const left = (await storage.getAllEmergencyAccounts()).filter((one) => one.revokedAt == null).length;
    res.json({ account: publicEmergencyAccount(account), left });
  }));

  // ==== AI CONTROL ====
  app.get("/api/ai-control", asyncHandler(async (_req, res) => {
    const settings = (await storage.getAIControlSettings()) ?? (await storage.updateAIControlSettings({}));
    // A press this dashboard holds in memory is the switch's state whatever the row says yet (killSwitchMemory).
    // And what the kill switch's records came to (killSwitchRecords): still being written, or not written.
    res.json(killSwitchMemory.engaged
      ? {
        ...settings, killSwitchEnabled: true,
        ...(killSwitchMemory.notStored !== null
          ? { killSwitchNotStored: killSwitchMemory.notStored, killSwitchPressedAt: killSwitchMemory.at.toISOString() } : {}),
        ...killSwitchRecordsRead(),
      }
      : {
        ...settings, killSwitchEnabled: rowEngaged(settings),
        // Until anything here is changed again, on this dashboard or another: the row is that write's no longer.
        ...(killSwitchStoredLate !== null && rowEngaged(settings) && settings.lastModifiedAt <= killSwitchStoredLate.storedAt
          ? { killSwitchPressedAt: killSwitchStoredLate.pressedAt.toISOString(), killSwitchStoredAt: killSwitchStoredLate.storedAt.toISOString() } : {}),
        ...killSwitchRecordsRead(),
      });
  }));

  /**
   * Every write of the AI control settings, in the order the requests
   * ARRIVED -- not the order their authorisation finished. Each request takes
   * a sequence number the moment it arrives, before anything is awaited
   * (aiControlArrival, ahead of requireAdmin): a disengage whose account read
   * takes 300 ms, pressed before an engage authorised from memory at once,
   * still comes before it. The writes are made one after another (a flag
   * write under a held lock waits off the event loop, and two retrying at
   * once landed in either order), and a write is not made at all when a
   * later-sequenced request has already stored one of the same fields: that
   * request is answered `superseded`, and writes nothing. A later write of
   * other fields alone overtakes nothing. So each field stored is the last
   * press's that set it; and every answer states the settings stored when it
   * is given -- with the switch as memory holds it (killSwitchMemory).
   */
  let aiControlWrites: Promise<unknown> = Promise.resolve();
  /** For each field, the sequence number of the latest request whose write of it was stored. */
  const aiControlFieldWritten = new Map<string, number>();
  /** The settings as this dashboard's latest stored write left them. */
  let aiControlLatest: AIControlSetting | null = null;
  const laterWriteOf = (fields: string[], seq: number): boolean =>
    fields.some((field) => (aiControlFieldWritten.get(field) ?? 0) > seq);
  const flagWrittenLaterThan = (seq: number): boolean => laterWriteOf(["killSwitchEnabled"], seq);
  /** Write, unless a later-sequenced request already stored one of these fields: then null, and nothing is written. */
  const writeAIControl = (seq: number, fields: Parameters<typeof storage.updateAIControlSettings>[0]) => {
    const names = Object.keys(fields).filter((field) => field !== "lastModifiedBy");
    const written = aiControlWrites.then(async () => {
      if (laterWriteOf(names, seq)) return null;
      // A release is written only over a switch that could be read: what it would end has to be known, to stand if it fails.
      const releases = fields.killSwitchEnabled === false && (killSwitchMemory.engaged || rowEngaged(await storage.getKillSwitchState()));
      let stored: AIControlSetting;
      try {
        stored = await storage.updateAIControlSettings(fields);
      } catch (cause) {
        if (fields.killSwitchEnabled === true) {
          killSwitchFlagNotStored(seq, causeOf(cause));
          void keepStoring();
        } else if (releases && (cause as { code?: unknown } | null)?.code === STORE_NOT_ANSWERED) {
          // SAFETY: the store may yet write this release, after whoever pressed it was told it failed. So the switch is
          // engaged here now, and written as that again: the store takes its writes in order, so the engage is the last.
          if (killSwitchMemory.engaged) killSwitchMemory.notStored = causeOf(cause);
          else heldEngaged(seq, new Date(), { userId: null, ipAddress: null }, causeOf(cause));
          void keepStoring();
          throw Object.assign(new Error(causeOf(cause)), {
            code: STORE_NOT_ANSWERED,
            said: "The kill switch is still engaged: the store did not answer in time, so its release does not stand. Release it again once the store answers",
          });
        }
        throw cause;
      }
      for (const field of names) aiControlFieldWritten.set(field, Math.max(aiControlFieldWritten.get(field) ?? 0, seq));
      aiControlLatest = stored;
      if (names.includes("killSwitchEnabled")) killSwitchFlagStored(seq);
      if (fields.killSwitchEnabled === false && !killSwitchMemory.engaged) killSwitchFirstPress = null;
      return stored;
    });
    aiControlWrites = written.catch(() => undefined);
    return written;
  };
  let storing = false;
  /**
   * Write the flag of a switch engaged in memory only until it is stored: when the store saves anything again
   * (store-health.ts), and at most `retryMostMs` apart, since it may be all there is to write. In its place among the
   * other writes (writeAIControl), so a disengage stored meanwhile ends it. Nothing waits on this; one at a time.
   */
  const keepStoring = async (): Promise<void> => {
    if (storing) return;
    storing = true;
    try {
      for (let wait = killSwitchStoreTiming.retryMs; ; wait = Math.min(wait * 2, killSwitchStoreTiming.retryMostMs)) {
        await untilItSaves(wait);
        const { engaged, seq, at, who, notStored } = killSwitchMemory;
        // Stored or ended meanwhile; or pressed again, and that press is writing it (which comes back here if it cannot).
        if (!engaged || notStored === null) return;
        try {
          if ((await writeAIControl(seq, { killSwitchEnabled: true, lastModifiedBy: who.userId })) === null) continue;
        } catch {
          // Said with the switch's state (killSwitchFlagNotStored).
          continue;
        }
        const late = { pressedAt: at, storedAt: new Date() };
        killSwitchStoredLate = late;
        console.log(`[kill switch] engaged at ${at.toISOString()} and held in memory since: its flag is stored now`);
        // The press's own record could not be written either, more likely than not.
        writeKillSwitchRecords([() => storage.createActivityLog({
          action: "updated", entityType: "ai_control", entityId: "ai_control", ...who,
          details: { killSwitchEnabled: true, pressedAt: late.pressedAt.toISOString(), storedAt: late.storedAt.toISOString() },
        }).then(() => null, (cause) => `the record that the kill switch's flag was stored could not be written: ${causeOf(cause)}`)]);
        return;
      }
    } finally {
      storing = false;
    }
  };
  /** The settings stored now, as far as this dashboard wrote them, with the switch as memory holds it. */
  const aiControlNow = (fallback: AIControlSetting | null): AIControlSetting | null => {
    const stored = aiControlLatest ?? fallback;
    if (stored === null) return null;
    return { ...stored, killSwitchEnabled: rowEngaged(stored) || killSwitchMemory.engaged };
  };
  const SUPERSEDED = "a later change to these settings was sent while this one was being saved; the stored settings are that one's";

  app.patch("/api/ai-control", requireAdmin, asyncHandler(async (req, res) => {
    const seq = aiControlSeq.get(req) ?? ++aiControlArrivals;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {};
    let data: z.infer<typeof updateAIControlSettingSchema>;
    let ignored: string[] = [];
    if (body.killSwitchEnabled === true) {
      ({ data, ignored } = engagingAIControlChange(body));
    } else {
      if (refusedAIControlFields(res, req.body)) return;
      data = updateAIControlSettingSchema.parse(req.body);
    }
    const noted = ignored.length > 0 ? { ignored } : {};
    // Engaging: pressed now, in memory, before anything is awaited or any
    // write queued (pressKillSwitch). From this instant every write but a stop
    // is refused, a start in flight is not sent -- or, accepted after this,
    // is stopped by its run id -- and a resume's or a release's signature is
    // refused, whatever the stored row says yet.
    const press = data.killSwitchEnabled === true ? pressKillSwitch(seq, actor(req), flagWrittenLaterThan) : null;
    // The stops first (stopEverythingRunning): each goes to the engine before
    // anything is written, and they go together. Then the flag, so every other
    // dashboard refuses writes too -- once every stop has left this process
    // (sweep.storeMayWrite), or STOPS_LEAVE_WAIT_MS after the press: a write
    // started in the turn that sent them held them all for as long as a
    // stalled disk held it. Sent again each time the
    // switch is sent on, so an operator can retry the scans that could not be
    // reached.
    //
    // A flag that could not be stored holds back no stop: on a full disk, or
    // a read-only or locked database, the stops have gone already, and the
    // answer carries both outcomes. The flag's write waits for a lock off the
    // event loop (storage-sqlite.ts withBusyRetry), alongside the stops still
    // being answered, so it delays none of them.
    const sweep = press !== null ? stopEverythingRunning(req, watcher, press) : null;
    // And, once the stops are on their way, the failsafe commands the control
    // plane lists are read, and their actions remembered (failsafe.remember):
    // a resume or a release among them is then refused from memory while the
    // switch is engaged, with no read to wait on. Never awaited; a read that
    // fails changes nothing.
    if (press !== null && failsafe.isConfigured()) {
      setImmediate(() => {
        failsafe.listCommands().then((list) => {
          // Every row that could be read is remembered; one that could not stays not known here, and is read
          // when its signature is relayed (a possible stop until then): never taken as no command.
          if (list.unreadable) {
            console.warn(`[failsafe] the kill switch's read of the failsafe commands could not read some rows ` +
              `(${JSON.stringify(list.unreadable)})` +
              (list.possibleStops?.commands ? `, ${list.possibleStops.commands} of them possibly a stop` : "") +
              // A command the control plane passed over as too large for any page (DASH-FAILSAFE-PAGES): by its id.
              (list.tooLarge ? `; too large to read: ${list.tooLarge.map((id) => id || "(no id given)").join(", ")}` +
                (list.possibleStops?.tooLarge ? `, ${list.possibleStops.tooLarge} of them possibly a stop` : "") : "") +
              "; a command not known here is read when its signature is relayed, as a possible stop");
          }
          // A list the control plane cut at its page (DASH-FAILSAFE-3): its pages are followed to the end when
          // it gives the next one (failsafe.listCommands, within FAILSAFE_PAGES), and every row of every page is
          // learnt. One that could not be read to its end is said -- never read as all there is. Nothing waits on
          // a page: the stops went first, and a command not learnt here is relayed as a possible stop.
          if (list.more !== undefined) {
            console.warn(`[failsafe] the kill switch's read of the failsafe commands learnt ${list.commands.length}, ` +
              (list.more === true
                ? "but the control plane left more out past its page (X-Failsafe-More: true): more commands exist than were read"
                : "but the control plane did not say whether it left any out (no X-Failsafe-More): more commands may exist than were read") +
              (list.pages?.unfinished ? ` (read ${list.pages.read} pages, then stopped: ${list.pages.unfinished})` : "") +
              "; a command not learnt here is read when its signature is relayed, as a possible stop");
          }
        }, (cause) => {
          console.warn(`[failsafe] the kill switch's read of the failsafe commands failed (${causeOf(cause)}); ` +
            "a command not known here is read when its signature is relayed");
        });
        // With a service token that list holds the stops alone: the resumes and releases are learnt from a read of
        // their own, as the console's own account (failsafe.startsInFlight). Never awaited either.
        failsafe.startsInFlight().catch((cause) => {
          console.warn(`[failsafe] the kill switch's read of the resumes and releases in flight failed (${causeOf(cause)}); ` +
            "one not known here is read when its signature is relayed, and withdrawn when the switch is engaged");
        });
      });
    }

    // Engaging, authorised from the session in memory (auth.ts isStopRequest),
    // authorises the switch and nothing else: every other field sent with it
    // waits until the stops are answered, and is then authorised from the
    // account as it is now -- and refused, by name, if the account is not an
    // active admin, or cannot be read.
    const fromMemory = req.authorisedFromSession === true && data.killSwitchEnabled === true;
    const { killSwitchEnabled: _flag, ...others } = data;
    const unauthorised = fromMemory ? others : {};
    const now = fromMemory ? { killSwitchEnabled: true } : data;

    let settings: Awaited<ReturnType<typeof storage.updateAIControlSettings>> | null = null;
    let notStored: string | null = null;
    /** A later-sequenced request stored one of these fields first: this one writes nothing, and says so. */
    let overtaken = false;
    try {
      if (sweep !== null) await sweep.storeMayWrite;
      settings = await writeAIControl(seq, { ...now, lastModifiedBy: req.session.userId ?? null });
      if (settings === null) overtaken = true;
    } catch (cause) {
      if (data.killSwitchEnabled !== true) throw cause;
      notStored = causeOf(cause);
    }
    let stops: RecordedStops | null = null;
    let engineRuns: EngineSweep | null = null;
    /** The records of this press: started as it answers, awaited by nothing (writeKillSwitchRecords). */
    let records: KillSwitchRecord[] = [];
    if (sweep !== null) {
      // Neither list failing is a 500: what the page must say is which list
      // could not be read -- not that nothing ran.
      ({ stops, engineRuns, records } = await sweep.swept);
      // Decision 6: each stopped hybrid scan's record at the backend, once THIS
      // answer has gone out, whichever way it goes -- never before it, never
      // awaited by it.
      const stopped = stops.scans ?? [];
      const whoPressed = actor(req);
      const asked = sweep.askedAtBackend;
      afterAnswer(res, () => mirrorStopsToBackend(whoPressed, stopped, "kill_switch", asked));
    }

    // The other fields, now that every stop is answered.
    const otherFields = Object.keys(unauthorised);
    let refused: { status: number; why: string } | null = null;
    if (otherFields.length > 0) {
      let account: User | undefined;
      let unread: string | null = null;
      try {
        account = await accountNow(req);
      } catch (cause) {
        unread = causeOf(cause);
      }
      if (unread !== null) refused = { status: 503, why: `the account behind this session could not be read (${unread})` };
      else if (!account) refused = { status: 401, why: "the account behind this session is no longer active, or its password has changed since this session signed in" };
      else if (account.role !== "admin") refused = { status: 403, why: "the account behind this session is no longer an admin" };
      else if (account.mustChangePassword === true) refused = { status: 403, why: PASSWORD_CHANGE_REQUIRED };
      else if (notStored !== null) refused = { status: 500, why: "the kill switch itself could not be stored" };
      else if (overtaken) refused = { status: 409, why: SUPERSEDED };
      else {
        try {
          const stored = await writeAIControl(seq, { ...unauthorised, lastModifiedBy: req.session.userId ?? null });
          if (stored === null) refused = { status: 409, why: SUPERSEDED };
          else settings = stored;
        } catch (cause) {
          refused = { status: 500, why: `they could not be stored (${causeOf(cause)})` };
        }
      }
    }
    const refusedNote = refused === null ? {} : { refused: otherFields };

    // Counted as the engine answered: accepted, or (said only when there
    // are any) answered "not running", or not in force yet -- never a run that
    // had ended, or one that may still be going, as accepted.
    const count = (list: Array<{ stopped: boolean; alreadyFinished?: boolean; answerUnread?: boolean; notInForce?: boolean }>) => {
      const notRunning = list.filter((one) => one.alreadyFinished).length;
      const notInForce = list.filter((one) => one.notInForce === true).length;
      const answerUnread = list.filter((one) => one.answerUnread === true).length;
      return {
        sent: list.length, accepted: list.filter(acceptedStop).length,
        ...(answerUnread > 0 ? { answerUnread } : {}), ...(notRunning > 0 ? { notRunning } : {}),
        ...(notInForce > 0 ? { notInForce } : {}),
      };
    };
    const notWritten = overtaken ? { notWritten: SUPERSEDED } : {};
    const logged = stops === null || engineRuns === null ? { ...data, ...notWritten } : {
      ...(fromMemory ? { killSwitchEnabled: true, ...(refused === null ? others : {}) } : data),
      ...notWritten,
      ...noted,
      ...refusedNote,
      ...(notStored !== null ? { notStored } : {}),
      stops: stops.listed
        ? count(stops.scans)
        : { listed: false, detail: stops.detail, ...count(stops.scans ?? []) },
      engineRuns: engineRuns.listed
        ? {
          ...count(engineRuns.runs),
          ...(engineRuns.unnamed !== undefined ? { unnamed: engineRuns.unnamed } : {}),
        }
        : {
          listed: false, detail: engineRuns.detail, ...count(engineRuns.retests ?? []),
          ...(engineRuns.retestsUnlisted ? { retestsUnlisted: engineRuns.retestsUnlisted } : {}),
        },
    };
    const pressLog = { action: "updated", entityType: "ai_control", entityId: settings?.id ?? "ai_control", details: logged, ...actor(req) };
    if (stops === null) {
      await storage.createActivityLog(pressLog);
    } else {
      // Once stops were sent, their outcome reaches the page whatever the log does: the press's own log line is
      // one of its records, written after the answer like the rest.
      records.push(() => storage.createActivityLog(pressLog).then(() => null,
        (cause) => `the record of engaging the kill switch could not be written: ${causeOf(cause)}`));
    }
    /**
     * The answer, with this press's records started in the same turn and
     * awaited by nothing: it says how many are being written, and carries no
     * record failure -- each is said on the next read of the switch's state.
     */
    const answer = (status: number, body: Record<string, unknown>) => {
      const started = stops !== null ? writeKillSwitchRecords(records) : 0;
      res.status(status).json({ ...body, ...(stops !== null ? { recordsBeingWritten: started } : {}) });
    };
    // A later change to one of these fields was STORED after this one's own
    // write settled -- or before it, overtaking it, so this one wrote nothing:
    // this answer states the settings stored now, not this request's, and
    // says so (the page reads them again). A later change that was only
    // authorised, or whose write failed, supersedes nothing.
    const sent = Object.keys(data);
    const isSuperseded = overtaken || laterWriteOf(sent, seq)
      // A later press of the switch, held in memory while its flag is written.
      || (sent.includes("killSwitchEnabled") && killSwitchMemory.engaged && killSwitchMemory.seq > seq);
    const superseded = isSuperseded ? { superseded: SUPERSEDED } : {};
    const current = isSuperseded
      ? aiControlNow((await storage.getAIControlSettings().catch(() => undefined)) ?? settings)
      : settings === null ? null : { ...settings, killSwitchEnabled: rowEngaged(settings) || killSwitchMemory.engaged };
    /** The switch as it is now: stored, or held in memory. */
    const engagedNow = current?.killSwitchEnabled === true || killSwitchMemory.engaged;
    if (overtaken) {
      // Nothing of this request was written: a request that arrived after it
      // stored one of these fields first. Its stops, if it sent any, went all
      // the same, and are said; the settings answered are the ones stored now.
      return void answer(409, {
        message: `Nothing of this change was saved: ${SUPERSEDED}.` +
          (stops !== null ? " Every stop was sent all the same; what each came to is below." : ""),
        ...current,
        ...(stops !== null ? { engaged: engagedNow, stops, engineRuns } : {}),
        ...noted,
        written: false,
        ...superseded,
      });
    }
    if (notStored !== null) {
      // The flag is not stored; the press is held in memory all the same
      // (killSwitchMemory) unless a later change let it go: said, with the
      // stops, which went out regardless.
      return void answer(500, {
        message: engagedNow
          ? `The kill switch's flag could not be stored: ${notStored}. It is engaged in this dashboard's memory: every ` +
            "write here but a stop is refused until it is switched off here, but another dashboard on this database " +
            "does not see it, and a restart of this one forgets it -- until it is stored by itself as soon as the database takes writes. " +
            "Every stop was sent all the same; what each came to is below." +
            (refused !== null ? ` The other fields sent with it (${otherFields.join(", ")}) were not saved.` : "")
          : `The kill switch could not be engaged: ${notStored}, and a later change has since switched it off. Every ` +
            "stop was sent all the same; what each came to is below. Writes are not refused." +
            (refused !== null ? ` The other fields sent with it (${otherFields.join(", ")}) were not saved.` : ""),
        engaged: engagedNow,
        stored: false,
        stops,
        engineRuns,
        ...noted,
        ...refusedNote,
        ...superseded,
      });
    }
    if (refused !== null) {
      // Every stop sent; the rest of the request refused, by name -- with the
      // switch as it stands now, which a later change may have turned off.
      return void answer(refused.status, {
        message: (engagedNow
          ? "The kill switch was engaged and every stop was sent, but the other fields sent with it "
          : "The kill switch was engaged and every stop was sent, and a later change has since switched it off " +
            "(it is off now); the other fields sent with it ") +
          `(${otherFields.join(", ")}) were not saved: ${refused.why}. Engaging the kill switch is authorised from ` +
          "the signed-in session; every other setting needs an active admin account.",
        ...current,
        engaged: engagedNow,
        stops,
        engineRuns,
        ...noted,
        ...refusedNote,
        ...superseded,
      });
    }
    answer(200, stops === null
      ? { ...current, ...superseded }
      : { ...current, stops, engineRuns, ...noted, ...superseded });
  }));

  // ==== AI CHAT ====
  app.get("/api/chat", asyncHandler(async (req, res) => {
    res.json(await withAlertsBeside(await storage.getChatMessagesByUser(req.session.userId!)));
  }));

  // ==== SETTINGS: where this deployment talks to ====
  //
  // Admin only, both ways. These fields decide where a customer's data goes
  // -- which engine is asked to scan them, and which third party sees a
  // summary of what was found -- so they are not an ordinary user's to read
  // or to change.

  app.get("/api/settings/connections", requireAdmin, asyncHandler(async (_req, res) => {
    // Secrets come back as `set: true` and `value: null`. There is no benign
    // version of an API key on the wire: it reaches a browser, a devtools
    // network tab and whatever is between, and the only thing the screen
    // needs is whether somebody has to type one.
    // And what opening the database found and could not do (db-sqlite.ts
    // openReport): said on the Settings screen, not only in the server's log.
    res.json({ fields: settings.readable(), database: { duplicateEngineRunIds: [...openReport.duplicateEngineRunIds] } });
  }));

  app.patch("/api/settings/connections", requireAdmin, asyncHandler(async (req, res) => {
    const data = updateConnectionSettingsSchema.parse(req.body);
    await settings.save(data, req.session.userId ?? null);
    // Another endpoint or model for the assistant ends every yes to what it is told that was given for the one before.
    await endWhereTheEndpointChanged();

    // Which fields moved, never what they moved to. An audit log that records
    // a credential is a second place the credential lives.
    await storage.createActivityLog({
      action: "updated", entityType: "connection_settings", entityId: "singleton",
      details: { fields: Object.keys(data).sort() },
      ...actor(req),
    });

    res.json({ fields: settings.readable() });
  }));

  // ==== SAMPLE DATA ====
  // The installer seeds three clients, four sites, three tests and three
  // documents so a fresh install is not a blank screen. Two of those tests
  // carry severity counts, and until now the dashboard added them into its
  // totals with nothing to say they were written rather than found. Reading
  // is open to anyone signed in, because every screen that counts these rows
  // needs to say so; removing them is an admin's.

  /** Rows earlier deletes left behind (IStorage.countLeftBehind), and their removal, which is an administrator's. */
  const unwatchedSince = () => new Date(Date.now() - retests.retestWatch.keepUnwatchedMs);
  app.get("/api/left-behind", asyncHandler(async (_req, res) => {
    res.json(await storage.countLeftBehind(unwatchedSince()));
  }));

  app.delete("/api/left-behind", requireAdmin, asyncHandler(async (req, res) => {
    const removed = await storage.removeLeftBehind(unwatchedSince());
    await storage.createActivityLog({ action: "deleted", entityType: "left_behind", entityId: null, details: { ...removed }, ...actor(req) });
    res.json({ removed });
  }));

  app.get("/api/sample-data", asyncHandler(async (_req, res) => {
    res.json(await storage.countSampleData());
  }));

  app.delete("/api/sample-data", requireAdmin, asyncHandler(async (req, res) => {
    const removed = await storage.removeSampleData();
    await storage.createActivityLog({
      action: "deleted", entityType: "sample_data", entityId: null,
      details: removed, ...actor(req),
    });
    res.json({ removed });
  }));

  /**
   * Classify a vulnerability description with the engine's model.
   *
   * The screen behind this printed "SQL Injection, 92% confident" for every
   * input, then stopped classifying at all on the stated grounds that the
   * engine had no such route. It has one. This is that route.
   */
  const classifyRequestSchema = z.object({
    text: z.string().trim().min(1, "there is nothing to classify").max(20_000),
  });

  app.post("/api/classify-cve", asyncHandler(async (req, res) => {
    // Rejected here rather than sent on. An empty string is a question the
    // model cannot be asked: it answers at the floor with a tie-break label,
    // which reads exactly like a finding.
    const data = classifyRequestSchema.parse(req.body);

    let result;
    try {
      result = await engine.classifyCve(data.text);
    } catch (cause) {
      if (cause instanceof engine.EngineUnavailable) {
        return void res.status(503).json({ error: cause.message });
      }
      throw cause;
    }

    if (result.unavailable) {
      // The engine's own words. Its model can be absent while the engine is
      // up, and that is a different thing from the engine being down.
      return void res.status(503).json({ error: result.unavailable });
    }

    res.json(result);
  }));

  // ==== EVIDENCE ====
  // "Evidence Pack" is one of the six things this product says it produces.
  // The engine has built them all along -- signed, Merkle-committed, with a
  // per-source status -- and nothing in this app ever asked for one.

  const evidenceRequestSchema = z.object({
    clientId: z.string().min(1),
    siteId: z.string().optional(),
    testId: z.string().optional(),
    reason: z.string().trim().min(1, "say what this pack is for").max(1000),
  });

  app.post("/api/evidence-pack", requireAdmin, asyncHandler(async (req, res) => {
    // Admin only. A pack is a cross-source record of what this deployment did
    // to somebody's systems, assembled for handing to a third party.
    const data = evidenceRequestSchema.parse(req.body);

    const client = await storage.getClient(data.clientId);
    if (!client) return notFound(res, "Client");
    const site = data.siteId ? await storage.getSite(data.siteId) : null;
    if (data.siteId && !site) return notFound(res, "Site");
    if (site && site.clientId !== data.clientId) {
      return void res.status(400).json({ error: "that site belongs to a different client" });
    }

    // The same engagement string the scan was filed under, composed the same
    // way. A pack scoped to a different spelling of the engagement is a pack
    // about nothing.
    const engagementRef = site ? `${client.id}:${site.id}` : client.id;

    // The engine's run id, when this pack is about one test. Recorded in the
    // test's findings by the scan route.
    let runId: string | undefined;
    if (data.testId) {
      const test = await storage.getTest(data.testId);
      if (!test) return notFound(res, "Test");
      if (test.clientId !== data.clientId) {
        return void res.status(400).json({ error: "that test belongs to a different client" });
      }
      runId = runIdOf(test) ?? undefined;
    }

    let pack;
    try {
      pack = await engine.buildEvidencePack({ engagementRef, reason: data.reason, runId });
    } catch (cause) {
      if (cause instanceof engine.EngineUnavailable) {
        return void res.status(503).json({ error: cause.message });
      }
      throw cause;
    }

    // Recorded because issuing one is an act: it assembles a customer's
    // records into a document that leaves this machine. What it was for is
    // part of that, which is why `reason` is required.
    await storage.createActivityLog({
      action: "issued", entityType: "evidence_pack", entityId: engagementRef,
      details: {
        reason: data.reason,
        signed: pack.signed,
        leafCount: pack.leafCount,
        merkleRoot: pack.merkleRoot,
        runId: runId ?? null,
      },
      ...actor(req),
    });

    res.json(pack);
  }));

  // ==== FAILSAFE ====
  //
  // The operator console for the three engine failsafes -- pause, stand-down,
  // terminate. This server drafts commands and RELAYS operator signatures; it
  // never holds a signing key, so nothing here can make an engine act on its
  // own. Operators sign out of band with `mythos-failsafe` (their private key
  // stays on their machine), stand-down and terminate need two distinct
  // operators, and the engine independently verifies every command before
  // obeying. See server/failsafe.ts for the trust model.
  //
  // Every route is admin-only: these are the highest-stakes controls in the
  // product, so reaching the console at all is a guarded action. The
  // cryptographic two-person rule is the guard on the actions themselves.

  const FAILSAFE_ACTIONS = ["pause", "resume", "stand_down", "release", "terminate"] as const;
  const draftCommandSchema = z.object({
    action: z.enum(FAILSAFE_ACTIONS),
    engineId: z.string().trim().min(1, "an engine id is required").max(200),
    reason: z.string().max(2000).optional().default(""),
  });
  const submitSignatureSchema = z.object({
    keyId: z.string().trim().min(1).max(128),
    sig: z.string().trim().regex(/^[0-9a-fA-F]+$/, "a signature is hex").max(256),
  });
  const failsafeUnavailable = (res: Response, cause: unknown): boolean => {
    if (cause instanceof failsafe.FailsafeSignInRequired) {
      // Not a stop (a stop never goes as the person): the person has no backend sign-in.
      res.status(503).json({ error: cause.message, code: cause.code });
      return true;
    }
    if (cause instanceof failsafe.FailsafeUnavailable) {
      // 503, not 500: the control plane is not there or not answering, which
      // is a fact about the deployment, not a bug in this server.
      res.status(503).json({ error: cause.message });
      return true;
    }
    return false;
  };

  /**
   * Record a failsafe act on this side, after the control plane took it.
   *
   * Best-effort: the draft, the signature or the withdrawal has happened on
   * the control plane by now, and answering 500 because the log could not be
   * written reported it as failed -- and lost the uuid of a drafted pause,
   * which the console needs to open it for signing. The failure is logged.
   */
  async function recordFailsafeAct(req: Request, action: string, uuid: string, details: Record<string, unknown>): Promise<void> {
    try {
      await storage.createActivityLog({ action, entityType: "failsafe_command", entityId: uuid, details, ...actor(req) });
    } catch (cause) {
      console.error(`[failsafe] ${action} ${uuid} went through; its activity log could not be written: ${causeOf(cause)}`);
    }
  }

  /**
   * The count of a bare-list answer's rows that could not be read, in its header
   * (shared/unreadable-rows.ts UNREADABLE_ROWS_HEADER); nothing when every row was
   * read. The body is unchanged, so a console page loaded before the server was
   * updated still reads it.
   */
  const sendUnreadableRows = (res: Response, unreadable: UnreadableRows | undefined): void => {
    const value = unreadable ? unreadableHeaderValue(unreadable) : null;
    if (value !== null) res.setHeader(UNREADABLE_ROWS_HEADER, value);
  };
  /** A bare assurance list: the array it always was, and its unreadable rows counted in the header. */
  const sendList = (res: Response, read: ListRead<unknown>): void => {
    sendUnreadableRows(res, read.unreadable);
    res.json(read.rows);
  };

  app.get("/api/failsafe/status", requireAdmin, asyncHandler(async (_req, res) => {
    // status() answers its own unreachability rather than throwing, so a
    // control plane that is simply not configured renders as words on the
    // page, not a 503.
    res.json({ ...(await failsafe.status()), defaultEngineId: failsafe.defaultEngineId() });
  }));

  app.get("/api/failsafe/state", requireAdmin, asyncHandler(async (req, res) => {
    const engineId = typeof req.query.engineId === "string" ? req.query.engineId : undefined;
    try {
      res.json(await failsafe.state(engineId));
    } catch (cause) {
      if (failsafeUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The resumes and releases in flight, when the state could not hold them: it was read with the service token,
  // which shows stops alone (`startsApart`). Apart from the state, so no stop on the page waits for this read.
  app.get("/api/failsafe/starts", requireAdmin, asyncHandler(async (req, res) => {
    const engineId = typeof req.query.engineId === "string" ? req.query.engineId : undefined;
    try {
      res.json((await failsafe.startsInFlight(engineId)) ?? { inState: true, awaitingSignatures: [], ready: [] });
    } catch (cause) {
      if (failsafeUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/failsafe/commands", requireAdmin, asyncHandler(async (req, res) => {
    const engineId = typeof req.query.engineId === "string" ? req.query.engineId : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    try {
      // The body stays the array it always was; a row that could not be read is counted in a header.
      const list = await failsafe.listCommands({ engineId, status });
      sendUnreadableRows(res, list.unreadable);
      // Whether the control plane cut the list at its page, in its own header's words (DASH-FAILSAFE-3):
      // "true", "false", or "unknown" when it did not say. The body stays the bare array.
      res.setHeader(failsafe.FAILSAFE_MORE_HEADER, list.more === undefined ? "false" : list.more === true ? "true" : "unknown");
      // The commands the control plane passed over as too large for any page, by id (DASH-FAILSAFE-PAGES); each is
      // counted in the unreadable rows' header too ("tooLarge").
      if (list.tooLarge) res.setHeader(failsafe.FAILSAFE_TOO_LARGE_HEADER, list.tooLarge.join(","));
      res.json(list.commands);
    } catch (cause) {
      if (failsafeUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.post("/api/failsafe/commands", requireAdmin, asyncHandler(async (req, res) => {
    const data = draftCommandSchema.parse(req.body);
    let result;
    try {
      result = await failsafe.draftCommand(data);
    } catch (cause) {
      if (failsafeUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) {
      // The backend's own refusal, verbatim -- e.g. terminate from a service
      // account that is not an admin. The operator needs the reason.
      return void res.status(result.status).json({ error: result.detail });
    }
    // Drafting a failsafe command is an act worth recording on this side too,
    // independent of the backend's own audit trail -- after the draft, and
    // best-effort: a log write that failed answered 500 for a pause the control
    // plane had drafted, and the page never received the uuid it signs.
    await recordFailsafeAct(req, "drafted", result.drafted.command.uuid, {
      failsafeAction: data.action, engineId: data.engineId, reason: data.reason,
      // Drafted with no id (DASH-FAILSAFE-3): recorded with the nonce it can be found by, and why.
      ...(result.drafted.unopenable !== undefined ? { nonce: result.drafted.command.nonce, unopenable: result.drafted.unopenable } : {}),
    });
    res.status(201).json(result.drafted);
  }));

  app.get("/api/failsafe/commands/:uuid", requireAdmin, asyncHandler(async (req, res) => {
    let drafted;
    try {
      drafted = await failsafe.getCommand(req.params.uuid);
    } catch (cause) {
      if (failsafeUnavailable(res, cause)) return;
      throw cause;
    }
    if (!drafted) return notFound(res, "Command");
    res.json(drafted);
  }));

  // A signature is a stop only when its command is one: a pause's, a
  // stand-down's or a terminate's. Its action comes from memory when this
  // dashboard has proxied the command (a draft, a list or a detail answer, a
  // relay's or a withdrawal's answer, the kill switch's sweep:
  // failsafe.knownActionOf), with no read; otherwise from one read of the
  // command, waited for at most 250 ms (failsafe.readActionWithin), whose
  // answer the kill switch's check reuses. A read that fails or runs out of
  // time never holds a relay back: the signature of a session held as an
  // admin's is relayed as a possible stop, and logged so -- the control plane
  // verifies every keyholder's signature itself, which is the real authority.
  // Only a command known to be a resume or a release needs the account, read
  // now (auth.ts requireAdminUnlessStop). And a possible stop that turns out
  // to be a resume or a release -- its read finishing after the relay went,
  // or the relay's own answer naming its action -- is withdrawn at once when
  // it would have been refused (possibleStopLearnt).
  const relayKind = async (req: Request): Promise<StopKind> => {
    const read = await actionOfRequest(req, "relay");
    if (read.action === null) return "possible_stop";
    return FAILSAFE_STOP_ACTIONS.has(read.action) ? "stop" : "not_stop";
  };

  /** What became of a possible stop that turned out to be a resume or a release. */
  interface Withdrawal {
    action: string;
    /** How its action was learnt: its read, finishing after the relay went; or the relay's own answer. */
    learntFrom: "read" | "answer";
    /** Why it would have been refused, had its action been known in time. */
    refusedBecause: string;
    /** Whether the control plane took the withdrawal. */
    withdrawn: boolean;
    detail: string;
    status: number;
  }

  /**
   * Whether a relay of this action, from this request, would have been
   * refused had its action been known in time -- and why: the kill switch
   * engaged (in memory, or on the stored row), or not known to be off; or
   * the account behind the session not an active admin's now, or not read.
   * Null when it would have gone through: a current admin's resume with the
   * switch off, which nothing here withdraws.
   */
  async function wouldRefuseRecovery(req: Request): Promise<{ why: string; status: number } | null> {
    if (killSwitchMemory.engaged) return { why: "the AI kill switch is engaged", status: 503 };
    try {
      const now = await killSwitchEngagedNow();
      if (now.engaged) return { why: "the AI kill switch is engaged", status: 503 };
    } catch (cause) {
      return { why: `whether the AI kill switch is engaged could not be read (${causeOf(cause)})`, status: 503 };
    }
    let account: Awaited<ReturnType<typeof accountNow>>;
    try {
      account = await accountNow(req);
    } catch (cause) {
      return { why: `the account behind this session could not be read (${causeOf(cause)})`, status: 503 };
    }
    if (!account) return { why: "the account behind this session is not an active account now", status: 401 };
    if (account.role !== "admin") return { why: "the account behind this session is not an admin's now", status: 403 };
    if (account.mustChangePassword === true) return { why: PASSWORD_CHANGE_REQUIRED, status: 403 };
    return null;
  }

  /**
   * What a withdrawn start's answer said of the stops it had lifted, as words
   * for the withdrawal's own sentence; "" when the control plane said nothing
   * of it (a start never made ready, or a control plane that does not say).
   * Null -- they could not be put back in force -- is never said as none.
   */
  function backInForceSaid(command: failsafe.FailsafeCommand): string {
    const back = command.backInForce;
    if (back === undefined) return "";
    const count = back === null ? "the stops it had lifted could NOT be put back in force"
      : back === "unreadable" ? "how many stops are back in force could not be read"
        : `${back} ${back === 1 ? "stop is" : "stops are"} back in force`;
    const note = (command.backInForceNote ?? "").replace(/\.\s*$/, "");
    return `; ${count}${note ? `. ${note}` : ""}`;
  }

  /**
   * A signature relayed as a possible stop whose command turned out to be a
   * resume or a release. When the relay would have been refused had that been
   * known (wouldRefuseRecovery), the command is withdrawn at once -- by this
   * dashboard's stop credential (the withdrawal of a resume or a release is a
   * stop), in the name of the admin whose session relayed it -- and recorded
   * against that admin. Withdrawing a resume or a release keeps an engine
   * stopped; it is never refused (killSwitchRefusesCommand). Tried twice.
   */
  async function withdrawPossibleStop(
    req: Request, uuid: string, action: string, learntFrom: Withdrawal["learntFrom"],
  ): Promise<Withdrawal | null> {
    // With the switch engaged in memory, the withdrawal goes before anything is read.
    const refused = killSwitchMemory.engaged
      ? { why: "the AI kill switch is engaged", status: 503 }
      : await wouldRefuseRecovery(req);
    if (refused === null) return null;
    let withdrawn = false;
    let detail = "";
    for (let attempt = 0; attempt < 2 && !withdrawn; attempt += 1) {
      try {
        const result = await failsafe.cancelCommand(uuid);
        withdrawn = result.ok;
        // The start had been made ready by the signature just relayed: whether the stops it lifted are back in
        // force is said with the withdrawal, in the control plane's own words (only when it said so, #242).
        detail = result.ok ? `the control plane took the withdrawal; the command is ${result.command.status}${backInForceSaid(result.command)}`
          : `the control plane refused the withdrawal (${result.status}): ${result.detail}`;
        if (!result.ok) break;
      } catch (cause) {
        detail = `the withdrawal could not be sent: ${causeOf(cause)}`;
      }
    }
    const outcome: Withdrawal = { action, learntFrom, refusedBecause: refused.why, withdrawn, detail, status: refused.status };
    const said = `[failsafe] signature for command ${uuid} was relayed as a possible stop; its action is ${action} ` +
      `(learnt from the ${learntFrom === "read" ? "command's read, after the relay went" : "relay's own answer"}), and ` +
      `${refused.why}: ${withdrawn ? "withdrawn" : "NOT withdrawn"} (${detail})`;
    if (withdrawn) console.warn(said);
    else console.error(said + ". Withdraw it from the failsafe console.");
    await recordFailsafeAct(req, withdrawn ? "withdrawn" : "withdrawal_failed", uuid, {
      failsafeAction: action, relayedAsPossibleStop: true, learntFrom, refusedBecause: refused.why, detail,
    });
    return outcome;
  }

  app.post("/api/failsafe/commands/:uuid/signatures", requireAdminUnlessStop(relayKind), asyncHandler(async (req, res) => {
    const read = await actionOfRequest(req, "relay");
    if (await killSwitchRefusesCommand(res, "relay", read)) return;
    const data = submitSignatureSchema.parse(req.body);
    const uuid = req.params.uuid;
    const unconfirmed = read.action === null;
    // A possible stop's action, once learnt -- by its read finishing late, or
    // by the relay's own answer, whichever is first: a resume or a release is
    // withdrawn then, at once, whether or not this request is still answering.
    let followUp: Promise<Withdrawal | null> | null = null;
    let relayRejected = false;
    const learnt = (action: string | null, from: Withdrawal["learntFrom"]) => {
      if (followUp !== null || relayRejected || action === null || !FAILSAFE_RECOVER_ACTIONS.has(action)) return;
      followUp = withdrawPossibleStop(req, uuid, action, from).catch((cause) => {
        console.error(`[failsafe] command ${uuid}: a possible stop found to be a ${action} could not be dealt with: ${causeOf(cause)}`);
        return null;
      });
    };
    let result: Awaited<ReturnType<typeof failsafe.submitSignature>> | null = null;
    let failed: unknown = null;
    try {
      // Relayed first; said after, so nothing -- not even the log line -- stands before it.
      const relayed = failsafe.submitSignature(uuid, data);
      if (unconfirmed) {
        console.warn(`[failsafe] signature for command ${uuid}: action not confirmed; relayed as a possible stop ` +
          `(${read.unread ?? "its action could not be read"}). The control plane verifies the keyholders' signatures.`);
        void read.later?.then((late) => learnt(late.action, "read"));
      }
      result = await relayed;
    } catch (cause) {
      failed = cause;
    }
    if (result !== null && !result.ok) relayRejected = true;
    if (unconfirmed && result?.ok) learnt(result.command.action || null, "answer");
    // Settled already, or being settled now: said in this answer.
    const withdrawal = followUp === null ? null : await (followUp as Promise<Withdrawal | null>);
    const withdrawnNote = withdrawal === null ? {} : {
      relayedAsPossibleStop: true,
      withdrawal: {
        action: withdrawal.action, learntFrom: withdrawal.learntFrom, refusedBecause: withdrawal.refusedBecause,
        withdrawn: withdrawal.withdrawn, detail: withdrawal.detail,
      },
    };
    const withdrawnSentence = withdrawal === null ? "" :
      `This signature was relayed before its command's action was known (a possible stop). The command is a ` +
      `${withdrawal.action}, and ${withdrawal.refusedBecause}, so ` + (withdrawal.withdrawn
        ? `it was withdrawn at once: ${withdrawal.detail}.`
        : `it had to be withdrawn, and the withdrawal did not take: ${withdrawal.detail}. Withdraw it from the failsafe console now.`);
    if (failed !== null) {
      if (failed instanceof failsafe.FailsafeUnavailable) {
        // The control plane's own answer and sentence, beside the error as it always was: a start it held back
        // (503 "Held, not done ... Sign it again") is shown in its words. Nothing here relays it again.
        const said = failed instanceof failsafe.FailsafeAnswered && failed.said !== undefined
          ? { controlPlaneStatus: failed.status, controlPlaneSaid: failed.said } : {};
        return void res.status(503).json({ error: withdrawnSentence ? `${failed.message}. ${withdrawnSentence}` : failed.message, ...withdrawnNote, ...said });
      }
      throw failed;
    }
    if (result === null) return;
    if (!result.ok) {
      // A rejected signature (bad key, forged, already signed) is the operator's
      // to see verbatim -- it is the whole point of relaying it here.
      return void res.status(result.status).json({ error: withdrawnSentence ? `${result.detail}. ${withdrawnSentence}` : result.detail, ...withdrawnNote });
    }
    await recordFailsafeAct(req, "signed", uuid, {
      keyId: data.keyId, status: result.command.status, signers: result.command.signers,
      ...(unconfirmed ? { actionConfirmed: false, note: "action not confirmed; relayed as a possible stop", unread: read.unread ?? null } : {}),
    });
    if (withdrawal !== null) {
      // Relayed, then withdrawn (or not): not a signature that went through, and said so.
      return void res.status(withdrawal.status).json({ error: withdrawnSentence, message: withdrawnSentence, ...withdrawnNote, command: result.command });
    }
    res.json(result.command);
  }));

  // Withdrawing a resume or a release is a stop, authorised from the session in
  // memory like every stop: a session the account no longer holds, or an
  // account that cannot be read, may still keep an engine stopped (#65 review
  // round 3, F4). Withdrawing anything else -- or a command whose action was
  // not learnt in time, which may be a pause's -- takes a stop away and cannot
  // be taken back: it needs the account, read now.
  const withdrawalKind = async (req: Request): Promise<StopKind> => {
    // Never a rejection: requireAdminUnlessStop reads one as a possible stop.
    const read = await actionOfRequest(req, "cancel").catch(() => ({ action: null }));
    if (read.action === null) return "unread";
    return FAILSAFE_RECOVER_ACTIONS.has(read.action) ? "stop" : "not_stop";
  };

  app.post("/api/failsafe/commands/:uuid/cancel", requireAdminUnlessStop(withdrawalKind), asyncHandler(async (req, res) => {
    const read = await actionOfRequest(req, "cancel");
    if (await killSwitchRefusesCommand(res, "cancel", read)) return;
    // Withdrawing a resume or a release keeps an engine stopped: a stop, which
    // an account that must change its password may send. Withdrawing a pause,
    // a stand-down or a terminate takes a stop away, and a withdrawal cannot
    // be taken back once relayed -- so one whose action was not learnt in time
    // is refused to this account, as the engaged kill switch refuses it
    // (killSwitchRefusesCommand). That refuses no stop: a pause, stand-down or
    // terminate of its own is never refused to it.
    if (req.currentUser?.mustChangePassword === true && (read.action === null || !FAILSAFE_RECOVER_ACTIONS.has(read.action))) {
      if (read.action === null) {
        res.status(403).json({
          error: PASSWORD_CHANGE_REQUIRED,
          detail: "this command's action could not be read in time, and withdrawing a pause, stand-down or terminate " +
            "is refused to an account that must change its password. Nothing was withdrawn; try again. A pause, " +
            "stand-down or terminate of your own is never refused.",
        });
        return;
      }
      refusePasswordChangeRequired(res);
      return;
    }
    let result;
    try {
      result = await failsafe.cancelCommand(req.params.uuid);
    } catch (cause) {
      if (failsafeUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) {
      // The refusal as it always was; and the control plane's own sentence beside it, when it keeps stops in
      // force (a cancel never ends one: its 409 says what does).
      return void res.status(result.status).json({
        error: result.detail,
        ...(result.said !== undefined ? { controlPlaneStatus: result.status, controlPlaneSaid: result.said } : {}),
      });
    }
    await recordFailsafeAct(req, "canceled", req.params.uuid, { status: result.command.status });
    res.json(result.command);
  }));

  app.get("/api/failsafe/audit", requireAdmin, asyncHandler(async (req, res) => {
    const command = typeof req.query.command === "string" ? req.query.command : undefined;
    const { cursor } = req.query;
    if (cursor !== undefined && (typeof cursor !== "string" || !TRAIL_CURSOR.test(cursor))) {
      res.status(400).json({ error: "cursor is one that a page of this trail gave" });
      return;
    }
    try {
      // The body stays the array it always was; a row that could not be read is counted in a header, and how
      // much of the trail this page is in three more (shared/trail-page.ts), each only where it was said.
      const trail = await failsafe.audit({ command, cursor });
      sendUnreadableRows(res, trail.unreadable);
      if (trail.page.total !== null) res.setHeader(TRAIL_TOTAL, String(trail.page.total));
      if (trail.page.more !== null) res.setHeader(TRAIL_MORE, String(trail.page.more));
      if (trail.page.next !== null) res.setHeader(TRAIL_NEXT, trail.page.next);
      res.json(trail.events);
    } catch (cause) {
      if (failsafeUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // ==== ASSURANCE (system of record, read + disposition) ====
  //
  // A read-through to the Athena control plane (Athena-Backend), which is the
  // system of record for the assurance graph: the deployments under assurance,
  // their findings graded by how strongly each is known, the six-state
  // deployment decision, and the Unknowns Register. The browser calls this
  // server same-origin with its session cookie; this server reaches the backend
  // as that signed-in person, with their own backend sign-in (T6:
  // server/person-credential.ts), so the backend's tenant scoping and role
  // checks are applied to them -- only a stop goes as the stop credential
  // (server/control-plane.ts). Every route is behind the `/api` requireAuth
  // guard above; the reads stay open to any signed-in operator, but the two
  // writes -- recompute a decision, dispose of an Unknown -- are admin-only, so
  // a non-admin gets a clean 403 at the front door rather than reaching the
  // backend (which enforces the same rule independently).
  // When no control plane is configured the calls answer 503 with a reason, and
  // the screen says so in words rather than inventing data. A read the backend
  // refuses the person (403, or 404: not theirs to see) is answered with that
  // status and the backend's words; a person with no backend sign-in is
  // answered 503 `backend_sign_in_required` -- never 401, which would send the
  // browser back to this console's sign-in, away from the kill switch.

  const assuranceUnavailable = (res: Response, cause: unknown): boolean => {
    if (cause instanceof assurance.ControlPlaneRefused) {
      res.status(cause.status).json({ error: cause.message, code: cause.status === 404 ? "not_found" : "backend_refused" });
      return true;
    }
    if (cause instanceof assurance.ControlPlaneSignInRequired) {
      res.status(503).json({ error: cause.message, code: cause.code });
      return true;
    }
    if (cause instanceof assurance.ControlPlaneUnavailable) {
      res.status(503).json({ error: cause.message });
      return true;
    }
    return false;
  };
  const qp = (req: Request, key: string): string | undefined =>
    typeof req.query[key] === "string" ? (req.query[key] as string) : undefined;

  app.get("/api/assurance/status", asyncHandler(async (_req, res) => {
    // status() answers its own unreachability rather than throwing, so an
    // unconfigured backend renders as words, not a 503.
    res.json(await assurance.status());
  }));

  app.get("/api/assurance/deployments", asyncHandler(async (_req, res) => {
    try {
      const read = await assurance.listDeployments();
      noteDeployments(read.rows);
      sendList(res, read);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's assurance receipt (spine): a recomputable digest an auditor
  // verifies. A read, behind requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/receipt", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.deploymentReceipt(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's full, versioned Assurance Receipt (spine): the roadmap tuple
  // — system, receipt version, policy, evidence root, result, per-assessment
  // digests — as one deterministic, portable, signable payload. The standardised
  // superset of the bare receipt above; computed, never stored. A read, behind
  // requireAuth like the rest of the assurance reads. Served unsigned by the
  // backend, which says so in the payload; its digests show a change only
  // against an independently obtained copy, never that the conclusions are true.
  app.get("/api/assurance/deployments/:uuid/assurance-receipt", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.assuranceReceipt(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's AI System Capability Map (Phase 1.3): the ground-truth
  // inventory of what it can do. A read, behind requireAuth like the rest.
  app.get("/api/assurance/deployments/:uuid/capabilities", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.capabilities(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's System / Route Map (Phase 1.6): the layered data-flow graph
  // (app → gateway → model → data → tools → logs). A read, behind requireAuth.
  app.get("/api/assurance/deployments/:uuid/route-map", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.routeMap(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's AI-BOM (Phase 1.7): the AI supply-chain bill of materials,
  // an exportable inventory with an unsigned digest. A read, behind requireAuth.
  app.get("/api/assurance/deployments/:uuid/ai-bom", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.aiBom(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's AI data-boundary assessment (Phase 1.4): the approved
  // boundary a human declared reconciled against the deployment's actual data
  // destinations. A read, behind requireAuth like the rest of the reads.
  app.get("/api/assurance/deployments/:uuid/data-boundary", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.dataBoundary(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's compliance map (Phase 2.1): an honest gap map of its
  // findings against the compliance frameworks -- which controls a finding has
  // touched (an open finding against them), never which controls are "met". A
  // read, behind requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/compliance", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.compliance(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's business-impact map (Phase 2.4): the business-impact
  // dimensions its findings implicate — inferred potential exposure, never a
  // realized loss or a dollar figure. A read, behind requireAuth like the rest
  // of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/business-impact", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.businessImpact(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's Third-Party Vendor Assurance (commercial spine): the posture
  // of the vendors it depends on — what each asserts, at what evidence strength,
  // an honest gap list, and the ungoverned dependencies. It never presents a
  // vendor as secure: a vendor_asserted claim reads as vendor-asserted. A read,
  // behind requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/vendor-assurance", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.vendorAssurance(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's executive summary (commercial spine): the assurance graph
  // rolled up for a leadership reader — asset coverage, evidence distribution,
  // finding posture, remediation velocity, the six-state decision, and ordinal
  // posture/maturity bands. Every value is a real count, a true ratio, or an
  // ordinal band — no dollar figure or ROI amount anywhere. A read, behind
  // requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/executive-summary", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.executiveSummary(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's operational / continuous-assurance roll-up (commercial
  // spine): where it sits in the continuous-assurance loop — evidence
  // freshness/staleness, the change backlog needing reassessment, remediation
  // velocity, the six-state decision, and an ordinal readiness band (weakest-wins,
  // never green-by-default; an unassessed deployment reads `stale`). Every ratio is
  // null when there is no basis to compute it. A read, behind requireAuth like the
  // rest of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/operational-assurance", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.operationalAssurance(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // ---- Access & Blast Radius (Phase 3.1 + 2.5) ----

  // The deployment's Identity Assurance & Effective Access (Phase 3.1): every
  // principal that can act and what each can effectively reach (direct and
  // transitive, evidenced paths only), with its identity-assurance gaps. It never
  // claims least privilege is satisfied — powers, reach, and gaps only. A read,
  // behind requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/effective-access", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.effectiveAccess(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's Ripple Effect / blast-radius (Phase 2.5): for each origin
  // worth tracing, a few well-supported downstream consequences a compromise of it
  // could have, each tied to the evidenced via-path. Every consequence is potential
  // and evidence-based, never a realized harm or a monetary figure; an origin with
  // no evidenced reach reads honestly as such, never as safe. A read, behind
  // requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/ripple-effect", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.rippleEffect(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // ---- Posture (credential-gated, Phase 3.2 / 3.3 / 3.4) ----

  // The posture catalog: which posture domains exist and whether each is
  // configured. A read, behind requireAuth. It triggers nothing.
  app.get("/api/assurance/deployments/:uuid/posture", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.postureCatalog(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's Cloud Assurance posture (Phase 3.2, credential-gated). A read,
  // behind requireAuth. Inert by default: with no credentials the backend answers a
  // normal 200 `{connected:false, ...}`, which is passed through — an inert domain
  // reads as "not connected", never "all clear".
  app.get("/api/assurance/deployments/:uuid/cloud-posture", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.cloudPosture(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's Secrets / Crypto posture (Phase 3.3, credential-gated). A read,
  // behind requireAuth. Inert by default; no secret value is ever emitted.
  app.get("/api/assurance/deployments/:uuid/secrets-posture", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.secretsPosture(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's Repository / SDLC posture (Phase 3.4, credential-gated). A
  // read, behind requireAuth. Inert by default.
  app.get("/api/assurance/deployments/:uuid/repo-posture", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.repoPosture(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // ---- Data & Context (Phase 3.5) ----

  // The deployment's Personal Context Exposure (Phase 3.5): what personal / customer
  // data it holds, in which components, and which principals can reach it. An
  // unclassified store reads as unknown (exposure cannot be ruled out), never "no
  // PII"; no data value is emitted. A read, behind requireAuth like the rest.
  app.get("/api/assurance/deployments/:uuid/personal-context", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.personalContext(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's Data Lifecycle Review (Phase 3.5): the lifecycle stages
  // evidenced in the graph, the components that evidence each at their true strength,
  // and the gaps where a stage has no evidenced control. An unevidenced stage reads
  // "not evidenced", never "compliant". A read, behind requireAuth like the rest.
  app.get("/api/assurance/deployments/:uuid/data-lifecycle", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.dataLifecycle(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's Training / Reuse Review (Phase 3.5): whether customer / internal
  // data is reused for training, sharing or retention — verified vs merely asserted —
  // per provider, each at its true evidence class. A vendor_asserted "we don't train
  // on your data" reads as vendor-asserted, never verified; an unstated policy is a
  // gap, never "safe". A read, behind requireAuth like the rest.
  app.get("/api/assurance/deployments/:uuid/training-reuse", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.trainingReuse(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The deployment's Metadata & Logging Risk (Phase 3.5): where prompts / traces /
  // embeddings / metadata get logged, the sensitive categories that could reach those
  // sinks, and the gaps where sensitive data is logged with no evidenced control. No
  // sensitive value is ever emitted — only the presence of a category and its
  // lineage. A read, behind requireAuth like the rest.
  app.get("/api/assurance/deployments/:uuid/metadata-logging", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.metadataLogging(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The Vertical Assurance Packs catalog (commercial spine): the static, code-only
  // catalog of industry packs. A read, behind requireAuth like the rest. Apply one
  // to the deployment via the pack route below.
  app.get("/api/assurance/deployments/:uuid/assurance-packs", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.assurancePacks(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // Apply one vertical assurance pack to the deployment (commercial spine): its
  // compliance coverage read through the pack's lens, with the regulatory regimes
  // carried as context, never computed coverage. A read, behind requireAuth. An
  // unknown pack is a meaningful backend 400 (not a control-plane outage), so it
  // is surfaced to the operator as a 400 with its reason rather than a 503 —
  // mirroring how the disposition writes pass a backend 4xx through.
  app.get("/api/assurance/deployments/:uuid/assurance-packs/:pack", asyncHandler(async (req, res) => {
    let result;
    try {
      result = await assurance.assurancePack(req.params.uuid, req.params.pack);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) {
      // The backend's own refusal (an unknown pack key), verbatim, so the
      // operator sees why rather than a bare 503.
      return void res.status(result.status).json({ error: result.detail });
    }
    res.json(result.value);
  }));

  // A finding's remediation workflow (Phase 2.3): its current workflow state,
  // assignee, and the audit trail of moves. This is the human process of getting
  // a finding fixed, tracked separately from the security disposition — a read,
  // behind requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/findings/:uuid/remediation", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.remediation(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/findings", asyncHandler(async (req, res) => {
    try {
      sendList(
        res,
        await assurance.listFindings({
          deployment: qp(req, "deployment"),
          severity: qp(req, "severity"),
          status: qp(req, "status"),
        }),
      );
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/unknowns", asyncHandler(async (req, res) => {
    try {
      sendList(
        res,
        await assurance.listUnknowns({
          deployment: qp(req, "deployment"),
          status: qp(req, "status"),
          impact: qp(req, "impact"),
        }),
      );
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/assets", asyncHandler(async (req, res) => {
    try {
      sendList(
        res,
        await assurance.listAssets({
          deployment: qp(req, "deployment"),
          kind: qp(req, "kind"),
          classification: qp(req, "classification"),
        }),
      );
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/providers", asyncHandler(async (_req, res) => {
    try {
      sendList(res, await assurance.listProviders());
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // `paused` is forwarded only when the caller names it. Absent, the backend keeps
  // whatever pause its locked row holds; defaulting it to false here lifted a
  // pause an operator committed after this page loaded, on the next Recompute.
  // `reason`: why a pause is lifted, or anything else a caller says of it. Kept in the log here; the backend's route takes none.
  const recomputeSchema = z.object({ paused: z.boolean().optional(), reason: z.string().trim().min(1).max(500).optional() });

  /** A row of what became of a press the backend answered as owed. Never awaited: no pause waits on the log. */
  const recordPause = async (action: "pause_owed" | "pause_in_force" | "pause_not_in_force" | "pause_refused", owed: OwedPauseView, who: Who): Promise<void> => {
    const { deploymentUuid, firstPressedAt, timesSent, presses, decision, lastAnswer } = owed;
    try {
      await storage.createActivityLog({
        action, entityType: "assurance_deployment", entityId: deploymentUuid, ...who,
        details: { paused: action === "pause_in_force", decision, firstPressedAt, timesSent, presses, answer: lastAnswer },
      });
    } catch (cause) {
      console.error(logLine(`[pause] ${action} of deployment ${deploymentUuid} could not be logged: ${causeOf(cause)}`));
    }
  };

  /** The pauses the backend could not save yet, each sent again until an answer says it is in force. */
  const owedPauses = new OwedPauses({
    store: {
      saveOwedPause: (row) => storage.saveOwedPause(row),
      noteOwedPause: (uuid, note) => storage.noteOwedPause(uuid, note),
      endOwedPause: (uuid, state, at, late) => storage.endOwedPause(uuid, state, at, late),
      // The stops owed to the other products have a keeper of their own (server/product-stops.ts).
      getOwedPauses: async () => (await storage.getOwedPauses()).filter((row) => !isProductStopRow(row.deploymentUuid)),
    },
    send: (deploymentUuid) => assurance.recomputeDecision(deploymentUuid, true),
    ended: (view, who) => {
      // A lift is logged by its own request.
      if (view.state === "lifted" || view.state === "owed") return;
      void recordPause(view.state === "paused" ? "pause_in_force" : view.state === "refused" ? "pause_refused" : "pause_not_in_force", view, who);
    },
  });
  app.locals.owedPauses = owedPauses;
  // Those a console before this one was asked for, or another on this store: read in the background, and sent on.
  owedPauses.resume();

  // From memory: how each stands now, for every page of the console. It waits on nothing.
  // SAFETY: what a stop is pressed from, answered from this server's memory whatever its store or Athena-Backend do
  // (server/stop-list.ts). Every session that holds its stops reads it, an emergency one among them.
  app.get("/api/stop-list", (req, res) => {
    const tests = storage.peekAllTests();
    const started = (at: Date | null | undefined) => (at instanceof Date && !Number.isNaN(at.getTime()) ? at.toISOString() : null);
    const list: StopList = {
      scans: tests === null ? null : [...runningScansOf(tests), ...unnamedAtBackend(tests).map((test) => ({ test, runId: null }))].map(({ test, runId }) => {
        const target = (test.findings as { target?: unknown } | null)?.target;
        return { testId: test.id, runId, atBackend: stoppedAtBackendToo(test.findings) !== null, target: typeof target === "string" ? target : null, status: test.status, startedAt: started(test.startedAt) };
      }),
      retests: watcher.running().map((one) => ({ runId: one.engineRunId, startedAt: started(one.startedAt) })),
      deployments: (sessionUser(req) ?? req.apiKeyHolder ?? req.currentUser)?.role === "admin" ? knownDeployments() : null,
      products: productStops(),
    };
    res.setHeader("Cache-Control", "no-store");
    res.json(list);
  });

  // What stands stopped, for the line under the bar of every page (server/stopped.ts). A read, and no stop waits for it.
  app.get("/api/stopped", asyncHandler(async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const press = killSwitchFirstPress;
    const said = await stoppedNow({ press, engagedInMemory: killSwitchMemory.engaged, products: productStops(), deployments: assurance.isConfigured() });
    // Released by another dashboard on this store: the press this one saw is over.
    if (said.killSwitch.state === "not_engaged" && !killSwitchMemory.engaged && killSwitchFirstPress === press) killSwitchFirstPress = null;
    res.json(said);
  }));

  app.get("/api/assurance/owed-pauses", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ readAt: new Date().toISOString(), pauses: owedPauses.list() });
  });

  app.post("/api/assurance/deployments/:uuid/recompute", requireAdmin, asyncHandler(async (req, res) => {
    const { paused, reason } = recomputeSchema.parse(req.body ?? {});
    const pressedAt = new Date();
    const who = actor(req);
    let result;
    let words = "The backend says: ";
    try {
      result = await assurance.recomputeDecision(req.params.uuid, paused);
    } catch (cause) {
      // A pause nobody answered is owed as one the backend could not save is: it may not be in force.
      // An answer that says something else is one, and is the person's to see.
      if (paused !== true || !(cause instanceof ControlPlaneUnanswered)) {
        if (assuranceUnavailable(res, cause)) return;
        throw cause;
      }
      result = { ok: false as const, owed: true as const, status: 503 as const, detail: cause.message, decision: null, retryAfterMs: null };
      words = "";
    }
    if ("owed" in result) {
      // Not saved: sent again from here on, and said to be neither paused nor given up.
      const owed = owedPauses.owe(req.params.uuid, pressedAt, who, result);
      void recordPause("pause_owed", owed, who);
      if (result.retryAfterMs !== null) res.setHeader("Retry-After", String(Math.ceil(result.retryAfterMs / 1_000)));
      return void res.status(503).json({
        error: `Not paused yet, sending again. ${words}${result.detail}`,
        reason: "pause_owed", paused: false, owed: true, decision: result.decision,
        deploymentUuid: owed.deploymentUuid, firstPressedAt: owed.firstPressedAt, timesSent: owed.timesSent,
      });
    }
    if (paused === true) owedPauses.answered(req.params.uuid, pressedAt, result);
    if (paused === false && result.ok) owedPauses.lifted(req.params.uuid);
    if (!result.ok) {
      // The backend's own refusal (a deployment that is gone, a credential that
      // may not recompute it), verbatim, so the operator sees why.
      return void res.status(result.status).json({ error: result.detail });
    }
    const logged = storage.createActivityLog({
      action: "recomputed",
      entityType: "assurance_deployment",
      entityId: req.params.uuid,
      details: { decision: result.decision, paused: paused ?? null, ...(reason !== undefined ? { reason } : {}) },
      ...who,
    });
    // SAFETY: a pause is in force already; whoever pressed it is told so whatever the store does with the record.
    if (paused === true) logged.catch((cause) => console.error(logLine(`[pause] the pause of deployment ${req.params.uuid} could not be logged: ${causeOf(cause)}`)));
    else await logged;
    res.json({ decision: result.decision, decisionLabel: result.decisionLabel });
  }));

  const dataBoundarySchema = z.object({
    allowedRegions: z.array(z.string().max(64)).max(64).optional().default([]),
    trainingAllowed: z.boolean().optional().default(false),
    thirdPartySharingAllowed: z.boolean().optional().default(false),
    notes: z.string().max(2000).optional(),
  });

  // Declare (or replace) a deployment's approved data boundary (Phase 1.4).
  // Admin-only: this is the human ruling the assessment reconciles against.
  app.put("/api/assurance/deployments/:uuid/data-boundary", requireAdmin, asyncHandler(async (req, res) => {
    const data = dataBoundarySchema.parse(req.body ?? {});
    let result;
    try {
      result = await assurance.setDataBoundary(req.params.uuid, data);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) {
      // The backend's own refusal, verbatim, so the operator sees why.
      return void res.status(result.status).json({ error: result.detail });
    }
    await storage.createActivityLog({
      action: "declared",
      entityType: "assurance_data_boundary",
      entityId: req.params.uuid,
      details: {
        allowedRegions: result.value.policy?.allowedRegions ?? [],
        trainingAllowed: result.value.policy?.trainingAllowed ?? false,
        violations: result.value.summary.violations,
      },
      ...actor(req),
    });
    res.json(result.value);
  }));

  const unknownPatchSchema = z
    .object({
      status: z.enum(["open", "investigating", "resolved", "accepted"]).optional(),
      deploymentImpact: z.enum(["low", "medium", "high"]).optional(),
      notes: z.string().max(2000).optional(),
      reviewBy: z.string().max(32).nullable().optional(),
    })
    .refine((v) => Object.keys(v).length > 0, { message: "name at least one field to change" });

  app.patch("/api/assurance/unknowns/:uuid", requireAdmin, asyncHandler(async (req, res) => {
    const data = unknownPatchSchema.parse(req.body);
    let result;
    try {
      result = await assurance.patchUnknown(req.params.uuid, data);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) {
      // The backend's own refusal, verbatim, so the operator sees why.
      return void res.status(result.status).json({ error: result.detail });
    }
    await storage.createActivityLog({
      action: "updated",
      entityType: "assurance_unknown",
      entityId: req.params.uuid,
      details: { status: result.unknown.status, deploymentImpact: result.unknown.deploymentImpact },
      ...actor(req),
    });
    res.json(result.unknown);
  }));

  // ==== ECONOMIC EXPOSURE (read-only; Athena-Backend's economics routes) ====
  //
  // The financial views read three documents of ONE scenario version -- its
  // report, its events (for their templates) and its remediation option's ROI --
  // each streamed through as the backend's bytes, unmodified. Reads only, behind
  // requireAuth; nothing totals scenarios, and nothing here is on a stop's path
  // (server/economics.ts).
  registerEconomicsRoutes(app);
  // The assurance records: what runs measured, and the lists fixed before they are answered
  // (server/assurance-records.ts). Reads as the person, under the read deadline above; its two
  // writes are an administrator's, here and there.
  app.get("/api/assurance/deployments/:uuid/measured-runs", measuredRunsHandler);
  app.get("/api/assurance/deployments/:uuid/fixed-lists", fixedListsHandler);
  app.get("/api/assurance/deployments/:uuid/fixed-lists/:list/answers", listAnswersHandler);
  app.post("/api/assurance/deployments/:uuid/acceptance-criteria", requireAdmin, writeCriteriaHandler);
  app.post("/api/assurance/deployments/:uuid/fixed-lists/:list/agreement", requireAdmin, agreeCriteriaHandler);
  app.get("/api/assurance/deployments/:uuid/outcome-measures", outcomeMeasuresHandler);
  // The records people act on (server/deployment-records.ts): read as the person, and three writes that are an administrator's, here and there.
  app.get("/api/assurance/deployments/:uuid/supplier-sheets", supplierSheetsHandler);
  app.get("/api/assurance/deployments/:uuid/fix-promises", fixPromisesHandler);
  app.get("/api/assurance/deployments/:uuid/fix-promises/:promise/looks", promiseLooksHandler);
  app.get("/api/assurance/deployments/:uuid/people-counts", peopleCountsHandler);
  app.get("/api/assurance/deployments/:uuid/copy-tables", copyTablesHandler);
  app.get("/api/assurance/deployments/:uuid/copy-tables/:table", copyTableHandler);
  app.get("/api/assurance/deployments/:uuid/failure-cards", failureCardsHandler);
  app.get("/api/assurance/deployments/:uuid/devices", devicesHandler);
  app.get("/api/assurance/deployments/:uuid/devices/:key/reports", deviceReportsHandler);
  app.post("/api/assurance/deployments/:uuid/fix-promises/:promise/looks", requireAdmin, writeLookHandler);
  app.post("/api/assurance/deployments/:uuid/failure-cards", requireAdmin, writeCardHandler);
  app.post("/api/assurance/deployments/:uuid/people-counts", requireAdmin, writeCountHandler);
  // What people state about losses, and what stands beside a loss figure (server/economics-stated.ts):
  // read and written as the person, and Athena-Backend says who may write and refuses in its own words.
  app.get("/api/assurance/deployments/:uuid/economics/tolerance", stated.toleranceHandler);
  app.get("/api/assurance/deployments/:uuid/economics/losses", stated.lossesHandler);
  app.get("/api/assurance/deployments/:uuid/economics/forecasts", stated.forecastsHandler);
  app.get("/api/assurance/deployments/:uuid/economics/exploited-holes", stated.exploitedHolesHandler);
  app.get("/api/assurance/deployments/:uuid/economics/provider-outages", stated.providerOutagesHandler);
  app.get("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/occurrence", stated.occurrenceHandler);
  app.get("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/frequency-evidence", stated.frequencyEvidenceHandler);
  app.get("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/exploited-holes", stated.scenarioHolesHandler);
  app.post("/api/assurance/deployments/:uuid/economics/tolerance", stated.writeLineHandler);
  app.post("/api/assurance/deployments/:uuid/economics/tolerance/:line/confirm", stated.confirmLineHandler);
  app.post("/api/assurance/deployments/:uuid/economics/losses", stated.writeLossHandler);
  app.post("/api/assurance/deployments/:uuid/economics/losses/:entry/confirm", stated.confirmLossHandler);
  app.post("/api/assurance/deployments/:uuid/economics/forecasts", stated.writeForecastHandler);
  app.post("/api/assurance/deployments/:uuid/economics/forecasts/:forecast/complete", stated.completePeriodHandler);
  app.post("/api/assurance/deployments/:uuid/economics/forecasts/complete/:statement/confirm", stated.confirmPeriodHandler);
  // What to do about a loss: repairs, insurance, one provider, the dates ahead.
  app.get("/api/assurance/deployments/:uuid/economics/repairs", stated.repairListsHandler);
  app.get("/api/assurance/deployments/:uuid/economics/insurance-check", stated.insuranceCheckHandler);
  app.get("/api/assurance/deployments/:uuid/economics/insurance-watch", stated.insuranceWatchHandler);
  app.get("/api/assurance/deployments/:uuid/economics/provider-concentration", stated.providerConcentrationHandler);
  app.get("/api/assurance/deployments/:uuid/economics/duties", stated.dutiesHandler);
  app.get("/api/assurance/deployments/:uuid/economics/dates-ahead", stated.datesAheadHandler);
  app.post("/api/assurance/deployments/:uuid/economics/repairs", stated.writeRepairsHandler);
  app.post("/api/assurance/deployments/:uuid/economics/repairs/:list/best", stated.bestRepairsHandler);
  // What Athena-Backend works out when it is asked (server/economics-answers.ts). A POST to changes or
  // paths is the same read with more time, at a person's press.
  app.get("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/changes", answers.changesHandler);
  app.post("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/changes", answers.changesLongerHandler);
  app.get("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/changes/page", answers.changesPageHandler);
  app.get("/api/assurance/deployments/:uuid/economics/paths", answers.pathsHandler);
  app.post("/api/assurance/deployments/:uuid/economics/paths", answers.pathsLongerHandler);
  app.post("/api/assurance/deployments/:uuid/economics/measure-next", answers.measureNextHandler);
  app.get("/api/assurance/deployments/:uuid/economics/concerns", answers.concernsHandler);
  app.get("/api/assurance/deployments/:uuid/economics/company", answers.companyHandler);
  app.post("/api/assurance/deployments/:uuid/economics/company", answers.writeCompanyHandler);
  app.post("/api/assurance/deployments/:uuid/economics/company/:total/confirm", answers.confirmCompanyHandler);
  app.get("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/learning", answers.learningHandler);
  app.post("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/learning", answers.writeLearningHandler);
  app.get("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/together", answers.togetherHandler);
  app.post("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/together", answers.writeTogetherHandler);
  app.get("/api/assurance/deployments/:uuid/economics/reports/:name", answers.reportHandler);
  app.get("/api/assurance/deployments/:uuid/economics/reports/:name/page", answers.reportPageHandler);
  // A first answer without an expert, and the values from outside (server/economics-first.ts).
  app.get("/api/assurance/deployments/:uuid/economics/money-places", first.moneyPlacesHandler);
  app.post("/api/assurance/deployments/:uuid/economics/money-places", first.decidePlaceHandler);
  // The ways software can send money (server/money-ways.ts). Nothing here sends or holds a payment.
  app.get("/api/assurance/deployments/:uuid/money-ways", moneyWaysHandler);
  app.post("/api/assurance/deployments/:uuid/money-ways", writeMoneyWayHandler);
  app.get("/api/assurance/deployments/:uuid/economics/guided", first.guidedHandler);
  app.post("/api/assurance/deployments/:uuid/economics/guided", first.beginGuidedHandler);
  app.get("/api/assurance/deployments/:uuid/economics/guided/:guide", first.guidedRoundHandler);
  app.post("/api/assurance/deployments/:uuid/economics/guided/:guide/answers", first.answerGuidedHandler);
  app.post("/api/assurance/deployments/:uuid/economics/guided/:guide/confirm", first.confirmGuidedHandler);
  app.post("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/simulate", first.runScenarioHandler);
  app.get("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/outside-values", first.outsideValuesHandler);
  app.post("/api/assurance/deployments/:uuid/economics/scenarios/:scenario/outside-values/worth", first.outsideWorthHandler);
  app.get("/api/assurance/economics/range-practice", first.rangePracticeHandler);
  app.post("/api/assurance/economics/range-practice", first.practiseHandler);
  app.get("/api/assurance/economics/starting-values", first.startingValuesHandler);
  // Losses of others and the reading desk are the installation's: their acts take an administrator, here and there.
  app.get("/api/assurance/economics/incidents", stated.incidentsHandler);
  app.get("/api/assurance/economics/incidents/use", stated.incidentUseHandler);
  app.get("/api/assurance/economics/watches", stated.watchesHandler);
  app.post("/api/assurance/economics/incidents/reports/:report/accept", requireAdmin, stated.acceptIncidentHandler);
  app.get("/api/assurance/economics/reading/sources", stated.readingSourcesHandler);
  app.get("/api/assurance/economics/reading/rounds", stated.readingRoundsHandler);
  app.post("/api/assurance/economics/reading/sources/:key/licence-reviews", requireAdmin, stated.reviewLicenceHandler);
  app.post("/api/assurance/economics/reading/sources/:key/switch", requireAdmin, stated.switchSourceHandler);
  // The gateway's blocking: how it stands, and off, which is a stop (server/gateway.ts).
  app.get("/api/assurance/gateway", gatewayHandler);
  app.post("/api/assurance/gateway/watch", requireAdmin, gatewayWatchHandler);
  app.get("/api/assurance/deployments/:uuid/watched", watchedHandler);
  app.get("/api/assurance/deployments/:uuid/outside-reports", outsideReportsHandler);
  app.get("/api/assurance/deployments/:uuid/outside-reports/:report", outsideReportHandler);
  // The plan of a repair, what was tried after it, and which stages of each running copy were looked at
  // (server/repairs.ts): read and written as the person, and Athena-Backend says who may write and refuses in its own words.
  app.get("/api/assurance/deployments/:uuid/repair-plans", repairPlansHandler);
  app.get("/api/assurance/deployments/:uuid/repair-plans/:plan/text", repairPlanTextHandler);
  app.get("/api/assurance/deployments/:uuid/repair-tries", repairTriesHandler);
  app.get("/api/assurance/deployments/:uuid/stage-coverage", stageCoverageHandler);
  app.post("/api/assurance/deployments/:uuid/repair-plans", writePlanHandler);
  app.post("/api/assurance/deployments/:uuid/repair-plans/:plan/acts", writePlanActHandler);
  // An incident's way back to service, and the retests that are owed (server/recoveries.ts): as above.
  app.get("/api/assurance/deployments/:uuid/recoveries", recoveriesHandler);
  app.get("/api/assurance/deployments/:uuid/recoveries/:finding/text", recoveryTextHandler);
  app.get("/api/assurance/deployments/:uuid/result-parts", resultPartsHandler);
  app.post("/api/assurance/deployments/:uuid/recoveries", writeWordHandler);
  app.post("/api/assurance/deployments/:uuid/recoveries/:finding/acts", writeRecoveryActHandler);
  app.post("/api/assurance/deployments/:uuid/result-parts/owners", writeRetestOwnerHandler);

  // Incidents in our own products, who was behind one, the connections into a deployment, and what the gateway
  // does with each route when it gets no answer (server/own-incidents.ts): read and written as the person.
  app.get("/api/assurance/gateway/routes", ownIncidents.gatewayRoutesHandler);
  app.post("/api/assurance/gateway/routes", ownIncidents.chooseRouteHandler);
  app.get("/api/assurance/deployments/:uuid/own-incidents", ownIncidents.ownIncidentsHandler);
  app.get("/api/assurance/deployments/:uuid/own-incidents/:incident/text", ownIncidents.ownIncidentTextHandler);
  app.post("/api/assurance/deployments/:uuid/own-incidents", ownIncidents.writeOwnIncidentHandler);
  app.get("/api/assurance/deployments/:uuid/attributions", ownIncidents.attributionsHandler);
  app.post("/api/assurance/deployments/:uuid/attributions", ownIncidents.writeAttributionHandler);
  app.post("/api/assurance/deployments/:uuid/attributions/yes", ownIncidents.sayYesHandler);
  app.get("/api/assurance/deployments/:uuid/connections", ownIncidents.connectionsHandler);
  // What is read once something has happened (server/incident-questions.ts). No key is turned off here.
  app.get("/api/assurance/deployments/:uuid/incident-records", incidentQuestions.incidentRecordsHandler);
  app.post("/api/assurance/deployments/:uuid/incident-records", incidentQuestions.writeIncidentRecordHandler);
  app.get("/api/assurance/deployments/:uuid/incident-keys", incidentQuestions.incidentKeysHandler);
  app.get("/api/assurance/deployments/:uuid/dependents", incidentQuestions.dependentsHandler);
  app.get("/api/assurance/deployments/:uuid/dependents/:ref/text", incidentQuestions.dependentsTextHandler);
  app.post("/api/assurance/deployments/:uuid/dependents", incidentQuestions.writeDependentsHandler);
  app.get("/api/assurance/deployments/:uuid/repair-objects", incidentQuestions.repairObjectsHandler);
  app.get("/api/assurance/deployments/:uuid/advisory-updates", incidentQuestions.advisoryUpdatesHandler);
  app.get("/api/assurance/deployments/:uuid/outages", incidentQuestions.outagesHandler);
  app.post("/api/assurance/deployments/:uuid/outages", requireAdmin, ownOrders.writeOutageHandler);
  // An outage in the customer's own counted orders, and the defenses figure by figure (server/own-orders.ts).
  app.get("/api/assurance/deployments/:uuid/outages/:outage/orders", ownOrders.ordersHandler);
  app.post("/api/assurance/deployments/:uuid/outages/:outage/orders", requireAdmin, ownOrders.handInOrdersHandler);
  app.get("/api/assurance/deployments/:uuid/defense-numbers", ownOrders.defenseNumbersHandler);
  app.get("/api/orders-sample", requireAuth, ownOrders.ordersSampleHandler);
  // Who can read what an AI was asked, from the lists a customer handed in (server/trace-stores.ts).
  app.get("/api/assurance/deployments/:uuid/trace-stores", traceStores.storesHandler);
  app.get("/api/assurance/deployments/:uuid/trace-stores/:store", traceStores.storeRowsHandler);
  app.post("/api/assurance/deployments/:uuid/trace-stores", requireAdmin, traceStores.handInStoreHandler);
  app.post("/api/assurance/deployments/:uuid/trace-store-findings", requireAdmin, traceStores.makeFindingsHandler);
  app.get("/api/traces-sample", requireAuth, traceStores.traceSampleHandler);
  // The package on one workflow, and the agreement a test runs under (server/workflow-packages.ts).
  app.get("/api/assurance/deployments/:uuid/workflow-packages", workflowPackages.packagesHandler);
  app.get("/api/assurance/deployments/:uuid/workflow-packages/:package", workflowPackages.packageHandler);
  app.get("/api/assurance/deployments/:uuid/workflow-packages/:package/file", workflowPackages.packageFileHandler);
  app.get("/api/assurance/deployments/:uuid/workflow-packages/:package/page", workflowPackages.packagePageHandler);
  app.post("/api/assurance/deployments/:uuid/workflow-packages", requireAdmin, workflowPackages.makePackageHandler);
  app.get("/api/assurance/deployments/:uuid/agreement", workflowPackages.agreementHandler);
  app.post("/api/assurance/deployments/:uuid/agreement", requireAdmin, workflowPackages.writeAgreementHandler);
  app.get("/api/assurance/deployments/:uuid/crossovers", workflowPackages.crossoversHandler);
  app.get("/api/assurance/deployments/:uuid/crossovers/:crossover", workflowPackages.crossoverHandler);
  app.get("/api/assurance/agreements", requireAdmin, workflowPackages.agreementsHandler);
  // The last hours of every deployment, for the start page (server/last-hours.ts).
  app.get("/api/assurance/last-hours", lastHoursHandler);
  // Where data may go, and the laws this deployment is bound by (server/where-data-goes.ts).
  app.get("/api/assurance/deployments/:uuid/data-destinations", whereDataGoes.destinationsHandler);
  app.post("/api/assurance/deployments/:uuid/data-destinations", requireAdmin, whereDataGoes.writeDestinationsHandler);
  app.get("/api/assurance/deployments/:uuid/legal-obligations", whereDataGoes.obligationsHandler);
  app.get("/api/assurance/deployments/:uuid/legal-obligations/:obligation", whereDataGoes.obligationHandler);
  app.post("/api/assurance/deployments/:uuid/legal-obligations/:obligation/supersede", requireAdmin, whereDataGoes.supersedeObligationHandler);
  // What Athena and Achilles hand each other (server/handovers.ts): read and stepped as the person; Athena-Backend says who may.
  app.get("/api/assurance/deployments/:uuid/achilles-scan-results", handovers.signedResultsHandler);
  app.get("/api/assurance/deployments/:uuid/handovers", handovers.listHandler);
  // What was learned from them (server/learned.ts), before the routes that take any word as a weak spot.
  app.get("/api/assurance/learned", learned.lessonsHandler);
  app.post("/api/assurance/learned/:step", learned.noteHandler);
  app.get("/api/assurance/deployments/:uuid/handovers/learned", learned.ofTheSystemHandler);
  app.get("/api/assurance/deployments/:uuid/handovers/proposed", learned.proposedHandler);
  app.post("/api/assurance/deployments/:uuid/handovers/learned/:step", learned.yesHandler);
  app.get("/api/assurance/deployments/:uuid/handovers/offers", handovers.offersHandler);
  app.get("/api/assurance/deployments/:uuid/handovers/:handover", handovers.handoverHandler);
  app.get("/api/assurance/deployments/:uuid/handovers/:handover/words", handovers.wordsHandler);
  app.post("/api/assurance/deployments/:uuid/handovers/drafts", handovers.draftHandler);
  app.post("/api/assurance/deployments/:uuid/handovers/:handover/:step", handovers.stepHandler);

  // ==== ATHENA-BACKEND'S HEALTH (read-only; athena-backend #217, #226) ====
  //
  // The console's health strip: the backend's /api/health/ as last read, answered
  // at once and never waited on, read in the background with one total deadline
  // and back-off on failure. On no stop's path (server/backend-health.ts).
  registerBackendHealthRoutes(app);

  // ==== THE OTHER TWO PRODUCTS: their stops (server/product-stops.ts), and where their own consoles are ====
  /**
   * Every scan and retest this server knows of, for the one press that stops them all (POST /api/scans/stop-all).
   *
   * SAFETY: from memory alone, and each stop is the one its own Stop sends (sendAbort). Whoever is signed in may
   * stop any scan, so each is theirs to stop here; a retest keeps the rule of its own Stop: an administrator, or
   * its owner, and before the retests on record were read anybody signed in. What is not reached is said.
   */
  const recordedRun = (test: Test, runId: string): RunToStop => {
    const target = (test.findings as { target?: unknown } | null)?.target;
    return { runId, testId: test.id, target: typeof target === "string" ? target : null, retest: false };
  };
  /** What the engine last answered to a stop of each, until it is written down. */
  const answeredRuns = new Map<string, { outcome: StopOutcome; kept: KeptOutcome }>();
  /** The recorded scans, from memory; read once where this server has not since it started: a stop owed from before is sent first, and what its answer means is read with them. */
  let reading: Promise<Test[]> | null = null;
  const recordedTests = (): Promise<Test[]> => {
    const held = storage.peekAllTests();
    if (held !== null) return Promise.resolve(held);
    return reading ??= patiently(storage.getAllTests()).finally(() => { reading = null; });
  };
  const backendAsked = new Set<string>();
  /** What Athena-Backend answered to its own stop, sent again: until it is written down, by its scan. */
  const answeredAtBackend = new Map<string, backendScans.MirrorOutcome>();
  /** The same of an engagement's withdrawal, by its id. */
  const withdrawn = new Map<number, backendScans.MirrorOutcome>();
  const SENT_TO_IT_AGAIN = "Athena-Backend's own Stop, sent again by the Athena dashboard because no answer had come";
  const ownRuns: OwnRuns = {
    running(req) {
      const me = sessionUser(req) ?? req.apiKeyHolder ?? (req.currentUser ? { id: req.currentUser.id, role: req.currentUser.role } : null);
      const mine = (one: { requestedBy: string | null; testId: string }) => me !== null &&
        (me.role === "admin" || one.requestedBy === me.id || storage.peekTest(one.testId)?.executedBy === me.id || !watcher.resumeState().loaded);
      const retestsKnown = [...watcher.running().map((one) => ({ runId: one.engineRunId, testId: one.testId, requestedBy: one.requestedBy })), ...sweptUnreadRunHandles()];
      const theirs = retestsKnown.filter((one) => !mine(one)).length;
      const tests = storage.peekAllTests();
      const runs = [...runningScansOf(tests ?? []).map(({ test, runId }) => recordedRun(test, runId)),
        ...retestsKnown.filter(mine).map(({ runId, testId }): RunToStop => ({ runId, testId, target: null, retest: true }))];
      const starting = startsInFlight.size;
      return {
        runs: runs.filter((one, at) => runs.findIndex(({ runId }) => runId === one.runId) === at),
        left: [
          ...(tests === null ? ["This server has not read its recorded scans since it started. Each is sent its stop as soon as they are read."] : []),
          ...(starting > 0 ? [`${starting} ${starting === 1 ? "is" : "are"} being started right now and cannot be stopped yet: press again in a moment.`] : []),
          ...(theirs > 0 ? [`${theirs} ${theirs === 1 ? "retest" : "retests"} of other people ${theirs === 1 ? "was" : "were"} not stopped: only an administrator, or whoever started one, can.`] : []),
        ],
        later: tests !== null ? null : patiently(storage.getAllTests()).then((rows) => runningScansOf(rows).map(({ test, runId }) => recordedRun(test, runId))),
      };
    },
    byId(runId) {
      const test = storage.peekAllTests()?.find((one) => stopIdOf(one) === runId);
      return test !== undefined ? recordedRun(test, runId) : { runId, testId: watcher.peek(runId)?.testId ?? null, target: null, retest: watcher.peek(runId) !== undefined };
    },
    byBackendScan(backendScanId) {
      return backendRunOf(storage.peekAllTests()?.find((one) => backendScanIdOf(one.findings) === backendScanId), backendScanId);
    },
    gone: (run) => {
      const testId = run.about?.testId ?? null;
      return testId !== null && storage.peekAllTests() !== null && storage.peekTest(testId) === undefined;
    },
    async send(run) {
      if (run.engagementId !== undefined) {
        const mirror = await backendScans.withdrawEngagement(run.engagementId, "completed");
        if (mirror.mirrored || mirror.refused) withdrawn.set(run.engagementId, mirror);
        return keptOfWithdrawal(mirror);
      }
      if (run.backendScanId !== undefined) {
        const mirror = await backendScans.mirrorStop(run.backendScanId, SENT_TO_IT_AGAIN);
        const kept = keptOfMirror(mirror);
        if (kept.state !== "not_known") answeredAtBackend.set(run.backendScanId, mirror);
        if (storage.peekAllTests() === null) void recordedTests().catch(() => undefined);
        const status = run.testId === null ? undefined : storage.peekTest(run.testId)?.status;
        return kept.state !== "not_known" || status === undefined || !FINISHED_RUN_STATES.has(status) || status === NOT_KNOWN_STATUS ? kept
          : { state: "taken", since: null, count: null, notes: [`It never answered, and the scan's record says that it has ended (${status}).`] };
      }
      const sent = await sendAbort(run.runId);
      const watch = watcher.peek(run.runId);
      const of = run.testId === null || run.retest ? undefined : storage.peekTest(run.testId);
      // The row of this very run: one that has another run by now says nothing of it.
      const test = of !== undefined && stopIdOf(of) === run.runId ? of : undefined;
      const outcome = run.about !== undefined && test === undefined ? readAs(run.about, sent)
        : run.retest && watch === undefined ? namedByUnreadAnswer(sent) : test !== undefined ? scanStopOutcome(test.findings, sent) : sent;
      if (run.retest) noteHandleStop(run.runId, namedByUnreadAnswer(outcome));
      const settled = (said: StopOutcome, kept: KeptOutcome): KeptOutcome => { answeredRuns.set(run.runId, { outcome: said, kept }); return kept; };
      if (sent.unknownRun === true && run.testId === null && watch === undefined && run.about === undefined) {
        // Whether that is an end depends on the record of the run, which a server that has just started has not read yet.
        if (storage.peekAllTests() === null || !watcher.resumeState().loaded) {
          void recordedTests().catch(() => undefined);
          return settled(outcome, { state: "not_known", why: "the engine does not know this run, and this server has not read yet what is on record of it" });
        }
        const unrecorded: StopOutcome = { stopped: false, unknownRun: true, namedOnly: true, detail: UNKNOWN_AND_UNRECORDED };
        return settled(unrecorded, keptOfStop(unrecorded, run.runId));
      }
      return settled(outcome, keptOfStop(outcome, run.runId, test, watch));
    },
    whyNot(run) {
      const there = run.backendScanId !== undefined || run.engagementId !== undefined;
      if (there && !assurance.isConfigured()) return "this console has no address of Athena-Backend";
      if (!there && !engine.isConfigured()) return "this console has no engine to send it to";
      // SAFETY: with no row here to look at, it goes to the one it was meant for and to no other.
      const at = run.about?.at ?? null;
      if (at === null || at === (there ? backendMark() : engine.addressMark())) return null;
      return `the address of ${there ? "Athena-Backend" : "the engine"} was changed since, and this stop goes only to the one ${there ? "it was sent to" : "the run was at"}`;
    },
    pressed(runs, { userId, ipAddress }) {
      const tests = runs.map((one) => (one.retest || one.testId === null ? undefined : storage.peekTest(one.testId))).filter((one): one is Test => one !== undefined);
      tests.push(...unnamedAtBackend(storage.peekAllTests() ?? []));
      for (const { id } of tests) backendAsked.delete(id);
      askTheBackendToo({ userId, ipAddress }, tests, backendAsked, "stop");
    },
    async noted(run, { userId, ipAddress }, again) {
      if (run.engagementId !== undefined) {
        const mirror = withdrawn.get(run.engagementId);
        withdrawn.delete(run.engagementId);
        if (mirror === undefined) return;
        await storage.createActivityLog({
          action: mirror.mirrored ? "backend_engagement_withdrawn" : "backend_engagement_not_withdrawn", entityType: "engagement", entityId: String(run.engagementId),
          details: { backendEngagementId: run.engagementId, via: mirror.via, note: "sent again until it was answered", ...(mirror.detail ? { detail: mirror.detail } : {}) }, userId, ipAddress,
        }).catch((cause: unknown) => console.error(logLine(`[clients] the withdrawal of engagement #${run.engagementId} could not be logged: ${causeOf(cause)}`)));
        return;
      }
      if (run.backendScanId !== undefined) {
        const mirror = answeredAtBackend.get(run.backendScanId);
        answeredAtBackend.delete(run.backendScanId);
        // Without one its first send was answered late, and has written that down itself.
        if (mirror === undefined) return;
        const testId = run.testId ?? (await recordedTests().catch(() => [])).find((one) => backendScanIdOf(one.findings) === run.backendScanId)?.id;
        if (testId !== undefined) {
          await recordBackendStop({ userId, ipAddress }, { id: testId }, run.backendScanId, SENT_TO_IT_AGAIN, "sent_again", mirror, readingOfMirror(mirror));
        }
        return;
      }
      const last = answeredRuns.get(run.runId);
      answeredRuns.delete(run.runId);
      // The same: the route that sent it first was answered late, and writes that down.
      if (again && (last === undefined || last.kept.state === "not_known")) return;
      const outcome: StopOutcome = last?.outcome ?? { stopped: false, detail: "no answer came in time, and it is sent again" };
      const who = { userId, ipAddress };
      const note = again ? ["sent again until it was answered", ...(last?.kept.state === "taken" ? last.kept.notes : [])].join(". ") : "with the stop of every scan";
      const testId = run.testId ?? (await recordedTests().catch(() => [])).find((one) => stopIdOf(one) === run.runId)?.id ?? null;
      void writeStopRecord(who, { ...run, testId }, run.retest ? "retest_stop" : "stop", outcome, note)
        .then((failed) => { if (failed) console.error(logLine(`[abort] ${failed}`)); });
      if (run.retest) {
        if (outcome.stopped) void (outcome.answerUnread ? watcher.stopSentUnread(run.runId) : watcher.stopAccepted(run.runId)).then((failed) => { if (failed) console.error(logLine(`[retest] ${failed}`)); });
        return;
      }
      const test = testId === null ? undefined : storage.peekTest(testId);
      if (test !== undefined && !backendAsked.has(test.id) && stoppedAtBackendToo(test.findings) === null) void mirrorStopToBackend(who, test, outcome, "stop");
    },
  };
  registerProductStops(app, ownRuns);
  registerOtherConsoles(app);

  // ==== REMEDIATION WORKFLOW (Phase 2.3; admin-only writes) ====
  //
  // A finding's remediation workflow is the human process of getting it fixed:
  // who owns it and where it is in the six-state pipeline. Moving the state and
  // (re)assigning it mutate the record, so both are admin-only here and on the
  // control plane; a non-admin gets a clean 403 at the front door. A workflow
  // move never touches the finding's security status or the deployment's
  // decision. The backend refuses an illegal transition or an unknown user with
  // a 400, returned verbatim so the operator sees why rather than a bare 503.

  // Mirrors assurance/models.py; kept in lockstep so the console never offers a
  // state the backend will reject.
  const REMEDIATION_STATES = [
    "new",
    "triaged",
    "in_progress",
    "in_review",
    "resolved",
    "wont_fix",
  ] as const;

  const remediationTransitionSchema = z.object({
    toState: z.enum(REMEDIATION_STATES),
    note: z.string().max(2000).optional(),
  });

  app.post(
    "/api/assurance/findings/:uuid/remediation/transition",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const data = remediationTransitionSchema.parse(req.body ?? {});
      let result;
      try {
        result = await assurance.remediationTransition(req.params.uuid, data.toState, data.note);
      } catch (cause) {
        if (assuranceUnavailable(res, cause)) return;
        throw cause;
      }
      if (!result.ok) {
        // The backend's own refusal (an illegal transition is a 400), verbatim,
        // so the operator sees why the move did not take.
        return void res.status(result.status).json({ error: result.detail });
      }
      await storage.createActivityLog({
        action: "remediation_transitioned",
        entityType: "assurance_finding",
        entityId: req.params.uuid,
        details: { toState: result.value.state },
        ...actor(req),
      });
      res.json(result.value);
    }),
  );

  const remediationAssignSchema = z.object({
    // null clears the assignee; a non-empty username assigns it. The backend
    // refuses an unknown user with a 400.
    assignee: z.string().trim().min(1).max(150).nullable(),
    note: z.string().max(2000).optional(),
  });

  app.post(
    "/api/assurance/findings/:uuid/remediation/assign",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const data = remediationAssignSchema.parse(req.body ?? {});
      let result;
      try {
        result = await assurance.remediationAssign(req.params.uuid, data.assignee, data.note);
      } catch (cause) {
        if (assuranceUnavailable(res, cause)) return;
        throw cause;
      }
      if (!result.ok) {
        // The backend's own refusal (an unknown user is a 400), verbatim.
        return void res.status(result.status).json({ error: result.detail });
      }
      await storage.createActivityLog({
        action: "remediation_assigned",
        entityType: "assurance_finding",
        entityId: req.params.uuid,
        details: { assignee: result.value.assignee },
        ...actor(req),
      });
      res.json(result.value);
    }),
  );

  // The users a remediation assignment may target, for a picker instead of
  // free-text entry (Phase 2.3). Admin-only — the SAME guard as the assign route
  // above — since it enumerates operator accounts. The backend scopes this to
  // active users only, exactly the set the assign route accepts. A backend
  // refusal (403/404) is passed back verbatim.
  app.get(
    "/api/assurance/findings/:uuid/assignable",
    requireAdmin,
    asyncHandler(async (req, res) => {
      let result;
      try {
        result = await assurance.getAssignable(req.params.uuid);
      } catch (cause) {
        if (assuranceUnavailable(res, cause)) return;
        throw cause;
      }
      if (!result.ok) {
        return void res.status(result.status).json({ error: result.detail });
      }
      res.json(result.value);
    }),
  );

  // ==== PROVIDER ASSURANCE PROFILE (admin-only writes) ====
  //
  // A provider's profile is declared, not measured, so a human records it: an
  // admin registers a provider a deployment relies on and records each graded
  // fact (region, retention, logging, training) with the evidence class that is
  // honest for it. Reads are open (above); every write is admin-only here and on
  // the control plane, and a backend refusal (a duplicate field, a validation
  // error) is returned verbatim so the operator sees why.

  // Mirrors assurance/models.py; kept in lockstep so the console never offers a
  // choice the backend will reject.
  const EVIDENCE_CLASSES = [
    "technically_verified",
    "configuration_verified",
    "document_supported",
    "contractually_stated",
    "vendor_asserted",
    "partially_verified",
    "unknown",
    "not_documented",
  ] as const;
  const ASSERTION_FIELDS = [
    "region",
    "data_retention",
    "logging",
    "trains_on_data",
    "subprocessors",
    "certifications",
    "dpa",
  ] as const;
  const ASSERTION_SOURCES = ["vendor_doc", "contract", "self_declared", "measured"] as const;
  const PROVIDER_KINDS = [
    "model_provider",
    "gateway",
    "embedding",
    "vector_db",
    "observability",
    "cloud",
    "other",
  ] as const;

  const providerCreateSchema = z.object({
    name: z.string().trim().min(1).max(200),
    kind: z.enum(PROVIDER_KINDS),
  });

  app.post("/api/assurance/providers", requireAdmin, asyncHandler(async (req, res) => {
    const input = providerCreateSchema.parse(req.body);
    let result;
    try {
      result = await assurance.createProvider(input);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "created",
      entityType: "assurance_provider",
      entityId: result.value.uuid,
      details: { name: result.value.name, kind: result.value.kind },
      ...actor(req),
    });
    res.status(201).json(result.value);
  }));

  // Edit a provider's declared identity in place. Admin-only here and on the
  // control plane (Django ProviderViewSet.update). At least one editable field
  // must be named. There is deliberately no DELETE counterpart: the Django
  // ProviderViewSet exposes no destroy (a provider is a global registry other
  // records point at), so a remove route could only ever answer 405.
  const providerPatchSchema = z
    .object({
      name: z.string().trim().min(1).max(200).optional(),
      kind: z.enum(PROVIDER_KINDS).optional(),
      region: z.string().max(200).optional(),
      notes: z.string().max(4000).optional(),
    })
    .refine((v) => Object.keys(v).length > 0, { message: "name at least one field to change" });

  app.patch("/api/assurance/providers/:uuid", requireAdmin, asyncHandler(async (req, res) => {
    const patch = providerPatchSchema.parse(req.body);
    let result;
    try {
      result = await assurance.updateProvider(req.params.uuid, patch);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "updated",
      entityType: "assurance_provider",
      entityId: req.params.uuid,
      details: { name: result.value.name, kind: result.value.kind },
      ...actor(req),
    });
    res.json(result.value);
  }));

  const assertionCreateSchema = z.object({
    provider: z.string().trim().min(1),
    field: z.enum(ASSERTION_FIELDS),
    value: z.string().max(4000).optional().default(""),
    evidenceClass: z.enum(EVIDENCE_CLASSES).optional(),
    source: z.enum(ASSERTION_SOURCES).optional(),
    notes: z.string().max(4000).optional(),
  });

  app.post("/api/assurance/provider-assertions", requireAdmin, asyncHandler(async (req, res) => {
    const input = assertionCreateSchema.parse(req.body);
    let result;
    try {
      result = await assurance.createProviderAssertion(input);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "created",
      entityType: "assurance_provider_assertion",
      entityId: result.value.uuid,
      details: { provider: input.provider, field: result.value.field, evidenceClass: result.value.evidenceClass },
      ...actor(req),
    });
    res.status(201).json(result.value);
  }));

  const assertionPatchSchema = z
    .object({
      value: z.string().max(4000).optional(),
      evidenceClass: z.enum(EVIDENCE_CLASSES).optional(),
      source: z.enum(ASSERTION_SOURCES).optional(),
      notes: z.string().max(4000).optional(),
    })
    .refine((v) => Object.keys(v).length > 0, { message: "name at least one field to change" });

  app.patch("/api/assurance/provider-assertions/:uuid", requireAdmin, asyncHandler(async (req, res) => {
    const patch = assertionPatchSchema.parse(req.body);
    let result;
    try {
      result = await assurance.updateProviderAssertion(req.params.uuid, patch);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "updated",
      entityType: "assurance_provider_assertion",
      entityId: req.params.uuid,
      details: { field: result.value.field, evidenceClass: result.value.evidenceClass },
      ...actor(req),
    });
    res.json(result.value);
  }));

  app.delete("/api/assurance/provider-assertions/:uuid", requireAdmin, asyncHandler(async (req, res) => {
    let result;
    try {
      result = await assurance.deleteProviderAssertion(req.params.uuid);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "deleted",
      entityType: "assurance_provider_assertion",
      entityId: req.params.uuid,
      details: {},
      ...actor(req),
    });
    res.status(204).end();
  }));

  // ==== CONTINUOUS ASSURANCE LOOP (SPINE Phases 1–3) ====
  //
  // The system of record's continuous-assurance capabilities, surfaced end-to-
  // end: the assurance claims register and its lifecycle, declared-vs-observed
  // BOM drift and the declared-architecture baseline it compares against, the
  // decision-support and revalidation views, the retest-obligation register,
  // the invalidation engine, the operational-risk register, per-finding incident
  // packs, and the outbound connectors. Reads stay open to any signed-in operator
  // (behind the `/api` requireAuth guard above); every write is admin-only here
  // and on the control plane, so a non-admin gets a clean 403 at the front door.
  // A backend refusal (a 400/403/404/409 that carries meaning — an illegal claim
  // transition, an unknown connector, a validation error) is returned verbatim so
  // the operator sees why, rather than a bare 503.

  // The assurance claims register (SPINE): the version-bound, falsifiable claims
  // derived from the assessments, each at its honest status and weakest-evidence
  // strength. A read, behind requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/claims", asyncHandler(async (req, res) => {
    try {
      sendList(
        res,
        await assurance.listClaims({
          deployment: qp(req, "deployment"),
          claimType: qp(req, "claimType"),
          status: qp(req, "status"),
          all: qp(req, "all"),
        }),
      );
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // One claim's attributed lifecycle history (SPINE): every status change, who
  // made it, from where to where, and why. A read, behind requireAuth.
  app.get("/api/assurance/claims/:uuid/events", asyncHandler(async (req, res) => {
    try {
      sendList(res, await assurance.claimEvents(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // A deployment's CURRENT assurance claims (SPINE Phase 1): only the current
  // version of each claim. A read, behind requireAuth like the rest.
  app.get("/api/assurance/deployments/:uuid/assurance-claims", asyncHandler(async (req, res) => {
    try {
      sendList(res, await assurance.deploymentClaims(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // A deployment's declared-vs-observed AI-BOM drift (SPINE Stage 3): the shadow
  // components/providers and the declared components no longer observed. Without a
  // declared baseline there is no drift to compute, and that is surfaced rather
  // than read as a clean bill of materials. A read, behind requireAuth.
  // The Coverage Manifest: what was assessed and what was not, on both axes --
  // breadth over the inventory (expected/observed/assessed) and depth over the
  // question set (which checks the latest scan ran). Neither implies the other,
  // and an absent check axis reaches the client as `reported: false` rather than
  // as a complete one. A read, behind requireAuth.
  app.get("/api/assurance/deployments/:uuid/coverage-manifest", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.coverageManifest(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/deployments/:uuid/bom-drift", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.bomDrift(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // A deployment's declared architecture plus its live drift (SPINE Stage 3): the
  // admin-editable baseline BOM drift compares against. A read, behind requireAuth.
  app.get("/api/assurance/deployments/:uuid/declared-architecture", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.declaredArchitecture(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // A deployment's six-state decision WITH why (SPINE Stage 1C): the finding-based
  // signal, the claim cap, and exactly which current claims support or undermine
  // it. A READY decision stands only while its supporting claims stay current; an
  // unassessed deployment reads null, never ready. A read, behind requireAuth.
  app.get("/api/assurance/deployments/:uuid/decision-support", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.decisionSupport(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The authority screens (client/src/pages/Authority.tsx): a deployment's approved
  // workflows -- the tools each approval binds, the contract each was approved
  // under against the one in force -- and its recorded authority chains, every hop
  // with its verdict, beside the effects the approvals cover. Reads, as the person,
  // behind requireAuth like the rest. The backend routes also take a write (a PUT of
  // the approved set, a POST of chains); neither is relayed: these are GETs only.
  app.get("/api/assurance/deployments/:uuid/approved-workflows", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.approvedWorkflows(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/deployments/:uuid/authority-chains", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.authorityChains(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The reach map's reads (server/reach-history.ts): the edges in force at an
  // instant, one edge's recorded changes, and one recorded chain. GETs only, as the
  // person, under the read deadline; a backend that does not serve them is said so.
  const reach = reachHistoryHandlers(assuranceUnavailable);
  app.get("/api/assurance/deployments/:uuid/edge-history", reach.edgeHistoryRead);
  app.get("/api/assurance/deployments/:uuid/edge-history/changes", reach.edgeChangesRead);
  app.get("/api/assurance/deployments/:uuid/authority-chains/:chain", reach.chainRead);

  // What a reader is shown of each observed effect's record (Athena-Backend #234
  // `effect_reading`): its tool binding, its execution and what is keyed. A GET, as
  // the person, under the read deadline like every assurance read; the backend
  // route's POST (which appends outcomes) is never relayed. No keyed value is passed
  // on (server/assurance.ts chainOutcomes). Nothing waits on it.
  //
  // ONE PAGE per request (Athena-Backend #241): the first with no parameter, a later
  // one with `?before=<the next of the page before>`. This server adds the filter
  // (`recorded_as=observed_effect`) itself, on every page, and sends the backend
  // nothing else. `before` is checked here first for its shape alone -- given once, not
  // empty, no longer than a cursor is -- and any other parameter is refused here, as the
  // backend refuses it: `?offset=100` is never answered with the first page again.
  // Whether a cursor of that shape was issued, and for this read, is the backend's to
  // say: it issued it, and this server keeps none. A page the backend refuses is its
  // 400, passed on with its code and its words, and asked once.
  app.get("/api/assurance/deployments/:uuid/chain-outcomes", asyncHandler(async (req, res) => {
    const others = Object.keys(req.query).filter((name) => name !== "before").length;
    if (others > 0) {
      res.status(400).json({
        error: `this read takes \`before\` and nothing else: ${others} other parameter${others === 1 ? " was" : "s were"} sent`,
        code: "unknown_parameter",
      });
      return;
    }
    const before = req.query.before;
    if (before !== undefined && !assurance.outcomeCursor(before)) {
      res.status(400).json({
        error: "`before` is not a cursor this read issued: it is the `next` of an earlier page, given once. Read the first page again without it.",
        code: BAD_CURSOR,
      });
      return;
    }
    try {
      res.json(await assurance.chainOutcomes(req.params.uuid, before));
    } catch (cause) {
      if (cause instanceof assurance.OutcomePageRefused) {
        res.status(400).json({ error: cause.said ?? cause.message, code: cause.code ?? "backend_refused" });
        return;
      }
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The register of customers' contracts and the list of weakened guards (server/customer-contracts.ts, server/weakened-guards.ts). Who may do what is Athena-Backend's to say.
  app.get("/api/assurance/contracts", customerContracts.contractsHandler);
  app.post("/api/assurance/contracts", customerContracts.recordContractHandler);
  app.post("/api/assurance/contracts/take-back", customerContracts.takeBackHandler);
  app.get("/api/assurance/contracts/engagements", customerContracts.coversHandler);
  app.get("/api/assurance/weakened-guards", weakened.weakenedHandler);
  app.post("/api/assurance/weakened-guards/seen", weakened.seenHandler);

  // What a scan may do (server/scan-permissions.ts). Everybody signed in reads it; who may change what is Athena-Backend's to say.
  app.get("/api/assurance/scan-permissions", scanPermissions.pageHandler);
  app.get("/api/assurance/scan-permissions/history", scanPermissions.historyHandler);
  app.put("/api/assurance/scan-permissions/defaults/:permission", scanPermissions.defaultHandler);
  app.get("/api/assurance/scan-permissions/scans/:uuid", scanPermissions.scanHandler);
  app.put("/api/assurance/scan-permissions/scans/:uuid/:permission", scanPermissions.scanSettingHandler);
  app.put("/api/assurance/scan-permissions/systems/:uuid/:permission", scanPermissions.systemSettingHandler);
  app.put("/api/assurance/scan-permissions/customers/:uuid/:permission", scanPermissions.customerSettingHandler);
  app.post("/api/assurance/scan-permissions/take-over", scanPermissions.takeOverHandler);

  // A bank's own words, as the shared core ships them (server/bank-words.ts). Reads only.
  app.get("/api/assurance/bank-words", requireAdmin, bankWordsHandler(assuranceUnavailable));

  // Which records could be evidence for a part of a published rule (server/rule-map.ts), for
  // administrators: a draft no lawyer has read says so on every answer, and an installation
  // with no map says that. An export is written to the activity log before it is handed over.
  app.get("/api/assurance/rule-map", requireAdmin, ruleMapHandler(assuranceUnavailable));
  app.get("/api/assurance/rule-map/export", requireAdmin, ruleMapExportHandler(assuranceUnavailable, (req, details) =>
    storage.createActivityLog({ action: "exported", entityType: "rule_map", entityId: String(details.digest), details, ...actor(req) })));

  // The recorded chains that cite one observed effect, by the effect's own id
  // (server/citing-chains.ts): a GET, as the person, under the read deadline; a backend
  // that does not serve it is said so. Read only when a person asks for one effect's.
  app.get("/api/assurance/deployments/:uuid/chain-outcomes/:outcome/citing-chains", citingChainsHandler(assuranceUnavailable));

  // The histories behind those screens (athena-backend assurance/history_reads.py):
  // every version of each approval, every tool contract recorded and every binding to
  // one, every accepted change of the decision. Each is one page, newest first, read
  // as the person, behind requireAuth like the rest; GETs only, as the backend routes
  // them. `?offset=` is checked here before anything is relayed -- plain digits up to
  // 2^31 - 1, as the backend takes it, or a 400 here -- and each filter is taken once
  // (a repeated one is a 400, never read as no filter) and passed on encoded. A filter
  // the backend refuses is its 400, passed on with its words.
  const historyQuery = (req: Request, res: Response, filters: ReadonlyArray<"workflow" | "kind" | "identifier">): assurance.HistoryQuery | null => {
    const query: assurance.HistoryQuery = {};
    for (const key of filters) {
      const value = req.query[key];
      if (badQueryParam(res, value)) return null;
      if (typeof value === "string") query[key] = value;
    }
    const raw = req.query.offset;
    if (badQueryParam(res, raw)) return null;
    if (typeof raw === "string") {
      const offset = assurance.historyOffset(raw);
      if (offset === null) {
        res.status(400).json({
          error: `?offset= must be plain digits, a whole number from 0 to ${assurance.HISTORY_MAX_OFFSET}`,
          code: "invalid_offset",
        });
        return null;
      }
      query.offset = offset;
    }
    return query;
  };
  const historyUnavailable = (res: Response, cause: unknown): boolean => {
    if (cause instanceof assurance.HistoryQueryRefused) {
      res.status(400).json({ error: cause.message, code: "backend_refused" });
      return true;
    }
    return assuranceUnavailable(res, cause);
  };

  app.get("/api/assurance/deployments/:uuid/approval-history", asyncHandler(async (req, res) => {
    const query = historyQuery(req, res, ["workflow"]);
    if (query === null) return;
    try {
      res.json(await assurance.approvalHistory(req.params.uuid, query));
    } catch (cause) {
      if (historyUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/deployments/:uuid/tool-contracts", asyncHandler(async (req, res) => {
    const query = historyQuery(req, res, ["kind", "identifier"]);
    if (query === null) return;
    try {
      res.json(await assurance.toolContractHistory(req.params.uuid, query));
    } catch (cause) {
      if (historyUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/deployments/:uuid/tool-contract-bindings", asyncHandler(async (req, res) => {
    const query = historyQuery(req, res, ["kind", "identifier"]);
    if (query === null) return;
    try {
      res.json(await assurance.toolContractBindings(req.params.uuid, query));
    } catch (cause) {
      if (historyUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/deployments/:uuid/decision-history", asyncHandler(async (req, res) => {
    const query = historyQuery(req, res, []);
    if (query === null) return;
    try {
      res.json(await assurance.decisionHistory(req.params.uuid, query));
    } catch (cause) {
      if (historyUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The recovery records (SPINE SP-1; athena-backend assurance/recovery_record.py): a
  // deployment's incidents, a page of them, each with every step -- its S1 state, the
  // conditions with their witnesses, its gaps, restrictions and release, its coverage and
  // its residual uncertainty with each source, and the owner's acceptance as recorded --
  // and one incident's, read by its finding. Reads, as the person, behind requireAuth like
  // the rest; `?offset=` is checked here as the history reads check it. The backend's
  // finding route also takes a POST (the next steps, an acceptance): it is not relayed.
  // A deployment or finding the person cannot read is the backend's 404, passed on as
  // not_found.
  app.get("/api/assurance/deployments/:uuid/recovery-records", asyncHandler(async (req, res) => {
    const query = historyQuery(req, res, []);
    if (query === null) return;
    try {
      res.json(await assurance.recoveryRecords(req.params.uuid, query));
    } catch (cause) {
      if (historyUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  app.get("/api/assurance/findings/:uuid/recovery-record", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.findingRecoveryRecord(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // One incident's scope, every revision (SPINE SP-3; athena-backend
  // assurance/incident_scope.py): what each holds, added and removed, why, and who
  // declared it. A read, as the person, behind requireAuth and under the read deadline
  // like every GET here, so it holds a connection of the browser for no longer than any
  // other read and is on no stop's path. The backend's route also takes a POST (the next
  // revision): it is not relayed on this path, which stays a read; an administrator
  // declares a revision through the route of its own below. A finding the person cannot
  // read, and a backend without the route, are both its 404, passed on as not_found.
  app.get("/api/assurance/findings/:uuid/scope-revisions", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.findingScope(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // What an incident's next scope revision can be declared from (DASH-DECLARE): the
  // deployment's own assets and approved workflows, the incident's own evidence and the
  // current revision, read as the person in one answer, so the form holds one of the
  // browser's connections. A read like every GET here: under the read deadline, on no
  // stop's path.
  app.get("/api/assurance/findings/:uuid/scope-choices", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.scopeChoices(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // Declare the next revision of an incident's scope (SPINE SP-3; athena-backend
  // assurance/views.py scope_revisions): admin-only here and on the backend, which
  // decides, and recorded there as the signed-in person. The body is exactly the
  // backend's three parts, each item of a kind it takes; a body of any other shape is
  // refused here and nothing is sent. Never a stop, and never under a read's deadline:
  // the backend call is bounded by its own timeout.
  //
  // The reason's own rule (one printable line of at most REASON_MOST characters;
  // shared/scope-declaration.ts reasonProblem) is the form's to check and the backend's
  // to decide. This route bounds its size only, and more loosely: four UTF-16 units for
  // each character allowed, where a character is at most two, so no reason the backend
  // would take is refused here, and one it would not is refused in its own code.
  //
  // A refusal is passed on with the backend's status and its code alone -- never its
  // detail, so nothing a person typed comes back from here. A 401 is never passed on (it
  // would sign the browser out of this console, away from the kill switch). Sent with
  // no answer, or answered with neither a recording nor a refusal, the outcome is not
  // known: 503 `outcome_unknown`, and the screen reads the scope again.
  const declareScopeSchema = z.object({
    items: z.array(z.object({ kind: z.enum(DECLARABLE_KINDS), ref: z.string().min(1).max(200) }).strict()).max(ITEMS_MOST),
    reason: z.string().max(4 * REASON_MOST),
    evidence: z.array(z.string().min(1).max(64)).max(EVIDENCE_MOST),
  }).strict();

  app.post("/api/assurance/findings/:uuid/declare-scope", requireAdmin, asyncHandler(async (req, res) => {
    const data = declareScopeSchema.parse(req.body ?? {});
    let result;
    try {
      result = await assurance.declareScope(req.params.uuid, data);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (result.ok) {
      await storage.createActivityLog({
        action: "scope_declared",
        entityType: "assurance_finding",
        entityId: req.params.uuid,
        details: { items: data.items.length, evidence: data.evidence.length },
        ...actor(req),
      });
      return void res.status(201).json({ recorded: true });
    }
    if (result.refused) {
      return void res.status(result.status).json({
        error: `Athena-Backend refused this scope revision (${result.code ?? `it answered ${result.status} and named no code`})`,
        code: result.code,
        backendStatus: result.status,
      });
    }
    res.status(503).json({
      error: `whether Athena-Backend recorded this scope revision is not known (${result.status === null ? "no answer came" : `it answered ${result.status}`}): read the scope again before declaring it again`,
      code: "outcome_unknown",
      backendStatus: result.status,
    });
  }));

  // A deployment's minimal revalidation plan (SPINE Stage 1D): what a change
  // invalidated and must re-run, and everything that stays current and need not
  // be re-run. A read, behind requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/deployments/:uuid/revalidation-plan", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.revalidationPlan(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // The retest-obligation register (SPINE Phase 2): the durable, attributed
  // obligations to re-test a claim whose bound system state changed. Defaults to
  // open; `all=true`/`status=` widen it. A read, behind requireAuth.
  app.get("/api/assurance/retest-requirements", asyncHandler(async (req, res) => {
    try {
      sendList(
        res,
        await assurance.listRetestRequirements({
          deployment: qp(req, "deployment"),
          claim: qp(req, "claim"),
          status: qp(req, "status"),
          all: qp(req, "all"),
        }),
      );
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // A deployment's retest obligations (SPINE Phase 2). Defaults to open; `all=true`
  // includes the resolved history. A read, behind requireAuth like the rest.
  app.get("/api/assurance/deployments/:uuid/retest-requirements", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.deploymentRetestRequirements(req.params.uuid, qp(req, "all") === "true"));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // A deployment's narrow operational-risk register (Phase 3.9): the four
  // operational-risk classes, each an ordinal band with a real basis or honestly
  // `unmapped` (risk null, never a fabricated 0). Distinct from operational-
  // ASSURANCE above. A read, behind requireAuth like the rest.
  app.get("/api/assurance/deployments/:uuid/operational-risk", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.operationalRisk(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // A finding's AI Incident Evidence Pack (Phase 3.7): a portable, verifiable pack
  // reconstructed from the stored graph. It attests integrity and provenance,
  // never that the incident conclusion is true or the system fixed. A read,
  // behind requireAuth like the rest of the assurance reads.
  app.get("/api/assurance/findings/:uuid/incident-pack", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.incidentPack(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // A deployment's outbound connectors and whether each is configured (commercial
  // spine). A read, behind requireAuth. It triggers nothing — a connector with no
  // credentials reads as not configured, never as a live integration.
  app.get("/api/assurance/deployments/:uuid/connectors", asyncHandler(async (req, res) => {
    try {
      res.json(await assurance.connectors(req.params.uuid));
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  }));

  // ---- Continuous-assurance writes (admin-only; the control plane is the gate too) ----

  const claimTransitionSchema = z.object({
    // The backend validates the target against AssuranceClaim.ClaimStatus and the
    // legal-move / evidence-gate rules; the BFF requires a non-empty string and
    // lets the backend's 400 carry the exact reason.
    toStatus: z.string().trim().min(1).max(40),
    note: z.string().max(2000).optional(),
  });

  // Move a claim along its lifecycle (SPINE). Admin-only: it mutates the shared
  // record. A backend refusal (unknown status, illegal jump, verify without
  // verified evidence — all 400s) is returned verbatim so the operator sees why.
  app.post("/api/assurance/claims/:uuid/transition", requireAdmin, asyncHandler(async (req, res) => {
    const data = claimTransitionSchema.parse(req.body ?? {});
    let result;
    try {
      result = await assurance.transitionClaim(req.params.uuid, data.toStatus, data.note);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "claim_transitioned",
      entityType: "assurance_claim",
      entityId: req.params.uuid,
      details: { status: result.value.status },
      ...actor(req),
    });
    res.json(result.value);
  }));

  // Re-derive a deployment's assurance claims from its current state (SPINE Phase
  // 1). Admin-only: it mutates the shared record. Idempotent and transactional.
  app.post("/api/assurance/deployments/:uuid/recompute-claims", requireAdmin, asyncHandler(async (req, res) => {
    let result;
    try {
      result = await assurance.recomputeClaims(req.params.uuid);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "claims_recomputed",
      entityType: "assurance_deployment",
      entityId: req.params.uuid,
      details: { ...result.value },
      ...actor(req),
    });
    res.json(result.value);
  }));

  // Turn a deployment's current BOM drift into managed findings (SPINE Stage 3).
  // Admin-only: it mutates the shared record. Idempotent and non-destructive.
  app.post("/api/assurance/deployments/:uuid/record-bom-drift", requireAdmin, asyncHandler(async (req, res) => {
    let result;
    try {
      result = await assurance.recordBomDrift(req.params.uuid);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "bom_drift_recorded",
      entityType: "assurance_deployment",
      entityId: req.params.uuid,
      details: { ...result.value },
      ...actor(req),
    });
    res.json(result.value);
  }));

  const declaredComponentSchema = z.object({
    // Mirrors DeclaredComponent.Kind on the backend; kept in lockstep so the
    // console never offers a kind the backend will reject.
    kind: z.enum([
      "model",
      "gateway",
      "tool",
      "skill",
      "api",
      "mcp_server",
      "vector_db",
      "data_store",
      "service_account",
      "agent",
      "other",
    ]),
    name: z.string().trim().min(1).max(200),
    identifier: z.string().max(500).optional(),
    providerName: z.string().max(200).optional(),
    note: z.string().max(2000).optional(),
  });
  const declaredArchitectureSchema = z.object({
    components: z.array(declaredComponentSchema).max(500),
  });

  // Replace a deployment's declared architecture (SPINE Stage 3). Admin-only: it
  // is the human-declared baseline BOM drift compares against. Mirrors the data-
  // boundary editor. A backend validation refusal is returned verbatim.
  app.put("/api/assurance/deployments/:uuid/declared-architecture", requireAdmin, asyncHandler(async (req, res) => {
    const data = declaredArchitectureSchema.parse(req.body ?? {});
    let result;
    try {
      result = await assurance.setDeclaredArchitecture(req.params.uuid, data.components);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "declared",
      entityType: "assurance_declared_architecture",
      entityId: req.params.uuid,
      details: { declaredCount: result.value.declared.length, driftDetected: result.value.drift.driftDetected },
      ...actor(req),
    });
    res.json(result.value);
  }));

  // Run the invalidation engine over a deployment (SPINE Phase 2). Admin-only: it
  // opens/resolves obligations and marks drifted claims stale. Idempotent.
  app.post("/api/assurance/deployments/:uuid/check-invalidations", requireAdmin, asyncHandler(async (req, res) => {
    let result;
    try {
      result = await assurance.checkInvalidations(req.params.uuid);
    } catch (cause) {
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
    if (!result.ok) return void res.status(result.status).json({ error: result.detail });
    await storage.createActivityLog({
      action: "invalidations_checked",
      entityType: "assurance_deployment",
      entityId: req.params.uuid,
      details: { ...result.value },
      ...actor(req),
    });
    res.json(result.value);
  }));

  const connectorPushSchema = z.object({
    // The connector name is in the path; the finding to push is the body. The
    // backend validates the finding belongs to the deployment (404 otherwise).
    finding: z.string().trim().min(1),
  });

  // Push one of a deployment's findings out to an external system (commercial
  // spine). Admin-only: it is an outbound action against a customer's live GRC /
  // CI-CD / SIEM. Always HTTP 200 on a reached connector — read `ok`; an
  // unconfigured connector is inert (`ok:false`, no network call). A backend
  // refusal (unknown connector, finding not in this deployment) is returned
  // verbatim so the operator sees why.
  app.post(
    "/api/assurance/deployments/:uuid/connectors/:connector/push",
    requireAdmin,
    asyncHandler(async (req, res) => {
      const data = connectorPushSchema.parse(req.body ?? {});
      // The press's Idempotency-Key (server/idempotency.ts): one that is not a
      // key is a bug in the page, refused before anything is sent.
      const pressed = idempotency.keyOf(req);
      if (pressed !== null && "refused" in pressed) {
        return void res.status(400).json({ error: pressed.refused, reason: "idempotency_key_invalid" });
      }
      let result;
      try {
        result = await assurance.pushConnector(req.params.uuid, req.params.connector, data.finding,
          pressed === null ? undefined : idempotency.forwardedKey(actor(req).userId ?? "", pressed.key));
      } catch (cause) {
        if (assuranceUnavailable(res, cause)) return;
        throw cause;
      }
      if (!result.ok && result.about === "outcome_unknown") {
        // The backend has no answer recorded for the first push with this key,
        // or this push was sent and no answer came back: whether a ticket was
        // filed is unknown. Never pushed again with a new key.
        return void res.status(result.status === 409 ? 409 : 503).json({
          error: `We don't know whether this finding was pushed: ${result.detail}. Check the connector's system ` +
            "(the tracker or the webhook's receiver) before pushing it again.",
          reason: "push_outcome_unknown",
          idempotency: { state: result.state ?? null },
        });
      }
      if (!result.ok && result.about === "key") {
        return void res.status(500).json({
          error: `the backend refused this push's ${IDEMPOTENCY_HEADER} (${result.status}: ${result.detail}): a bug in ` +
            "this dashboard, and nothing was pushed by it",
          reason: "idempotency_bug",
        });
      }
      if (!result.ok) return void res.status(result.status).json({ error: result.detail });
      // The answer the first push with this key got: it is that push's answer,
      // and nothing was pushed or logged again.
      if (result.replayed) return void res.json({ ...result.value, replayed: true });
      await storage.createActivityLog({
        action: "connector_pushed",
        entityType: "assurance_deployment",
        entityId: req.params.uuid,
        details: { connector: req.params.connector, finding: data.finding, ok: result.value.ok },
        ...actor(req),
      });
      res.json(result.value);
    }),
  );

  // ==== FINDING LIFECYCLE ====
  //
  // A finding as a thing with a life: an identity that survives a rescan, an
  // owner, and a status. The rule that matters is what a person may set.
  // `fixed` is not on that list. It is a claim about the customer's system and
  // only a retest the engine answered `closed` may make it -- the route below
  // refuses it, and the retest route writes it along with the run that earned
  // it. A human may accept a risk or say they have looked at something; those
  // are opinions, stored under their name as opinions.

  // The estate's findings counted once, for the Overview and the Deployments
  // pipeline: open counts by severity, by site environment and per client,
  // new findings by month, and the worst open ones. One request instead of one
  // per client (each of which also loaded every finding's history). Every
  // client's findings, or an error: a total over the clients that happened to
  // read cleanly would be wrong and look right. See server/findings-summary.ts.
  //
  // A read that failed and a count that failed are different faults with
  // different fixes, so they are answered with different sentences: the first
  // sends an operator to storage, the second to this code. Neither carries a
  // total, and neither leaks the underlying error's text.
  app.get("/api/findings/summary", asyncHandler(async (_req, res) => {
    let summary;
    try {
      summary = await loadFindingsSummary(storage);
    } catch (cause) {
      if (cause instanceof SummaryReadError) {
        console.error("[findings] summary: could not read every engagement's findings:", cause.reason);
        return void res.status(500).json({
          message: "Could not read every engagement's findings, so no totals are given.",
        });
      }
      console.error("[findings] summary: read every engagement's findings but could not count them:", cause);
      return void res.status(500).json({
        message: "Every engagement's findings were read, but counting them failed, so no totals are given.",
      });
    }
    res.json(summary);
  }));

  // What is new since the reader was last here, for the start page: counts of the rows the two lists show.
  app.get("/api/since-last-visit", sinceLastVisitHandler(storage));

  app.get("/api/findings", asyncHandler(async (req, res) => {
    const clientId = typeof req.query.clientId === "string" ? req.query.clientId : null;
    if (!clientId) {
      return void res.status(400).json({ error: "name the engagement: ?clientId=" });
    }
    const client = await storage.getClient(clientId);
    if (!client) return notFound(res, "Client");

    const status = typeof req.query.status === "string" ? req.query.status : null;
    const rows = (await storage.getFindingsByClient(clientId))
      .filter((one) => (status ? one.status === status : true))
      .sort((a, b) => Number(b.lastSeenAt) - Number(a.lastSeenAt));

    // Owners as names, so the page does not have to hold a user table to
    // render "who has this".
    const users = await storage.getAllUsers();
    const nameOf = new Map(users.map((one) => [one.id, one.username]));

    // Each finding's own history: what every run observed, and every retest
    // that has ever been run against it. This is what makes a second
    // engagement weeks later answer "is what you found last time gone?" --
    // from a record of observations rather than a status field whose past was
    // overwritten each time it changed.
    const withHistory = await Promise.all(rows.map(async (one) => ({
      ...one,
      ownerName: one.ownerId ? nameOf.get(one.ownerId) ?? null : null,
      sightings: (await storage.getSightings(one.id))
        .sort((a, b) => Number(a.observedAt) - Number(b.observedAt)),
      // Each check with where its recording at Athena-Backend stands (server/retest-
      // check-watch.ts), from the retest watch's row: a check filed by the watch
      // names its run; one the engine answered inline, or filed before this was
      // recorded, has none, and says nothing of the backend.
      checks: await Promise.all((await storage.getChecks(one.id))
        .sort((a, b) => Number(a.checkedAt) - Number(b.checkedAt))
        .map(async (check) => ({
          ...check,
          backend: check.engineRunId === null ? null
            : backendStandingOf((await storage.getRetestWatch(check.engineRunId).catch(() => undefined))?.result),
        }))),
    })));

    res.json({
      findings: withHistory,
      counts: {
        open: rows.filter((one) => one.status === "open").length,
        acknowledged: rows.filter((one) => one.status === "acknowledged").length,
        accepted: rows.filter((one) => one.status === "accepted").length,
        // `fixed` is the stored word. A screen counts its two halves apart (shared/scan-verdict.ts).
        fixed: rows.filter((one) => one.status === "fixed").length,
        closedOnRetest: rows.filter(closedOnRetest).length,
        notReportedAgain: rows.filter(notReportedAgain).length,
      },
    });
  }));

  /**
   * A person's say on a finding of this dashboard's own ledger: open, acknowledged or
   * accepted, who owns it, and a note. No screen calls it since the page that did went
   * (28465e8). It is kept because an API key may: a key reaches every route its maker
   * may use, and this is the one that sets any of these. What it sets is still read: the
   * Risks page shows it and exports it.
   */
  const findingPatchSchema = z.object({
    // `fixed` is deliberately absent. A caller who sends it gets the sentence
    // below rather than a silent rejection, because the reason is the point.
    status: z.enum(SETTABLE_FINDING_STATUS).optional(),
    ownerId: z.string().nullable().optional(),
    note: z.string().trim().max(1000).optional(),
  });

  app.patch("/api/findings/:id", asyncHandler(async (req, res) => {
    if (req.body?.status === "fixed") {
      return void res.status(400).json({
        error:
          "this status cannot be set by hand. It means that the engine went back to " +
          "the target and did not report the finding again: run a retest, and what it " +
          "came to is recorded with its run. If the risk is being carried rather than " +
          "removed, mark it accepted.",
      });
    }
    const data = findingPatchSchema.parse(req.body);

    const finding = await storage.getFinding(req.params.id);
    if (!finding) return notFound(res, "Finding");

    if (data.ownerId) {
      const owner = await storage.getUser(data.ownerId);
      if (!owner) return void res.status(400).json({ error: "no such user to own it" });
    }

    const updated = await storage.updateFinding(finding.id, {
      ...(data.status ? { status: data.status } : {}),
      ...(data.ownerId !== undefined ? { ownerId: data.ownerId } : {}),
      ...(data.note !== undefined ? { statusNote: data.note } : {}),
      ...(data.status || data.note !== undefined
        ? { statusChangedBy: req.session.userId ?? null, statusChangedAt: new Date() }
        : {}),
      // Whatever a person does here, the evidence columns are theirs to read
      // and nobody's to write.
    });

    await storage.createActivityLog({
      action: "updated", entityType: "finding", entityId: finding.id,
      details: {
        status: data.status ?? finding.status,
        ownerId: data.ownerId ?? finding.ownerId,
        note: data.note ?? null,
      },
      ...actor(req),
    });

    res.json(updated);
  }));

  // ==== COMPLIANCE ====
  //
  // "Compliance mapping" is the third of the six advertised deliverables, and
  // the one with the most room to mislead. The engine's scanners bear on 35 of
  // ASVS 4.0.3's 286 requirements. A screen that rendered 286 rows and left
  // 251 of them looking satisfied would tell a customer something false about
  // the great majority of the standard -- and convincingly, because the 35 are
  // real. So the four states are kept apart all the way to the page, and the
  // untested ones are counted out loud.

  app.get("/api/compliance/:clientId", asyncHandler(async (req, res) => {
    const client = await storage.getClient(req.params.clientId);
    if (!client) return notFound(res, "Client");

    const siteId = typeof req.query.siteId === "string" ? req.query.siteId : null;
    if (siteId) {
      const site = await storage.getSite(siteId);
      if (!site) return notFound(res, "Site");
      if (site.clientId !== client.id) {
        return void res.status(400).json({ error: "that site belongs to a different client" });
      }
    }

    const tests = (await storage.getTestsByClient(client.id))
      .filter((test) => (siteId ? test.siteId === siteId : true))
      // A row the installer wrote is not evidence about a customer's systems.
      // Counting sample findings towards a compliance verdict would be the
      // seeded-dashboard failure again, in the one place it matters most.
      .filter((test) => test.isSample !== true);

    const findings: ScanFinding[] = [];
    for (const test of tests) {
      const recorded = (test.findings ?? {}) as Record<string, unknown>;
      const results = Array.isArray(recorded.results) ? recorded.results : [];
      for (const one of results) {
        const finding = one as Record<string, unknown>;
        // Measured against a live engine: the scanner emits `header` at the
        // top level, and the pipeline moves a scanner's own fields into
        // `evidence` before the finding is returned. Reading only the top
        // level found nothing, so every missing-header finding was reported
        // as one the standard does not cover -- a wrong answer that looked
        // like a considered one. Both places are read; evidence wins.
        const evidence = (finding.evidence ?? {}) as Record<string, unknown>;
        const header = typeof evidence.header === "string"
          ? evidence.header
          : typeof finding.header === "string" ? finding.header : undefined;
        findings.push({
          testId: test.id,
          type: typeof finding.type === "string" ? finding.type : undefined,
          header,
          severity: typeof finding.severity === "string" ? finding.severity : undefined,
          message: typeof finding.message === "string" ? finding.message : undefined,
          internal: isEngineInternal(finding.internal),
        });
      }
    }

    // Null when the engine could not be asked, and null is not an empty list:
    // an engine that did not answer has not told us anything ran, so every
    // requirement a scanner could reach is reported as not run rather than
    // tested. Reading silence as a pass is the failure this screen is about.
    const scanners = await engine.loadedScanners();

    const { rows, summary } = controlMap(findings, scanners);
    res.json({
      client: { id: client.id, name: client.name },
      siteId,
      testsConsidered: tests.length,
      scannersLoaded: scanners,
      rows,
      summary,
    });
  }));

  app.get("/api/assistant/status", asyncHandler(async (_req, res) => {
    res.json(await assistant.status());
  }));

  // Whether Athena may speak with character on the pages and in the chat, for everybody (server/athena-voice.ts).
  app.get("/api/athena-voice", voiceHandler);
  app.post("/api/athena-voice", requireAdmin, setVoiceHandler);

  // What the assistant is told: the summary of this deployment, and a customer's alerts, each behind a switch
  // (server/assistant-switches.ts); and a question about those alerts (server/assistant-alerts.ts).
  app.get("/api/assistant/deployment", summarySwitchHandler);
  app.post("/api/assistant/deployment/on", mayTurnOn(SUMMARY_SWITCH), turnOnHandler(SUMMARY_SWITCH));
  app.post("/api/assistant/deployment/off", turnOffHandler(SUMMARY_SWITCH));
  app.get("/api/assistant/alerts", switchHandler);
  app.post("/api/assistant/alerts/on", mayTurnOn(ALERTS_SWITCH), turnOnHandler(ALERTS_SWITCH));
  app.post("/api/assistant/alerts/off", turnOffHandler(ALERTS_SWITCH));
  app.post("/api/assistant/alerts/ask", askAboutAlerts);

  app.post("/api/chat", asyncHandler(async (req, res) => {
    // `sender` is the server's to set, not the caller's. The browser used to
    // POST `sender: "ai"` with a string it had chosen itself, so the record
    // could not distinguish a message an assistant produced from one the page
    // made up -- which is exactly what it was doing. A caller may say what
    // they typed; who said it is decided here.
    const data = insertAIChatMessageSchema.parse({
      ...req.body, sender: "user", userId: req.session.userId,
      // What stands beside a question about alerts is the server's to say as well.
      ...(isAboutAlerts(req.body ?? {}) ? { attachments: null } : {}),
    });
    const message = await storage.createChatMessage(data);
    await storage.createActivityLog({
      action: "created", entityType: "chat_message", entityId: message.id,
      details: null, ...actor(req),
    });

    // The reply is produced here, not in the browser.
    //
    // It used to be produced in the browser, by picking one of five strings
    // out of the page's own source and POSTing it back with `sender: "ai"`.
    // Anything a client can POST as an assistant message is a message the
    // record cannot vouch for, so the client no longer sends one at all --
    // and a client that tries is refused above, because `sender` is now the
    // server's to set on this path.
    const at = assistant.endpoint();
    if (!assistant.isConfigured() || at === null) {
      return void res.status(201).json({ message, reply: null });
    }

    // The summary goes only while its switch is on, asked again once it is made; and while it is off, no earlier answer
    // that was made with it goes either. Nothing said about a customer's alerts goes out again with another message.
    const may = async () => (await mayBeTold(SUMMARY_SWITCH, null, at)).on;
    const history = (await storage.getChatMessagesByUser(req.session.userId!)).filter((one) => !isAboutAlerts(one));
    const summary = (await may()) ? await deploymentSummary() : null;
    const told = summary !== null && (await may()) ? summary : null;
    const voice = await voiceFor(req.body?.voice);
    let text: string;
    try {
      text = await assistant.reply(
        (told === null ? sinceTheSummary(history) : history).map((one) => ({
          role: one.sender === "ai" ? ("assistant" as const) : ("user" as const),
          content: one.message,
        })),
        told, at, voice,
      );
    } catch (cause) {
      if (cause instanceof assistant.AssistantUnavailable) {
        // The operator's message is kept -- they typed it, it is theirs --
        // and the failure is reported instead of being papered over with a
        // sentence nothing produced.
        return void res.status(201).json({
          message, reply: null, error: cause.message,
        });
      }
      throw cause;
    }

    const answer = await storage.createChatMessage({
      userId: req.session.userId!, message: text, sender: "ai", attachments: toldWith(told !== null),
    });
    res.status(201).json({ message, reply: answer });
  }));

  app.delete("/api/chat/:id", asyncHandler(async (req, res) => {
    // GET scopes to the session's own messages; DELETE did not, so any
    // authenticated user could delete anyone else's chat history by id.
    const message = await storage.getChatMessage(req.params.id);
    if (!message || message.userId !== req.session.userId) return notFound(res, "Message");

    const success = await storage.deleteChatMessage(req.params.id);
    if (!success) return notFound(res, "Message");
    await storage.createActivityLog({
      action: "deleted", entityType: "chat_message", entityId: req.params.id,
      details: null, ...actor(req),
    });
    res.json({ success: true });
  }));

  // ==== ENGINE MODEL INVENTORY ====
  // What the engine has actually loaded, measured from GET /api/extensions
  // (the same inventory loadedScanners reads). This is what "models loaded"
  // means on the AI Health and CVE screens: the engine's real model/detector
  // rows, not the operator-typed `classifiers` records below. The array (or
  // null when the engine could not be asked -- never []) goes straight to the
  // client, exactly as scannersLoaded does, so the screen tells "unavailable"
  // from "none". Behind the /api requireAuth gate like every route here.
  app.get("/api/loaded-models", asyncHandler(async (_req, res) => {
    res.json(await engine.loadedModels());
  }));

  // ==== CLASSIFIERS ====
  // Operator-recorded notes, entered by hand and never read from the engine.
  // They are NOT the deployment's loaded models -- that is /api/loaded-models,
  // above -- and the screens no longer present them as such.
  app.get("/api/classifiers", asyncHandler(async (_req, res) => {
    res.json(await storage.getAllClassifiers());
  }));

  app.get("/api/classifiers/:id", asyncHandler(async (req, res) => {
    const classifier = await storage.getClassifier(req.params.id);
    if (!classifier) return notFound(res, "Classifier");
    res.json(classifier);
  }));

  // What a record says is shown to everyone here, so changing one is an administrator's act.
  app.post("/api/classifiers", requireAdmin, asyncHandler(async (req, res) => {
    const data = insertClassifierSchema.parse(req.body);
    const classifier = await storage.createClassifier(data);
    await storage.createActivityLog({
      action: "created", entityType: "classifier", entityId: classifier.id,
      details: { name: classifier.name, type: classifier.type }, ...actor(req),
    });
    res.status(201).json(classifier);
  }));

  app.patch("/api/classifiers/:id", requireAdmin, asyncHandler(async (req, res) => {
    const data = updateClassifierSchema.parse(req.body);
    const classifier = await storage.updateClassifier(req.params.id, data);
    if (!classifier) return notFound(res, "Classifier");
    if (hasChanges(data)) {
      await storage.createActivityLog({ action: "updated", entityType: "classifier", entityId: classifier.id, details: null, ...actor(req) });
    }
    res.json(classifier);
  }));

  app.delete("/api/classifiers/:id", requireAdmin, asyncHandler(async (req, res) => {
    const success = await storage.deleteClassifier(req.params.id);
    if (!success) return notFound(res, "Classifier");
    await storage.createActivityLog({ action: "deleted", entityType: "classifier", entityId: req.params.id, details: null, ...actor(req) });
    res.json({ success: true });
  }));

  // Unknown API paths must not fall through to the SPA catch-all. The literal
  // "/api/*" pattern missed "//api/clients" and "/api%2fclients"; widening it
  // by hand then still missed "/./api/clients", "/x/../api/clients" and
  // percent-encoded letters such as "/%61pi/clients". Normalising the path and
  // testing that covers the whole family rather than the spellings we thought
  // of. None of these ever reached a handler, but answering an API caller with
  // a page of HTML and a 200 is its own bug.
  app.all("*", (req, res, next) => {
    if (looksLikeApiPath(req.path)) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    next();
  });
}
