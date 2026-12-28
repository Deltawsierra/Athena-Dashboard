/**
 * "Save this for later": at the end of the prompt box and of the form, and on a replica's page.
 * Saving builds nothing, and that stands beside the button. A second button saves and then runs.
 */
import { useId, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { BookmarkPlus, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import type { Replica, Sample } from "@/lib/replicas";
import { cn } from "@/lib/utils";
import { replicasChanged } from "../parts";
import Fields, { FIELD, Hint, LABEL } from "./Fields";
import { EMPTY_DRAFT, contentOf, keepTest, rememberedBuild, runTest, savedChanged, type Build, type Draft } from "./model";

/** `build` is what is kept of the copy; null while something of it is still to be chosen in `children`. */
export function SaveTest({ build, title = "Save this for later", children }: { build: Build | null; title?: string; children?: ReactNode }) {
  const [, go] = useLocation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [kept, setKept] = useState<string | null>(null);
  const heading = useId();
  const content = contentOf(draft);
  const save = useMutation({
    mutationFn: async (run: boolean) => {
      if (typeof content === "string" || build === null) throw new Error("Something is still missing.");
      const test = await keepTest({ ...content, build });
      savedChanged();
      // From here on the test is kept, whatever comes of the run.
      setKept(test.id);
      if (run) { await runTest(test.id, test.version); replicasChanged(); }
      return test;
    },
    onSuccess: (test) => { savedChanged(); go(`/replicas/saved/${test.id}`); },
  });
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="save-test">
        <Button variant="outline" size="lg" onClick={() => setOpen(true)} data-testid="button-save-for-later"><BookmarkPlus aria-hidden="true" />{title}</Button>
        <p className="text-sm text-muted-foreground">Saving builds nothing.</p>
      </div>
    );
  }
  return (
    <section aria-labelledby={heading} className="rounded-xl border border-border bg-card/50 p-4 md:p-6" data-testid="save-test">
      <h3 id={heading} className="text-lg font-semibold text-foreground">{title}</h3>
      <p className="mb-4 mt-1 text-sm leading-relaxed text-foreground">Saving builds nothing and runs nothing. It keeps what is needed to build the same copy and run the same test again.</p>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
        {children}
        <Fields draft={draft} onChange={(next) => { setDraft((held) => ({ ...held, ...next })); save.reset(); }} />
        {save.isError && (
          <p role="alert" className="text-sm text-sev-high">
            {kept === null ? <>Not known to be saved: {errorMessage(save.error)}</> : <>It was saved, and its run is not known to have begun: {errorMessage(save.error)}</>}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {kept !== null && save.isError ? <Button type="button" onClick={() => go(`/replicas/saved/${kept}`)}>Open the saved test</Button> : (
            <>
              <Button type="submit" disabled={typeof content === "string" || build === null || save.isPending} data-testid="button-save"><BookmarkPlus aria-hidden="true" />{save.isPending ? "Saving" : "Save"}</Button>
              <Button type="button" variant="outline" disabled={typeof content === "string" || build === null || save.isPending} onClick={() => save.mutate(true)} data-testid="button-save-and-run"><Play aria-hidden="true" />Save, and run it now</Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Not now</Button>
              <p role="status" className="text-sm text-muted-foreground">{typeof content === "string" ? content : build === null ? "Choose what is planted." : ""}</p>
            </>
          )}
        </div>
      </form>
    </section>
  );
}

/** On a replica's page. Its open side names no form and no weakness: what was asked for in this visit is known, the rest is chosen here. */
export function SaveThisReplica({ replica }: { replica: Replica }) {
  const known = rememberedBuild(replica.id);
  const samples = useQuery<{ samples: Sample[] }>({ queryKey: ["/api/replicas/samples"], staleTime: Infinity });
  const [planted, setPlanted] = useState("");
  const name = known?.sample ?? replica.sample;
  const sample = samples.data?.samples.find((one) => one.name === name);
  if (replica.kind === "saved test") {
    return <p className="text-sm text-muted-foreground" data-testid="from-a-saved-test">A saved test made this copy. It stands under &quot;Saved tests&quot;.</p>;
  }
  /** Without the draw's number the service draws anew. */
  const redrawn = "What the service draws itself is drawn anew, so the saved copy need not be this very one.";
  if (known && !known.blind) return <SaveTest title="Save this test" build={known}>{known.seed == null && <Hint>{redrawn}</Hint>}</SaveTest>;
  if (sample === undefined) {
    if (samples.data === undefined) return null;
    return (
      <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground" data-testid="cannot-save-this">
        This copy cannot be saved as a test from here: it was put together from a form, and its open side does not name that form. Say what to build again, and save it at the end.
      </p>
    );
  }
  const blind = replica.blind === true;
  const build: Build | null = planted === "" ? null : { form: known?.form ?? null, sample: sample.name, weakness: planted === "none" ? null : planted, blind: blind && planted !== "none", seed: known?.seed ?? null };
  return (
    <SaveTest title="Save this test" build={build}>
      <label className={LABEL}>What is planted in the copy
        <select className={cn(FIELD, "mt-1.5")} value={planted} onChange={(e) => setPlanted(e.target.value)} data-testid="select-saved-weakness">
          <option value="">Choose</option>
          {!blind && <option value="none">Nothing on purpose</option>}
          {sample.weaknesses?.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
        <Hint>The open side of this copy does not say what is planted in it, so it is chosen here.{blind ? " The saved test stays blind." : ""}{known ? "" : " The form the copy was held against is not known here, and is left out."} {redrawn}</Hint>
      </label>
    </SaveTest>
  );
}
