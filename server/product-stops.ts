/**
 * The stops of the two other products, sent from this console: every replica of Minotaur, and one or
 * all of Achilles' customers. A safety net beside the stops that each product has in its own console:
 * in an emergency nobody opens three. And the stop of every scan of Athena's own at once, for whoever
 * may stop one and may not engage the kill switch.
 *
 *   POST /api/scans/stop-all                          every scan this server's memory holds as running
 *   POST /api/replicas/stop-all                       everything that runs on a replica
 *   POST /api/achilles/customers/<customer>/stop      one customer
 *   POST /api/achilles/stop-all                       every customer set here
 *
 * How each stands is part of what a stop is pressed from (GET /api/stop-list), so a page that shows
 * it keeps no other read open.
 *
 * SAFETY. Each is authorised from this process's memory (server/auth.ts isStopRequest), by whoever
 * may stop a scan, an emergency code among them; it passes an engaged kill switch, asks nothing first
 * and is not limited in number. It leaves in the turn it is pressed in, on a connection of its own, by
 * an address held (server/stop-wire.ts). It reads no store and asks no backend. Several leave
 * together, and none waits for another. The press's own request is never cut.
 *
 * WITHOUT AN ANSWER. The page is told after `answerMs` that none came, and the stop is sent again
 * until an answer says that it was taken, or refuses it: by a keeper of its own (server/owed-pauses.ts),
 * on the record, so that a console that starts goes on with it. Once taken it is not sent again: each
 * press is written down by the engine with its moment, and a lift signed before the last one is void.
 * What is written, to the record and to the activity log, is written after the stop has gone and is
 * waited for by nothing.
 *
 * EVERY SCAN. Each scan is a stop like the others, with its own outcome and its own row while it is
 * owed. Which there are, and how one is sent, is the server's own (OwnRuns, server/routes.ts). One that
 * nobody answered is sent again until the engine answers, or until the scan's record says it has ended.
 * One scan's or retest's own Stop, the kill switch's stop of either, and Athena-Backend's own Stop of a
 * scan are kept here too once nobody has answered them (keepUntilAnswered): what sends them sends them
 * first, and what did not arrive is sent again, by the run's own id alone. One that the engine refuses,
 * or that has no engine to go to, is said and not repeated.
 *
 * WITH NO ROW. A stop sent because its test, its site or its client goes, or because the start of the run
 * could not be recorded here, is kept with all that is needed to send it (AboutRun): it lives on without the
 * row, a restart too. The delete waits `answerMs` for its answer at most and never says "stopped" for one that
 * is only asked for. It goes to the address the run was at and to no other: while another is set it is held,
 * and says so, and what another engine does not know is no end of it.
 *
 * It starts nothing and refuses no start: that is the kill switch's, which asks the engine for its list
 * as well. What a press did not reach is said with it.
 *
 * WHAT IT DOES NOT DO: it lifts nothing, reads nothing of either product, and never says one word for
 * all three. One that is not set up here says so and is not counted as stopped.
 */
import type { Express, Request, RequestHandler, Response } from "express";

import { achillesStops, loadAchillesStops, stopCustomer, whyNoAchilles } from "./achilles-stops";
import { actor, actorName, asyncHandler } from "./auth";
import { OwedPauses, type OwedPauseView, type PauseAnswer, type Presser } from "./owed-pauses";
import { loadReplicaService, stopAllReplicas, whyNoReplicaStop } from "./replicas";
import { storage } from "./storage-unified";
import { whyNoAnswer, type Outcome } from "./stop-wire";
import { saidOfRun, saidOfStop, whoseStop, type AboutRun, type ProductStops, type RunStop, type StopPressed, type StopTarget } from "@shared/product-stops";

/** Tests shorten these. */
export const productStopTiming = {
  /** How long the page waits for a product's answer before it is told that none came. */
  answerMs: 3_000,
  /** The wait between two sends of a stop nobody answered. */
  againMs: 2_000,
  /** How long a stop sent AGAIN may wait for its answer: the next has long gone by then, and none is left open for good. */
  repeatMs: 60_000,
  /** How long what came of a scan's stop is still shown. */
  shownMs: 10 * 60_000,
};

