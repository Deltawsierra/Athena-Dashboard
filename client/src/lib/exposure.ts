/**
 * The words and the few numbers of the pages on what a loss would cost (components/economics/exposure).
 *
 * - NO arithmetic on money. An amount is the backend's decimal string; `grouped` only sets commas
 *   between its digits. A place on a chart is worked out in whole numbers (BigInt), and what comes
 *   out is a place and never an amount.
 * - A chance, a share and a count of times a year are no money: they are rounded here to be read,
 *   and never rounded to "0" or to "100 percent" where they are neither.
 */
import { list, obj, servedAmount, text, type Doc } from "@/lib/economics";

const BEGIN = "Begin without an expert", COST = "What it could cost", WHY = "How it happens", DO = "What to do about it", OUTSIDE = "What others report";
/** At most seven pages to a group: a group is one strip of tabs. `scenario: false`: the page is about the whole deployment, or about none, and asks for no scenario. */
export const VIEWS = [
  { key: "places", label: "Where does money move?", group: BEGIN, scenario: false },
  { key: "ways", label: "Ways to a bank", group: BEGIN, scenario: false },
  { key: "first", label: "A few short questions", group: BEGIN, scenario: false },
  { key: "practice", label: "Practise honest ranges", group: BEGIN, scenario: false },
  { key: "glance", label: "At a glance", group: COST, scenario: true },
  { key: "changed", label: "What changed", group: COST, scenario: true },
  { key: "company", label: "The whole company", group: COST, scenario: false },
  { key: "lines", label: "The lines we accept", group: COST, scenario: true },
  { key: "often", label: "How often", group: COST, scenario: true },
  { key: "insurance", label: "Insurance", group: COST, scenario: true },
  { key: "checks", label: "Real losses and forecasts", group: COST, scenario: true },
  { key: "path", label: "The path to the money", group: WHY, scenario: false },
  { key: "together", label: "Costs that rise together", group: WHY, scenario: true },
  { key: "learning", label: "Your figures and the evidence", group: WHY, scenario: true },
  { key: "measure", label: "What to measure next", group: WHY, scenario: false },
  { key: "repairs", label: "Best repairs", group: DO, scenario: false },
  { key: "waiting", label: "Waiting for a second person", group: DO, scenario: false },
  { key: "cover", label: "Insurance and AI", group: DO, scenario: false },
  { key: "provider", label: "If one provider falls", group: DO, scenario: false },
  { key: "ahead", label: "The next twelve months", group: DO, scenario: false },
  { key: "reports", label: "Reports to print", group: DO, scenario: true },
  { key: "report", label: "The whole report", group: DO, scenario: true },
  { key: "concerns", label: "What the news means for you", group: OUTSIDE, scenario: false },
  { key: "outside", label: "News from outside", group: OUTSIDE, scenario: true },
  { key: "starting", label: "Starting values and prices", group: OUTSIDE, scenario: true },
  { key: "others", label: "Losses of others", group: OUTSIDE, scenario: false },
  { key: "desk", label: "Reading desk", group: OUTSIDE, scenario: false },
] as const;
export const GROUPS = [BEGIN, COST, WHY, DO, OUTSIDE] as const;
export type View = (typeof VIEWS)[number]["key"];
export const asksForScenario = (view: View): boolean => VIEWS.find((one) => one.key === view)?.scenario ?? true;

export interface At { deployment: string; scenario: string | null; simulation: string | null }

/** Which page an address asks for. One that names a scenario and no page is the whole report, as it always was. */
export const viewOf = (asked: string | null, scenario: boolean): View => VIEWS.find((one) => one.key === asked)?.key ?? (scenario ? "report" : "glance");

export function viewHref(view: View, { deployment, scenario, simulation }: At): string {
  const query = new URLSearchParams();
  if (deployment !== "") query.set("deployment", deployment);
  if (scenario !== null) query.set("scenario", scenario);
  if (scenario !== null && simulation !== null) query.set("simulation", simulation);
  query.set("view", view);
  return `/economics?${query.toString()}`;
}

