import vm from "node:vm";

/**
 * How what a pattern costs grows with the text it is run over.
 *
 * The texts are made from the pattern itself: what it takes to reach each of its
 * repeats, said again and again; each repeat filled with what it takes, and then
 * a character it does not; the same with a character no part of it takes in
 * front. For each, the pattern is run over LENGTH characters and over four times
 * as many. A pattern read in one pass costs four times as much, and one that
 * starts over at each place in the text costs sixteen: past MOST_GROWTH it is
 * one that does not hold.
 *
 * The cost is this thread's own CPU time, the least of several runs, and a cost past
 * the bound is read in three rounds before it is a finding: a busy machine can disturb
 * a round, and does not make a pattern slow. A slow one is slow in every round. Nothing
 * is made for a match, so clearing up after sixteen thousand of them is not read as the
 * pattern's cost. A pattern that never ends is ended.
 */

/** The shorter text's length, in characters. */
export const LENGTH = 4_000;
/** How much more four times the text may cost: 4 is a straight line, 16 is each place in the text started over from. */
export const MOST_GROWTH = 8;
/** The longer text's cost, in ms of CPU, below which there is nothing to measure: a pattern that starts over at each place costs over ten times this. */
const LEAST_MS = 3;
/** How many rounds of readings a cost past the bound is taken from. */
const ROUNDS = 3;
/** How long one run may take before it is ended. */
const ENDS_MS = 1_500;

type Part =
  | { kind: "one"; takes: string[] }
  | { kind: "seq"; parts: Part[] }
  | { kind: "either"; of: Part[] }
  | { kind: "repeat"; least: number; most: number; body: Part }
  | { kind: "look"; body: Part; behind: boolean }
  | { kind: "edge" };

/** Characters tried to see what a class or an escape takes, the likeliest first. */
const TRIED = [..."a0 A-._/:\"'<>=,;(){}[]@#%&*+?!|\\~^$`\t\n\r_b1zZ\u00e9\u4e2d\u200b\u0001\u2028"];

