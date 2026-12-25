/**
 * The rows of a bare-list read that the server could not read, said beside what
 * the list is drawn in: "2 rows could not be read: findings". Nothing when every
 * row was read (lib/unreadableReads.ts).
 */
import type { QueryKey } from "@tanstack/react-query";

import { UnreadableRows } from "@/components/authority/parts";
import { useUnreadableRows } from "@/lib/unreadableReads";

function UnreadableRead({ queryKey, label }: { queryKey: QueryKey; label: string }) {
  const unreadable = useUnreadableRows(queryKey);
  if (unreadable === undefined) return null;
  return <>{Object.keys(unreadable).map((list) => <UnreadableRows key={list} from={{ unreadable }} list={list} label={label} />)}</>;
}

export default function UnreadableReads({ reads }: { reads: ReadonlyArray<readonly [label: string, queryKey: QueryKey]> }) {
  return <>{reads.map(([label, queryKey]) => <UnreadableRead key={label} label={label} queryKey={queryKey} />)}</>;
}