/** The rows of these stops among the pauses still owed: no deployment's id begins so. */
const ROW = "stop:";
/** Whether a row of the owed pauses is one of these stops. */
export const isProductStopRow = (key: string): boolean => key.startsWith(ROW);

interface Target {
  key: string;
  /** Null for a product that is stopped whole. */
  customer: string | null;
  /** Which of several engines, by its place in the list; null where there is one. */
  engine?: number | null;
  /** A scan or a retest of Athena's own engine. */
  run?: RunToStop;
  /** Why it cannot be sent from here. */
  why: string | null;
  /** `who`: their name goes with it, where the product keeps one. */
  send(who: Presser, signal?: AbortSignal): Promise<Outcome>;
}

/** A scan or a retest that may be running, by the id the engine stops it by. */
export interface RunToStop {
  runId: string; testId: string | null; target: string | null; retest: boolean;
  /** The stop is Athena-Backend's own, of its scan of this id, and goes there and not to the engine. */
  backendScanId?: string;
  /** Not a run: the engagement of a client that was deleted, to be withdrawn at Athena-Backend. */
  engagementId?: number;
  /** What is kept with it, where the run's record here goes or never was. */
  about?: AboutRun;
}

/** Athena's own runs, as the server holds them in memory (server/routes.ts). */
export interface OwnRuns {
  /**
   * Every run that may be going and that whoever presses may stop. `left`: what a press does not reach, in words.
   * `later`: where the recorded scans were not read yet, those still to come.
   */
  running(req: Request): { runs: RunToStop[]; left: string[]; later: Promise<RunToStop[]> | null };
  /** The run of an id: for a stop that a console before this one still owes. */
  byId(runId: string): RunToStop;
  /** The same for Athena-Backend's own stop, by the id of its scan. */
  byBackendScan(backendScanId: string): RunToStop;
  /** Whether this console holds no record of it any more; false while that is not known. */
  gone(run: RunToStop): boolean;
  /** Why a stop of it has nowhere to go from here; null when it can be sent. */
  whyNot(run: RunToStop): string | null;
  send(run: RunToStop, who: Presser): Promise<Outcome>;
  /** Called once the stops of a press are on their way. */
  pressed(runs: RunToStop[], who: Presser): void;
  /** Write down what came of it; `again`: of one that was sent again until it was answered. Never awaited. */
  noted(run: RunToStop, who: Presser, again: boolean): void;
}
let ownRuns: OwnRuns | null = null;
/** The last press for every scan: when, how many stops it sent, and what it did not reach. */
let lastOfAll: { at: Date; sent: number; left: string[] } | null = null;
const RUN = `${ROW}scan:`;
const AT_BACKEND = `${ROW}backend-scan:`;
const ENGAGEMENT = `${ROW}engagement:`;
const isRun = (key: string): boolean => key.startsWith(RUN) || key.startsWith(AT_BACKEND) || key.startsWith(ENGAGEMENT);
/** The run of a key: from the record where there is one, and from what was kept with its stop. */
function runOf(key: string, own: OwnRuns, kept?: string | null): RunToStop {
  const about = aboutIn(kept);
  if (key.startsWith(ENGAGEMENT)) {
    const id = Number(key.slice(ENGAGEMENT.length));
    return { ...engagementRun(id), ...(about === undefined ? {} : { about }) };
  }
  const run = key.startsWith(RUN) ? own.byId(key.slice(RUN.length)) : own.byBackendScan(key.slice(AT_BACKEND.length));
  return about === undefined ? run : { ...run, testId: run.testId ?? about.testId, target: run.target ?? about.target, retest: about.retest, about };
}
/** What was kept with a stop; undefined where nothing was, or it cannot be read. */
function aboutIn(kept: string | null | undefined): AboutRun | undefined {
  if (kept == null) return undefined;
  try {
    const said = JSON.parse(kept) as AboutRun | null;
    return typeof said?.why === "string" ? said : undefined;
  } catch {
    return undefined;
  }
}
/** The engagement of a client that was deleted, as what its withdrawal is kept under. */
export const engagementRun = (engagementId: number): RunToStop => ({
  runId: `engagement ${engagementId}`, testId: null, target: `Engagement ${engagementId} at Athena-Backend`, retest: false, engagementId,
});
const runTarget = (run: RunToStop): Target => ({
  key: run.engagementId !== undefined ? `${ENGAGEMENT}${run.engagementId}` : run.backendScanId !== undefined ? `${AT_BACKEND}${run.backendScanId}` : `${RUN}${run.runId}`, customer: null, run, why: ownRuns === null ? "this server is still starting" : ownRuns.whyNot(run), send: (who) => ownRuns!.send(run, who),
});

