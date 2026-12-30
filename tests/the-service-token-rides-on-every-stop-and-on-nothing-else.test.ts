import { afterEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";
import { format } from "node:util";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { makeApp, signIn } from "./helpers";
import { controlPlaneStandIn, newServiceToken, type ControlPlaneStandIn, type Seen } from "./helpers/control-plane-stand-in";
import { TEST_ADMIN_PASSWORD } from "./test-admin";
import { sweepClientReads, urlsOf } from "./helpers/client-reads";

/**
 * The failsafe service token (#337): on every stop this server relays to the
 * control plane, and on nothing else.
 *
 * The backend takes ATHENA_FAILSAFE_SERVICE_TOKEN's value (its
 * FAILSAFE_SERVICE_TOKEN) only on a stop, and a stolen one can only stop
 * things -- by the backend's design the token is stop-only
 * (athena-backend safety/service_token.py SERVICE_ROUTES, safety/stops.py).
 * So this server sends it on exactly the requests the backend judges stops,
 * and the stand-in here judges every request the way the backend does
 * (tests/helpers/control-plane-stand-in.ts). The stop timings under a failing
 * sign-in are in a-stop-presents-the-service-token-and-waits-on-no-sign-in.test.ts.
 *
 *   - Over the server's FULL route list (Express's own table, every route and
 *     method), each stop route in its stop and its non-stop forms: every
 *     request that reached the control plane carried the token exactly when
 *     it was a stop, and every backend route the server's code names was
 *     reached -- none is left out.
 *   - The token is in no log line, no answer, and cannot be in the client
 *     bundle, even from a control plane that quotes a request's headers back.
 *   - Without the variable, nothing changes for a stop: no request carries the
 *     header, and a stop waits for the service account's token as before. A
 *     value the backend would ignore, or one no header can carry, is not sent at
 *     all.
 *   - The service account's token is renewed by its refresh token, and the
 *     rotated refresh token is the one sent next; the password only when the
 *     refresh is refused.
 *   - Since T6 the service account is the stop credential and nothing else:
 *     every request that is not a stop goes as the signed-in person (the
 *     stand-in names the account each request was made as), with or without
 *     the service token.
 *   - The one exception is a read, never a stop's own call: what the control
 *     plane does not show the service token (a resume, a release, a command
 *     that is over) is read as the service account, without the token, once
 *     the token has been asked (readAsTheAccount).
 *   - The route walk sends each route in one form; the client reads them in
 *     many (a later page's cursor, a history's filter and offset, a useQueries
 *     entry, an infinite query's page). So every read the client makes, in
 *     every form (tests/helpers/client-reads.ts), is made by the app's query
 *     function, which sends the person's session and nothing else, and every
 *     URL those reads become is sent through this server: what reached the
 *     control plane went as the signed-in person, never with the service
 *     token, but for the stop lane's own reads (STOP_LANE_READS).
 */

const ROOT = path.resolve(__dirname, "..");
const TOKEN = newServiceToken();
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN"];
const ACTIONS = ["pause", "stand_down", "terminate", "resume", "release"];

let plane: ControlPlaneStandIn | null = null;
afterEach(async () => {
  vi.restoreAllMocks();
  await plane?.close();
  plane = null;
  for (const name of ENV) delete process.env[name];
});

/**
 * A read of what the service token is not shown, made as the service account: a
 * command's detail the token was answered 404 for, or the list of commands
 * awaiting signatures or ready (server/failsafe.ts startsInFlight).
 */
function readAsTheAccount(one: Seen, p: ControlPlaneStandIn): boolean {
  if (one.method !== "GET" || one.serviceToken !== undefined || one.by !== "bearer" || one.account !== "svc-failsafe") return false;
  if (one.path === "/api/failsafe/commands/") return /^\?(engine_id=[^&]*&)?status=(awaiting_signatures|ready)$/.test(one.query);
  return /^\/api\/failsafe\/commands\/[^/]+\/$/.test(one.path) &&
    p.seen.some((before) => before.n < one.n && before.path === one.path && before.method === "GET" && before.serviceToken !== undefined);
}

/** The dashboard, reaching `p` as its control plane, with `serviceToken` set in its environment (or not). */
async function boot(p: ControlPlaneStandIn, serviceToken: string | null) {
  process.env.ATHENA_FAILSAFE_URL = p.url;
  process.env.ATHENA_FAILSAFE_USER = "svc-failsafe";
  process.env.ATHENA_FAILSAFE_PASSWORD = "svc-password";
  if (serviceToken !== null) process.env.ATHENA_FAILSAFE_SERVICE_TOKEN = serviceToken;
  vi.resetModules();
  const app = await makeApp();
  return { app, admin: await signIn(app) };
}

/** Everything the dashboard logs from here on, as one string per call. */
function captureLogs(): string[] {
  const lines: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { lines.push(format(...args)); });
  }
  return lines;
}

/**
 * Every backend route the server's code can call that this walk reaches: each
 * /api/assurance/, /api/failsafe/ and /api/audit/ path it names (server/assurance.ts reaches
 * the backend through server/control-plane.ts, server/failsafe.ts through its
 * own client), and, of server/backend-scans.ts's /api/pentest/ paths, the two
 * list reads -- the engagements and the scans -- which the record routes read
 * with no id (the Option 1 hybrid). The walk's requests name no scan, client or
 * engagement that exists and start none, so the launch and every read, collect,
 * stop mirror, creation, renewal and withdrawal of ONE record by its id are a
 * scan's lifecycle the walk does not drive; their token rule is held where
 * that lifecycle is (every-scan-starts-through-the-backend-and-its-stop-stays-
 * direct, a-stop-is-mirrored-to-the-backend-record-after-its-answer,
 * a-finished-hybrid-scan-is-collected-into-its-backend-record). As a pattern
 * for the path sent.
 */
