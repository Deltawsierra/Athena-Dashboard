/**
 * Trims that read a text in one pass: they step back from its end and stop at
 * the first character they keep, so the cost is the length of what is taken off.
 *
 * SAFETY: a request's path, a header and an address are trimmed on the event
 * loop every Stop is answered on. A pattern that ends in `$` is tried from each
 * place in the text, so what it costs depends on how the text was written; these
 * do not (tests/no-pattern-the-server-runs-costs-more-than-its-text.test.ts).
 */

/** `text` without the characters at its end that `drops` names. */
export function withoutTrailing(text: string, drops: (character: string) => boolean): string {
  let end = text.length;
  while (end > 0 && drops(text[end - 1])) end -= 1;
  return end === text.length ? text : text.slice(0, end);
}

/** A path or an address without the slashes at its end. */
export function withoutTrailingSlashes(text: string): string {
  return withoutTrailing(text, (one) => one === "/");
}

/** One part of a header's value without the spaces and tabs around it: no other white space is taken. */
export function withoutBlanksAround(text: string): string {
  const blank = (one: string) => one === " " || one === "\t";
  let start = 0;
  while (start < text.length && blank(text[start])) start += 1;
  return withoutTrailing(text.slice(start), blank);
}
