/**
 * What this console says of the stops it sends to the two other products, Achilles and Minotaur
 * (server/product-stops.ts): one shape and one set of sentences, for the console's pages
 * (client/src/components/ProductStops.tsx) and for the page the server writes by itself
 * (server/stop-page.ts).
 *
 * Each product's outcome is said by itself, and there is no word here for all of them. A stop is
 * said to be in force only when the product's own answer said so. What is not set up here is said as
 * that, and never as stopped. An answer that could not be read is not one.
 */

/** What came of the last press. */
export type PressState =
  /** Sent just now. */
  | "sent"
  /** Its answer says that it was taken. */
  | "taken"
  /** No answer said so yet: it is sent again until one does. */
  | "sending_again"
  /** The product refused it and stopped nothing. It is not sent again by itself. */
  | "refused";

export interface StopPressed {
  state: PressState;
  pressedAt: string;
  /** Since when it is in force, in the product's own words; or when its answer came, where it names no time. */
  since: string | null;
  /** How many jobs were stopped, where the product counts them and said it. */
  count: number | null;
  /** How often it was sent. */
  timesSent: number;
  /** Why it was refused, or what the last try came to. */
  why: string | null;
  /** What else a person has to know of a stop that was taken. */
  notes: string[];
  /** When an earlier press was taken, while this one is not. */
  takenBefore: string | null;
  /** It could not be kept on the record: a restart of this console forgets it. */
  inMemoryOnly: boolean;
  /** It is owed and not being sent now, and why. */
  held?: string;
}

/**
 * What is kept with the stop of a run whose record here goes, or never was: all that is needed to
 * send it, to read its answer and to say what it is, with no row to read it from.
 */
export interface AboutRun {
  /** Why it was sent. */
  why: "delete" | "authority_taken" | "start_not_recorded" | "kill_switch_start" | "client_deleted";
  /** A mark of the address the run is at: it is sent there and nowhere else. */
  at: string | null;
  testId: string | null;
  target: string | null;
  retest: boolean;
  /**
   * What the engine's "No such scan run" says of this id. `ended`: the engine issued it to this console, so the run
   * is over. `named_only`: an answer nobody could read named it. `not_this_key`: this console's key may not see the run.
   */
  unknown: "ended" | "named_only" | "not_this_key";
}

export interface StopTarget {
  /** A customer's name, as the operator set it; null for a product that is stopped whole. */
  customer: string | null;
  /** Which of several engines, by its place in the operator's list; absent where there is one. Its address is not said. */
  engine?: number;
  /** Why no stop can be sent from here; null when one can. */
  notSetUp: string | null;
  /** Null: not pressed since this server started. Whether an earlier one is in force is not known then. */
  last: StopPressed | null;
}

/** What came of the stop of one scan or retest, pressed for all of them at once, or by itself and not answered. */
export interface RunStop {
  runId: string;
  /** The stop is Athena-Backend's own of this run, and not the engine's: each is said by itself. */
  atBackend?: boolean;
  target: string | null;
  retest: boolean;
  /** The test that records it, where one does: the page of that scan says this too. */
  testId?: string | null;
  /** Why it was sent, where the run's record here goes or never was. `gone`: this console holds no record of it any more. */
  because?: { why: AboutRun["why"]; gone: boolean };
  last: StopPressed;
}

/** The last press for every scan, and what came of each. */
export interface ScanStops {
  /** Null: not pressed since this console started. */
  pressedAt: string | null;
  /** How many stops that press sent. */
  sent: number;
  /** What it did not reach, a sentence each. */
  left: string[];
  runs: RunStop[];
}

export interface ProductStops {
  /** When this was said, in milliseconds: an earlier one never replaces a later one. */
  asOf: number;
  minotaur: StopTarget;
  /** `notSetUp`: why no customer can be stopped from here at all. */
  achilles: { notSetUp: string | null; customers: StopTarget[] };
  /** Athena's own scans; absent from a server that does not say it. */
  scans?: ScanStops;
}

/** What each product's stop does, in one sentence. */
export const WHAT_IT_STOPS = {
  athena: "Stops every running scan and retest, and lets nothing new start until an administrator lifts it.",
  achilles: "For a customer it stops, no action goes out and every scan ends, until two operators lift it with their signatures.",
  scans: "Sends a stop to every scan and retest on this console's list. New ones can still start: only the kill switch holds those back, and only it asks the engine for its own list.",
  minotaur: "Stops everything that is running on a replica. It holds back nothing that is started afterward.",
} as const;

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const isTarget = (value: unknown): value is StopTarget =>
  isRecord(value) && (value.customer === null || typeof value.customer === "string") && (value.notSetUp === null || typeof value.notSetUp === "string") &&
  (value.last === null || (isRecord(value.last) && typeof value.last.state === "string" && Array.isArray(value.last.notes)));

const isRunStop = (value: unknown): value is RunStop => isRecord(value) && typeof value.runId === "string" && isRecord(value.last) && typeof value.last.state === "string" && Array.isArray(value.last.notes);

/** A customer, and which engine where there are several. */
export const whoseStop = ({ customer, engine }: { customer: string | null; engine?: number | null }): string =>
  `${customer ?? ""}${engine == null ? "" : `, engine ${engine}`}`;

