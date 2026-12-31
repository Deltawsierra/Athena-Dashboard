/**
 * Which one a row is of, in the words a person tells two of a kind apart by: a test by
 * its target, its client and when it started; a document by its client and when it was
 * added; a client by its company, its address and when it was added; and each by its id.
 *
 * An id is drawn by its first eight characters where no other of the list begins the
 * same, and whole where one does. `alike` counts the others whose every other word is
 * the same: with one, the id alone tells them apart, and the page says so.
 */
import type { Client, Document, Test } from "@shared/schema";

export type Deletable = "clients" | "tests" | "documents";

export interface WhichOne {
  name: string;
  /** Each a label and what it is; the id last. */
  lines: Array<[label: string, value: string]>;
  /** The id as drawn. */
  id: string;
  /** How many others of the list read the same but for the id. */
  alike: number;
}

const SHORT_ID = 8;

/** A time in the reader's own zone, to the second; null when none that can be read is recorded. */
function when(value: unknown): string | null {
  const at = value === null || value === undefined ? NaN : new Date(value as string).getTime();
  return Number.isNaN(at) ? null : new Date(at).toLocaleString(undefined, { timeZoneName: "short" });
}
const said = (value: unknown): string => (typeof value === "string" && value.trim() !== "" ? value : "not recorded");
const added = (value: unknown): string => when(value) ?? "at a time not recorded";

/** Every item of a list, by its id. `clients`: null when the page has not read them, so no name is known. */
export function whichOnes(kind: Deletable, items: ReadonlyArray<Client | Test | Document>, clients: readonly Client[] | null): Map<string, WhichOne> {
  const client = (id: string | null): string => {
    if (id === null || id === "") return "not linked to one";
    if (clients === null) return `not read here (${id})`;
    return clients.find((one) => one.id === id)?.name ?? `not listed here (${id})`;
  };
  const words = items.map((item): { id: string; name: string; lines: WhichOne["lines"] } => {
    if (kind === "tests") {
      const test = item as Test;
      return {
        id: said(test.id), name: said(test.testType),
        lines: [
          ["Target", said((test.findings as { target?: unknown } | null)?.target)], ["Client", client(test.clientId)],
          ["Started", added(test.startedAt)], ["Status", said(test.status)],
        ],
      };
    }
    if (kind === "documents") {
      const document = item as Document;
      return { id: said(document.id), name: said(document.title), lines: [["Type", said(document.documentType)], ["Client", client(document.clientId)], ["Added", added(document.createdAt)]] };
    }
    const one = item as Client;
    return { id: said(one.id), name: said(one.name), lines: [["Company", said(one.company)], ["Email", said(one.email)], ["Added", added(one.createdAt)]] };
  });

  // As drawn: runs of space draw as one, so they do not tell two apart.
  const read = words.map(({ name, lines }) => JSON.stringify([name, ...lines.map(([, value]) => value)].map((one) => one.replace(/\s+/g, " ").trim())));
  const tally = (list: string[]) => list.reduce((counts, one) => counts.set(one, (counts.get(one) ?? 0) + 1), new Map<string, number>());
  const same = tally(read);
  const short = tally(words.map(({ id }) => id.slice(0, SHORT_ID)));
  return new Map(words.map(({ id, name, lines }, i) => {
    const shown = short.get(id.slice(0, SHORT_ID)) === 1 ? id.slice(0, SHORT_ID) : id;
    return [id, { name, lines: [...lines, ["Id", shown]], id: shown, alike: same.get(read[i])! - 1 }];
  }));
}

/** That others read the same, in words; null when none does. */
export function alikeWords(kind: Deletable, alike: number): string | null {
  if (alike === 0) return null;
  const one = kind.slice(0, -1);
  return alike === 1 ? `1 other ${one} reads the same but for its id.` : `${alike} other ${kind} read the same but for their ids.`;
}
