/**
 * How many rows of a bare-list read the server could not read, by the query that
 * read it.
 *
 * A bare list's answer is an array, so its count comes in a header
 * (shared/unreadable-rows.ts UNREADABLE_ROWS_HEADER). A query that names its
 * list (`meta.unreadableRows`) answers the rows and the count together; the
 * assurance lists are read by many screens under one key, as arrays, and keep
 * that shape. The default query function notes each one's count here as the read
 * lands, and a screen that draws the list says it (components/UnreadableReads.tsx).
 *
 * Kept by the query's key, from its last read that was answered: a read with
 * every row readable takes the count away.
 */
import { useSyncExternalStore } from "react";
import type { QueryKey } from "@tanstack/react-query";
import { NOT_A_LIST, type UnreadableRows } from "@shared/unreadable-rows";

const counts = new Map<string, UnreadableRows>();
const listeners = new Set<() => void>();

/** A query's key as text, one text for one query: the order its parameters are written in, and one left undefined, change nothing. */
const keyOf = (queryKey: QueryKey): string => JSON.stringify(queryKey, (_name, value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value);

/** Note what a read answered of its unreadable rows; undefined when it could read every one. */
export function noteUnreadableRows(queryKey: QueryKey, unreadable: UnreadableRows | undefined): void {
  const key = keyOf(queryKey);
  if (unreadable === undefined && !counts.has(key)) return;
  if (unreadable === undefined) counts.delete(key);
  else counts.set(key, unreadable);
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** What the last read of this query could not read; undefined when that is nothing. */
export function useUnreadableRows(queryKey: QueryKey): UnreadableRows | undefined {
  const key = keyOf(queryKey);
  return useSyncExternalStore(subscribe, () => counts.get(key));
}

/** Whether some of what this query read could not be, so a list drawn empty is not said to be none. */
export function useSomeUnread(queryKey: QueryKey): boolean {
  const unreadable = useUnreadableRows(queryKey);
  return unreadable !== undefined && Object.values(unreadable).some((one) => one === NOT_A_LIST || (typeof one === "number" && one > 0));
}
