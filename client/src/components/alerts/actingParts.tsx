/** What the parts of "What Athena may do alone" share: one write with what became of it, and how a waiting change is answered. */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ActKind } from "@shared/acting-alone";
import { list, obj, text, type Doc } from "@/lib/economics";
import { ApiError, apiRequest } from "@/lib/queryClient";
import { BUTTON, NOTE, WARN } from "@/components/records/parts";
import { Moment } from "@/components/authority/parts";

export const AT = "/api/engine/acting-alone";
/** The three kinds, in this console's words: the word for keeping an address out is one its pages do not use. */
export const KIND_WORDS: Record<ActKind, string> = { slow_down: "Slow a sender down", hold_address: "Refuse an address for a while", refuse_request: "Refuse one request" };
export const NO_SUCH_STEP = "cannot be taken back, so there is no such step";

export const n = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
export const docs = (value: unknown): Doc[] => list(value).map(obj).filter((one): one is Doc => one !== null);
export const lines = (value: unknown): string[] => list(value).map((one) => text(one) ?? "a line that could not be read");

export interface Said { ok: boolean; words: string[] }
export interface Act { said: Said | null; pending: boolean; send: (url: string, body: Record<string, unknown>, words: (answer: Doc) => string[]) => void }

/** One write, sent once. `again` lets a press go while the one before is still on its way: a step down waits for nothing. */
export function useAct(again = false): Act {
  const client = useQueryClient(), [said, setSaid] = useState<Said | null>(null);
  const reread = () => void client.invalidateQueries({ predicate: ({ queryKey: [at] }) => String(at).startsWith(AT) });
  const write = useMutation({
    mutationFn: async ({ url, body }: { url: string; body: Record<string, unknown>; words: (answer: Doc) => string[] }) => {
      const res = await apiRequest("POST", url, body);
      if (res.status !== 201) throw new Error("another answer than a recording");
      return obj(obj(await res.json())?.answer) ?? {};
    },
    networkMode: "always",
    onMutate: () => setSaid(null),
    onSuccess: (answer, { words }) => { reread(); setSaid({ ok: true, words: words(answer) }); },
    onError: (error: unknown) => {
      reread();
      setSaid({ ok: false, words: [error instanceof ApiError ? error.message : "Whether the engine recorded it is not known: look at the page before sending it again."] });
    },
  });
  return { said, pending: write.isPending, send: (url, body, words) => { if (again || !write.isPending) write.mutate({ url, body, words }); } };
}

export function WasSaid({ act }: { act: Act }) {
  return act.said === null ? null : (
    <div role="status" className={act.said.ok ? "space-y-1 text-[12px] text-foreground" : `space-y-1 ${WARN}`} data-testid="acting-said" data-ok={String(act.said.ok)}>
      {act.said.words.map((one, i) => <p key={i}>{one}</p>)}
    </div>
  );
}

/**
 * A change that waits for a second person. What the engine will no longer do stands above the yes, and without
 * those lines there is no yes to taking the ladder. Whoever asked has no yes at all.
 */
export function Waiting({ change, title, me, canWrite, act }: { change: Doc; title: string; me: string | null; canWrite: boolean; act: Act }) {
  const id = n(change.id), by = text(change.by), taking = change.to === "taken", from = lines(change.from_then_on);
  const own = me !== null && by !== null && by.trim().toLowerCase() === me.trim().toLowerCase();
  const answer = (agrees: boolean) => act.send(`${AT}/waiting/${id}`, { agrees }, (done) => [done.state === "in force" ? "Agreed. It is in force." : done.state === "refused" ? "You said no. Nothing changed." : "Recorded."]);
  return (
    <div className="space-y-2 rounded-lg border-2 border-dashed border-sev-medium/60 bg-sev-medium/5 p-3" data-testid="acting-waiting" data-to={String(change.to)}>
      <p className="text-[13px] font-semibold text-foreground">{title}</p>
      <p className={NOTE}>Asked by {by ?? "a person who was not named"}, <Moment iso={text(change.at)} />: {text(change.because) ?? "why was not said"}. Nothing changes until a second person agrees.</p>
      {taking && (from.length > 0
        ? <><p className="text-[13px] font-medium text-foreground">From then on:</p><ul className="list-disc space-y-1 pl-5 text-[13px] text-foreground" data-testid="from-then-on">{from.map((one, i) => <li key={i}>{one}</li>)}</ul></>
        : <p className={WARN}>The engine did not say what would change, so it cannot be agreed to here.</p>)}
      {change.from === "taken" && <p className="text-[13px] text-foreground">From then on Athena acts by itself again, however well it does it.</p>}
      {canWrite && id !== null && (
        <>
          <div className="flex flex-wrap gap-2">
            {!own && (!taking || from.length > 0) && <button type="button" className={BUTTON} disabled={act.pending} data-testid="button-second-yes" onClick={() => answer(true)}>Agree, in my name</button>}
            <button type="button" className={BUTTON} disabled={act.pending} data-testid="button-second-no" onClick={() => answer(false)}>{own ? "Withdraw it" : "Say no"}</button>
          </div>
          <p className={NOTE}>{own ? "You asked for this, so somebody else agrees to it. " : ""}The engine takes a yes only from another operator key and another name than the one that asked. What was asked from this console is agreed to with another operator key.</p>
        </>
      )}
      <WasSaid act={act} />
    </div>
  );
}