const MINOTAUR = `${ROW}minotaur`;
const minotaur = (): Target => ({
  key: MINOTAUR, customer: null, why: whyNoReplicaStop(),
  send: async (_who, signal) => {
    const { status, count } = await stopAllReplicas(signal);
    if (status === 401 || status === 403) return { state: "refused", status, why: "the replica service refused this console's key" };
    if (status === 400 || status === 413 || status === 422) return { state: "refused", status, why: `the replica service could not read the stop (it answered ${status})` };
    if (status < 200 || status > 299) return { state: "not_known", why: `it answered ${status}` };
    if (count === null) return { state: "not_known", why: `it answered ${status} in words that are not the replica service's` };
    return { state: "taken", since: new Date().toISOString(), count, notes: [] };
  },
});

const customers = (): Target[] => achillesStops().map(({ name, engine, mark, why }) => ({
  key: `${ROW}achilles:${name}${mark}`, customer: name, engine, why, send: (who, signal) => stopCustomer(name, who.name ?? null, signal, engine ?? 1),
}));
const targets = (): Target[] => [minotaur(), ...customers()];
const targetOf = (key: string, about?: string | null): Target | undefined =>
  (isRun(key) ? (ownRuns === null ? undefined : runTarget(runOf(key, ownRuns, about))) : targets().find((one) => one.key === key));
const nameOf = ({ customer, run, engine }: Pick<Target, "customer" | "run" | "engine">) =>
  (run?.engagementId !== undefined ? `the withdrawal of engagement ${run.engagementId} at Athena-Backend` : run?.backendScanId !== undefined ? `Athena-Backend's own stop of its scan ${run.backendScanId}` : run !== undefined ? `the stop of ${run.retest ? "retest" : "scan"} run ${run.runId}` : customer === null ? "the stop of all replicas" : `the stop of customer ${whoseStop({ customer, engine })}`);

// ---- how each stands ----

interface Press { at: Date; outcome: Outcome | null; takenBefore: string | null; run?: RunToStop; cameAt?: number }
const presses = new Map<string, Press>();

/** An answer that came: one that says taken stands, whichever try it answers; a refusal of an older try takes nothing back. */
function arrived(key: string, outcome: Outcome, pressedAt = new Date()): void {
  const press = presses.get(key) ?? { at: pressedAt, outcome: null, takenBefore: null };
  presses.set(key, press);
  press.cameAt = Date.now();
  if (outcome.state === "taken" || press.outcome?.state !== "taken") press.outcome = outcome;
}

