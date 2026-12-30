import { sqliteTable, text, integer, customType, unique } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { MIN_PASSWORD_LENGTH, TOO_SHORT } from "./password-rules";
import { USER_ROLES } from "./roles";
import type { ScanVerdict } from "./scan-verdict";

export { USER_ROLES, type UserRole } from "./roles";

/**
 * Athena data model.
 *
 * The runtime database is SQLite (better-sqlite3), so the schema is declared with
 * sqlite-core types. Booleans and timestamps are stored as INTEGER, JSON as TEXT.
 * IDs are generated in the storage layer (crypto.randomUUID) rather than by the DB.
 */

const id = () => text("id").primaryKey();
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const bool = (name: string) => integer(name, { mode: "boolean" });
/**
 * Written by the installer rather than by anybody's work.
 *
 * The first run seeds three clients, four sites and three tests so that a
 * fresh install has something to look at. Those tests carry severity counts,
 * and a dashboard that adds them up alongside real ones is presenting
 * invented findings as measurements -- which is the single thing this product
 * cannot be caught doing. So the rows say what they are, every screen that
 * counts them says so too, and one button removes them.
 *
 * Callers cannot set it: it is omitted from every schema the API parses, and
 * the seeder is the only code that passes it.
 */
const sample = () => integer("is_sample", { mode: "boolean" }).notNull().default(false);
/**
 * A JSON column that tolerates a value it did not write.
 *
 * drizzle's own json mode calls JSON.parse on every read, so one malformed cell
 * left by an earlier version of the schema made every request that touched the
 * table answer 500, with no way back short of editing the database by hand.
 * A cell that will not parse reads as null.
 */
const jsonColumn = customType<{ data: unknown; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => {
    if (value === null || value === undefined) return value as unknown;
    try {
      return JSON.parse(value as string);
    } catch {
      console.warn("[schema] ignoring a JSON column that could not be parsed");
      return null;
    }
  },
});

const json = <T>(name: string) => jsonColumn(name).$type<T>();


export const users = sqliteTable("users", {
  id: id(),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
  role: text("role").notNull().default("user"),
  email: text("email"),
  isActive: bool("is_active").notNull().default(true),
  /**
   * Set on the first-run admin, and on an account found still holding a
   * legacy default password: until a new password is set (POST
   * /api/auth/change-password), the account may sign out, read itself,
   * change its password and send every stop -- nothing else (server/auth.ts).
   */
  mustChangePassword: bool("must_change_password").notNull().default(false),
  createdAt: timestamp("created_at").notNull(),
});

export const clients = sqliteTable("clients", {
  id: id(),
  name: text("name").notNull(),
  company: text("company").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").notNull(),
  lastTestDate: timestamp("last_test_date"),
  notes: text("notes"),
  isSample: sample(),
  /**
   * The Athena-Backend engagement this client's scans run under (the Option 1
   * hybrid, decision 2): one per client, created as the launching person the
   * first time a scan starts for the client, and kept. Written by the scan
   * route only -- a person may not supply it (omitted from the create and
   * update schemas), and it is never cleared by a person's edit.
   */
  backendEngagementId: integer("backend_engagement_id"),
  /**
   * The client's testing window: the authorised period the backend engagement
   * is created with (both dates; an engagement with no window authorises no
   * testing). A person's entry: set, renewed or widened only by a person's act
   * in the client's settings, never automatically. When none is set, the first
   * launch records the default -- 90 days from then -- here.
   */
  testingWindowStart: timestamp("testing_window_start"),
  testingWindowEnd: timestamp("testing_window_end"),
});

export const sites = sqliteTable("sites", {
  id: id(),
  clientId: text("client_id").notNull(),
  url: text("url").notNull(),
  name: text("name").notNull(),
  environment: text("environment").notNull().default("production"),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at").notNull(),
  isSample: sample(),
});

export const tests = sqliteTable("tests", {
  id: id(),
  /**
   * The client this test belongs to. Null for exactly one kind of row: a scan
   * adopted from Athena-Backend's record (server/backend-adoption.ts) whose
   * engagement no client here names by its `backendEngagementId` -- the
   * screens say "not linked to a dashboard client", and no client is ever
   * made up for it. A person's test always names its client
   * (insertTestSchema); adoption alone writes null.
   */
  clientId: text("client_id"),
  siteId: text("site_id"),
  testType: text("test_type").notNull(),
  status: text("status").notNull().default("pending"),
  severity: text("severity"),
  startedAt: timestamp("started_at").notNull(),
  completedAt: timestamp("completed_at"),
  summary: text("summary"),
  findings: json<unknown>("findings"),
  vulnerabilitiesFound: integer("vulnerabilities_found").notNull().default(0),
  criticalCount: integer("critical_count").notNull().default(0),
  highCount: integer("high_count").notNull().default(0),
  mediumCount: integer("medium_count").notNull().default(0),
  lowCount: integer("low_count").notNull().default(0),
  executedBy: text("executed_by"),
  isSample: sample(),
});