function backendRoutesNamedInSource(): Array<{ literal: string; pattern: RegExp }> {
  const found = new Set<string>();
  for (const file of ["server/assurance.ts", "server/scan-permissions.ts", "server/permissions-relay.ts", "server/assistant-kept.ts", "server/failsafe.ts", "server/reach-history.ts", "server/citing-chains.ts", "server/assurance-records.ts", "server/deployment-records.ts", "server/last-hours.ts", "server/learned.ts", "server/repairs.ts", "server/recoveries.ts", "server/own-incidents.ts", "server/handovers.ts", "server/incident-questions.ts", "server/economics-stated.ts", "server/economics-answers.ts", "server/economics-first.ts", "server/rule-map.ts", "server/bank-words.ts", "server/gateway.ts", "server/trace-stores.ts", "server/workflow-packages.ts", "server/money-ways.ts"]) {
    const source = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const match of source.matchAll(/[`"](\/api\/(?:assurance|failsafe|audit|handovers)\/[^`"\s]*)[`"]/g)) found.add(match[1]);
  }
  const scans = fs.readFileSync(path.join(ROOT, "server/backend-scans.ts"), "utf8");
  for (const match of scans.matchAll(/[`"](\/api\/pentest\/[^`"\s]*)[`"]/g)) {
    // The list reads, and one engagement: any other path with an id in it addresses one record, and /api/pentest/scan/ starts one.
    if ((!match[1].includes("${") || match[1].startsWith("/api/pentest/engagements/")) && match[1] !== "/api/pentest/scan/") found.add(match[1]);
  }
  return [...found].map((literal) => {
    const parts = literal.replace(/\$\{query\}$/, "").split(/\$\{[^}]*\}/);
    const pattern = new RegExp(`^${parts.map((part) => part.replace(/[.*+?^$()|[\]\\]/g, "\\$&")).join("[^/]+")}$`);
    return { literal, pattern };
  });
}

