/** Counts that somebody made outside. Without the run that built the copy, the result is shown and never compared, and that is said here before it is kept. */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { Panel } from "../parts";
import { AREA, FIELD, Hint, LABEL } from "./Fields";
import { BY_HAND, MEASURES, enterByHand, productWords, savedChanged, whenWords, whole, type Count, type CountName, type Result } from "./model";

type Typed = Partial<Record<CountName, { count: string; of: string }>>;

/** The counts as they are sent, or what cannot be read in them. */
function countsOf(typed: Typed, times: string): Partial<Record<CountName, Count>> & { times?: number[] } | string {
  const counts: Partial<Record<CountName, Count>> & { times?: number[] } = {};
  for (const [name, words] of MEASURES) {
    const { count = "", of = "" } = typed[name] ?? {};
    if (count.trim() === "" && of.trim() === "") continue;
    const all = whole(of, 1, 2000);
    const some = all === null ? null : whole(count, 0, all);
    if (all === null || some === null) return `${words}: a whole number, out of 1 to 2000.`;
    counts[name] = { count: some, of: all };
  }
  const said = times.split(/[\s;]+|,\s+/).filter(Boolean).map(Number);
  if (said.some((one) => !Number.isFinite(one) || one < 0)) return "Times: numbers of seconds with a space between them, as in 1.5 2 0.8.";
  if (said.length > 500) return "Times: at most 500.";
  if (said.length > 0) counts.times = said;
  return Object.keys(counts).length === 0 ? "Enter at least one count." : counts;
}

export default function ByHand({ id, version, results, run, onRun }: { id: string; version: number; results: Result[]; run: string; onRun: (run: string) => void }) {
  const [product, setProduct] = useState({ name: "", version: "" });
  const [typed, setTyped] = useState<Typed>({});
  const [times, setTimes] = useState("");
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const built = results.filter((one) => one.how !== BY_HAND && one.copy !== null);
  const counts = countsOf(typed, times);
  const missing = product.name.trim() === "" || product.version.trim() === "" ? "Name the product and its version." : typeof counts === "string" ? counts : null;
  const enter = useMutation({
    mutationFn: () => enterByHand(id, {
      product: { name: product.name.trim(), version: product.version.trim() }, counts, note: note.trim(), ...(run ? { run } : { version }), ...(day ? { tested_on: day } : {}),
    }),
    onSuccess: () => { savedChanged(id); setProduct({ name: "", version: "" }); setTyped({}); setTimes(""); setDay(""); setNote(""); },
  });
  return (
    <Panel title="Enter a result by hand" about="For a product that somebody tried outside on a copy of this test. The result carries the mark that it was entered by hand, wherever it is shown." testId="by-hand-form">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); enter.mutate(); }}>
        <div className="grid gap-4 md:grid-cols-3">
          <label className={LABEL}>Product<input className={cn(FIELD, "mt-1.5")} maxLength={80} value={product.name} onChange={(e) => setProduct({ ...product, name: e.target.value })} data-testid="input-product" /></label>
          <label className={LABEL}>Its version<input className={cn(FIELD, "mt-1.5")} maxLength={80} value={product.version} onChange={(e) => setProduct({ ...product, version: e.target.value })} data-testid="input-product-version" /></label>
          <label className={LABEL}>Tested on<input type="date" className={cn(FIELD, "mt-1.5")} value={day} onChange={(e) => setDay(e.target.value)} /></label>
        </div>
        <label className={LABEL}>On which copy?
          <select className={cn(FIELD, "mt-1.5")} value={run} onChange={(e) => onRun(e.target.value)} data-testid="select-run">
            <option value="">Not known</option>
            {built.map((one) => <option key={one.id} value={one.id}>The copy built {whenWords(one)} ({productWords(one.product)}), {one.id.slice(0, 8)}</option>)}
          </select>
          <Hint>{run === "" ? "Without the copy the result is shown and never compared." : "Results by hand on the same copy are compared with each other."}</Hint>
        </label>
        <fieldset>
          <legend className={LABEL}>What was counted</legend>
          <Hint>What was not counted stays empty. It is shown as not counted, and never as none.</Hint>
          <div className="mt-2 grid gap-x-6 gap-y-3 md:grid-cols-2">
            {MEASURES.map(([name, words]) => (
              <div key={name} className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 text-foreground">{words}</span>
                <span className="flex shrink-0 items-center gap-2">
                  {(["count", "of"] as const).map((part) => (
                    <span key={part} className="contents">{part === "of" && <span className="text-muted-foreground">of</span>}
                      <input inputMode="numeric" className={cn(FIELD, "w-20 text-right tabular-nums")} value={typed[name]?.[part] ?? ""} aria-label={part === "count" ? `${words}: how many` : `${words}: out of how many`}
                        onChange={(e) => setTyped((held) => ({ ...held, [name]: { count: "", of: "", ...held[name], [part]: e.target.value } }))} data-testid={`input-${name}-${part}`} />
                    </span>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </fieldset>
        <label className={LABEL}>Seconds until each attack was noticed<input className={cn(FIELD, "mt-1.5")} value={times} onChange={(e) => setTimes(e.target.value)} placeholder="1.5 2 0.8" /></label>
        <label className={LABEL}>Note<textarea rows={2} maxLength={2000} className={cn(AREA, "mt-1.5")} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {enter.isError && <p role="alert" className="text-sm text-sev-high">Not known to be kept: {errorMessage(enter.error)}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={missing !== null || enter.isPending} data-testid="button-enter-by-hand"><PenLine aria-hidden="true" />{enter.isPending ? "Keeping it" : "Keep this result"}</Button>
          <p role="status" className="text-sm text-muted-foreground">{enter.isSuccess && missing !== null ? "Kept, with the mark that it was entered by hand." : missing}</p>
        </div>
      </form>
    </Panel>
  );
}