/**
 * A finding, as a thing with a life rather than an entry in a scan's blob.
 *
 * Until now a finding existed only inside `tests.findings`, so rescanning the
 * same host produced a second copy of the same issue with no relation to the
 * first, nobody owned anything, and there was nowhere to record that a problem
 * had been looked at. Three scans of one host meant three sets of unrelated
 * rows and no way to ask "what is still open".
 *
 * `fingerprint` is what makes two sightings the same finding. Derived from the
 * engagement, the finding type, and the place it was found -- the endpoint, or
 * for a missing header the header's name -- and deliberately NOT from the
 * payload: the scanners try several payloads against one endpoint and a
 * fingerprint that included them would treat one issue as many, which is the
 * duplication this table exists to end.
 *
 * `status` carries the rule this whole product is built on. `fixed` is not a
 * label a person may apply. It is reachable only from a retest the engine
 * answered `closed`, and the columns recording which retest did it are part of
 * the row. A human may say a risk is accepted, or that they have looked at
 * something -- those are opinions and are stored as opinions. `fixed` is the
 * stored word alone: a screen says "Not reported again on retest", or "Finding
 * closed on retest" where the engine said that (shared/scan-verdict.ts).
 */
export const findings = sqliteTable("findings", {
  id: id(),
  /** Same issue, same fingerprint. Unique within an engagement. */
  fingerprint: text("fingerprint").notNull(),
  clientId: text("client_id").notNull(),
  siteId: text("site_id"),
  engagementRef: text("engagement_ref").notNull(),

  type: text("type").notNull(),
  severity: text("severity"),
  message: text("message"),
  /** Where it was found. One of these is what distinguishes it from its siblings. */
  target: text("target"),
  endpoint: text("endpoint"),
  header: text("header"),

  /** open | acknowledged | accepted | fixed */
  status: text("status").notNull().default("open"),
  /** Who is answerable for it. Null means nobody has taken it. */
  ownerId: text("owner_id"),
  /** Why it was acknowledged or accepted, in the words of whoever did it. */
  statusNote: text("status_note"),
  statusChangedBy: text("status_changed_by"),
  statusChangedAt: timestamp("status_changed_at"),

  firstSeenAt: timestamp("first_seen_at").notNull(),
  lastSeenAt: timestamp("last_seen_at").notNull(),
  /** How many scans have reported it. Not how many payloads triggered it. */
  timesSeen: integer("times_seen").notNull().default(1),
  lastTestId: text("last_test_id"),
  lastRunId: text("last_run_id"),

  /** The retest that closed it. Absent on anything not verified fixed. */
  fixedAt: timestamp("fixed_at"),
  fixedByRunId: text("fixed_by_run_id"),
  /** The engine's own verdict word, kept so the claim can be checked. */
  fixedVerdict: text("fixed_verdict"),
  /**
   * What the engine said that retest came to, in the shared words
   * (shared/scan-verdict.ts). Null when the engine did not say it, and for every
   * row from before it was kept. Only `finding_closed_on_retest` is told as closed.
   */
  fixedScanWord: text("fixed_scan_word"),
  /** Set when a finding the engine had closed came back in a later scan. */
  reopenedAt: timestamp("reopened_at"),
  /**
   * Where the row was recorded (the Option 1 hybrid, plan section 11): every
   * row of this ledger is LEDGER_SOURCE_DASHBOARD_DIRECT -- filed by this
   * dashboard directly from the engine's own answers. Athena-Backend's findings
   * are its record, read as the person (GET /api/record/clients/:id/findings)
   * and never filed here; the two are labelled by source and never summed.
   */
  source: text("source").notNull().default("dashboard-direct"),
  isSample: sample(),
});

/** The one source this dashboard's own findings ledger records: itself, directly from the engine. */
export const LEDGER_SOURCE_DASHBOARD_DIRECT = "dashboard-direct";

/**
 * Every time a run looked at a finding, and what it saw.
 *
 * One row per finding per run, kept for ever and never overwritten. This is
 * what makes a second engagement a week later mean something: the client asks
 * whether the things found in March are gone, and the answer is a record of
 * what each run since then actually observed, rather than a status field whose
 * history was thrown away every time it changed.
 *
 * `seen` has three readings and only three. True means the run reported this
 * finding. False means the run went to this target and did not report it --
 * which is NOT the same as fixed, and is deliberately not allowed to close
 * anything: a scanner that was switched off, or a run that stopped early, also
 * produces a finding nobody saw. Absence is evidence of absence only when
 * something looked, and a scan cannot tell you it looked properly. Only a
 * retest verdict of `closed` closes a finding.
 */
export const findingSightings = sqliteTable("finding_sightings", {
  id: id(),
  findingId: text("finding_id").notNull(),
  /** The engine run. Null for a check that had none. */
  runId: text("run_id"),
  testId: text("test_id"),
  /** Whether this run reported the finding. */
  seen: bool("seen").notNull(),
  observedAt: timestamp("observed_at").notNull(),
  /** As findings.source: this dashboard's own observation, directly from the engine. */
  source: text("source").notNull().default("dashboard-direct"),
});

/**
 * Every retest, kept as its own record.
 *
 * A retest is an independent question asked on a particular day, and the
 * answer to the one asked in March is not replaced by the answer to the one
 * asked in June. Each is stored with its own run and its own verdict so a
 * client can be shown the sequence -- still_open, still_open, closed -- rather
 * than only the last word.
 */
