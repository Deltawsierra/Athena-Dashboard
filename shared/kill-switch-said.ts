/**
 * What a press of the kill switch came to, in words, from the answer of the switch's own route
 * (server/routes.ts PATCH /api/ai-control): the same sentences wherever it is pressed -- the AI
 * Control page, the password page, the screen after a crash (client/src/lib/killSwitchPress.ts)
 * and the page this server writes by itself (server/stop-page.ts). Engaged only where the answer
 * says so; each stop as the engine answered it; a press the server refused is said as refused,
 * never as sent.
 */

/** One stop the kill switch sent (server/routes.ts ScanStop). */
interface ScanStop {
  testId: string;
  runId: string;
  target: string | null;
  /** True when the engine answered the stop 2xx: accepted, or -- with `answerUnread` -- its answer was not read. */
  stopped: boolean;
  /** The engine answered "not running": the run had already ended, and nothing was stopped. */
  alreadyFinished?: boolean;
  /** Stop sent, answer unread: never said to be accepted. */
  answerUnread?: boolean;
  /** The engine answered "No such scan run" (server/routes.ts StopOutcome.unknownRun): said in the server's words. */
  unknownRun?: boolean;
  /** With `unknownRun`: an id only an unread answer named, so no end -- the run may still be running. */
  namedOnly?: boolean;
  /** The engine has the stop and says it is not in force yet: neither accepted nor failed, and the run may still be going. */
  notInForce?: boolean;
  /** It is owed: the server sends it again until the engine answers. */
  sentAgain?: boolean;
  detail: string;
}

/**
 * What the server did about running scans when the switch was sent on. An
 * unlisted answer may still carry `scans`: the ones the server held as
 * running, each sent a stop though the whole list could not be read.
 */
export type KillSwitchStops = { listed: true; scans: ScanStop[] } | { listed: false; detail: string; scans?: ScanStop[] };

/** A run the engine listed as live that no running scan here recorded (server/routes.ts EngineRunStop). */
interface EngineRunStop {
  runId: string;
  target: string | null;
  /** The test that records it, when one does; null when nothing here records it. */
  testId: string | null;
  stopped: boolean;
  alreadyFinished?: boolean;
  answerUnread?: boolean;
  unknownRun?: boolean;
  namedOnly?: boolean;
  notInForce?: boolean;
  /** It is owed: the server sends it again until the engine answers. */
  sentAgain?: boolean;
  detail: string;
}

/**
 * What the server did about the other runs the engine itself listed as live.
 * `unnamed`, when present, counts the live runs it listed with no run id: no
 * stop could name them, so none was sent.
 */
export type EngineSweep =
  | { listed: true; runs: EngineRunStop[]; unnamed?: number }
  /**
   * `retests`: the retests the server was watching as running, each sent a stop by its run id though the list was unread.
   * `retestsUnlisted`: the retests on record had not been read either, so no list of them could be made.
   */
  | { listed: false; detail: string; retests?: EngineRunStop[]; retestsUnlisted?: string };