/** A decimal string with commas between its thousands: the same digits, no sum. */
export function grouped(decimal: string): string {
  const [whole, part] = decimal.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (part === undefined ? "" : `.${part}`);
}

const PLACES = 12;
/** A served amount as a whole number of its smallest part, for a place on a chart alone; null where it is no plain amount. */
export function units(value: unknown): bigint | null {
  const amount = servedAmount(value);
  if (amount.kind !== "amount") return null;
  const [whole, part = ""] = amount.text.split(".");
  return part.length > PLACES ? null : BigInt(whole + part.padEnd(PLACES, "0"));
}
/** How far along `most` an amount lies, in percent of the way: a place, not an amount. */
export const along = (amount: bigint, most: bigint): number => (most <= BigInt(0) ? 0 : Number((amount * BigInt(100_000)) / most) / 1000);

/** Round amounts for an axis up to `most`: 1, 2 or 5 and noughts, four to eight of them. */
export function ticks(most: bigint): Array<{ at: bigint; label: string }> {
  const one = BigInt("1".padEnd(PLACES + 1, "0"));
  let step = one;
  for (let turn = 0; most / step > BigInt(5) && turn < 80; turn += 1) step = step.toString().startsWith("2") ? (step / BigInt(2)) * BigInt(5) : step * BigInt(2);
  const found = [];
  for (let at = BigInt(0); at <= most && found.length < 9; at += step) found.push({ at, label: short((at / one).toString()) });
  return found;
}
function short(whole: string): string {
  for (const [noughts, word] of [[9, "bn"], [6, "m"], [3, "k"]] as const) {
    if (whole.length > noughts && /^0*$/.test(whole.slice(-(noughts - 1)))) {
      const tenth = whole.charAt(whole.length - noughts);
      return `${grouped(whole.slice(0, -noughts))}${tenth === "0" ? "" : `.${tenth}`} ${word}`;
    }
  }
  return grouped(whole);
}

const plain = (value: unknown): number | null => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const number = Number(value);
  return value === "" || !Number.isFinite(number) ? null : number;
};
const trimmed = (number: number, places: number) => String(Number(number.toFixed(places)));

/** A share of one, from 0 to 1, in percent; null: it was not served as one. */
export function percent(share: unknown): string | null {
  const number = plain(share);
  if (number === null) return null;
  const whole = number * 100;
  if (whole > 0 && whole < 0.01) return "less than 0.01 percent";
  if (whole < 100 && whole >= 99.95) return "more than 99.9 percent";
  return `${trimmed(whole, whole < 10 ? 2 : 1)} percent`;
}
/** A count or a rate that is no money, short enough to read. */
export function rate(value: unknown): string | null {
  const number = plain(value);
  return number === null ? null : number !== 0 && Math.abs(number) < 0.1 ? String(Number(number.toPrecision(3))) : trimmed(number, Math.abs(number) >= 100 ? 0 : 2);
}
export const chanceOf = plain;

/** What a "bad year" is, in words, from the percentile the result states. */
export function badYear(percentile: unknown): string {
  const known: Record<string, string> = { "90": "one simulated year in ten is worse", "95": "one simulated year in twenty is worse", "99": "one simulated year in a hundred is worse" };
  const said = text(percentile);
  return said !== null && Object.hasOwn(known, said) ? known[said] : said === null ? "how many years are worse was not said" : `${rate(100 - Number(said)) ?? "an unknown number"} percent of the simulated years are worse`;
}

/** Whether a failed read says that this Athena-Backend has no such route, and not that it has no such record (server/economics.ts `refusal`). */
export function notKeptYet(error: unknown): boolean {
  const failed = error as { status?: unknown; body?: { code?: unknown; error?: unknown } | null } | null;
  return failed?.status === 404 && failed.body?.code === "not_served" && typeof failed.body.error === "string" && failed.body.error.includes("no such route at this backend version");
}

export const MEASURES = { gross_cash: "before insurance", retained_cash: "after insurance" } as const;
export type Measure = keyof typeof MEASURES;
export const measureOf = (words: string | null): Measure | null => (words === "before insurance" || words === "before_insurance" ? "gross_cash" : words === "after insurance" || words === "after_insurance" ? "retained_cash" : null);