/** A pattern's source as its parts. Reads what JavaScript reads; an escape or a class is asked of the engine itself. */
export function partsOf(source: string, flags: string): Part {
  let at = 0;
  const own = flags.replace(/[^imsuv]/g, "");
  const takes = (atom: string): Part => {
    const is = new RegExp(`^(?:${atom})$`, own);
    const taken = TRIED.filter((one) => is.test(one));
    if (taken.length === 0) {
      const literal = /^\\u\{?([0-9a-fA-F]{4,6})\}?$/.exec(atom) ?? /^\\x([0-9a-fA-F]{2})$/.exec(atom);
      const first = /^\[(?:\\u\{?([0-9a-fA-F]{4,6})|\\x([0-9a-fA-F]{2})|([^\\^]))/.exec(atom);
      const code = literal?.[1] ?? first?.[1] ?? first?.[2];
      taken.push(code !== undefined ? String.fromCodePoint(parseInt(code, 16)) : first?.[3] ?? atom.slice(-1));
    }
    return { kind: "one", takes: taken.slice(0, 6) };
  };
  const either = (): Part => {
    const of = [sequence()];
    while (source[at] === "|") { at += 1; of.push(sequence()); }
    return of.length === 1 ? of[0] : { kind: "either", of };
  };
  const atom = (): Part => {
    const start = at;
    const c = source[at];
    if (c === "(") {
      const opened = /^\((?:\?(?:<?[=!]|:|<[^>=!]+>))?/.exec(source.slice(at))![0];
      at += opened.length;
      const body = either();
      at += 1; // ")"
      return /[=!]$/.test(opened) ? { kind: "look", body, behind: opened.includes("<") } : body;
    }
    if (c === "[") {
      at += 1;
      while (source[at] !== "]") at += source[at] === "\\" ? 2 : 1;
      at += 1;
      return takes(source.slice(start, at));
    }
    if (c === "\\") {
      const long = /^\\(?:u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[pP]\{[^}]*\}|c[A-Za-z]|k<[^>]*>|[^])/.exec(source.slice(at))![0];
      at += long.length;
      // A word's edge, or what a group took before: neither takes a character of its own.
      if (/^\\(?:[bB1-9]|k<)/.test(long)) return { kind: "edge" };
      return takes(long);
    }
    at += 1;
    if (c === "^" || c === "$") return { kind: "edge" };
    return c === "." ? takes(".") : { kind: "one", takes: [c] };
  };
  const sequence = (): Part => {
    const parts: Part[] = [];
    while (at < source.length && source[at] !== "|" && source[at] !== ")") {
      let part = atom();
      const many = /^(?:([*+?])|\{(\d+)(,?)(\d*)\})\??/.exec(source.slice(at));
      if (many) {
        at += many[0].length;
        const least = many[1] ? (many[1] === "+" ? 1 : 0) : Number(many[2]);
        const most = many[1] ? (many[1] === "?" ? 1 : Infinity) : many[3] ? (many[4] ? Number(many[4]) : Infinity) : least;
        part = { kind: "repeat", least, most, body: part };
      }
      parts.push(part);
    }
    return { kind: "seq", parts };
  };
  const whole = either();
  if (at !== source.length) throw new Error(`could not read the pattern past ${at}: ${source}`);
  return whole;
}

/** The least text a part takes. */
function leastOf(part: Part): string {
  switch (part.kind) {
    case "one": return part.takes[0] ?? "";
    case "seq": return part.parts.map(leastOf).join("");
    case "either": return leastOf(part.of[0]);
    case "repeat": return leastOf(part.body).repeat(Math.min(part.least, 64));
    default: return "";
  }
}

/** A few ways to fill a repeat once. */
function fillings(part: Part): string[] {
  if (part.kind === "one") return part.takes;
  if (part.kind === "either") return part.of.flatMap((one) => fillings(one).slice(0, 3));
  if (part.kind === "seq") {
    return part.parts.length === 1 ? fillings(part.parts[0])
      : [leastOf(part), ...part.parts.flatMap((one) => (one.kind === "repeat" ? fillings(one.body).slice(0, 3) : []))];
  }
  return part.kind === "repeat" ? fillings(part.body) : [];
}

/** What is put in front, and what is said again and again. */
export function textsFrom(pattern: Part): { fronts: string[]; again: string[] } {
  const fronts = new Set<string>(["", "x", "\u0001"]);
  const again = new Set<string>([" ", "a", "0", "\n", "-", "\"", "a ", "a.", "a,"]);
  const walk = (part: Part, before: string): string => {
    switch (part.kind) {
      case "one": return before + (part.takes[0] ?? "");
      case "seq": {
        let so = before;
        for (const one of part.parts) so = walk(one, so);
        again.add(so); again.add(`${so} `); again.add(`${so},`);
        return so;
      }
      case "either":
        for (const one of part.of) { walk(one, before); again.add(before + leastOf(one)); }
        return before + leastOf(part.of[0]);
      case "look": walk(part.body, part.behind ? "" : before); return before;
      case "repeat":
        if (part.most >= 8) {
          fronts.add(before);
          fronts.add(`\u0001${before}`);
          for (const one of fillings(part.body)) { again.add(one); again.add(before + one); }
        }
        again.add(before);
        walk(part.body, before);
        return before + leastOf(part);
      default: return before;
    }
  };
  walk(pattern, "");
  return { fronts: Array.from(fronts), again: Array.from(again).filter((one) => one !== "" && one.length <= 400) };
}

const sandbox = vm.createContext({});
const script = new vm.Script("run()");

/** What running a pattern over a text costs, in ms. */
export type Cost = (pattern: RegExp, text: string) => number;

/** The CPU time spent so far: this thread's own where this Node says it, for the collector's threads are the process's too. */
const spentSo = (since?: NodeJS.CpuUsage): NodeJS.CpuUsage => {
  const own = (process as { threadCpuUsage?: typeof process.cpuUsage }).threadCpuUsage;
  return (own ?? process.cpuUsage).call(process, since);
};

/** What running `pattern` over the whole of `text` costs, in ms of CPU; Infinity when it was ended. */
function cpuOf(pattern: RegExp, text: string): number {
  sandbox.run = () => {
    let found = 0;
    pattern.lastIndex = 0;
    for (let last = 0; pattern.test(text); last = pattern.lastIndex) {
      found += 1;
      // A match of nothing moves on by one whole character, as matchAll does.
      if (pattern.lastIndex === last) pattern.lastIndex += (text.codePointAt(last) ?? 0) > 0xffff ? 2 : 1;
    }
    return found;
  };
  const before = spentSo();
  try {
    script.runInContext(sandbox, { timeout: ENDS_MS });
  } catch (cause) {
    if ((cause as { code?: string }).code === "ERR_SCRIPT_EXECUTION_TIMEOUT") return Infinity;
    throw cause;
  }
  const spent = spentSo(before);
  return (spent.user + spent.system) / 1000;
}

const leastCost = (pattern: RegExp, text: string, runs: number, costOf: Cost): number => {
  let least = Infinity;
  for (let i = 0; i < runs; i += 1) least = Math.min(least, costOf(pattern, text));
  return least;
};

export interface Growth {
  /** How much more four times the text costs, at its worst; 0 when no text cost enough to tell. */
  growth: number;
  /** The longer text's cost there, in ms. */
  ms: number;
}

/** The worst growth of any text made from the pattern. Stops at the first past MOST_GROWTH. */
export function growthOf(source: string, flags = "", costOf: Cost = cpuOf): Growth {
  const pattern = new RegExp(source, `${flags.replace(/[gy]/g, "")}g`);
  const { fronts, again } = textsFrom(partsOf(source, flags));
  const text = (front: string, one: string, length: number) => front + one.repeat(Math.max(1, Math.floor((length - front.length - 1) / one.length))) + "\u0001";
  let worst: Growth = { growth: 0, ms: 0 };
  costOf(pattern, "warm");
  for (const front of fronts) {
    for (const one of again) {
      const long = text(front, one, LENGTH * 4);
      if (costOf(pattern, long) < LEAST_MS) continue;
      const short = text(front, one, LENGTH);
      let ms = Infinity, shorter = Infinity, growth = 0;
      for (let round = 0; round < ROUNDS; round += 1) {
        ms = Math.min(ms, leastCost(pattern, long, 3, costOf));
        if (ms === Infinity) return { growth: Infinity, ms };
        shorter = Math.min(shorter, leastCost(pattern, short, 5, costOf));
        growth = ms < LEAST_MS ? 0 : ms / Math.max(shorter, 0.05);
        if (growth <= MOST_GROWTH) break;
      }
      if (growth === 0) continue;
      if (growth > worst.growth) worst = { growth, ms };
      if (growth > MOST_GROWTH) return worst;
    }
  }
  return worst;
}