export const findingChecks = sqliteTable("finding_checks", {
  id: id(),
  findingId: text("finding_id").notNull(),
  /** The engine's own word: closed | still_open | inconclusive. */
  verdict: text("verdict").notNull(),
  /** What the engine said this retest came to, beside its verdict (shared/scan-verdict.ts). Null when it did not say. */
  scanVerdict: json<ScanVerdict>("scan_verdict"),
  detail: text("detail"),
  /** The run the retest performed, which is what makes the verdict checkable. */
  runId: text("run_id"),
  /** The detector set it ran with, so two verdicts can be compared fairly. */
  inventoryDigest: text("inventory_digest"),
  /**
   * The user who pressed Retest. A verdict the dashboard's retest watch
   * collected after the engine answered 202 is filed as theirs too, and
   * `filedVia` says so: they asked for it, they did not file it by hand later.
   */
  checkedBy: text("checked_by"),
  checkedAt: timestamp("checked_at").notNull(),
  /**
   * The engine's abort-registry id the retest ran under (athena-engine #71's
   * top-level `run_id`); null on an engine that answers none. At most one
   * check per id: a unique index holds it, so one retest is filed once.
   */
  engineRunId: text("engine_run_id"),
  /**
   * How the verdict reached this record: `retest_request` when the engine
   * answered it to the Retest request itself, `retest_watch` when the
   * dashboard's watch collected it from the engine after a 202. Null on checks
   * filed before this was recorded.
   */
  filedVia: text("filed_via"),
  /** When Retest was pressed. Null on checks filed before this was recorded. */
  requestedAt: timestamp("requested_at"),
});

/**
 * A retest the engine answered 202 for, watched until it ends
 * (server/retests.ts). Kept in the database, not in the process, so a
 * dashboard that restarts resumes every unfinished watch and no verdict is
 * lost; and so two dashboards on one database file each verdict once.
 */
export const retestWatches = sqliteTable("retest_watches", {
  /** The engine's abort-registry id: what a stop names, and what is read. */
  engineRunId: text("engine_run_id").primaryKey(),
  testId: text("test_id").notNull(),
  clientId: text("client_id").notNull(),
  /** The decision twin retested: with the test, it names the finding. */
  twinId: integer("twin_id").notNull(),
  /** The finding the twin is about, once resolved; null until then. */
  findingId: text("finding_id"),
  engagementRef: text("engagement_ref"),
  /** Who pressed Retest, and from where. The verdict is filed as theirs. */
  requestedBy: text("requested_by"),
  requestedFrom: text("requested_from"),
  startedAt: timestamp("started_at").notNull(),
  /** After this the watch stops reading and says it is no longer watched. */
  deadlineAt: timestamp("deadline_at").notNull(),
  /** running | verdict | stopped | failed | no_verdict | unwatched */
  state: text("state").notNull(),
  engineState: text("engine_state"),
  reason: text("reason"),
  error: text("error"),
  lastReadAt: timestamp("last_read_at"),
  lastReadError: text("last_read_error"),
  stopAcceptedAt: timestamp("stop_accepted_at"),
  /**
   * A stop was sent and the engine answered it 2xx, but the rest of its answer
   * -- whether it was stopping the run, or had found it already ended -- was
   * not read: "stop sent, answer unread". Never taken as accepted.
   */
  stopUnreadAt: timestamp("stop_unread_at"),
  /** A mark of the engine it was started at: another one that does not know the run says nothing of it. Null on a row from before. */
  engineMark: text("engine_mark"),
  endedAt: timestamp("ended_at"),
  /** The verdict the watch collected, with what filing it came to. */
  result: json<Record<string, unknown>>("result"),
});

/**
 * A scan started through Athena-Backend whose run the engine says has ended,
 * watched until the backend has collected its record (server/collect-watch.ts,
 * the Option 1 hybrid). Kept in the database, not in the process, so a
 * dashboard that restarts resumes every unfinished watch; and so two
 * dashboards on one database file the record into the row once: ending a
 * watch is a claim that only succeeds while it is still `running`.
 *
 * Nothing here is on a stop's path: the engine's abort is the stop, sent
 * directly; this only asks the backend to collect what the engine already
 * holds, and reads the record back.
 */
export const collectWatches = sqliteTable("collect_watches", {
  /** The backend's scan uuid: what is collected, and what a stop is mirrored to. */
  backendScanId: text("backend_scan_id").primaryKey(),
  testId: text("test_id").notNull(),
  /** The engine run the backend named for the scan; what the live poll and the Stop address. */
  engineRunId: text("engine_run_id"),
  startedAt: timestamp("started_at").notNull(),
  /** After this the watch stops asking and says it is no longer watched; the backend's own collector is the backstop. */
  deadlineAt: timestamp("deadline_at").notNull(),
  /** running | collected | unwatched */
  state: text("state").notNull(),
  /** The backend's last answer to a collect (server/collect-watch.ts CollectLastAnswer): pending | collected | conflict | unavailable | refused | sign_in_required; null before the first. */
  lastAnswer: text("last_answer"),
  lastReadAt: timestamp("last_read_at"),
  lastReadError: text("last_read_error"),
  endedAt: timestamp("ended_at"),
  /** The backend's record of the scan, exactly as served, once collected. */
  record: json<Record<string, unknown>>("record"),
});

