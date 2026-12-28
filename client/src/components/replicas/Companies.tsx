/**
 * A company in a box: what it is and why one looks at it, the one press that builds one, and those
 * that were built, each with a Stop while it is not over.
 */
import { useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { apiRequest } from "@/lib/queryClient";
import type { JobRow } from "@/lib/replicas";
import type { CompanyRow } from "@/lib/replicasAround";
import { momentWords } from "@/lib/timeWords";
import { OPEN_STATES } from "@shared/replicas";
import { Panel, StepNow, StopReplica, Word, notReadWords, replicasChanged } from "./parts";

const WHY: Array<[string, string]> = [
  ["What it is", "Three small systems of one invented company, connected and running together in a sealed place. Its people, their work and their pay are made up."],
  ["Why it matters", "A break-in seldom ends where it begins. What looks harmless in one system can open the next one, and a test of each system alone does not show it."],
  ["What you get", "A picture of who may talk to whom, one account to start with, and a referee who knows how far somebody can come and which small change would end the way."],
];

export default function Companies({ mayBuild, whyNotBuild }: { mayBuild: boolean; whyNotBuild: string | null }) {
  const [seed, setSeed] = useState("");
  const field = useId();
  const [, go] = useLocation();
  const list = useQuery<{ companies: CompanyRow[]; there_are: number }>({
    queryKey: ["/api/replicas", "companies"],
    refetchInterval: (query) => (query.state.data?.companies.some((one) => OPEN_STATES.has(one.state)) ? 2_000 : false),
  });
  const build = useMutation({
    mutationFn: async (): Promise<JobRow> => (await apiRequest("POST", "/api/replicas/companies", seed === "" ? {} : { seed: Number(seed) })).json(),
    onSuccess: (job) => { replicasChanged(); go(`/replicas/companies/${job.id}`); },
  });
  const rows = list.data?.companies;
  const fits = seed === "" || (/^\d{1,15}$/.test(seed));
  return (
    <div className="space-y-6" data-testid="companies">
      <section aria-label="A company in a box" className="rounded-xl border border-card-border/60 bg-card/50 p-5 shadow-sm md:p-8">
        <h2 className="max-w-3xl text-2xl font-semibold leading-tight text-foreground md:text-3xl">How far does somebody come who has one ordinary account?</h2>
        <dl className="mt-6 grid gap-6 lg:grid-cols-3">
          {WHY.map(([name, words]) => <div key={name}><dt className="text-base font-semibold text-foreground">{name}</dt><dd className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{words}</dd></div>)}
        </dl>
        {list.isError && rows === undefined ? null : mayBuild ? (
          <form className="mt-7" onSubmit={(e) => { e.preventDefault(); if (fits) build.mutate(); }}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button type="submit" size="lg" disabled={build.isPending || !fits} data-testid="button-build-company"><Building2 aria-hidden="true" />{build.isPending ? "Asking for it" : "Build a company"}</Button>
              <span className="text-sm text-muted-foreground">It takes a few seconds.</span>
            </div>
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer text-primary">Build a certain one again</summary>
              <label htmlFor={field} className="mt-3 block font-medium text-foreground">Seed, a whole number</label>
              <input id={field} inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value.trim())} data-testid="input-seed"
                className="mt-1 h-10 w-full max-w-[220px] rounded-md border border-input bg-background px-3 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
              <p className="mt-1.5 text-muted-foreground">The same seed builds the same company. Left empty, one is drawn.</p>
              {!fits && <p role="alert" className="mt-1 text-sev-high">A seed is a whole number.</p>}
            </details>
            {build.isError && <p role="alert" className="mt-4 text-sm text-sev-high">Not built: {errorMessage(build.error)}</p>}
          </form>
        ) : <p className="mt-6 text-sm text-foreground">{whyNotBuild}</p>}
      </section>

      {rows === undefined ? <p role="status" className="text-sm text-foreground" data-testid="companies-not-read">{list.isError ? notReadWords(list.error, "the companies") : "Reading the companies…"}</p>
        : rows.length > 0 && (
          <Panel title="Companies built so far">
            <ul className="divide-y divide-border/60">
              {rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0" data-testid={`company-${row.id}`}>
                  <div className="min-w-0 flex-1">
                    <Link href={`/replicas/companies/${encodeURIComponent(row.id)}`} className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline">{row.company ?? "Not built yet"}</Link>
                    <span className="mt-0.5 block text-xs text-muted-foreground"><span className="font-mono">{row.id.slice(0, 8)}</span>{row.asked_at && `, asked for ${momentWords(row.asked_at)}`}</span>
                    {row.why && <span className="mt-1 block text-xs text-foreground">{row.why}</span>}
                  </div>
                  <StepNow step={row.step} className="text-xs" />
                  <Word>{row.state}</Word>
                  {OPEN_STATES.has(row.state) && <StopReplica id={row.id} name={`company ${row.id.slice(0, 8)}`} />}
                </li>
              ))}
            </ul>
            {list.data !== undefined && list.data.there_are > rows.length && <p className="mt-3 text-sm text-muted-foreground">The newest {rows.length} of {list.data.there_are} are shown.</p>}
          </Panel>
        )}
    </div>
  );
}