function lastOf(key: string, kept: OwedPauseView | undefined): StopPressed | null {
  const press = presses.get(key);
  // What was owed and ended before this press says nothing of it.
  const owed = press !== undefined && kept?.endedAt != null && Date.parse(kept.endedAt) < press.at.getTime() ? undefined : kept;
  if (press === undefined && owed === undefined) return null;
  const outcome = press?.outcome ?? null;
  const said = {
    pressedAt: owed?.firstPressedAt ?? press!.at.toISOString(), since: null, count: null, timesSent: owed?.timesSent ?? 1, why: null, notes: [],
    takenBefore: press?.takenBefore ?? null, inMemoryOnly: false,
  };
  if (owed?.state === "owed") return { ...said, state: "sending_again", why: owed.lastAnswer, inMemoryOnly: owed.notStored !== null, ...(owed.held === undefined ? {} : { held: owed.held }) };
  if (outcome?.state === "taken") return { ...said, state: "taken", since: outcome.since, count: outcome.count, notes: outcome.notes, takenBefore: null };
  // Ended by another console on this store, which alone read the answer.
  if (owed?.state === "paused") return { ...said, state: "taken", since: null, takenBefore: null, notes: ["Another console on this one's record was given the answer."] };
  if (outcome?.state === "refused") return { ...said, state: "refused", why: outcome.why };
  if (owed?.state === "refused") return { ...said, state: "refused", why: owed.lastAnswer };
  return { ...said, state: "sent", pressedAt: press?.at.toISOString() ?? said.pressedAt };
}

/** How every stop stands. From memory. */
export function productStops(): ProductStops {
  const owed = new Map(keeper?.list().map((view) => [view.deploymentUuid, view]));
  const stand = ({ key, customer, engine, why }: Target): StopTarget => ({ customer, ...(engine == null ? {} : { engine }), notSetUp: why, last: lastOf(key, owed.get(key)) });
  return {
    asOf: Date.now(), minotaur: stand(minotaur()), achilles: { notSetUp: whyNoAchilles(), customers: customers().map(stand) },
    scans: { pressedAt: lastOfAll?.at.toISOString() ?? null, sent: lastOfAll?.sent ?? 0, left: lastOfAll?.left ?? [], runs: runStops(owed) },
  };
}

/** What came of each scan's stop pressed for all of them: every one that is not settled, and for a while each that is. */
function runStops(owed: Map<string, OwedPauseView>): RunStop[] {
  const now = Date.now();
  for (const [key, one] of Array.from(presses)) {
    if (one.run !== undefined && one.cameAt !== undefined && one.outcome !== null && one.outcome.state !== "not_known" && owed.get(key)?.state !== "owed" &&
      now - one.cameAt > productStopTiming.shownMs) presses.delete(key);
  }
  const keys = new Set([...Array.from(presses.keys()), ...Array.from(owed.keys())].filter(isRun));
  return Array.from(keys, (key): RunStop | null => {
    const run = presses.get(key)?.run ?? (ownRuns === null ? undefined : runOf(key, ownRuns, owed.get(key)?.about));
    const last = lastOf(key, owed.get(key));
    return run === undefined || last === null ? null : { runId: run.runId, testId: run.testId, target: run.target, retest: run.retest, last, ...(run.backendScanId !== undefined ? { atBackend: true } : {}),
      ...(run.about === undefined ? {} : { because: { why: run.about.why, gone: ownRuns?.gone(run) ?? false } }) };
  }).filter((one): one is RunStop => one !== null)
    .sort((a, b) => Number(a.last.state === "taken") - Number(b.last.state === "taken") || a.runId.localeCompare(b.runId) || Number(a.atBackend ?? false) - Number(b.atBackend ?? false));
}

// ---- sending ----

/** Who presses, with their name. From memory, and never a reason not to send. */
export const presserOf = (req: Request): Presser => ({ ...actor(req), name: actorName(req) });

let keeper: OwedPauses | null = null;

/** An outcome in the keeper's terms: `paused` is a stop that was taken. */
function forKeeper(outcome: Outcome): PauseAnswer {
  if (outcome.state === "taken") return { ok: true, decision: "paused", decisionLabel: "taken" };
  if (outcome.state === "refused") return { ok: false, status: outcome.status, detail: outcome.why };
  return { ok: false, owed: true, status: 503, detail: outcome.why, decision: null, retryAfterMs: productStopTiming.againMs };
}

