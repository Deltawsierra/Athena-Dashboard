/**
 * The one rule every CSV this console writes goes by: a value that a spreadsheet could
 * read as a formula is marked as text, and what was recorded can still be read back
 * exactly.
 *
 * WHY QUOTING IS NOT ENOUGH. A finding's text was written by the target. A program that
 * opens a CSV runs a cell that starts with one of = + - @ (or their full-width forms),
 * and OWASP (CSV Injection; Testing Guide WSTG-INJT-12) names the tab, the CR and the LF
 * beside them, with ASVS 5.0 1.2.10 adding NUL, and says no one method suits every
 * program. A program may also split by its own separator, whatever the file's is: where
 * that is a semicolon, only the first cell of a row keeps its quotes, and `x;=1+1` in the
 * second is a cell of its own. So the mark goes wherever a cell could start.
 *
 * THE RULE.
 *   1. The mark is TEXT_MARK: a single quote, the word in brackets, a space. A program
 *      that drops the quote is left with `[text] =...`, which is still text.
 *   2. It goes in front of a value whose first character is a tab, CR, LF or NUL, or
 *      whose first character after blanks, characters that take no space, and quotes
 *      starts a formula.
 *   3. Inside a value it goes directly after `;`, `|`, a tab, CR or LF, where the same
 *      holds of what follows. A comma needs none: every cell is quoted, and the file's
 *      separator is the comma.
 *   4. Every cell is quoted, a quote inside is doubled, records end CRLF, and the file
 *      starts with a byte order mark (RFC 4180, UTF-8).
 *   5. A cell holds at most CELL_MAX characters of the value and its marks, and one that
 *      is cut says how much it kept. A spreadsheet keeps 32,767 in a cell, and one that
 *      put the rest on the next row would start a cell there.
 *   6. Where a value already holds the mark's own text, that text is marked too. So the
 *      change can be undone: remove each mark, and where it stands twice keep one. A last
 *      column, MARKS_COLUMN, counts the marks added in each row.
 *
 * It is held by tests/an-exported-cell-starts-no-formula-and-reads-back-exactly.test.ts
 * against a model of a lenient reader. That is a model, not every program.
 *
 * It has no imports. The one file that hands its text to a download is
 * client/src/lib/csvFile.ts.
 */

/** What is put before text that could start a formula. */
export const TEXT_MARK = "'[text] ";
/** The last column of every file: how many marks were added in the row. */
export const MARKS_COLUMN = "Text marks added";
/** The most characters of a value, its marks counted, that one cell is given. */
export const CELL_MAX = 32_000;

/** What starts a formula, and the full-width forms some programs read as the same. */
const STARTERS = "=+-@\u0000\uff1d\uff0b\uff0d\uff20";
/** What a program may skip before it looks: blanks, characters that take no space, and quotes. */
const SKIPPED = /[\s\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff'"]/;
/** Characters that are marked as a value's first, whatever follows them. */
const FIRST = "\t\r\n\u0000";
/** After each of these a program that splits by it, or ends a record at it, starts a cell. */
const STARTS_A_CELL = ";|\t\r\n";

const numbered = (n: number) => n.toLocaleString("en-US");

/** A value as a cell's text, and how many marks it took. */
export function inertCell(value: string): { text: string; marks: number } {
  const length = Math.min(value.length, CELL_MAX);
  // Whether what stands at each place, past what a program may skip, starts a formula: read from the end, once.
  const starts = new Array<boolean>(length + 1).fill(false);
  for (let at = length - 1; at >= 0; at -= 1) starts[at] = SKIPPED.test(value[at]) ? starts[at + 1] : STARTERS.includes(value[at]);
  const couldStart = (at: number) => at < length && (FIRST.includes(value[at]) || starts[at]);

  let text = "";
  let marks = 0;
  let at = 0;
  while (at < length) {
    let next = at === 0 && couldStart(0) ? TEXT_MARK : "";
    let added = next === "" ? 0 : 1;
    let read = 1;
    if (value.startsWith(TEXT_MARK, at)) {
      // The value's own copy of the mark, marked: it stands twice.
      next += TEXT_MARK + TEXT_MARK;
      added += 1;
      read = TEXT_MARK.length;
    } else {
      next += value[at];
      if (STARTS_A_CELL.includes(value[at]) && couldStart(at + 1)) {
        next += TEXT_MARK;
        added += 1;
      }
    }
    if (text.length + next.length > CELL_MAX || at + read > length) break;
    text += next;
    marks += added;
    at += read;
  }
  if (at === value.length) return { text, marks };
  // Never half of a character: a pair whose second half did not fit is left out whole.
  if (/[\ud800-\udbff]/.test(value[at - 1] ?? "") && /[\udc00-\udfff]/.test(value[at])) {
    text = text.slice(0, -1);
    at -= 1;
  }
  return { text: `${text} (cut: ${numbered(at)} of ${numbered(value.length)} characters; the console holds the rest)`, marks };
}

/** A whole file: the columns, then the rows, each with its count of marks last. A row that is not as wide as the columns is refused. */
export function inertCsv(columns: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`;
  const lines = [[...columns.map((column) => quoted(inertCell(column).text)), quoted(MARKS_COLUMN)].join(",")];
  rows.forEach((row, i) => {
    if (row.length !== columns.length) throw new Error(`row ${i + 1} has ${row.length} of ${columns.length} cells`);
    const cells = row.map(inertCell);
    lines.push([...cells.map((cell) => quoted(cell.text)), quoted(String(cells.reduce((sum, cell) => sum + cell.marks, 0)))].join(","));
  });
  return `\ufeff${lines.join("\r\n")}\r\n`;
}
