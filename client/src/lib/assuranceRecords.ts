/**
 * Reading Athena-Backend's assurance records in the browser, as served (athena-backend
 * assurance/records): what a deployment's runs measured, and the lists fixed before they
 * are answered. The answers arrive as the backend's own bytes (server/assurance-records.ts).
 *
 * - No figure is made here: a count, a bound and a sentence are the backend's or are not
 *   shown. Nothing is added up across runs or families, and no share is turned into a
 *   percentage.
 * - "not recorded" and "not measured" are the backend's own words and are drawn as absent.
 * - A row, a field or a whole answer that cannot be read is said to be, never read as none.
 */
import { rowsOf, withUnreadable, type UnreadableRows } from "@shared/unreadable-rows";
import { obj, text, type Doc } from "@/lib/economics";
import type { HistoryPage } from "@/components/authority/types";

/** The metric set's one format this console reads (athena-backend docs/metric-spec/v1.md). */
export const METRIC_SET = "mythos.metric-set/v1";
export const NOT_RECORDED = "not recorded";
export const NOT_MEASURED = "not measured";

/** The backend's largest offset for these routes (api.py MAX_OFFSET). */
export interface RecordPage extends HistoryPage {
  rows: Doc[];
  /** How many are recorded in all; null: not said. */
  count: number | null;
  /** The whole answer, for what stands beside its rows. */
  doc: Doc;
  unreadable?: UnreadableRows;
}

export const whole = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null);

/** One page of records, by the name of its list and of its count; null for an answer that is not one. */
export function recordPage(answer: unknown, list: string, counted: string): RecordPage | null {
  const doc = obj(answer);
  if (doc === null || doc[list] === undefined || doc[list] === null) return null;
  const unreadable: UnreadableRows = {};
  return {
    rows: rowsOf(doc[list], unreadable, list), count: whole(doc[counted]), doc,
    deployment: text(doc.deployment), returned: whole(doc.returned), pageSize: whole(doc.page_size), offset: whole(doc.offset),
    truncated: typeof doc.truncated === "boolean" ? doc.truncated : null,
    ...withUnreadable(unreadable),
  };
}

/** A word of the backend's that is one of `known`, or null: a word every plain object answers to is not. */
export const known = <T,>(words: Record<string, T>, word: string | null): T | null => (word !== null && Object.hasOwn(words, word) ? words[word] : null);

/** One of the backend's own phrases, as a sentence: its first letter and its full stop, and no other change. */
export const sentence = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}${/[.!?]$/.test(words) ? "" : "."}`;