/** What a server's answer says of the stops; null when it says nothing that can be read. */
export function productStopsIn(body: unknown): ProductStops | null {
  const said = isRecord(body) ? body.products : null;
  if (!isRecord(said) || typeof said.asOf !== "number" || !isTarget(said.minotaur) || !isRecord(said.achilles)) return null;
  if (!Array.isArray(said.achilles.customers) || !said.achilles.customers.every(isTarget)) return null;
  const { scans, ...rest } = said;
  const read = isRecord(scans) && Array.isArray(scans.runs) && scans.runs.every(isRunStop) && Array.isArray(scans.left);
  // What it says of the scans is left out where it cannot be read, and takes nothing away from the others.
  return (read ? said : rest) as unknown as ProductStops;
}

/** What came of the last press for every scan, before each scan's own line. */
export function saidOfScans(scans: ScanStops | undefined, time: (iso: string) => string): string {
  if (scans === undefined) return "Whether it was pressed is not known here.";
  if (scans.pressedAt === null) return "“Stop every scan” was not pressed since this console started.";
  const sent = scans.sent === 0 ? "No scan was on this console's list as running, so no stop was sent" : `${scans.sent} ${scans.sent === 1 ? "stop was" : "stops were"} sent, and what came of each is said below`;
  return [`Pressed at ${time(scans.pressedAt)}. ${sent}.`, ...scans.left].join(" ");
}

/** Why one scan's stop was sent, where no record of the run here says it; "" where one does. */
function becauseOf({ because, retest, last }: RunStop): string {
  if (because === undefined) return "";
  const what = retest ? "retest" : "scan";
  // Whatever a stop came to, only the engine's word that the run is over or being stopped takes this off.
  const open = last.state === "taken" ? "" : `; its ${what} was not confirmed stopped`;
  switch (because.why) {
    case "delete": return because.gone ? `The test was deleted${open}.` : `Its stop was sent for a delete, and its test is still on record${open}.`;
    case "authority_taken": return `Its stop was sent because its site was taken out or its testing window was closed${open}.`;
    case "start_not_recorded": return `This console could not record the start of this ${what}, and sent it a stop${open.replace("its", "the")}.`;
    case "kill_switch_start": return `The kill switch was pressed while this ${what} was starting${open}.`;
    case "client_deleted": return `The client was deleted${last.state === "taken" ? "" : "; it is not confirmed that its engagement authorizes nothing any more"}.`;
    default: return "";
  }
}

/** What came of one scan's stop, in words. */
export function saidOfRun(run: RunStop, time: (iso: string) => string): string {
  return [becauseOf(run), saidOfItsAnswer(run, time)].filter((one) => one !== "").join(" ");
}

function saidOfItsAnswer({ last, atBackend }: RunStop, time: (iso: string) => string): string {
  if (atBackend) return `Athena-Backend's own Stop. ${last.state === "taken" ? last.notes.join(" ") : saidOfStop({ customer: "", notSetUp: null, last }, time)}`;
  if (last.state === "taken") return [...(last.since === null ? [] : [`The engine took the stop at ${time(last.since)}.`]), ...last.notes].join(" ");
  return saidOfStop({ customer: "", notSetUp: null, last }, time);
}

/** What came of the last press on `target`, in words. `time` writes a time for whoever reads it. */
export function saidOfStop({ customer, notSetUp, last }: StopTarget, time: (iso: string) => string): string {
  if (notSetUp !== null) return `Not set up here: ${notSetUp}. Nothing was sent and nothing was stopped.`;
  if (last === null) {
    // A stop of Achilles stands until it is lifted there, whatever this console knows of it. A stop of Minotaur holds nothing back.
    return customer === null ? "Not pressed since this console started."
      : "Whether it is stopped is not known here: this console has sent it no stop since it started.";
  }
  const before = last.takenBefore === null ? "" : ` An earlier press was taken at ${time(last.takenBefore)}.`;
  switch (last.state) {
    case "sent": return `Sent at ${time(last.pressedAt)}, no answer yet.${before}`;
    case "refused": return `Nothing was stopped by this press: ${last.why ?? "it was refused"}.${before}`;
    case "sending_again": {
      const times = last.timesSent === 1 ? "Sent once" : `Sent ${last.timesSent} times`;
      if (last.held !== undefined) return `${times} since ${time(last.pressedAt)}, no answer that it was taken. It is owed and is not being sent now: ${last.held}.${before}`;
      return `Sent, no answer that it was taken, sending again. ${times} since ${time(last.pressedAt)}.${last.why === null ? "" : ` Last: ${last.why}.`}${before}` +
        (last.inMemoryOnly ? " It is in this server's memory only, so a restart forgets it." : "");
    }
    case "taken": {
      const since = last.since === null ? "a time not given" : time(last.since);
      const what = customer !== null ? `In force since ${since}.`
        : `Taken at ${since}: ${last.count === null ? "how many jobs it stopped was not said" : last.count === 0 ? "nothing was running"
          : `${last.count} ${last.count === 1 ? "job" : "jobs"} stopped`}.`;
      return [what, ...last.notes].join(" ");
    }
    default: return "What came of the last press could not be read. Press again.";
  }
}