/**
 * A deployment's pause that Athena-Backend could not save yet, sent again by this
 * console until an answer says it is in force (server/owed-pauses.ts). On the
 * record so that a console that restarts goes on sending it. One row a deployment:
 * the pause owed now, or the last that was. Written in the background only: no
 * press waits for it, and a pause whose row could not be written is sent all the
 * same.
 */
export const owedPauses = sqliteTable("owed_pauses", {
  deploymentUuid: text("deployment_uuid").primaryKey(),
  /** owed | paused | not_in_force | refused | lifted: `owed` until an end is claimed (IStorage.endOwedPause). */
  state: text("state").notNull(),
  firstPressedAt: timestamp("first_pressed_at").notNull(),
  presses: integer("presses").notNull(),
  timesSent: integer("times_sent").notNull(),
  lastSentAt: timestamp("last_sent_at").notNull(),
  /** What the last answer said, or why none came; and the decision it named. */
  lastAnswer: text("last_answer"),
  decision: text("decision"),
  /** Who pressed it first. */
  userId: text("user_id"),
  ipAddress: text("ip_address"),
  endedAt: timestamp("ended_at"),
  /** Their name as it goes with a stop sent again to another product; null where none was in memory, and for a deployment's pause. */
  pressedBy: text("pressed_by"),
  /** For a stop whose run has no row here to read it from: what is needed to send it and to say what it is (shared/product-stops.ts AboutRun). */
  about: text("about"),
});

/**
 * What a scan's row keeps of its Athena-Backend record once collected
 * (`findings.backend`), for the list screens: the backend's status word, its
 * verdict and label (null for a run that did not finish: never "clean" from
 * silence), when it was collected, and the record's own error message. Written
 * by the collect watch only; a person may not supply it (shared/engine-record.ts).
 */
export interface BackendRecordSnapshot {
  /** pending | completed | stopped | failed | unknown, as the backend says it. */
  status: string;
  verdict: string | null;
  verdictLabel: string | null;
  /** ISO 8601, as the backend served it; null when it served none. */
  collectedAt: string | null;
  /** The record's `error_message`, verbatim; "" when it has none. */
  detail: string;
  /** The record's `pdf_url` as served -- the backend holds a report only for a completed scan; null otherwise. The page reads it through this dashboard's relay. */
  pdfUrl?: string | null;
  /** The engagement the record names, as served. */
  engagement?: { id: number | null; name: string | null; clientName: string | null; status: string | null } | null;
  /** The engine run the record names. */
  engineRunId?: string | null;
  /**
   * Whether the record's results and coverage differ, byte for byte, from what
   * this dashboard's own direct poll recorded for the run; null when one side
   * recorded none to compare. The record's bytes are what the row holds once
   * collected; the page says when they differed.
   */
  differsFromDirect?: { results: boolean | null; coverage: boolean | null };
}

/**
 * What a Stop this dashboard sent the engine came to at the backend's record
 * (`findings.backendMirror`): whether the mirror was taken, on which credential,
 * and why not. Written after the stop's answer, never awaited by it.
 */
export interface BackendMirrorReading {
  at: string;
  mirrored: boolean;
  via: "stop credential" | "person" | null;
  detail: string;
  /** It did not arrive, and this server sends it again until the backend answers (server/product-stops.ts). */
  sentAgain?: boolean;
  /** What the backend said of its own stop of the run, when it took it: carried out, or still owed. Null when it did not say. */
  stop?: { state: "delivered" | "owed"; detail: string | null } | null;
}

export const documents = sqliteTable("documents", {
  id: id(),
  clientId: text("client_id").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  documentType: text("document_type").notNull(),
  fileUrl: text("file_url"),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
  createdBy: text("created_by"),
  isSample: sample(),
});

