/**
 * The stops of the two other products, sent from this console: every replica of Minotaur, and one or
 * all of Achilles' customers. A safety net beside the stops that each product has in its own console:
 * in an emergency nobody opens three.
 *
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
 * WHAT IT DOES NOT DO: it lifts nothing, reads nothing of either product, and never says one word for
 * all three. One that is not set up here says so and is not counted as stopped.
 */
import type { Express, Request, RequestHandler, Response } from "express";

import { achillesCustomers, loadAchillesStops, stopCustomer, whyNoAchilles } from "./achilles-stops";
import { actor, actorName, asyncHandler } from "./auth";
import { OwedPauses, type OwedPauseView, type PauseAnswer, type Presser } from "./owed-pauses";
import { loadReplicaService, stopAllReplicas, whyNoReplicaStop } from "./replicas";
import { storage } from "./storage-unified";
import { whyNoAnswer, type Outcome } from "./stop-wire";
import { saidOfStop, type ProductStops, type StopPressed, type StopTarget } from "@shared/product-stops";

/** Tests shorten these. */
export const productStopTiming = {
  /** How long the page waits for a product's answer before it is told that none came. */
  answerMs: 3_000,
  /** The wait between two sends of a stop nobody answered. */
  againMs: 2_000,
  /** How long a stop sent AGAIN may wait for its answer: the next has long gone by then, and none is left open for good. */
  repeatMs: 60_000,
};

/** The rows of these stops among the pauses still owed: no deployment's id begins so. */
const ROW = "stop:";
/** Whether a row of the owed pauses is one of these stops. */
export const isProductStopRow = (key: string): boolean => key.startsWith(ROW);

interface Target {
  key: string;
  /** Null for a product that is stopped whole. */
  customer: string | null;
  /** Why it cannot be sent from here. */
  why: string | null;
  /** `by`: the name that goes with it, where the product keeps one. */
  send(by: string | null, signal?: AbortSignal): Promise<Outcome>;
}

const MINOTAUR = `${ROW}minotaur`;
const minotaur = (): Target => ({
  key: MINOTAUR, customer: null, why: whyNoReplicaStop(),
  send: async (_by, signal) => {
    const { status, count } = await stopAllReplicas(signal);
    if (status === 401 || status === 403) return { state: "refused", status, why: "the replica service refused this console's key" };
    if (status === 400 || status === 413 || status === 422) return { state: "refused", status, why: `the replica service could not read the stop (it answered ${status})` };
    if (status < 200 || status > 299) return { state: "not_known", why: `it answered ${status}` };
    if (count === null) return { state: "not_known", why: `it answered ${status} in words that are not the replica service's` };
    return { state: "taken", since: new Date().toISOString(), count, notes: [] };
  },
});

const customers = (): Target[] => achillesCustomers().map(({ name, why }) => ({
  key: `${ROW}achilles:${name}`, customer: name, why, send: (by, signal) => stopCustomer(name, by, signal),
}));
const targets = (): Target[] => [minotaur(), ...customers()];
const nameOf = ({ customer }: Pick<Target, "customer">) => (customer === null ? "the stop of all replicas" : `the stop of customer ${customer}`);

// ---- how each stands ----

interface Press { at: Date; outcome: Outcome | null; takenBefore: string | null }
const presses = new Map<string, Press>();

