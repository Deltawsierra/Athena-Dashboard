/**
 * What the pages of the engine's own lists share (server/engine-lists.ts): why a list is not in hand, in
 * words, and one write with what became of it. A list that could not be read is never drawn as an empty
 * one. Nothing here polls, and no Stop reads or waits for any of it.
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import {
  ENGINE_LATE, ENGINE_NOT_CONFIGURED, ENGINE_NOT_SERVED, ENGINE_NO_ANSWER, ENGINE_OUTCOME_UNKNOWN, ENGINE_REFUSED_KEY, ENGINE_UNREADABLE, type EngineList,
} from "@shared/engine-lists";
import { known } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { ApiError, apiRequest } from "@/lib/queryClient";
import { BUTTON, NOTE, WARN } from "@/components/records/parts";
import { Moment, NotInHand, served } from "@/components/authority/parts";

const NOT_READ: Record<string, (what: string) => string> = {
  [ENGINE_NOT_CONFIGURED]: (what) => `Not known: no engine is set for this console, so it cannot read ${what}.`,
  [ENGINE_REFUSED_KEY]: (what) => `Not known: the engine refused this console's key, so it cannot read ${what}. It takes an operator key.`,
  [ENGINE_NOT_SERVED]: (what) => `Not known: this engine cannot say ${what} yet. A newer version does.`,
  [ENGINE_LATE]: (what) => `Not known: the engine did not answer ${what} in time. Read it again.`,
  [ENGINE_NO_ANSWER]: (what) => `Not known: the engine could not be reached for ${what}, or stopped before the end of its answer.`,
  [ENGINE_UNREADABLE]: (what) => `Not known: the engine's answer of ${what} could not be read.`,
};

/** A list, or why it is not in hand; and beneath it when it was read, with a press that reads it again. */
export function EngineRead({ query, what, children }: { query: UseQueryResult<unknown>; what: string; children: (answer: Doc) => ReactNode }) {
  const source = served(query), code = text((query.error as { body?: { code?: unknown } | null } | null)?.body?.code), words = known(NOT_READ, code);
  const read = source.state === "ready" ? obj(source.data) : null, answer = obj(read?.answer);
  return (
    <div className="space-y-3">
      {source.state !== "ready" ? (words === null ? <NotInHand source={source} what={what} /> : <p className="text-[13px] text-amber-400" data-testid="engine-unread" data-code={code ?? ""}>{words(what)}</p>)
        : answer === null ? <p className={WARN} data-testid="engine-unread">Not known: the answer could not be read.</p> : children(answer)}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BUTTON} data-testid="button-read-again" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Reading" : "Read again"}</button>
        {answer !== null && <span className={NOTE}>Read from the engine at <Moment iso={text(read?.readAt)} absent="a moment that was not said" />.</span>}
      </div>
    </div>
  );
}

export interface Became { recorded: boolean; words: string }
/** One write to the engine, sent once. After it, and where its outcome is not known, the list is read again. */
export function useEngineWrite(feeds: EngineList, recorded: string) {
  const client = useQueryClient(), [became, setBecame] = useState<Became | null>(null);
  const again = () => void client.invalidateQueries({ predicate: ({ queryKey: [at] }) => at === `/api/engine/${feeds}` });
  const write = useMutation({
    mutationFn: async ({ url, body }: { url: string; body: Record<string, unknown> }) => {
      const { status } = await apiRequest("POST", url, body);
      if (status !== 201) throw new Error("another answer than a recording");
    },
    onMutate: () => setBecame(null),
    onSuccess: () => { again(); setBecame({ recorded: true, words: recorded }); },
    onError: (error: unknown) => {
      const said = error instanceof ApiError ? error : null, code = text((said?.body as { code?: unknown } | null)?.code);
      if (said === null || code === ENGINE_OUTCOME_UNKNOWN) again();
      setBecame({ recorded: false, words: said === null ? "Whether the engine recorded it is not known: look at the list before sending it again." : said.message });
    },
  });
  return { became, pending: write.isPending, send: (url: string, body: Record<string, unknown>) => { if (!write.isPending) write.mutate({ url, body }); } };
}

export function WhatBecame({ became }: { became: Became | null }) {
  return became === null ? null : <p role="status" className={became.recorded ? "text-[12px] text-foreground" : WARN} data-testid="engine-said" data-recorded={String(became.recorded)}>{became.words}</p>;
}

/** What the engine says its own list cannot tell. */
export function CannotTell({ value }: { value: unknown }) {
  const all = typeof value === "string" ? [value] : list(value).map((one) => text(one) ?? "a limit that could not be read");
  return all.length === 0 ? null : <div className={NOTE} data-testid="cannot-tell">What this cannot tell:<ul className="list-disc pl-5">{all.map((one, i) => <li key={i}>{one}</li>)}</ul></div>;
}