/** The server's whole account of one engagement of the switch. */
export interface StopReport {
  /** Set when the switch is not engaged now -- it could not be stored, or a later change switched it off: why, in the server's words. The stops went out regardless. */
  notEngaged?: string;
  /** The switch is off now because a later change was saved after this press (the server's `superseded`), not because this press failed. */
  offSinceSuperseded?: boolean;
  stops: KillSwitchStops;
  /** Absent when the server said nothing about the engine's own list; then nothing is said of it. */
  engineRuns?: EngineSweep;
  /**
   * How many records of this press the server was writing when it answered. The answer goes before its records
   * (the owner's ruling of 1 Dec): what they came to is on the next read of the switch's state (recordsSaid).
   */
  recordsBeingWritten?: number;
  /** Set when the switch is engaged only in the server's memory: its flag could not be stored (the server's words). */
  memoryOnly?: string;
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * A stop that did not take: neither accepted, nor answered "not running", nor
 * answered "No such scan run" -- which is said in the server's own words
 * (unknownSentence), never as a run that "could not be stopped" -- nor one the
 * engine has and does not have in force yet, said the same way (notYetSentence).
 */
const didNotTake = (one: Answered) => !one.stopped && !one.alreadyFinished && !one.unknownRun && !one.notInForce;

type Answered = {
  stopped: boolean; alreadyFinished?: boolean; answerUnread?: boolean; unknownRun?: boolean; namedOnly?: boolean; notInForce?: boolean; detail?: string;
};

/** The stops the engine has and does not have in force yet, with its reason: their runs go on until it does. */
function notYetSentence(list: Answered[]): string {
  const notYet = list.filter((one) => one.notInForce);
  const words = Array.from(new Set(notYet.map((one) => one.detail ?? ""))).filter((one) => one !== "");
  const subject = notYet.length === list.length ? (list.length === 1 ? "its stop is not" : "none of their stops is")
    : `${notYet.length} ${notYet.length === 1 ? "stop is" : "stops are"} not`;
  return `${subject} in force yet${words.length > 0 ? ` (${words.join("; ")})` : ""}, so ` +
    `${notYet.length === 1 ? "that run" : "those runs"} may still be going`;
}

/**
 * The stops the engine answered "No such scan run", in the server's words:
 * an id the engine issued, or listed, is not known to it (nothing to stop);
 * an id only an unread answer named (`namedOnly`) may be no end at all -- the
 * run that start began may still be running under another id.
 */
function unknownSentence(list: Answered[]): string {
  const unknown = list.filter((one) => one.unknownRun);
  if (unknown.length === 0) return "";
  const words = Array.from(new Set(unknown.map((one) => one.detail ?? ""))).filter((one) => one !== "");
  const subject = unknown.length === list.length ? (list.length === 1 ? "it" : "all of them") : `${unknown.length}`;
  return `the engine did not know ${subject}` + (words.length > 0 ? ` (${words.join("; ")})` : "");
}

/**
 * What the engine answered of the stops: how many it accepted, how many runs
 * it said had already ended, and how many stops were answered 2xx with the
 * rest of the answer unread -- said as exactly that, never as accepted.
 */
function tookSentence(list: Answered[]): string {
  const accepted = list.filter((one) => one.stopped && !one.answerUnread).length;
  const notYet = list.filter((one) => one.notInForce).length;
  const unread = list.filter((one) => one.answerUnread).length;
  const ended = list.filter((one) => one.alreadyFinished).length;
  const unknown = list.filter((one) => one.unknownRun).length;
  const all = (n: number) => (n === list.length ? (list.length === 1 ? "it" : "all of them") : `${n}`);
  const parts: string[] = [];
  if (accepted > 0 || (unread === 0 && ended === 0 && unknown === 0 && notYet === 0)) parts.push(`the engine accepted ${all(accepted)}`);
  if (notYet > 0) parts.push(notYetSentence(list));
  if (unread > 0) {
    const subject = unread === list.length
      ? (list.length === 1 ? "its stop was" : "all of their stops were")
      : `${unread} ${unread === 1 ? "stop was" : "stops were"}`;
    parts.push(`${subject} answered 2xx with the rest of the answer unread (stop sent, answer unread), so whether ` +
      `the engine is stopping ${unread === 1 ? "that run" : "those runs"} is not known`);
  }
  if (ended > 0) {
    parts.push(`${all(ended)} had already ended (the engine answered "not running", so nothing was stopped)`);
  }
  if (unknown > 0) parts.push(unknownSentence(list));
  return parts.join("; ");
}

/** How many of the stops are owed, and sent again (server/product-stops.ts keepUntilAnswered); "" for none. */
const owedSentence = (stops: Array<{ sentAgain?: boolean }>): string => {
  const owed = stops.filter((one) => one.sentAgain === true).length;
  return owed === 0 ? "" : ` ${count(owed, "stop")} ${owed === 1 ? "is" : "are"} owed: this server sends ${owed === 1 ? "it" : "each"} again until the engine answers.`;
};

/**
 * What the kill switch did, from the server's own account of it: how many
 * running scans were sent a stop, how many the engine accepted, and which it
 * did not, with the reason. Never "all terminated": an accepted stop is the
 * engine's word that it is stopping, and a refused or unreachable one is said.
 */
export function stopSentence(report: KillSwitchStops, lead = "Kill switch engaged"): string {
  if (!report.listed) {
    const held = report.scans ?? [];
    if (held.length === 0) {
      return `${lead}, but the running scans could not be listed, so none was sent a stop: ${report.detail}. ` +
        "Stop them from the scan screens, or pause the engine from the Failsafe console.";
    }
    return `${lead}, but the running scans could not all be listed (${report.detail}). ` +
      `${count(held.length, "scan")} known here as running ${held.length === 1 ? "was" : "were"} sent a stop, and ` +
      `${tookSentence(held)}. Another may still be running: pause the engine from the Failsafe console to be sure.${owedSentence(held)}`;
  }
  const { scans } = report;
  if (scans.length === 0) {
    return `${lead}. No engine scan was recorded as running, so none was sent a stop.`;
  }
  const failed = scans.filter(didNotTake);
  const sent = `${lead}; ${count(scans.length, "running scan")} ${scans.length === 1 ? "was" : "were"} sent a stop`;
  const took = tookSentence(scans);
  if (failed.length === 0) return `${sent}, and ${took}.${owedSentence(scans)}`;
  const why = failed.map((one) => `${one.target ?? one.testId}: ${one.detail}`).join("; ");
  return `${sent}; ${took}; ${failed.length} could not be stopped (${why}). ` +
    `They may still be running: stop them from the scan screens, or pause the engine from the Failsafe console.${owedSentence(scans)}`;
}

/**
 * What the kill switch did about the runs the engine itself listed as live
 * that no running scan here recorded -- a run whose row was deleted, or one
 * started from elsewhere. Said from the engine's list, or said to be unread.
 */
export function engineSweepSentence(sweep: EngineSweep): string {
  if (!sweep.listed) {
    const unread = `The engine's own list of live runs could not be read (${sweep.detail}), so a run it has that no scan here ` +
      "records may still be running: pause the engine from the Failsafe console to be sure.";
    const retestsSaid = sweep.retests && sweep.retests.length > 0 ? ` ${retestSweepSentence(sweep.retests)}` : "";
    const unlisted = sweep.retestsUnlisted ? ` The retests could not be listed: ${sweep.retestsUnlisted}.` : "";
    return `${unread}${retestsSaid}${unlisted}`;
  }
  const { runs } = sweep;
  const unnamed = sweep.unnamed ?? 0;
  // A live run listed with no run id: nothing here can name it to stop it.
  const unnamedSentence = unnamed === 0 ? "" :
    `The engine listed ${count(unnamed, "live run")} with no run id, so no stop could name ${unnamed === 1 ? "it" : "them"} ` +
    `and none was sent: ${unnamed === 1 ? "it" : "they"} may still be running. Pause, stand down or terminate the engine ` +
    "from the Failsafe console.";
  const namedSentence = namedSweepSentence(runs);
  if (namedSentence === null) return unnamedSentence || "The engine listed no other live run.";
  return unnamedSentence ? `${namedSentence} ${unnamedSentence}` : namedSentence;
}

/** What came of the stops sent, by their run ids, to the retests being watched while the engine's list was unread. */
function retestSweepSentence(sent: EngineRunStop[]): string {
  const failed = sent.filter(didNotTake);
  const took = tookSentence(sent);
  const lead = `${count(sent.length, "retest")} this dashboard was watching ${sent.length === 1 ? "was" : "were"} sent a stop by ` +
    `${sent.length === 1 ? "its" : "their"} run id all the same, and ${took}`;
  if (failed.length === 0) return `${lead}.${owedSentence(sent)}`;
  return `${lead}; ${failed.length} could not be stopped (${failed.map((one) => `${one.runId}: ${one.detail}`).join("; ")}).${owedSentence(sent)}`;
}

/** What came of the stops sent to the named runs the engine listed that no running scan here recorded; null for none. */
function namedSweepSentence(runs: EngineRunStop[]): string | null {
  if (runs.length === 0) return null;
  const unrecorded = runs.filter((one) => one.testId === null).length;
  const failed = runs.filter(didNotTake);
  const listed = `The engine also listed ${count(runs.length, "live run")} that no running scan here recorded` +
    (unrecorded > 0 ? ` (${unrecorded} with no record here at all)` : "") +
    `; ${runs.length === 1 ? "it was" : "each was"} sent a stop`;
  const took = tookSentence(runs);
  if (failed.length === 0) return `${listed}, and ${took}.${owedSentence(runs)}`;
  const why = failed.map((one) => `${one.target ?? one.runId}: ${one.detail}`).join("; ");
  return `${listed}; ${took}; ${failed.length} could not be stopped (${why}). ` +
    `They may still be running: pause the engine from the Failsafe console.${owedSentence(runs)}`;
}

/** The lead of the report: engaged, or not -- with the stops sent regardless. */
export const leadOf = (report: StopReport) => (report.notEngaged === undefined ? "Kill switch engaged"
  : report.offSinceSuperseded ? "Kill switch switched off again by a later change, stops sent anyway"
    : "Kill switch NOT engaged, stops sent anyway");

/** Whether every stop the report names was accepted (its answer read), and nothing went unlisted. */
export function everyStopTook(report: StopReport): boolean {
  const took = (one: Answered) => !didNotTake(one) && !one.answerUnread && !one.namedOnly && !one.notInForce;
  const recorded = report.stops.listed && report.stops.scans.every(took);
  const engine = report.engineRuns === undefined
    || (report.engineRuns.listed && report.engineRuns.runs.every(took) && !report.engineRuns.unnamed);
  return recorded && engine;
}

/** What one press came to. `took`: engaged, and every stop it sent was accepted. */
export interface Pressed {
  engaged: boolean;
  took: boolean;
  said: string;
}

type Listed = { listed?: unknown } | null | undefined;
/** The route's own account of its stops, or undefined where the answer carries none that can be read. */
const isAccount = (value: unknown, rows: string): boolean => {
  const one = value as Listed;
  if (one === null || typeof one !== "object") return false;
  const listed = (one as Record<string, unknown>)[rows];
  return one.listed === true ? Array.isArray(listed) : one.listed === false && (listed === undefined || Array.isArray(listed));
};

export function saidOfPress(status: number, answer: unknown): Pressed {
  const body = (answer !== null && typeof answer === "object" ? answer : {}) as Record<string, unknown>;
  const reason = [body.message, body.error].find((one): one is string => typeof one === "string" && one !== "");
  const engaged = body.engaged === true || (status >= 200 && status < 300 && body.killSwitchEnabled === true);
  const stops = isAccount(body.stops, "scans") ? (body.stops as KillSwitchStops) : undefined;
  const engineRuns = isAccount(body.engineRuns, "runs") ? (body.engineRuns as EngineSweep) : undefined;
  if (engaged || stops !== undefined) {
    // Sent, whether or not the switch is engaged now (its flag may not have been stored): the reason, then each stop.
    const lead = engaged ? "The kill switch is engaged" : "The kill switch is NOT engaged, and its stops were sent anyway";
    return {
      engaged,
      took: engaged && stops !== undefined && engineRuns !== undefined && everyStopTook({ stops, engineRuns }),
      said: [
        reason ?? "",
        stops === undefined ? `${lead}. This server did not say what became of the stops.` : stopSentence(stops, lead),
        engineRuns === undefined ? "What the engine itself was running was not said." : engineSweepSentence(engineRuns),
      ].filter(Boolean).join(" "),
    };
  }
  const why = reason === undefined ? "" : ` This server says: ${reason.replace(/\.$/, "")}.`;
  if (status === 401 || status === 403) {
    return {
      engaged: false, took: false,
      said: `Refused: the kill switch was not engaged, and no stop was sent.${why} ${status === 401
        ? "Nobody is signed in on this browser: sign in as an administrator, then press it again."
        : "It takes this press from an administrator only."}`,
    };
  }
  return { engaged: false, took: false, said: `The kill switch was not engaged (status ${status}).${why} Press it again.` };
}
