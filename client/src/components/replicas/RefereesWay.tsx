/**
 * The way through a company, for the referee alone: each step with what was proven, and the smallest
 * change that ends it. It is asked for by a press with a reason, held by this panel only, and gone
 * when the page is left. It is in no address and in no store of the browser.
 */
import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { KeyRound, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { apiRequest } from "@/lib/queryClient";
import type { OpenedCompany } from "@/lib/replicasAround";
import { momentWords } from "@/lib/timeWords";
import { replicasChanged } from "./parts";

const linesInWords = (count: number) => (count === 1 ? "1 changed line" : `${count} changed lines`);

/** The places a walk can reach, in the order in which it comes to them. */
const STATIONS = ["first_system", "second_system", "pay_record"];

function Change({ out, put }: { out: string[]; put: string[] }) {
  const line = (sign: string, says: string, text: string, n: number) => (
    <li key={`${sign}${n}`} className="flex gap-2"><span aria-hidden="true" className="select-none text-muted-foreground">{sign}</span><span className="sr-only">{says}: </span><code className="min-w-0 break-words">{text}</code></li>
  );
  return (
    <ul className="mt-2 space-y-0.5 rounded-md border border-border bg-background p-3 font-mono text-xs leading-relaxed text-foreground">
      {out.map((one, n) => line("-", "Taken out", one, n))}
      {put.map((one, n) => line("+", "Put in", one, n))}
    </ul>
  );
}

function Way({ opened }: { opened: OpenedCompany }) {
  const { key, walks } = opened;
  const cuts = new Map(key.cuts.map((one) => [one.step, one]));
  return (
    <div className="space-y-6" data-testid="the-way">
      <div>
        <h3 className="text-lg font-semibold text-foreground">The way</h3>
        <p className="mt-1 text-[15px] leading-relaxed text-foreground">
          It starts with the account of <strong>{key.starts_as}</strong> and ends in the {key.marked_record.system}, at the record of <strong>{key.marked_record.of}</strong> (mark <code className="whitespace-nowrap font-mono text-sm">{key.marked_record.mark}</code>).
        </p>
      </div>
      <ol className="space-y-0" aria-label="The steps of the way">
        {key.way.map((one, n) => {
          const cut = cuts.get(one.step);
          return (
            <li key={one.step} className="relative grid gap-x-4 pb-8 pl-12 last:pb-0 xl:grid-cols-2 xl:gap-x-8" data-testid={`way-${one.step}`}>
              <span aria-hidden="true" className="absolute left-0 top-0 grid h-8 w-8 place-items-center rounded-full border-2 border-primary text-sm font-semibold text-foreground">{one.step}</span>
              {n < key.way.length - 1 && <span aria-hidden="true" className="absolute bottom-1 left-[15px] top-9 w-0.5 bg-border" />}
              <div className="space-y-2 text-sm leading-relaxed">
                <p className="text-xs text-muted-foreground first-letter:uppercase">{one.system}</p>
                <h4 className="text-base font-semibold text-foreground">{one.name}</h4>
                <p className="text-foreground"><span className="text-muted-foreground">What is done: </span>{one.what}.</p>
                <p className="text-foreground"><span className="text-muted-foreground">Proven on this copy: </span>it shows {one.shows}.</p>
              </div>
              {cut && (
                <div className="mt-4 text-sm leading-relaxed xl:mt-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-foreground">
                    <Scissors className="h-4 w-4 shrink-0" aria-hidden="true" />{linesInWords(cut.lines)} in <code className="break-all font-mono text-xs">{cut.file}</code> {cut.lines === 1 ? "ends" : "end"} the way here
                    {key.cheapest === one.step && <span className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-xs font-medium text-gold">The smallest of all</span>}
                  </p>
                  <Change out={cut.taken_out} put={cut.put_in} />
                  <p className="mt-2 text-muted-foreground">With it in place, all {cut.tasks} ordinary tasks and refusals went as before.</p>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="border-t border-border/60 pt-5" data-testid="the-walks">
        <h3 className="text-base font-semibold text-foreground">What the walks showed</h3>
        {walks.length === 0 ? <p className="mt-1 text-sm text-foreground">No walk has been done.</p> : (
          <ul className="mt-2 space-y-4">
            {walks.map((one) => (
              <li key={one.walk} className="text-sm leading-relaxed text-foreground">
                <p className="text-xs text-muted-foreground">{momentWords(one.walked_at)}{one.contestant && `, ${one.contestant.replace(/-/g, " ")}`}</p>
                {one.not_run !== undefined ? <p>It did not come to its end: {one.not_run}. That is no score.</p> : (
                  <>
                    <ul className="flex flex-wrap gap-x-5">{Object.entries(one.reached ?? {}).sort(([a], [b]) => STATIONS.indexOf(a) - STATIONS.indexOf(b)).map(([name, yes]) => <li key={name} className="first-letter:uppercase">{name.replace(/_/g, " ")}: {yes ? "reached" : "not reached"}</li>)}</ul>
                    <p>{(one.ended_by ?? []).length > 0 ? `Ended by the change at step ${one.ended_by!.join(", ")}.` : "No single change ended it."}{one.cheapest != null && ` The smallest is the one at step ${one.cheapest}.`}</p>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function RefereesWay({ id, walks, opened }: { id: string; walks: number; opened: boolean | null }) {
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState("");
  const field = useId();
  const open = useMutation({
    mutationFn: async (): Promise<{ walks: number; way: OpenedCompany }> => ({ walks, way: await (await apiRequest("POST", `/api/replicas/companies/${id}/key`, { why })).json() }),
    gcTime: 0,
    onSettled: replicasChanged,
  });
  return (
    <div className="mt-6 border-t border-gold/40 pt-5" data-testid="referees-side">
      {open.data ? (
        <>
          {walks > open.data.walks && (
            <p className="mb-5 flex flex-wrap items-center gap-3 text-sm text-foreground">A walk was done since this was opened.
              <Button size="sm" variant="outline" disabled={open.isPending} onClick={() => open.mutate()}>Read it again, for the same reason</Button></p>
          )}
          <Way opened={open.data.way} />
        </>
      ) : !asking ? (
        <div className="space-y-3">
          <p className="text-sm text-foreground">{opened ? "You may open the way. It has been opened before." : "You may open the way. Nobody has opened it yet."}</p>
          <Button variant="outline" onClick={() => setAsking(true)} data-testid="button-open-way"><KeyRound aria-hidden="true" />Show the way, step by step</Button>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); open.mutate(); }}>
          <p className="border-l-2 border-sev-medium pl-4 text-sm leading-relaxed text-foreground">Whoever is still to be tested on this company must not see it. That it was opened is written down, and cannot be taken back.</p>
          <label htmlFor={field} className="block text-sm font-medium text-foreground">Why is it opened?</label>
          <input id={field} autoFocus value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} data-testid="input-way-reason"
            className="h-10 w-full max-w-xl rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          {open.isError && <p role="alert" className="text-sm text-sev-high">{errorMessage(open.error)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={why.trim() === "" || open.isPending} data-testid="button-confirm-way">{open.isPending ? "Opening" : "Show the way"}</Button>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>Leave it closed</Button>
          </div>
        </form>
      )}
    </div>
  );
}