export interface Verdicts { over: number; under: number; unsaid: number }
/** How many lines read over, under, or neither. A verdict this page does not know is "cannot be said". */
export function verdictsOf(lines: Doc[]): Verdicts {
  const over = lines.filter((one) => one.verdict === "over").length, under = lines.filter((one) => one.verdict === "under").length;
  return { over, under, unsaid: lines.length - over - under };
}
/** The parts of every event's frequency, with whether each was measured. */
export const partsOf = (evidence: unknown): Doc[] => list(obj(evidence)?.events).flatMap((event) => list(obj(event)?.parts).map((part) => obj(part) ?? {}));

/** An amount that carries its currency in one text ("119600.00 USD"), as two; null: it is not one. */
export function withCurrency(value: unknown): { amount: string; currency: string } | null {
  const found = typeof value === "string" ? /^(-?[0-9]+(?:\.[0-9]+)?) ([A-Z]{3})$/.exec(value) : null;
  return found === null ? null : { amount: found[1], currency: found[2] };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2027-03-01" as "1 March 2027", and "2027-03" as "March 2027"; anything else is null. */
export function dayInWords(value: unknown): string | null {
  const found = typeof value === "string" ? /^([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?(?:T.*)?$/.exec(value) : null;
  if (found === null) return null;
  const [, year, month, day] = found, name = month === undefined ? "" : MONTHS[Number(month) - 1];
  return name === undefined ? null : [day === undefined ? "" : String(Number(day)), name, year].filter((one) => one !== "").join(" ");
}
/** A day of a record from outside: {"on": day}, {"about": month}, or "not_known". */
export function dayOf(value: unknown): string | null {
  const said = obj(value);
  return dayInWords(said?.on) ?? (dayInWords(said?.about) === null ? null : `about ${dayInWords(said?.about)}`);
}
/** One of the service's own short words, readable: "new_exclusion" as "new exclusion". */
export const plainWord = (value: unknown): string | null => (typeof value !== "string" || value === "" || value === "not_known" ? null : value.replace(/_/g, " "));

/** A difference as its direction and its digits: "-99710.49" is less, by 99710.49. The sign is read off the text. */
export function directed(value: unknown): { way: "more" | "less" | "none"; digits: string } | null {
  const amount = servedAmount(value);
  if (amount.kind !== "amount") return null;
  const digits = amount.text.replace(/^-/, "");
  return { way: /^[0.]+$/.test(digits) ? "none" : amount.text.startsWith("-") ? "less" : "more", digits };
}
/** A difference of two chances, from 0 to 1, in percentage points and without its sign; null: it was not served as one. */
export function points(value: unknown): string | null {
  const number = plain(value);
  if (number === null) return null;
  const whole = Math.abs(number) * 100;
  return whole > 0 && whole < 0.01 ? "less than 0.01 percentage points" : `${trimmed(whole, 2)} percentage points`;
}
/** The name of a figure as a person reads it: "exposure.regulatory_response_cost" as "exposure: regulatory response cost". */
export const figureWords = (name: unknown): string => (text(name) ?? "a figure without a name").replace(/_/g, " ").replace(/\./g, ": ");
/** A sentence of the service's with commas in its long whole numbers: the same digits, no number of five digits or more left bare. */
export const spaced = (sentence: string): string => sentence.replace(/(?<![\w.-])[0-9]{5,}(?![\w-])/g, (digits) => grouped(digits));
/** "A, B and C" */
export const joined = (names: string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
/** Which page of this console does what an address of Athena-Backend is for; null: none does. */
export function pageFor(address: unknown): View | null {
  const said = typeof address === "string" ? /\/economics\/(repairs|losses|provider-outages|tolerance)\//.exec(address)?.[1] : undefined;
  return said === "repairs" ? "repairs" : said === "losses" ? "checks" : said === "tolerance" ? "lines" : said === "provider-outages" ? "outside" : null;
}
