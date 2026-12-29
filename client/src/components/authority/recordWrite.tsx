/**
 * One write to a record Athena-Backend keeps, and what became of it, for every screen that
 * has a form (Criteria.tsx, components/records): sent once, one at a time in the whole
 * console, and said as recorded, refused, not sent or not known (lib/recordWrites.ts).
 * After a recording, and where the outcome is not known, the records it feeds are read again.
 */
import { useState } from "react";
import { useIsMutating, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { saidOfWrite, type Said } from "@/lib/recordWrites";

/** Every write of a record in flight, in the whole console: one at a time. */
export const RECORD_WRITE = ["assurance-record-write"] as const;

export interface RecordWrite<T> {
  /** What is written, as "Whether Athena-Backend recorded ... is not known" says it. */
  what: string;
  /** What to say once it is recorded, with the number it was given where this console's server names one. */
  recorded: string | ((number: string | null) => string);
  /** The reads it feeds: every one whose address begins so. */
  feeds: string | readonly string[];
  /** Each code this write can be refused with, in words that say what to do. */
  refused: Record<string, string>;
  /** Refusals that say what is on this page is not what is recorded now: the reads are made again. */
  changed?: readonly string[];
  /** Told the number of what was recorded, where one came back. */
  onRecorded: (number: string | null) => void;
  /** Told the backend's own answer, where this console's server passes it on. */
  answered?: (answer: unknown) => void;
  send: (body: T) => [url: string, body: unknown];
}

function readAgain(client: QueryClient, feeds: string | readonly string[]): void {
  const fed = ({ queryKey: [at] }: { queryKey: readonly unknown[] }) => typeof at === "string" && [feeds].flat().some((one) => at.startsWith(one));
  void client.cancelQueries({ predicate: fed });
  void client.invalidateQueries({ predicate: fed });
}

export function useRecordWrite<T>({ what, recorded, feeds, refused, changed = [], onRecorded, answered, send }: RecordWrite<T>) {
  const client = useQueryClient();
  const [said, setSaid] = useState<Said | null>(null);
  const inFlight = useIsMutating({ mutationKey: RECORD_WRITE });
  const write = useMutation({
    mutationKey: RECORD_WRITE,
    mutationFn: async (body: T) => {
      const [url, sent] = send(body);
      const response = await apiRequest("POST", url, sent);
      // Only this console's 201 says it was recorded; any other answer leaves it unknown.
      if (response.status !== 201) throw new ApiError(`answered ${response.status}`, response.status, null);
      const answer = (await response.json().catch(() => null)) as { number?: unknown; answer?: unknown } | null;
      answered?.(answer?.answer);
      return typeof answer?.number === "string" ? answer.number : null;
    },
    onMutate: () => setSaid(null),
    onSuccess: (number) => { readAgain(client, feeds); onRecorded(number); setSaid({ tone: "recorded", code: null, text: typeof recorded === "string" ? recorded : recorded(number) }); },
    onError: (error: unknown) => {
      const now = saidOfWrite(error, what, refused);
      if (now.tone === "unknown" || (now.code !== null && changed.includes(now.code))) readAgain(client, feeds);
      setSaid(now);
    },
  });
  return { said, pending: write.isPending, busy: inFlight > 0, send: (body: T) => { if (inFlight === 0) write.mutate(body); } };
}

export function WhatBecame({ said, testId }: { said: Said | null; testId: string }) {
  if (said === null) return null;
  return <p role="status" className={said.tone === "recorded" ? "text-[12px] text-foreground" : "text-[12px] leading-relaxed text-amber-400"} data-testid={testId} data-said={said.tone} data-code={said.code ?? ""}>{said.text}</p>;
}
