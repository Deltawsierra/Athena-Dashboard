/**
 * Two readers of a CSV, for holding shared/inert-csv.ts to its word.
 *
 * `strictRows` reads RFC 4180 and nothing else: every cell quoted, a quote inside
 * doubled, CRLF between records. `lenientRows` is a model of a spreadsheet that opens a
 * file by its own list separator, whatever the file's is: a quote has meaning only
 * where a cell starts (after blanks), text after a closing quote is part of the cell,
 * and any of CRLF, LF or CR ends a record. It is a model, not any one program.
 *
 * `couldRun` says whether a cell such a reader ends with starts a formula: its first
 * character after blanks, characters that take no space, and quotes is one that begins
 * one. A leading quote is ignored, since some programs drop it.
 */
const BLANK = /[\s\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const STARTERS = "=+-@\u0000\uff1d\uff0b\uff0d\uff20";

export function couldRun(cell: string): boolean {
  let at = 0;
  while (at < cell.length && (BLANK.test(cell[at]) || cell[at] === "'" || cell[at] === '"')) at += 1;
  return at < cell.length && STARTERS.includes(cell[at]);
}

export function lenientRows(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  const ends = (i: number) => i >= text.length || text[i] === separator || text[i] === "\r" || text[i] === "\n";
  for (;;) {
    let cell = "";
    let start = at;
    while (start < text.length && text[start] !== separator && text[start] !== "\r" && text[start] !== "\n" && BLANK.test(text[start])) start += 1;
    if (text[start] === '"') {
      at = start + 1;
      while (at < text.length) {
        if (text[at] !== '"') { cell += text[at]; at += 1; continue; }
        if (text[at + 1] === '"') { cell += '"'; at += 2; continue; }
        at += 1;
        break;
      }
    }
    while (!ends(at)) { cell += text[at]; at += 1; }
    row.push(cell);
    if (at >= text.length) { rows.push(row); return rows; }
    if (text[at] === separator) { at += 1; continue; }
    at += text[at] === "\r" && text[at + 1] === "\n" ? 2 : 1;
    rows.push(row);
    row = [];
  }
}

export function strictRows(text: string): string[][] {
  if (text[0] !== "\ufeff") throw new Error("no byte order mark");
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 1;
  while (at < text.length) {
    if (text[at] !== '"') throw new Error(`a cell that is not quoted, at ${at}`);
    let cell = "";
    for (at += 1; ; at += 1) {
      if (at >= text.length) throw new Error("a quote left open");
      if (text[at] !== '"') { cell += text[at]; continue; }
      if (text[at + 1] !== '"') break;
      cell += '"';
      at += 1;
    }
    row.push(cell);
    at += 1;
    if (text[at] === ",") { at += 1; continue; }
    if (text.slice(at, at + 2) !== "\r\n") throw new Error(`a record that does not end CRLF, at ${at}`);
    at += 2;
    rows.push(row);
    row = [];
  }
  return rows;
}

/** The value a marked cell was made from: each mark removed, and where it stands twice, one kept. Written from the rule, not from the writer. */
export function withoutMarks(cell: string): string {
  return cell.replace(/(?:'\[text\] ){1,2}/g, (run) => (run.length > 8 ? "'[text] " : ""));
}

/** A repeatable source of numbers in [0, 1) (mulberry32), so a failure can be run again. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The pieces a hostile value is made of: what starts a formula, separates a cell, ends a record, hides, quotes, or looks like the mark. */
export const PIECES = [
  "=", "+", "-", "@", "\uff1d", "\uff0b", "\uff0d", "\uff20", "\u0000", "\t", "\r", "\n", "\r\n", ",", ";", "|", ":", '"', '""', "'", " ", "\u00a0",
  "\u200b", "\ufeff", "\u202e", "\u2060", "\u00ad", "'[text] ", "'[text]", "[text] ", "'[te", "=1+1", "=cmd|'/c calc'!A1", "@SUM(1)", "HYPERLINK(\"x\")",
  "a", "text", "0", "1", ".", "\ud83d\ude00", "\ud83d", "\\", "(cut: 1 of 2 characters)",
];
export function hostileValue(random: () => number): string {
  const length = Math.floor(random() * 9);
  return Array.from({ length }, () => PIECES[Math.floor(random() * PIECES.length)]).join("");
}