/** An answer that came: one that says taken stands, whichever try it answers; a refusal of an older try takes nothing back. */
function arrived(key: string, outcome: Outcome, pressedAt = new Date()): void {
  const press = presses.get(key) ?? { at: pressedAt, outcome: null, takenBefore: null };
  presses.set(key, press);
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
  if (owed?.state === "owed") return { ...said, state: "sending_again", why: owed.lastAnswer, inMemoryOnly: owed.notStored !== null };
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
  const stand = ({ key, customer, why }: Target): StopTarget => ({ customer, notSetUp: why, last: lastOf(key, owed.get(key)) });
  return { asOf: Date.now(), minotaur: stand(minotaur()), achilles: { notSetUp: whyNoAchilles(), customers: customers().map(stand) } };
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
function noted(target: Target, outcome: Outcome["state"], { userId, ipAddress }: Presser, details: Record<string, unknown>): void {
  const what = target.customer === null ? "replicas" : "customer";
  const action = `${what}_${outcome === "taken" ? (what === "replicas" ? "all_stopped" : "stopped") : outcome === "refused" ? "stop_refused" : "stop_owed"}`;
  Promise.resolve().then(() => storage.createActivityLog({
    action, entityType: target.customer === null ? "replica" : "achilles_customer", entityId: target.customer, details, userId, ipAddress,
  })).catch((cause: unknown) => console.warn(`[product stops] the activity line of ${nameOf(target)} was not kept: ${cause instanceof Error ? cause.message : String(cause)}`));
}

function startKeeper(): OwedPauses {
  const targetOf = (key: string) => targets().find((one) => one.key === key);
  return new OwedPauses({
    what: (key) => nameOf(targetOf(key) ?? { customer: key.slice(`${ROW}achilles:`.length) }),
    store: {
      saveOwedPause: (row) => storage.saveOwedPause(row),
      noteOwedPause: (key, note) => storage.noteOwedPause(key, note),
      endOwedPause: (key, state, at, late) => storage.endOwedPause(key, state, at, late),
      getOwedPauses: async () => (await storage.getOwedPauses()).filter(({ deploymentUuid: key, firstPressedAt }) => {
        if (!isProductStopRow(key)) return false;
        const target = targetOf(key);
        if (target !== undefined && target.why === null) return true;
        // It stays on the record: a server that has its address and key again sends it.
        console.error(`[product stops] ${key.slice(ROW.length)}: a stop pressed at ${firstPressedAt.toISOString()} was never answered, and CANNOT BE SENT AGAIN: ` +
          `${target?.why ?? "it is not set up here any more"}`);
        return false;
      }),
    },
    send: async (key, who) => {
      const target = targetOf(key);
      if (target === undefined) throw new Error("it is not set up here any more");
      try {
        const outcome = await target.send(who.name ?? null, AbortSignal.timeout(productStopTiming.repeatMs));
        arrived(key, outcome);
        return forKeeper(outcome);
      } catch (cause) {
        throw new Error(whyNoAnswer(cause));
      }
    },
    ended: (view, who) => {
      const target = targetOf(view.deploymentUuid);
      if (target === undefined || (view.state !== "paused" && view.state !== "refused")) return;
      noted(target, view.state === "paused" ? "taken" : "refused", who, { firstPressedAt: view.firstPressedAt, timesSent: view.timesSent, presses: view.presses, answer: view.lastAnswer });
    },
  });
}

/** Send one stop now. Settles once it is answered, or once `answerMs` have passed without one; never rejects. */
function press(target: Target, who: Presser): Promise<void> {
  // The stop first: whatever is written or said of it comes after.
  const sent = target.send(who.name ?? null);
  const at = new Date();
  const before = presses.get(target.key);
  presses.set(target.key, { at, outcome: null, takenBefore: before?.outcome?.state === "taken" ? before.outcome.since ?? before.at.toISOString() : before?.takenBefore ?? null });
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

/** Send every stop there is of the two products, each by itself, and settle when each is answered or was not in time. */
export function pressEveryOther(who: Presser): Promise<unknown> {
  return Promise.all(targets().filter((one) => one.why === null).map((one) => press(one, who)));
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
  const pressed = [products.minotaur, ...products.achilles.customers].filter((one) => set.some(({ customer }) => customer === one.customer));
  const open = pressed.filter((one) => one.last?.state !== "taken");
  if (open.length > 0) {
    const refused = open.some((one) => one.last?.state === "refused");
    return void res.status(refused ? 502 : 504).json({
      error: open.map((one) => `${one.customer === null ? "" : `${one.customer}: `}${saidOfStop(one, (iso) => iso)}`).join(" "),
      code: refused ? "stop_refused" : "stop_unanswered", products,
    });
  }
  // How many jobs the stop of all replicas ended, beside how every stop stands.
  res.json({ ...(set[0].customer === null ? { count: products.minotaur.last?.count ?? null } : {}), products });
});

/** Mounted behind the `/api` guards (server/routes.ts). */
export function registerProductStops(app: Express): void {
  loadReplicaService();
  loadAchillesStops();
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