export const activityLogs = sqliteTable("activity_logs", {
  id: id(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  userId: text("user_id"),
  details: json<unknown>("details"),
  ipAddress: text("ip_address"),
  timestamp: timestamp("timestamp").notNull(),
});

/**
 * What this deployment can actually measure about itself.
 *
 * Four of these columns used to be NOT NULL, which forced every writer to
 * supply a number whether or not one existed -- and the only writer was the
 * installer, which supplied 98% success, 94% detection accuracy and a 3%
 * false-positive rate. Nothing measured anything; nothing ever wrote a second
 * row; and the screen graded itself "excellent" off those three constants.
 *
 * They are nullable now, because null is the honest value for a figure with
 * no source, and a screen can render "not measured" from a null and cannot
 * render it from a 94. Detection accuracy and the false-positive rate stay
 * null: a lone figure with no run and no commit behind it is what this table
 * used to invent. What the engine measured is in `benchmark` instead: its
 * benchmark's two numbers together, attacks caught and legitimate work let
 * through, with the run, commit and time they came from.
 */
export const aiHealthMetrics = sqliteTable("ai_health_metrics", {
  id: id(),
  timestamp: timestamp("timestamp").notNull(),
  cpuUsage: integer("cpu_usage").notNull(),
  memoryUsage: integer("memory_usage").notNull(),
  activeScans: integer("active_scans").notNull().default(0),
  totalScansToday: integer("total_scans_today").notNull().default(0),
  /** Finished scans that completed rather than failed. Null before any finish. */
  successRate: integer("success_rate"),
  /** This server's own mean API response time. Null before any request. */
  averageResponseTime: integer("average_response_time"),
  modelsLoaded: json<string[]>("models_loaded"),
  lastTrainingDate: timestamp("last_training_date"),
  /** Always null: a single figure with no provenance. See `benchmark`. */
  detectionAccuracy: integer("detection_accuracy"),
  /** Always null: a single figure with no provenance. See `benchmark`. */
  falsePositiveRate: integer("false_positive_rate"),
  /** The engine's boot canary, when an engine answered. */
  guardsChecked: integer("guards_checked"),
  guardsFailing: integer("guards_failing"),
  /**
   * The engine's benchmark as its /health reported it when this reading was
   * taken, with the different measurement before it. Null when the reading
   * holds none, and `benchmarkUnmeasured` says why. Written by the sampler
   * (server/health.ts) only: the API's insert schema omits both columns.
   */
  benchmark: json<BenchmarkReading>("benchmark"),
  benchmarkUnmeasured: text("benchmark_unmeasured"),
});

/**
 * One row of the engine's measured model and detector inventory, as
 * GET /api/extensions reports it: what this deployment has actually loaded,
 * read from the engine rather than typed in. It is distinct from the
 * operator-recorded `classifiers` table, which is hand-entered notes and is
 * never a statement about what the engine loaded.
 *
 * `enabled` tells a model present on disk from one the engine is actually
 * running; `digest` is the artifact's content fingerprint when the engine
 * reports one, and null when it does not. Read by the BFF's `loadedModels()`
 * beside `loadedScanners`, and shown as "Models loaded".
 */
export interface LoadedModel {
  name: string;
  kind: string;
  enabled: boolean;
  digest: string | null;
}

/**
 * One of the engine benchmark's pairs: the share of attack cases caught
 * (security retained, the recall) and the share of legitimate cases let
 * through (utility retained, 1 - the false-positive rate), each with the
 * counts it is a share of. The two are never read or shown apart.
 */
export interface MeasuredPair {
  securityRetained: number;
  utilityRetained: number;
  attacks: number;
  caught: number;
  legitimate: number;
  flagged: number;
}

/**
 * One benchmark run the engine made of its own code, as it reported it: the
 * tuned and holdout pairs, and which run, which commit, and when.
 */
export interface EngineMeasurement {
  run: string;
  measuredAt: string;
  /** The engine checkout's HEAD. Null when git could not say; `commitUnknown` says why. */
  commit: string | null;
  /** Whether tracked files differed from `commit`; null when there is no commit or it could not be read. */
  commitModified: boolean | null;
  commitUnknown: string | null;
  tuned: MeasuredPair;
  /** Null when the engine measured no holdout pair; `holdoutUnmeasured` says why. */
  holdout: MeasuredPair | null;
  holdoutUnmeasured: string | null;
}

/** What a reading holds of the engine's benchmark. */
export interface BenchmarkReading {
  current: EngineMeasurement;
  /**
   * The latest earlier measurement recorded here that differs from `current`:
   * another commit, or other numbers. Null when none is on record here. Two
   * engine starts that measured the same code and got the same numbers are
   * one measurement, so a restart does not hide a change.
   */
  previous: EngineMeasurement | null;
}

export const aiControlSettings = sqliteTable("ai_control_settings", {
  id: id(),
  systemStatus: text("system_status").notNull().default("active"),
  killSwitchEnabled: bool("kill_switch_enabled").notNull().default(false),
  overrideMode: bool("override_mode").notNull().default(false),
  activeSystems: json<string[]>("active_systems"),
  maxConcurrentTests: integer("max_concurrent_tests").notNull().default(5),
  autoShutdownThreshold: integer("auto_shutdown_threshold").notNull().default(90),
  lastModifiedBy: text("last_modified_by"),
  lastModifiedAt: timestamp("last_modified_at").notNull(),
});

/**
 * Where this deployment talks to, and with what.
 *
 * A singleton, like the AI control row above it. Before this the addresses
 * and keys were environment variables only, which is fine for a server and
 * useless for a desktop application: a packaged Electron build has no shell
 * to set them in, so both the engine and the assistant shipped permanently
 * disconnected with no way to connect them.
 *
 * The keys are stored as written. Encrypting them with something else on the
 * same disk would be theatre -- anything the app can decrypt unattended, so
 * can anyone holding the file -- so the honest arrangement is to say where
 * they live, keep them off the wire, and let the operating system's own file
 * permissions do the work they are for. They are never returned by the API:
 * the settings screen is told whether a key is set, never what it is.
 */
export const connectionSettings = sqliteTable("connection_settings", {
  id: id(),
  engineUrl: text("engine_url"),
  engineKey: text("engine_key"),
  assistantUrl: text("assistant_url"),
  assistantKey: text("assistant_key"),
  assistantModel: text("assistant_model"),
  updatedAt: timestamp("updated_at").notNull(),
  updatedBy: text("updated_by"),
});

export const aiChatMessages = sqliteTable("ai_chat_messages", {
  id: id(),
  userId: text("user_id").notNull(),
  message: text("message").notNull(),
  sender: text("sender").notNull(),
  attachments: json<unknown>("attachments"),
  timestamp: timestamp("timestamp").notNull(),
});

/**
 * One row for each time something was allowed or taken back, and by whom (server/permissions.ts). Rows are added and
 * never changed: the newest of a permission and a scope is how it stands, and all of them are its history.
 */
export const permissionChanges = sqliteTable("permission_changes", {
  seq: integer("seq").primaryKey({ autoIncrement: true }),
  permission: text("permission").notNull(),
  /** What it is for: `all`, or `customer:<id>`. */
  scope: text("scope").notNull(),
  allowed: bool("allowed").notNull(),
  /** What a yes was given for, as a digest: it holds for exactly that. */
  boundTo: text("bound_to"),
  /** The same in words a person can read. */
  boundWords: text("bound_words"),
  /** The account that did it; null where this dashboard did. */
  changedBy: text("changed_by"),
  because: text("because"),
  at: timestamp("at").notNull(),
});

export const classifiers = sqliteTable("classifiers", {
  id: id(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  accuracy: integer("accuracy").notNull(),
  status: text("status").notNull().default("active"),
  trainingDataSize: integer("training_data_size").notNull().default(0),
  lastTrainedAt: timestamp("last_trained_at"),
  createdAt: timestamp("created_at").notNull(),
  description: text("description"),
});

/**
 * Programmatic access credentials for this dashboard's own API.
 *
 * The plaintext key is shown to its creator exactly once, at creation, and is
 * never stored: only a SHA-256 hash of it lives here, so a leaked database
 * cannot yield a working key, and there is nothing to log. `prefix` is a short,
 * non-secret head of the key kept for display, so the list can tell one key from
 * another without holding the secret. A key authenticates as the account that
 * created it (its role and all). Revoking sets `revokedAt`; a revoked key is
 * kept for the audit trail and never authenticates again.
 */
export const apiKeys = sqliteTable("api_keys", {
  id: id(),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").notNull(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
});

/**
 * The people an identity provider has said signed in (server/oidc.ts), each by its
 * issuer and subject, which is the only identity there is: `name` and `email` are for
 * an administrator to know them by. `userId` is the account here they act as, and is
 * null until an administrator, or the account's own holder, has said so: until then
 * they hold nothing. One person is one account, and one account one person.
 */
export const providerIdentities = sqliteTable("provider_identities", {
  id: id(),
  issuer: text("issuer").notNull(),
  subject: text("subject").notNull(),
  userId: text("user_id").unique(),
  name: text("name"),
  email: text("email"),
  firstSeenAt: timestamp("first_seen_at").notNull(),
  lastSeenAt: timestamp("last_seen_at").notNull(),
  timesSeen: integer("times_seen").notNull(),
  linkedBy: text("linked_by"),
  linkedAt: timestamp("linked_at"),
}, (table) => [unique("uq_provider_identity").on(table.issuer, table.subject)]);

/**
 * The deployments somebody has read from Athena-Backend, kept so that one can be
 * paused by its name when they cannot be read (server/stop-list.ts). Nothing else of
 * a deployment is kept here: the backend is where it is recorded.
 */
export const knownDeployments = sqliteTable("known_deployments", {
  uuid: text("uuid").primaryKey(),
  name: text("name").notNull(),
  environment: text("environment").notNull(),
  seenAt: timestamp("seen_at").notNull(),
});

/**
 * The emergency accounts (server/emergency.ts): a named person's code that sends
 * stops and nothing else, for a day nobody can sign in the ordinary way. A table of
 * their own, never users: nothing that reads a user finds one. `codeHash` is the
 * SHA-256 of the code, which is shown once and never stored. The last use is kept
 * here until an administrator acknowledges it; every use is in the activity log.
 */
export const emergencyAccounts = sqliteTable("emergency_accounts", {
  id: id(),
  holder: text("holder").notNull(),
  codeHash: text("code_hash").notNull().unique(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").notNull(),
  lastUsedAt: timestamp("last_used_at"),
  lastUsedFrom: text("last_used_from"),
  lastUseWasDrill: bool("last_use_was_drill"),
  lastDrillAt: timestamp("last_drill_at"),
  acknowledgedAt: timestamp("acknowledged_at"),
  acknowledgedBy: text("acknowledged_by"),
  revokedAt: timestamp("revoked_at"),
});

// ---------------------------------------------------------------------------
// Insert schemas. Dates arrive over JSON as ISO strings, so date fields that a
// client may set are coerced. Server-managed timestamps are omitted.
// ---------------------------------------------------------------------------

const optionalDate = z.coerce.date().nullable().optional();
const optionalStringArray = z.array(z.string()).nullable().optional();
const optionalJson = z.unknown().nullable().optional();

/** The password's other rules are the server's (server/password.ts newPasswordRefusal). */
export const insertUserSchema = createInsertSchema(users, {
  username: z.string().min(1).max(64),
  password: z.string().min(MIN_PASSWORD_LENGTH, TOO_SHORT).max(256),
  role: z.enum(USER_ROLES).default("user"),
  email: z.string().email().max(254).nullable().optional(),
}).omit({ id: true, createdAt: true });

export const insertClientSchema = createInsertSchema(clients, {
  name: z.string().min(1).max(200),
  company: z.string().min(1).max(200),
  email: z.string().email().max(254),
  lastTestDate: optionalDate,
  // A person's testing window, entered in the client's settings. The backend
  // engagement id is the scan route's to write and is omitted from what a
  // caller may send (server/routes.ts createClientSchema).
  testingWindowStart: optionalDate,
  testingWindowEnd: optionalDate,
}).omit({ id: true, createdAt: true });

export const insertSiteSchema = createInsertSchema(sites, {
  url: z.string().min(1).max(2048),
  name: z.string().min(1).max(200),
}).omit({ id: true, createdAt: true });

export const insertTestSchema = createInsertSchema(tests, {
  // A person's test names its client; only a row adopted from the backend's
  // record may name none (shared/schema.ts tests.clientId; NewTest below).
  clientId: z.string().min(1),
  testType: z.string().min(1).max(100),
  completedAt: optionalDate,
  findings: optionalJson,
}).omit({ id: true, startedAt: true });

/**
 * What a caller may send to create a test. Who ran it is recorded from the
 * signed-in session (the route refuses a body that names it: in an audit
 * product that is evidence), and whether a row is sample data is the
 * seeder's alone. Shared so the Tests screen builds its body from the same
 * schema the route parses -- it built an InsertTest, which carries
 * `executedBy`, sent `executedBy: null`, and every create from that screen
 * was refused with a 400.
 */
export const createTestSchema = insertTestSchema.omit({ executedBy: true, isSample: true });
export type CreateTest = z.infer<typeof createTestSchema>;

export const insertFindingSchema = createInsertSchema(findings, {
  statusChangedAt: optionalDate,
  fixedAt: optionalDate,
  reopenedAt: optionalDate,
}).omit({ id: true, firstSeenAt: true, lastSeenAt: true });

export const insertDocumentSchema = createInsertSchema(documents, {
  title: z.string().min(1).max(300),
  documentType: z.string().min(1).max(100),
}).omit({ id: true, createdAt: true, updatedAt: true });

export const insertActivityLogSchema = createInsertSchema(activityLogs, {
  details: optionalJson,
}).omit({ id: true, timestamp: true });

/**
 * What a caller may send to create a document. Who filed it is recorded from the
 * signed-in session (the route refuses a body that names it), and whether a row
 * is sample data is the seeder's alone. Shared so the Documents page builds its
 * body from the same schema the route parses, as the Tests page does
 * (createTestSchema).
 */
export const createDocumentSchema = insertDocumentSchema.omit({ createdBy: true, isSample: true });
export type CreateDocument = z.infer<typeof createDocumentSchema>;

/**
 * What POST /api/ai-health may set. Never the engine's benchmark: a figure a
 * person typed in would read as the engine's measurement, so both columns are
 * omitted and the sampler is their only writer. Nor a detection accuracy or a
 * false-positive rate, which nothing here measures: those two stay null.
 */
export const insertAIHealthMetricSchema = createInsertSchema(aiHealthMetrics, {
  modelsLoaded: optionalStringArray,
  lastTrainingDate: optionalDate,
}).omit({
  id: true, timestamp: true, benchmark: true, benchmarkUnmeasured: true, detectionAccuracy: true, falsePositiveRate: true,
});

export const insertAIControlSettingSchema = createInsertSchema(aiControlSettings, {
  activeSystems: optionalStringArray,
}).omit({ id: true, lastModifiedAt: true });

/**
 * An address this deployment will actually try to fetch.
 *
 * `z.string().url()` is not enough on its own: it is `new URL()` underneath,
 * and `new URL("engine.internal:8099")` parses -- `engine.internal:` is read
 * as a scheme. So a host and port with the scheme left off is accepted, and
 * the confusing failure arrives much later, out of fetch, in front of
 * somebody who has already closed the settings screen.
 */
const httpUrl = z
  .string()
  .max(2000)
  .refine(
    (value) => {
      try {
        return ["http:", "https:"].includes(new URL(value).protocol);
      } catch {
        return false;
      }
    },
    { message: "must be an http:// or https:// address" },
  );

// Every field optional and nullable: a settings form saves what it was given
// and leaves the rest alone. Checked here rather than at the point of use, so
// a typo is refused while somebody is still looking at the field.
export const updateConnectionSettingsSchema = z.object({
  engineUrl: httpUrl.or(z.literal("")).nullish(),
  engineKey: z.string().max(500).or(z.literal("")).nullish(),
  assistantUrl: httpUrl.or(z.literal("")).nullish(),
  assistantKey: z.string().max(500).or(z.literal("")).nullish(),
  assistantModel: z.string().max(200).or(z.literal("")).nullish(),
});

export const insertAIChatMessageSchema = createInsertSchema(aiChatMessages, {
  message: z.string().min(1).max(20000),
  sender: z.enum(["user", "ai", "system"]),
  attachments: optionalJson,
}).omit({ id: true, timestamp: true });

export const insertClassifierSchema = createInsertSchema(classifiers, {
  name: z.string().min(1).max(200),
  type: z.string().min(1).max(100),
  // A whole percentage. The page's number box alone held it to the range.
  accuracy: z.number().int().min(0).max(100),
  lastTrainedAt: optionalDate,
}).omit({ id: true, createdAt: true });

/**
 * What a caller may set when minting an API key: a name to tell it apart later.
 * The secret, its hash, its prefix and every timestamp are the server's to set —
 * a caller cannot choose the key, and the key never comes back over this schema.
 */
export const createApiKeySchema = z.object({
  name: z.string().trim().min(1).max(120),
});

/** What an administrator says of somebody the provider knows: the account they get here. */
export const acceptProviderIdentitySchema = z.object({
  username: z.string().trim().min(1).max(64),
  role: z.enum(USER_ROLES),
}).strict();

/** What an administrator says of a new emergency account: whose it is. The code is the server's to make. */
export const createEmergencyAccountSchema = z.object({
  holder: z.string().trim().min(1).max(120),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type PublicUser = Omit<User, "password">;
export type InsertClient = z.infer<typeof insertClientSchema>;
export type Client = typeof clients.$inferSelect;
export type InsertSite = z.infer<typeof insertSiteSchema>;
export type Site = typeof sites.$inferSelect;
export type InsertTest = z.infer<typeof insertTestSchema>;
/**
 * A row as storage writes one: a person's or the scan route's test (InsertTest,
 * a client named), or a scan adopted from the backend's record whose
 * engagement no client here names (`clientId: null`; server/backend-adoption.ts).
 */
export type NewTest = Omit<InsertTest, "clientId"> & { clientId: string | null };
export type Test = typeof tests.$inferSelect;
export type InsertFinding = z.infer<typeof insertFindingSchema>;
export type FindingSighting = typeof findingSightings.$inferSelect;
export type FindingCheck = typeof findingChecks.$inferSelect;
export type RetestWatch = typeof retestWatches.$inferSelect;
export type CollectWatch = typeof collectWatches.$inferSelect;
export type OwedPauseRow = typeof owedPauses.$inferSelect;
export type Finding = typeof findings.$inferSelect;

/**
 * The states a finding can be in.
 *
 * `fixed` is absent from what a person may set, on purpose. It is a claim
 * about the customer's system, and only a retest the engine answered `closed`
 * may make it. The other three are opinions and are stored as opinions.
 */
export const SETTABLE_FINDING_STATUS = ["open", "acknowledged", "accepted"] as const;
export const FINDING_STATUS = [...SETTABLE_FINDING_STATUS, "fixed"] as const;
export type FindingStatus = (typeof FINDING_STATUS)[number];
export type InsertDocument = z.infer<typeof insertDocumentSchema>;
export type Document = typeof documents.$inferSelect;
export type InsertActivityLog = z.infer<typeof insertActivityLogSchema>;
export type ActivityLog = typeof activityLogs.$inferSelect;
/** A reading as the sampler writes it: what the API may set, the engine's benchmark, and the two figures that are always null. */
export type InsertAIHealthMetric = z.infer<typeof insertAIHealthMetricSchema> & {
  detectionAccuracy?: null;
  falsePositiveRate?: null;
  benchmark?: BenchmarkReading | null;
  benchmarkUnmeasured?: string | null;
};
export type AIHealthMetric = typeof aiHealthMetrics.$inferSelect;
export type InsertAIControlSetting = z.infer<typeof insertAIControlSettingSchema>;
export type AIControlSetting = typeof aiControlSettings.$inferSelect;
export type InsertAIChatMessage = z.infer<typeof insertAIChatMessageSchema>;
export type AIChatMessage = typeof aiChatMessages.$inferSelect;
export type PermissionChange = typeof permissionChanges.$inferSelect;
export type NewPermissionChange = Omit<PermissionChange, "seq" | "at">;
export type ConnectionSetting = typeof connectionSettings.$inferSelect;
export type UpdateConnectionSettings = z.infer<typeof updateConnectionSettingsSchema>;
export type InsertClassifier = z.infer<typeof insertClassifierSchema>;
export type Classifier = typeof classifiers.$inferSelect;
export type ApiKey = typeof apiKeys.$inferSelect;
/** An API key as it is safe to return: never its hash. */
export type PublicApiKey = Omit<ApiKey, "keyHash">;
export type CreateApiKey = z.infer<typeof createApiKeySchema>;
export type KnownDeployment = typeof knownDeployments.$inferSelect;
export type ProviderIdentity = typeof providerIdentities.$inferSelect;
/** Somebody as the provider named them. */
export type ProviderSeen = Pick<ProviderIdentity, "issuer" | "subject" | "name" | "email">;
export type EmergencyAccount = typeof emergencyAccounts.$inferSelect;
/** An emergency account as it is shown to an administrator: never its hash. */
export type PublicEmergencyAccount = Omit<EmergencyAccount, "codeHash">;
/** What a use of an emergency account writes to it. */
export type EmergencyUse = Pick<EmergencyAccount, "lastUsedAt" | "lastUsedFrom" | "lastUseWasDrill"> & { lastDrillAt?: Date };

/**
 * How many seeded rows are still in the database, per table.
 *
 * Shared with the client because the notice on the dashboard states these
 * numbers rather than saying "some of this is sample data", which is the kind
 * of hedge a reader discounts.
 */
export interface SampleDataCounts {
  clients: number;
  sites: number;
  tests: number;
  documents: number;
  /** Findings across the seeded tests: what the severity totals are inflated by. */
  findings: number;
}