/** Its line in the activity log. Never awaited: no stop waits on the log. */
function noted(target: Target, outcome: Outcome["state"], who: Presser, details: Record<string, unknown>, again = false): void {
  if (target.run !== undefined) return void ownRuns?.noted(target.run, who, again);
  const { userId, ipAddress } = who;
  const what = target.customer === null ? "replicas" : "customer";
  const action = `${what}_${outcome === "taken" ? (what === "replicas" ? "all_stopped" : "stopped") : outcome === "refused" ? "stop_refused" : "stop_owed"}`;
  Promise.resolve().then(() => storage.createActivityLog({
    action, entityType: target.customer === null ? "replica" : "achilles_customer", entityId: target.customer, details: { ...details, ...(target.engine == null ? {} : { engine: target.engine }) }, userId, ipAddress,
  })).catch((cause: unknown) => console.warn(`[product stops] the activity line of ${nameOf(target)} was not kept: ${cause instanceof Error ? cause.message : String(cause)}`));
}

function startKeeper(): OwedPauses {
  return new OwedPauses({
    what: (key) => nameOf(targetOf(key) ?? { customer: key.slice(`${ROW}achilles:`.length).replace(/#.*$/, " at an engine that is not in the list any more") }),
    store: {
      saveOwedPause: (row) => storage.saveOwedPause(row),
      noteOwedPause: (key, note) => storage.noteOwedPause(key, note),
      endOwedPause: (key, state, at, late) => storage.endOwedPause(key, state, at, late),
      getOwedPauses: async () => (await storage.getOwedPauses()).filter(({ deploymentUuid: key, firstPressedAt, about }) => {
        if (!isProductStopRow(key)) return false;
        const target = targetOf(key, about);
        // One with no row of its own is kept and shown, also while it cannot be sent (`held`): nothing else here says it.
        if (target !== undefined && (target.why === null || target.run?.about !== undefined)) return true;
        // It stays on the record: a server that has its address and key again sends it.
        console.error(`[product stops] ${key.slice(ROW.length)}: a stop pressed at ${firstPressedAt.toISOString()} was never answered, and CANNOT BE SENT AGAIN: ` +
          `${target?.why ?? "it is not set up here any more"}`);
        return false;
      }),
    },
    held: (key, about) => (about === undefined ? null : targetOf(key, about)?.why ?? null),
    send: async (key, who, about) => {
      const target = targetOf(key, about);
      if (target === undefined) throw new Error("it is not set up here any more");
      try {
        const outcome = await target.send(who, AbortSignal.timeout(productStopTiming.repeatMs));
        arrived(key, outcome);
        return forKeeper(outcome);
      } catch (cause) {
        throw new Error(whyNoAnswer(cause));
      }
    },
    ended: (view, who) => {
      const target = targetOf(view.deploymentUuid, view.about);
      if (target === undefined || (view.state !== "paused" && view.state !== "refused")) return;
      noted(target, view.state === "paused" ? "taken" : "refused", who, { firstPressedAt: view.firstPressedAt, timesSent: view.timesSent, presses: view.presses, answer: view.lastAnswer }, true);
    },
  });
}

function begun({ key, run }: Target, at: Date): void {
  const before = presses.get(key);
  presses.set(key, { at, run, outcome: null, takenBefore: before?.outcome?.state === "taken" ? before.outcome.since ?? before.at.toISOString() : before?.takenBefore ?? null });
}

/**
 * A stop of one run that its own route has sent, and what comes of it: with no answer
 * within `answerMs`, or one that does not say, it is owed and sent again as every stop
 * here is, until it is answered. An answer in time leaves nothing here, and ends what an
 * earlier press still owed. The route says and records its own answer; nothing waits for this.
 *
 * `mayWrite`: what is owed is put on the record once it has settled, and after `answerMs`
 * whether or not it has.
 *
 * SAFETY: called once the stop is on its way, and it throws nothing: whatever fails in here
 * costs the sending again, and never the stop or its answer.
 */
export function keepUntilAnswered(run: RunToStop, who: Presser, sent: Promise<Outcome>, mayWrite?: Promise<unknown>): void {
  const lost = (cause: unknown) => console.error(`[product stops] a stop of run ${run.runId} was sent, and is NOT sent again if nobody answers it: ${
    cause instanceof Error ? cause.message : String(cause)}`);
  const guarded = (what: () => void) => { try { what(); } catch (cause) { lost(cause); } };
  guarded(() => {
    const target = runTarget(run);
    const at = new Date();
    let owed = false;
    const owe = (why: string) => guarded(() => {
      if (owed) return;
      owed = true;
      begun(target, at);
      const answer = forKeeper({ state: "not_known", why });
      if ("owed" in answer) keeper?.owe(target.key, at, who, answer, run.about === undefined ? undefined : JSON.stringify(run.about));
    });
    const inTime = new Promise<void>((over) => { setTimeout(over, productStopTiming.answerMs).unref?.(); });
    const late = setTimeout(() => owe(`no answer came within ${productStopTiming.answerMs / 1000} s`), productStopTiming.answerMs);
    sent.catch((cause: unknown): Outcome => ({ state: "not_known", why: whyNoAnswer(cause) })).then(async (outcome) => {
      clearTimeout(late);
      if (outcome.state === "not_known") {
        await Promise.race([mayWrite, inTime]);
        return owe(outcome.why);
      }
      if (owed || presses.has(target.key)) arrived(target.key, outcome);
      if (owed) keeper?.cameIn(target.key, forKeeper(outcome));
      else keeper?.answered(target.key, at, forKeeper(outcome));
    }).catch(lost);
  });
}

/** Send one stop now. Settles once it is answered, or once `answerMs` have passed without one; never rejects. */
function press(target: Target, who: Presser): Promise<void> {
  // The stop first: whatever is written or said of it comes after.
  const sent = target.send(who);
  const at = new Date();
  begun(target, at);
  let counted = false;
  const came = (outcome: Outcome) => {
    if (counted) {
      // It was said to have no answer, and has one now.
      if (outcome.state !== "not_known") arrived(target.key, outcome);
      keeper?.cameIn(target.key, forKeeper(outcome));
      return;
    }
    counted = true;
    const answer = forKeeper(outcome);
    if ("owed" in answer) keeper?.owe(target.key, at, who, answer);
    else {
      arrived(target.key, outcome);
      keeper?.answered(target.key, at, answer);
    }
    noted(target, outcome.state, who, outcome.state === "taken" ? { count: outcome.count, since: outcome.since } : { why: outcome.why });
  };
  return new Promise((done) => {
    const late = setTimeout(() => {
      came({ state: "not_known", why: `no answer came within ${productStopTiming.answerMs / 1000} s` });
      done();
    }, productStopTiming.answerMs);
    sent.catch((cause: unknown): Outcome => ({ state: "not_known", why: whyNoAnswer(cause) })).then((outcome) => {
      clearTimeout(late);
      came(outcome);
      done();
    });
  });
}

/** Send every scan that may be running its stop; settles as `press` does. What it did not reach is kept with the press. */
function pressEveryScan(req: Request): Promise<unknown> {
  if (ownRuns === null) return Promise.resolve();
  const own = ownRuns, who = presserOf(req);
  const { runs, left, later } = own.running(req);
  const sending = runs.map((run) => press(runTarget(run), who));
  own.pressed(runs, who);
  const said = { at: new Date(), sent: runs.length, left };
  lastOfAll = said;
  if (later === null) return Promise.all(sending);
  // The recorded scans were not read yet: each is sent its stop once they are, whether or not the page still waits.
  const rest = later.then((more) => {
    const others = more.filter((one) => !runs.some(({ runId }) => runId === one.runId));
    const sent = others.map((run) => press(runTarget(run), who));
    own.pressed(others, who);
    said.sent += others.length;
    said.left = [];
    return Promise.all(sent);
  }).catch((cause: unknown) => { said.left = [`${left.join(" ")} They could not be read: ${cause instanceof Error ? cause.message : String(cause)}.`]; });
  return Promise.all([...sending, Promise.race([rest, new Promise((over) => { setTimeout(over, productStopTiming.answerMs).unref?.(); })])]);
}

/** Send every stop there is of the two products and of every scan, each by itself, and settle when each is answered or was not in time. */
export function pressEveryOther(req: Request): Promise<unknown> {
  const who = presserOf(req);
  return Promise.all([...targets().filter((one) => one.why === null).map((one) => press(one, who)), pressEveryScan(req)]);
}

// ---- the routes ----

/** Press `chosen` and say what came of each: 200 when each was taken, 504 when one has no answer yet, 502 when one was refused. */
const pressing = (chosen: (req: Request) => { asked: Target[]; none: string | null }): RequestHandler => asyncHandler(async (req: Request, res: Response) => {
  const { asked, none } = chosen(req);
  const set = asked.filter((one) => one.why === null);
  const who = presserOf(req);
  await Promise.all(set.map((one) => press(one, who)));
  if (res.headersSent || res.destroyed) return;
  res.setHeader("Cache-Control", "no-store");
  const products = productStops();
  if (set.length === 0) {
    const code = asked.length === 0 && none === null ? "no_such_customer" : "not_configured";
    return void res.status(code === "no_such_customer" ? 404 : 503).json({ error: `Nothing was sent: ${none ?? asked[0]?.why ?? "no such customer is set up here"}.`, code, products });
  }
  const pressed = [products.minotaur, ...products.achilles.customers].filter((one) => set.some(({ customer, engine }) => customer === one.customer && (engine ?? null) === (one.engine ?? null)));
  const open = pressed.filter((one) => one.last?.state !== "taken");
  if (open.length > 0) {
    const refused = open.some((one) => one.last?.state === "refused");
    return void res.status(refused ? 502 : 504).json({
      error: open.map((one) => `${one.customer === null ? "" : `${whoseStop(one)}: `}${saidOfStop(one, (iso) => iso)}`).join(" "),
      code: refused ? "stop_refused" : "stop_unanswered", products,
    });
  }
  // How many jobs the stop of all replicas ended, beside how every stop stands.
  res.json({ ...(set[0].customer === null ? { count: products.minotaur.last?.count ?? null } : {}), products });
});

/** Every scan: 200 when each stop was taken or none had to be sent, 504 when one has no answer yet, 502 when one was refused. */
const stopEveryScan: RequestHandler = asyncHandler(async (req: Request, res: Response) => {
  await pressEveryScan(req);
  if (res.headersSent || res.destroyed) return;
  res.setHeader("Cache-Control", "no-store");
  const products = productStops();
  // Athena-Backend's own stop, beside one the engine took, is said in its own line and is no answer of this press.
  const { runs } = products.scans!;
  const open = runs.filter((one) => one.last.state !== "taken" && one.because?.why !== "client_deleted" && !(one.atBackend && runs.some((other) => other.runId === one.runId && !other.atBackend && other.last.state === "taken")));
  if (open.length === 0) return void res.json({ sent: products.scans!.sent, left: products.scans!.left, products });
  const refused = open.some((one) => one.last.state === "refused");
  res.status(refused ? 502 : 504).json({
    error: open.map((one) => `${one.target ?? `run ${one.runId}`}: ${saidOfRun(one, (iso) => iso)}`).join(" "), code: refused ? "stop_refused" : "stop_unanswered", products,
  });
});

/** Mounted behind the `/api` guards (server/routes.ts). */
export function registerProductStops(app: Express, own: OwnRuns): void {
  loadReplicaService();
  loadAchillesStops();
  ownRuns = own;
  lastOfAll = null;
  app.post("/api/scans/stop-all", stopEveryScan);
  app.post("/api/replicas/stop-all", pressing(() => ({ asked: [minotaur()], none: null })));
  app.post("/api/achilles/stop-all", pressing(() => ({ asked: customers(), none: whyNoAchilles() })));
  app.post("/api/achilles/customers/:customer/stop", pressing((req) => ({
    asked: customers().filter(({ customer }) => customer === req.params.customer), none: whyNoAchilles(),
  })));
  keeper?.halt();
  keeper = startKeeper();
  // What a console before this one was asked for and nobody answered: read in the background, and sent on.
  keeper.resume();
}

/** Test seam: stop sending again, as a server that ends does. */
export function _haltForTests(): void {
  keeper?.halt();
}