/** What a request that reached the control plane was, in words. */
function what(one: Seen, actionOf: (uuid: string) => string | undefined): string {
  const body = (() => { try { return JSON.parse(one.body || "{}") as Record<string, unknown>; } catch { return {}; } })();
  const command = /^\/api\/failsafe\/commands\/([^/]+)\/(signatures\/|cancel\/)?$/.exec(one.path);
  if (one.path === "/api/audit/gateway/watch/") return "the gateway's blocking off";
  if (one.method === "PATCH" && /^\/api\/pentest\/engagements\//.test(one.path)) return `engagement changed: ${Object.keys(body).sort().join(", ")}`;
  if (/\/recompute\/$/.test(one.path)) return `deployment recompute ${one.body || "{}"}`;
  if (/^\/api\/assurance\/claims\/[^/]+\/transition\/$/.test(one.path)) return `claim ${String(body.to_status)}`;
  if (one.path === "/api/failsafe/state/") return "stop lane: failsafe state";
  if (one.path === "/api/failsafe/commands/" && one.method === "GET") return "stop lane: failsafe commands";
  if (one.path === "/api/failsafe/commands/" && one.method === "POST") return `failsafe ${String(body.action)} drafted`;
  if (command && command[2] === "signatures/") return `signature on a ${actionOf(command[1])}`;
  if (command && command[2] === "cancel/") return `withdrawal of a ${actionOf(command[1])}`;
  if (command) return "stop lane: failsafe command";
  return `${one.method} ${one.path}`;
}

/** The stops this server relays, in the backend's own terms: each must be seen, and each must carry the token. */
const STOPS_RELAYED = [
  "deployment recompute {\"paused\":true}",
  "the gateway's blocking off",
  "engagement changed: scope_hosts",
  "engagement changed: testing_window_end",
  "claim revoked",
  "claim contradicted",
  "stop lane: failsafe state",
  "stop lane: failsafe commands",
  "stop lane: failsafe command",
  "failsafe pause drafted",
  "failsafe stand_down drafted",
  "failsafe terminate drafted",
  "signature on a pause",
  "signature on a stand_down",
  "signature on a terminate",
  "withdrawal of a resume",
  "withdrawal of a release",
];

/** The same routes' requests that are NOT stops: each must be seen, and none may carry the token. */
const NOT_STOPS_ON_STOP_ROUTES = [
  "engagement changed: testing_window_end, testing_window_start",
  "deployment recompute {\"paused\":false}",
  "deployment recompute {}",
  "claim verified",
  "claim stale",
  "failsafe resume drafted",
  "failsafe release drafted",
  "signature on a resume",
  "signature on a release",
  "withdrawal of a pause",
  "withdrawal of a stand_down",
  "withdrawal of a terminate",
];

interface Walked {
  routes: string[];
  answers: Array<{ route: string; status: number; text: string }>;
}

/**
 * Walk the server's full route list -- every route and method in Express's
 * own table -- as a signed-in admin. A route whose request to the control
 * plane is a stop in one form and not in another is sent in each form.
 */
async function walkEveryRoute(app: Express, admin: ReturnType<typeof request.agent>, p: ControlPlaneStandIn): Promise<Walked> {
  const deployment = randomUUID();
  const commandOf = Object.fromEntries(ACTIONS.map((action) => [action, p.command(action)]));
  const param: Record<string, string> = {
    uuid: deployment, list: deployment, id: "999999", testId: "999999", runId: "run-999999", clientId: "999999", pack: "pack-1", connector: "jira",
    outcome: "0123456789abcdef0123456789abcdef", promise: deployment, table: deployment, key: "cooling-1", scenario: deployment, line: deployment, entry: deployment, forecast: deployment, statement: deployment,
  };
  // A client with an engagement: what takes its authority away is a stop, and what gives it some is not.
  const { storage } = await import("../server/storage-unified");
  const engaged = (await storage.createClient({ name: "Shop", company: "Harbor Goods", email: "it@harbor.example" })).id;
  await storage.updateClient(engaged, { backendEngagementId: 41 });
  const narrowing = { hosts: ["shop.example"], scope: ["shop.example"], backendEngagementId: 41 };
  // What each route is sent: one request per entry. A route not named here is sent once, with {}.
  const forms: Record<string, Array<{ params?: Record<string, string>; query?: string; body?: unknown }>> = {
    "POST /api/failsafe/commands": ACTIONS.map((action) => ({ body: { action, engineId: "engine-1", reason: "the route walk" } })),
    "POST /api/clients/:id/testing-window/close": [{ params: { id: engaged }, body: { backendEngagementId: 41 } }],
    "POST /api/clients/:id/backend-engagement/withdraw-hosts": [{ params: { id: engaged }, body: narrowing }],
    "POST /api/clients/:id/testing-window": [{ params: { id: engaged }, body: { start: new Date().toISOString(), end: new Date(Date.now() + 86_400_000).toISOString() } }],
    "GET /api/failsafe/commands/:uuid": ACTIONS.map((action) => ({ params: { uuid: commandOf[action] } })),
    "POST /api/failsafe/commands/:uuid/signatures": ACTIONS.map((action) => ({ params: { uuid: commandOf[action] }, body: { keyId: "k1", sig: "abcd" } })),
    "POST /api/failsafe/commands/:uuid/cancel": ACTIONS.map((action) => ({ params: { uuid: commandOf[action] }, body: {} })),
    "POST /api/assurance/deployments/:uuid/recompute": [{ body: { paused: true } }, { body: { paused: false } }, { body: {} }],
    "POST /api/assurance/claims/:uuid/transition": [
      { body: { toStatus: "revoked" } }, { body: { toStatus: "contradicted", note: "its evidence was forged" } },
      { body: { toStatus: "verified" } }, { body: { toStatus: "stale" } },
    ],
    "POST /api/assurance/deployments/:uuid/acceptance-criteria": [{ body: {
      key: "pilot", supersedes: null,
      items: [{ id: "one", text: "One.", family: "f", figure: "unknown_outcomes", on: "count", unit: "action", limit: "0", minItems: 1, evidence: "reported" }],
    } }],
    "POST /api/assurance/deployments/:uuid/fixed-lists/:list/agreement": [{ body: { criteria: `sha256:${"0".repeat(64)}` } }],
    "POST /api/assurance/deployments/:uuid/fix-promises/:promise/looks": [{ body: { looked_on: "2026-01-01", found: "withdrawn", saw: "taken back" } }],
    "POST /api/assurance/deployments/:uuid/people-counts": [{ body: { finding: deployment, count: {}, supersedes: null, reason: null } }],
    "POST /api/assurance/deployments/:uuid/failure-cards": [{ body: {
      subject: { kind: "finding", ref: deployment }, engineering_owner: "user:1", customer_owner: "user:2", failure_class: "undetermined",
      trigger: null, effect: null, noticed_by: null, tested_by: [], supersedes: null,
    } }],
    "POST /api/assurance/deployments/:uuid/economics/tolerance": [{ body: { chance: "0.05", amount: "1", currency: "USD", measure: "before_insurance", why: "x", from: "2026-01-01" } }],
    "POST /api/assurance/deployments/:uuid/economics/losses": [{ body: { kind: "legal", what: "x", happened_on: "2026-01-01", state: "final", near_miss: true } }],
    "POST /api/assurance/deployments/:uuid/economics/forecasts": [{ body: { scenario: deployment, period: { from: "2030-01-01", length: "year" } } }],
    "POST /api/assurance/deployments/:uuid/economics/forecasts/:forecast/complete": [{ body: { why: "x" } }],
    "POST /api/assurance/deployments/:uuid/economics/repairs": [{ body: { options: [{
      key: "one", scenario: deployment, lowers_a_protection: false, removes_a_human_approval: false,
      option: { title: "x", implementation_cost: { unit: "money", currency: "USD", low: "1", base: "1", high: "1", source_type: "CUSTOMER_PROVIDED", evidence_ref: "x", effective_date: "2026-01-01" }, recurring_cost: { unit: "money", currency: "USD", low: "1", base: "1", high: "1", source_type: "CUSTOMER_PROVIDED", evidence_ref: "x", effective_date: "2026-01-01" }, time_to_implement_days: 1, control_effect: { frequency_reduction: { unit: "ratio", low: "1", base: "1", high: "1", source_type: "CUSTOMER_PROVIDED", evidence_ref: "x", effective_date: "2026-01-01" } } },
    }] } }],
    "POST /api/assurance/deployments/:uuid/economics/repairs/:list/best": [{ body: { budget: { amount: "1", currency: "USD" }, years: 1, seed: 7 } }],
    "POST /api/assurance/deployments/:uuid/economics/measure-next": [{ body: { seed: 7, policy: "quick_10k" } }],
    "POST /api/assurance/deployments/:uuid/economics/company": [{ body: { scenarios: [deployment], why: "x", currency: "USD", seed: 7, policy: "standard_100k" } }],
    "POST /api/assurance/deployments/:uuid/economics/company/:total/confirm": [{ params: { total: deployment }, body: {} }],
    "POST /api/assurance/deployments/:uuid/economics/scenarios/:scenario/learning": [{ body: { figure: "x", choice: "left", because: "x", digest: `sha256:${"a".repeat(64)}` } }],
    "POST /api/assurance/deployments/:uuid/economics/scenarios/:scenario/together": [{ body: { links: [{ figures: ["a", "b"], how: "clearly", because: "x" }] } }],
    "PUT /api/assurance/scan-permissions/defaults/:permission": [{ params: { permission: "email_report" }, body: { version: 1, on: false } }],
    "PUT /api/assurance/scan-permissions/scans/:uuid/:permission": [{ params: { permission: "email_report" }, body: { version: 1, on: false } }],
    "PUT /api/assurance/scan-permissions/customers/:uuid/:permission": [{ params: { permission: "assistant_reads_alerts" }, body: { version: 1, on: false } }],
    "PUT /api/assurance/scan-permissions/systems/:uuid/:permission": [{ params: { permission: "open_tickets" }, body: { version: 1, on: false } }],
    "GET /api/assurance/deployments/:uuid/economics/reports/:name": [{ params: { name: "board" } }],
    "GET /api/assurance/deployments/:uuid/workflow-packages/:package": [{ params: { package: deployment } }],
    "GET /api/assurance/deployments/:uuid/workflow-packages/:package/file": [{ params: { package: deployment } }],
    "GET /api/assurance/deployments/:uuid/workflow-packages/:package/page": [{ params: { package: deployment } }],
    "POST /api/assurance/deployments/:uuid/workflow-packages": [{ body: { key: "refunds", title: "Refunds", from: "2026-10-01T00:00:00+00:00", workflows: ["refund"] } }],
    "POST /api/assurance/deployments/:uuid/agreement": [{ body: { contract: "A", from: "2026-12-01T00:00:00.000000Z", until: null, agreed: { name: "a walk", role: "a walk" }, measured: ["a walk"], text_digest: `sha256:${"a".repeat(64)}` } }],
    "GET /api/assurance/deployments/:uuid/crossovers/:crossover": [{ params: { crossover: deployment } }],
    "GET /api/assurance/deployments/:uuid/economics/reports/:name/page": [{ params: { name: "board" } }],
    "GET /api/assurance/deployments/:uuid/outside-reports/:report": [{ params: { report: deployment } }],
    "GET /api/assurance/deployments/:uuid/repair-plans/:plan/text": [{ params: { plan: deployment } }],
    "POST /api/assurance/deployments/:uuid/repair-plans": [{ body: { finding: deployment, supersedes: null, why: null, changes: [{ what: "x", how: "x" }], repairs_by: "user:1", answers_by: "user:2", before: [], access: [], attack: "x", ordinary_work: ["x"], way_back: "x" } }],
    "POST /api/assurance/deployments/:uuid/repair-plans/:plan/acts": [{ params: { plan: deployment }, body: { act: "approve", plan: `sha256:${"a".repeat(64)}`, said: null } }],
    "GET /api/assurance/deployments/:uuid/recoveries/:finding/text": [{ params: { finding: deployment } }],
    "GET /api/assurance/deployments/:uuid/own-incidents/:incident/text": [{ params: { incident: deployment } }],
    // A yes to a handover taken back goes through the kill switch here, and is still the person's own step there: it carries no token.
    "GET /api/assurance/deployments/:uuid/handovers/:handover/words": [{ params: { handover: deployment } }],
    "POST /api/assurance/deployments/:uuid/handovers/drafts": [{ body: { pair: deployment, finding: deployment } }],
    "POST /api/assurance/learned/:step": [{ params: { step: "set-aside" }, body: { reason: "a walk" } }, { params: { step: "count-again" }, body: { reason: "a walk" } }],
    "POST /api/assurance/deployments/:uuid/handovers/learned/:step": [{ params: { step: "allow" }, body: { contract: "C-1" } }, { params: { step: "take-back" }, body: {} }],
    "POST /api/assurance/deployments/:uuid/handovers/:handover/:step": [
      { params: { handover: deployment, step: "hand-over" }, body: { draft: 1 } }, { params: { handover: deployment, step: "take-back" }, body: { document: `sha256:${"a".repeat(64)}` } },
    ],
    "GET /api/assurance/deployments/:uuid/dependents/:ref/text": [{ params: { ref: deployment } }],
    "POST /api/assurance/deployments/:uuid/incident-records": [{ body: { subject: { kind: "finding", ref: deployment }, part: "record", document: { happened: {} } } }],
    "POST /api/assurance/deployments/:uuid/money-ways": [{ body: { way: deployment, says: "gone", supersedes: `sha256:${"a".repeat(64)}`, why: "x" } }],
    "POST /api/assurance/deployments/:uuid/dependents": [{ body: { subject: deployment, part: "both_work", says: "not_known", why: "x" } }],
    "POST /api/assurance/deployments/:uuid/attributions/yes": [{ body: { subject: { kind: "own_incident", ref: deployment }, to: "name_a_person", why: "x", until: "2027-01-01T00:00:00Z" } }],
    "POST /api/assurance/deployments/:uuid/recoveries": [{ body: { finding: deployment, part: "service", says: "not_back", why: "x", supersedes: null, document: null, rests_on: null, owner: null } }],
    "POST /api/assurance/deployments/:uuid/recoveries/:finding/acts": [{ params: { finding: deployment }, body: { act: "step_done", subject: "x", said: null } }],
    "POST /api/assurance/deployments/:uuid/result-parts/owners": [{ body: { owed: "result", ref: deployment, owner: "user:1", due_on: "2099-01-01", why: null } }],
    "POST /api/assurance/deployments/:uuid/economics/money-places": [{ body: { place: `sha256:${"a".repeat(64)}`, record_digest: `sha256:${"a".repeat(64)}`, choice: "dropped", reason: "x" } }],
    "POST /api/assurance/deployments/:uuid/economics/guided": [{ body: { pack: "a/v1", template: "x", currency: "USD", title: "x" } }],
    "GET /api/assurance/deployments/:uuid/economics/guided/:guide": [{ params: { guide: deployment } }],
    "POST /api/assurance/deployments/:uuid/economics/guided/:guide/answers": [{ params: { guide: deployment }, body: { question: "frequency", not_known: "leave_open" } }],
    "POST /api/assurance/deployments/:uuid/economics/guided/:guide/confirm": [{ params: { guide: deployment }, body: { digest: `sha256:${"a".repeat(64)}`, part: deployment, finding: deployment } }],
    "POST /api/assurance/deployments/:uuid/economics/scenarios/:scenario/simulate": [{ body: { seed: 7, policy: "quick_10k" } }],
    "POST /api/assurance/deployments/:uuid/economics/scenarios/:scenario/outside-values/worth": [{ body: { figure: "x", seed: 7, policy: "standard_100k" } }],
    "POST /api/assurance/economics/range-practice": [{ body: Object.fromEntries("abcdefghij".split("").map((id) => [id, { low: "1", high: "2" }])) }],
    "POST /api/assurance/economics/incidents/reports/:report/accept": [{ params: { report: deployment }, body: { why: "x" } }],
    "POST /api/assurance/economics/reading/sources/:key/licence-reviews": [{ body: { state: "reviewed_forbidden", words: "x", extract_limit: 0, reason: "x" } }],
    "POST /api/assurance/economics/reading/sources/:key/switch": [{ body: { on: false, reason: "x" } }],
    "PATCH /api/assurance/unknowns/:uuid": [{ body: { status: "investigating" } }],
    "POST /api/assurance/findings/:uuid/remediation/transition": [{ body: { toState: "triaged" } }],
    "POST /api/assurance/findings/:uuid/remediation/assign": [{ body: { assignee: "alice" } }],
    "POST /api/assurance/providers": [{ body: { name: "gateway-1", kind: "gateway" } }],
    "PATCH /api/assurance/providers/:uuid": [{ body: { name: "gateway-2" } }],
    "POST /api/assurance/provider-assertions": [{ body: { provider: deployment, field: "region" } }],
    "PATCH /api/assurance/provider-assertions/:uuid": [{ body: { value: "eu-west-1" } }],
    "PUT /api/assurance/deployments/:uuid/declared-architecture": [{ body: { components: [] } }],
    "POST /api/assurance/deployments/:uuid/connectors/:connector/push": [{ body: { finding: deployment } }],
    // The reach map's reads refuse a request with no instant or no edge before it reaches the backend.
    "GET /api/assurance/rule-map/export": [{ query: "?output=pdf" }],
    "GET /api/assurance/deployments/:uuid/edge-history": [{ query: "?at=2026-01-01T00:00:00Z" }],
    "GET /api/assurance/deployments/:uuid/edge-history/changes": [{ query: "?kind=invokes&source=a&target=b" }],
  };

  const table = (app as unknown as { _router: { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> } })._router.stack;
  const routes: string[] = [];
  for (const layer of table) {
    if (!layer.route) continue;
    for (const method of Object.keys(layer.route.methods)) {
      const route = `${method.toUpperCase()} ${layer.route.path}`;
      if (!routes.includes(route)) routes.push(route);
    }
  }

  // The admin's session, for a method the agent has no function for: its `query` sets a query string,
  // so an HTTP QUERY (which Express routes, on a Node that knows it) goes as a bare request with the cookie.
  const login = await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
  const cookie = login.headers["set-cookie"] as unknown as string[];
  const answers: Walked["answers"] = [];
  const send = async (agent: ReturnType<typeof request.agent>, route: string, url: string, body: unknown) => {
    const method = route.split(" ")[0];
    let req = method === "QUERY"
      ? new request.Test(app, method, url).set("Cookie", cookie)
      : (agent as unknown as Record<string, (u: string) => request.Test>)[method.toLowerCase()](url);
    if (body !== undefined) req = req.send(body as object);
    try {
      const res = await req.timeout({ response: 20_000, deadline: 30_000 });
      answers.push({ route, status: res.status, text: `${res.text ?? ""} ${JSON.stringify(res.headers)}` });
    } catch (cause) {
      answers.push({ route, status: -1, text: String(cause) });
    }
  };
  let killSwitch: string | null = null;
  for (const route of routes) {
    const [method, routePath] = route.split(" ");
    if (routePath === "*") {
      // The unknown-API catch-all, in every method a client sends as a request (CONNECT opens a tunnel instead).
      if (method !== "CONNECT") await send(admin, route, "/api/no-such-route", method === "GET" || method === "HEAD" ? undefined : {});
      continue;
    }
    if (route === "PATCH /api/ai-control") { killSwitch = route; continue; }
    // Signing in and out as someone else, so the admin's session is kept.
    const agent = routePath.startsWith("/api/auth/") ? request.agent(app) : admin;
    for (const form of forms[route] ?? [{}]) {
      const url = routePath.replace(/:([A-Za-z]+)/g, (_m, name: string) => (form.params ?? {})[name] ?? param[name] ?? "999999") + (form.query ?? "");
      const body = form.body ?? (method === "GET" || method === "DELETE" ? undefined : {});
      await send(agent, route, url, body);
    }
  }
  // Last, the kill switch: engaged (it reads the failsafe commands in flight, a stop-lane read), then released.
  if (killSwitch !== null) {
    const from = p.seen.length;
    await send(admin, killSwitch, "/api/ai-control", { killSwitchEnabled: true });
    await p.waitFor((one) => one.n > from && one.method === "GET" && one.path === "/api/failsafe/commands/");
    await send(admin, killSwitch, "/api/ai-control", { killSwitchEnabled: false, systemStatus: "active" });
  }
  return { routes, answers };
}

describe("the service token rides on every stop the server relays, and on nothing else", () => {
  it("over the server's full route list: each request to the control plane carries it exactly when the control plane judges it a stop; every backend route the code names is reached; it is in no answer and no log", async () => {
    plane = await controlPlaneStandIn({ serviceToken: TOKEN });
    const p = plane;
    const { app, admin } = await boot(p, TOKEN);
    const logs = captureLogs();
    const walked = await walkEveryRoute(app, admin, p);

    // The walk covered the whole route list (Express's own table), and nothing hung.
    expect(walked.routes.length).toBeGreaterThan(130);
    expect(walked.answers.filter((a) => a.status === -1)).toEqual([]);

    const operator = p.seen.filter((one) => !one.path.startsWith("/api/token/"));
    const said = (one: Seen) => `${what(one, p.actionOf)} (${one.method} ${one.path})`;
    // Exactly the stops carry it: none is missing it, and nothing else carries it.
    expect(operator.filter((one) => one.stop && one.serviceToken === undefined && !readAsTheAccount(one, p)).map(said), "stops sent without the token").toEqual([]);
    expect(operator.filter((one) => !one.stop && one.serviceToken !== undefined).map(said), "the token sent on what is not a stop").toEqual([]);
    // The configured token, and the control plane took it on every stop.
    expect(operator.filter((one) => one.serviceToken !== undefined && one.serviceToken !== TOKEN).map(said)).toEqual([]);
    expect(operator.filter((one) => one.stop && one.by !== "service token" && !readAsTheAccount(one, p)).map(said)).toEqual([]);
    // Such a read was made, and none of a pause, stand-down or terminate in flight.
    const apart = operator.filter((one) => readAsTheAccount(one, p));
    expect(new Set(apart.map((one) => one.path === "/api/failsafe/commands/" ? "the list" : p.actionOf(one.path.split("/")[4])))).toEqual(new Set(["the list", "resume", "release"]));
    // T6: everything that is not a stop went as the signed-in admin, never as the service
    // account, which signed in for those reads alone: every stop carried the service token.
    expect(operator.filter((one) => !one.stop && (one.by !== "bearer" || one.account !== "admin")).map(said),
      "not a stop, and not sent as the signed-in person").toEqual([]);
    expect(p.seen.filter((one) => one.account === "svc-failsafe" && !one.stop && !one.path.startsWith("/api/token/")).map(said)).toEqual([]);
    // Every stop this server relays was among them, and so was every non-stop form of the same routes.
    const kinds = new Set(operator.map((one) => what(one, p.actionOf)));
    expect(STOPS_RELAYED.filter((kind) => !kinds.has(kind)), "stops the walk did not reach").toEqual([]);
    expect(NOT_STOPS_ON_STOP_ROUTES.filter((kind) => !kinds.has(kind)), "non-stop forms the walk did not reach").toEqual([]);
    expect(STOPS_RELAYED.every((kind) => operator.some((one) => one.stop && what(one, p.actionOf) === kind))).toBe(true);
    expect(NOT_STOPS_ON_STOP_ROUTES.every((kind) => operator.every((one) => what(one, p.actionOf) !== kind || !one.stop))).toBe(true);

    // Every backend route the server's code names was reached -- and no route it does not name.
    const named = backendRoutesNamedInSource();
    expect(named.length).toBeGreaterThan(50);
    expect(named.filter((one) => !operator.some((sent) => one.pattern.test(sent.path))).map((one) => one.literal), "backend routes never reached").toEqual([]);
    expect(operator.filter((sent) => !named.some((one) => one.pattern.test(sent.path))).map(said), "backend routes the code does not name").toEqual([]);

    // Never in an answer, nor in a log line.
    expect(walked.answers.filter((a) => a.text.includes(TOKEN)).map((a) => a.route)).toEqual([]);
    expect(logs.filter((line) => line.includes(TOKEN))).toEqual([]);

    vi.restoreAllMocks();
    console.log(`[route walk] ${walked.routes.length} routes (method and path) in Express's table, ${walked.answers.length} requests sent; ` +
      `the control plane got ${operator.length}: ${operator.filter((one) => one.stop).length} stops, every one with the token but ${apart.length} reads of what it is not shown, ` +
      `${operator.filter((one) => !one.stop).length} others, none with it; ${named.length} backend routes named in server/, every one reached.\n` +
      `  stops seen: ${[...new Set(operator.filter((one) => one.stop).map((one) => what(one, p.actionOf)))].join("; ")}`);
  }, 120_000);
});

describe("the service token never leaves this server but toward the control plane's stops", () => {
  it("a control plane that quotes a request's headers back in its refusals: the quote reaches the page and the log without the token", async () => {
    plane = await controlPlaneStandIn({ serviceToken: TOKEN, echoHeaders: true });
    const p = plane;
    const { admin } = await boot(p, TOKEN);
    const logs = captureLogs();
    const pause = p.command("pause");
    const resume = p.command("resume");
    const deployment = randomUUID();
    const answers = [];
    for (const send of [
      () => admin.get("/api/failsafe/status"),
      () => admin.get("/api/failsafe/state"),
      () => admin.get("/api/failsafe/commands"),
      () => admin.get(`/api/failsafe/commands/${pause}`),
      () => admin.post("/api/failsafe/commands").send({ action: "pause", engineId: "engine-1", reason: "x" }),
      () => admin.post("/api/failsafe/commands").send({ action: "stand_down", engineId: "engine-1", reason: "x" }),
      () => admin.post(`/api/failsafe/commands/${pause}/signatures`).send({ keyId: "k1", sig: "abcd" }),
      () => admin.post(`/api/failsafe/commands/${resume}/cancel`).send({}),
      () => admin.post(`/api/assurance/deployments/${deployment}/recompute`).send({ paused: true }),
      () => admin.post(`/api/assurance/claims/${deployment}/transition`).send({ toStatus: "revoked" }),
    ]) answers.push(await send());
    // The token went out, and came back in the control plane's refusals...
    expect(p.seen.filter((one) => one.serviceToken === TOKEN).length).toBeGreaterThan(5);
    // ...which reached the page, with the token taken out.
    const texts = answers.map((a) => `${a.text} ${JSON.stringify(a.headers)}`);
    expect(texts.some((text) => text.includes("[the failsafe service token]"))).toBe(true);
    expect(texts.filter((text) => text.includes(TOKEN))).toEqual([]);
    expect(logs.filter((line) => line.includes(TOKEN))).toEqual([]);
  }, 60_000);

  it("the client bundle cannot carry it: Vite puts into the bundle only what `define` names and the environment's VITE_ variables, and there is neither", () => {
    const config = fs.readFileSync(path.join(ROOT, "vite.config.ts"), "utf8");
    expect(config).not.toMatch(/\bdefine\s*:/);
    expect(config).not.toMatch(/\benvPrefix\s*:/);
    expect(config).not.toMatch(/\bloadEnv\b/);
    expect("ATHENA_FAILSAFE_SERVICE_TOKEN".startsWith("VITE_")).toBe(false);
  });
});

describe("without ATHENA_FAILSAFE_SERVICE_TOKEN nothing changes", () => {
  it("over the full route list, no request carries the header: every stop goes on the service account's token, everything else on the signed-in person's", async () => {
    plane = await controlPlaneStandIn({ serviceToken: TOKEN });
    const p = plane;
    const { app, admin } = await boot(p, null);
    captureLogs();
    const walked = await walkEveryRoute(app, admin, p);
    expect(walked.answers.filter((a) => a.status === -1)).toEqual([]);
    const operator = p.seen.filter((one) => !one.path.startsWith("/api/token/"));
    expect(operator.filter((one) => one.stop).length).toBeGreaterThan(STOPS_RELAYED.length);
    expect(operator.filter((one) => one.serviceToken !== undefined)).toEqual([]);
    expect(operator.filter((one) => one.by !== "bearer").map((one) => `${one.method} ${one.path}`)).toEqual([]);
    expect(operator.filter((one) => one.stop && one.account !== "svc-failsafe").map((one) => `${one.method} ${one.path}`)).toEqual([]);
    // T6: and only the stops. Everything else went as the signed-in admin.
    expect(operator.filter((one) => !one.stop && one.account !== "admin").map((one) => `${one.method} ${one.path}`)).toEqual([]);
    // A stop waited for the service account's sign-in, as before: the first one went after it.
    const firstStop = operator.find((one) => one.stop)!;
    const serviceSignIn = p.seen.findIndex((one) => one.path === "/api/token/" && one.account === "svc-failsafe");
    expect(serviceSignIn).toBeGreaterThanOrEqual(0);
    expect(serviceSignIn).toBeLessThan(p.seen.indexOf(firstStop));
  }, 120_000);

  it.each([
    ["shorter than the 32 characters the control plane requires", "a".repeat(31)],
    ["holding a character no HTTP header can carry", `${"b".repeat(20)}\n${"c".repeat(20)}`],
  ])("a token %s is not sent: stops go on the service account's token, and start-up says why without the value", async (_why, value) => {
    plane = await controlPlaneStandIn({ serviceToken: value });
    const p = plane;
    const { admin } = await boot(p, value);
    const logs = captureLogs();
    expect((await admin.post("/api/failsafe/commands").send({ action: "pause", engineId: "engine-1", reason: "x" })).status).toBe(201);
    expect((await admin.post(`/api/assurance/deployments/${randomUUID()}/recompute`).send({ paused: true })).status).toBe(200);
    const stops = p.seen.filter((one) => one.stop);
    expect(stops.length).toBe(2);
    expect(stops.filter((one) => one.serviceToken !== undefined || one.by !== "bearer" || one.account !== "svc-failsafe")).toEqual([]);
    expect(logs.some((line) => line.includes("ATHENA_FAILSAFE_SERVICE_TOKEN is set but is not used"))).toBe(true);
    expect(logs.filter((line) => line.includes(value) || line.includes(value.trim()))).toEqual([]);
  }, 60_000);
});

describe("the service account's token -- the stop credential -- is renewed by its refresh token before its password", () => {
  // Since T6 only a stop goes as the service account, so its token is obtained and
  // renewed by stops: a stop-lane read on the failsafe console, a pause on the
  // assurance screens. The person's own sign-in is another account's, and is left
  // out of what is counted here (each-person-reaches-the-backend-as-themselves.test.ts).
  const SERVICE = "svc-failsafe";
  it.each([
    ["the failsafe console (server/failsafe.ts), a stop-lane read", (admin: ReturnType<typeof request.agent>) => admin.get("/api/failsafe/state")],
    ["the assurance screens (server/control-plane.ts), a pause", (admin: ReturnType<typeof request.agent>) =>
      admin.post(`/api/assurance/deployments/${randomUUID()}/recompute`).send({ paused: true })],
  ])("%s: an expired token is renewed by refresh; the rotated refresh token is the one sent next; the password only once the refresh is refused", async (_client, stop) => {
    plane = await controlPlaneStandIn({ serviceToken: null });
    const p = plane;
    const { admin } = await boot(p, null);
    captureLogs();
    const renewals = () => p.seen.filter((one) => one.path.startsWith("/api/token/") && one.account === SERVICE)
      .map((one) => (one.path === "/api/token/" ? "sign-in" : `refresh ${JSON.parse(one.body).refresh}`));
    const issued = () => p.refreshIssuedTo(SERVICE);

    expect((await stop(admin)).status).toBe(200);
    p.expireAccessOf(SERVICE);
    expect((await stop(admin)).status).toBe(200);
    p.expireAccessOf(SERVICE);
    expect((await stop(admin)).status).toBe(200);
    expect(renewals()).toEqual(["sign-in", `refresh ${issued()[0]}`, `refresh ${issued()[1]}`]);
    expect(p.spentRefresh.filter((one) => p.accountOf(one) === SERVICE)).toEqual([issued()[0], issued()[1]]);

    // The control plane refuses the refresh: then, and only then, the password.
    p.settings.refresh = 401;
    p.expireAccessOf(SERVICE);
    expect((await stop(admin)).status).toBe(200);
    expect(renewals()).toEqual(["sign-in", `refresh ${issued()[0]}`, `refresh ${issued()[1]}`, `refresh ${issued()[2]}`, "sign-in"]);
    // And every one of them was a stop, on the service account's token.
    const operator = p.seen.filter((one) => !one.path.startsWith("/api/token/"));
    expect(operator.filter((one) => one.account === SERVICE).length).toBeGreaterThanOrEqual(4);
    expect(operator.filter((one) => one.account === SERVICE && !one.stop)).toEqual([]);
  }, 60_000);

  it("the failsafe token kept warm ahead of its expiry is renewed by refresh, each time with the refresh token the last one answered with", async () => {
    plane = await controlPlaneStandIn({ serviceToken: null });
    const p = plane;
    const { admin } = await boot(p, null);
    captureLogs();
    const failsafe = await import("../server/failsafe");
    // Every token reads as close to its expiry, so it is renewed 25 ms after it arrives.
    failsafe.tokenRefresh.minMs = 3_600_000;
    failsafe.tokenRefresh.retryMs = 25;
    try {
      // A stop-lane read: the service account's token is got for it, and kept warm.
      expect((await admin.get("/api/failsafe/state")).status).toBe(200);
      const first = await p.waitFor((one) => one.path === "/api/token/refresh/" && one.account === SERVICE);
      const second = await p.waitFor((one) => one.path === "/api/token/refresh/" && one.account === SERVICE && one.n > first.n);
      expect(JSON.parse(first.body)).toEqual({ refresh: p.refreshIssuedTo(SERVICE)[0] });
      expect(JSON.parse(second.body)).toEqual({ refresh: p.refreshIssuedTo(SERVICE)[1] });
      expect(p.seen.filter((one) => one.path === "/api/token/" && one.account === SERVICE).length).toBe(1);
    } finally {
      failsafe._resetForTests();
    }
  }, 30_000);
});

/**
 * The client's reads the backend judges stops, by the path the client asks this
 * server for, and why each is one. Any other read the control plane judges a
 * stop fails.
 */
const STOP_LANE_READS = new Map<string, string>([
  // server/failsafe.ts: a stop, "the stop lane's reads" among them, goes as the service account and the token.
  ["/api/failsafe/status", "the failsafe console's reachability check reads failsafe:state, the stop lane's read, before it reads the commands a second operator signs"],
  ["/api/failsafe/state", "failsafe:state, where a second operator finds the stop awaiting their signature: the stop lane's read, so no stop waits on a person's sign-in"],
  ["/api/failsafe/commands/x1", "failsafe:command-detail, the bytes a stop's signers sign: the stop lane's read"],
  ["/api/failsafe/starts", "failsafe:commands as the service account: the resumes and releases in flight, which the service token is not shown"],
]);

/**
 * The fetches the client sends itself, outside React Query, by file, and why
 * each is one. Each sends the person's session (credentials "include") and no
 * credential header; a fetch in any other file fails until it is listed here.
 */
const OWN_FETCHES = new Map<string, string>([
  ["client/src/lib/queryClient.ts", "the app's query function, which every keyed read goes through, and apiFetch, which every press goes through"],
  ["client/src/components/BackendHealthStrip.tsx", "the backend health strip's polled read of /api/backend-health, under its own deadline and backoff"],
  ["client/src/components/StoreNotice.tsx", "the notice that nothing is being saved: a polled read of /health, which the sign-in page makes too, with no session and no database"],
  ["client/src/components/economics/ReceiptDownload.tsx", "a receipt's bytes, read on a press and checked against their digest before they are saved; nothing caches them"],
  ["client/src/lib/appFile.ts", "a file from this app's origin, saved on a press; nothing caches it"],
  ["client/src/components/EmergencyNotices.tsx", "the notice that an emergency code was used: a polled read, answered from the server's memory"],
  ["client/src/components/StopList.tsx", "what there is to stop: a polled read of /api/stop-list, answered from the server's memory, on pages that have no other read"],
  ["client/src/lib/providerSignIn.ts", "whether the sign-in page offers a provider: read with no session"],
  ["client/src/utils/auth.ts", "the session itself: its check, its sign-in, an emergency code's, a password change and its sign-out"],
]);

describe("every read the client makes, in every form, goes as the signed-in person and never with the service token", () => {
  it("each read, in whatever form, is made by the app's query function, which sends the person's session; every fetch the client sends itself sends it too", () => {
    const { reads, fetches } = sweepClientReads();
    expect(reads.length).toBeGreaterThan(90);
    expect(new Set(reads.map((one) => one.form))).toContain("useQueries");
    expect(reads.filter((one) => one.ownQueryFn).map((one) => `${one.where} (${one.form})`), "reads with their own query function").toEqual([]);
    expect(fetches.filter((one) => one.credentials !== "include" || one.credentialHeader).map((one) => `${one.where}: credentials ${one.credentials}`),
      "fetches that do not send the person's session alone").toEqual([]);
    expect(fetches.filter((one) => !OWN_FETCHES.has(one.file)).map((one) => one.where), "fetches no entry lists").toEqual([]);
    expect([...OWN_FETCHES.keys()].filter((file) => !fetches.some((one) => one.file === file)), "entries no fetch needs").toEqual([]);
  });

  it("every URL the client's reads become, sent through this server: what reached the control plane went as the signed-in person, without the service token, but for the stop lane's own reads", async () => {
    plane = await controlPlaneStandIn({ serviceToken: TOKEN });
    const p = plane;
    // The source is read first: one synchronous pass over it, which would hold up the sign-in's own requests past their limit.
    const { found } = sweepClientReads();
    const urls = await urlsOf(found);
    const { admin } = await boot(p, TOKEN);
    captureLogs();
    const pathOf = (url: string) => url.split("?")[0];
    const wrong: string[] = [];
    const stopReads = new Set<string>();
    const sent = new Set<string>();
    let relayed = 0;
    for (const { where, form, url } of urls) {
      if (sent.has(url)) continue;
      sent.add(url);
      const from = p.seen.length;
      const res = await admin.get(url).timeout({ response: 20_000, deadline: 30_000 });
      expect(res.status, `${where}: GET ${url}`).not.toBe(401);
      const operator = p.seen.slice(from).filter((one) => !one.path.startsWith("/api/token/"));
      relayed += operator.length;
      for (const one of operator) {
        const said = `${where} (${form}): GET ${url} sent ${one.method} ${one.path}${one.query} as ${one.account ?? "nobody"} (${one.by ?? "unauthenticated"})`;
        if (one.stop) {
          stopReads.add(pathOf(url));
          if (!STOP_LANE_READS.has(pathOf(url))) wrong.push(`${said}: a read the control plane judges a stop`);
          if (one.serviceToken !== TOKEN && !readAsTheAccount(one, p)) wrong.push(`${said}: a stop without the service token`);
        } else if (one.serviceToken !== undefined || one.by !== "bearer" || one.account !== "admin") {
          wrong.push(`${said}${one.serviceToken !== undefined ? ", with the service token" : ""}: not as the signed-in person alone`);
        }
      }
    }
    expect(wrong).toEqual([]);
    // The walk reached the control plane, and through the forms the route walk sends no request in: a useQueries entry's later page.
    expect(relayed).toBeGreaterThan(30);
    expect(p.seen.some((one) => /\/chain-outcomes\/$/.test(one.path) && one.query.includes("before=x1"))).toBe(true);
    // Every stop-lane entry is a read the client makes: the list permits nothing no read needs.
    expect([...STOP_LANE_READS.keys()].filter((one) => !stopReads.has(one))).toEqual([]);
  }, 120_000);
});
