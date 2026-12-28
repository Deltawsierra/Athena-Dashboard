/**
 * One company: its question, the picture of its systems, how true to life it is, and the referee's
 * walk through it. That a walk was done is for everybody; the way itself is the referee's (RefereesWay).
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Footprints } from "lucide-react";
import { NotInHand, served } from "@/components/authority/parts";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { apiRequest } from "@/lib/queryClient";
import type { JobRow } from "@/lib/replicas";
import type { Company, CompanyOpen, WalkJob, Worded } from "@/lib/replicasAround";
import { OPEN_STATES } from "@shared/replicas";
import CompanyMap from "./CompanyMap";
import RefereesWay from "./RefereesWay";
import { DIMENSIONS } from "./ReplicaPage";
import { Copied, Panel, StepNow, StopReplica, WhatAResultMeans, Word, isOlder, notReadWords, replicasChanged } from "./parts";

const ASPECTS: Array<[string, string]> = [["functional", "What it does"], ["implementation", "How it is made"], ...DIMENSIONS];
const NOT_KNOWN = new Set(["unknown", "not covered"]);

const unknownOf = (held: Worded) => ASPECTS.filter(([one]) => NOT_KNOWN.has(held.words[one] ?? ""));

function NotKnown({ held }: { held: Worded }) {
  const open = unknownOf(held);
  return (
    <div className="text-sm">
      <p className="leading-relaxed text-foreground">{open.length === 0 ? "Nothing is said to be." : `${open.map(([, label]) => label).join(", ")}.`}</p>
      {open.length > 0 && (
        <details className="mt-1.5"><summary className="cursor-pointer text-primary">Why not</summary>
          <ul className="mt-1.5 space-y-1 leading-relaxed text-foreground">{open.map(([one, label]) => <li key={one}>{label}: <span className="text-muted-foreground">{held.reasons[one] ?? "no reason is given"}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** What was seen of each system; what is not known stands once where it is the same, in the same words, of all of them. */
function Lifelike({ open }: { open: CompanyOpen }) {
  const place = (name: string) => { const at = open.systems.findIndex((one) => one.system === name); return at < 0 ? open.systems.length : at; };
  const rows = Object.entries(open.likeness).sort(([a], [b]) => place(a) - place(b));
  const said = new Set(rows.map(([, held]) => JSON.stringify(unknownOf(held).map(([one]) => one))));
  return (
    <div className={said.size === 1 ? "grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : ""}>
      <ul className="divide-y divide-border/60">
        {rows.map(([name, held]) => (
          <li key={name} className="grid gap-x-6 gap-y-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[170px_minmax(0,1fr)]" data-testid={`likeness-${name.replace(/\s/g, "-")}`}>
            <h3 className="text-[15px] font-medium text-foreground first-letter:uppercase">{name}</h3>
            <div className="text-sm">
              <details><summary className="cursor-pointer text-[15px] text-foreground">{held.tasks.length === 1 ? "1 ordinary task was" : `${held.tasks.length} ordinary tasks were`} carried out</summary>
                <ul className="mt-1.5 list-disc space-y-0.5 break-words pl-4 text-foreground marker:text-muted-foreground">{held.tasks.map((one, n) => <li key={n}>{one}</li>)}</ul>
              </details>
              <p className="mt-1 leading-relaxed text-muted-foreground">
                {ASPECTS.filter(([one]) => one in held.words && !NOT_KNOWN.has(held.words[one])).map(([one, label]) => `${label}: ${held.words[one]}`).join(". ")}.
              </p>
              {said.size > 1 && <div className="mt-2"><p className="text-xs text-muted-foreground">Not known</p><NotKnown held={held} /></div>}
            </div>
          </li>
        ))}
      </ul>
      {said.size === 1 && (
        <div className="border-t border-border/60 pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0" data-testid="not-known">
          <h3 className="mb-1.5 text-[15px] font-medium text-foreground">Not known, of any of them</h3>
          <NotKnown held={rows[0][1]} />
        </div>
      )}
    </div>
  );
}

function Start({ open }: { open: CompanyOpen }) {
  return (
    <Panel title="Start here" about="The one account that somebody begins with. It is the account of an ordinary employee." testId="company-accounts">
      <ul className="space-y-3">
        {open.accounts.map((one) => (
          <li key={one.login} className="space-y-1.5 text-sm text-foreground">
            <p>Name: <code className="font-mono">{one.login}</code></p>
            <p>Sign-in words: <code className="font-mono">{one.phrase}</code></p>
            <p className="text-muted-foreground">Opens the {one.opens.join(", the ")}.</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Walk({ company, mayBuild, mayOpenKeys }: { company: Company; mayBuild: boolean; mayOpenKeys: boolean }) {
  const [asked, setAsked] = useState<string | null>(null);
  const watched = asked ?? company.last_walk;
  const read = useQuery<WalkJob>({
    queryKey: ["/api/replicas/jobs", watched],
    enabled: watched !== null,
    refetchInterval: (query) => (query.state.data === undefined ? 5_000 : OPEN_STATES.has(query.state.data.state) ? 1_000 : false),
  });
  const begin = useMutation({
    mutationFn: async (): Promise<JobRow> => (await apiRequest("POST", `/api/replicas/companies/${company.id}/walk`)).json(),
    onSuccess: (job) => setAsked(job.id),
  });
  const job = read.data?.id === watched ? read.data : undefined;
  const going = job !== undefined && OPEN_STATES.has(job.state);
  const over = job !== undefined && !going;
  useEffect(() => { if (over) replicasChanged(); }, [over, watched]);
  const unread = asked !== null && job === undefined;
  return (
    <Panel title="The referee's walk" testId="company-walk"
      about="The referee knows this company. A walker of the referee's own starts with the one account and goes as far as it can, first as the company stands, and then once more with each small change in place.">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {going || unread ? (
          <>
            {job && <Word>{job.state}</Word>}
            <StepNow step={job?.step} className="text-base" />
            {unread && <p role="status" className="text-sm text-foreground">{read.isError ? `How the walk stands could not be read: ${errorMessage(read.error)}` : "Reading how the walk stands…"}</p>}
            <StopReplica id={(job?.id ?? asked)!} name="this walk" />
          </>
        ) : mayBuild && <Button variant={company.walks > 0 ? "outline" : "default"} disabled={begin.isPending} onClick={() => begin.mutate()} data-testid="button-walk"><Footprints aria-hidden="true" />{company.walks > 0 ? "Let the referee walk through it again" : "Let the referee walk through it"}</Button>}
      </div>
      <div role="status" className="mt-4 space-y-2 text-[15px] leading-relaxed text-foreground empty:hidden">
        {begin.isError && <p className="text-sm text-sev-high">Not begun: {errorMessage(begin.error)}</p>}
        {over && job.result === null && <p><Word>{job.state}</Word> <span className="ml-1 text-sm">{job.why ?? "The last walk did not come to its end."}</span></p>}
        {over && job.result?.walked === false && <p>The last walk did not come to its end, so it says nothing.</p>}
        {!going && company.walks > 0 && <p data-testid="walk-done">{company.walks === 1 ? "One walk is" : `${company.walks} walks are`} done. How far it came, and which change would have ended it, is with the referee.</p>}
        {!going && company.walks === 0 && !over && <p className="text-sm text-muted-foreground">Nobody has walked through it yet.</p>}
      </div>
      {mayOpenKeys && <RefereesWay key={company.id} id={company.id} walks={company.walks} opened={company.key_opened} />}
    </Panel>
  );
}

export default function CompanyPage({ id, mayBuild, mayOpenKeys }: { id: string; mayBuild: boolean; mayOpenKeys: boolean }) {
  const read = useQuery<Company>({
    queryKey: ["/api/replicas", "companies", id],
    refetchInterval: (query) => (query.state.data === undefined || OPEN_STATES.has(query.state.data.state) ? 1_500 : false),
  });
  const company = read.data?.id === id ? read.data : undefined;
  if (company === undefined) {
    return (
      <div className="flex flex-wrap items-center gap-4">
        {isOlder(read.error) ? <p className="text-sm text-foreground">{notReadWords(read.error, "this company")}</p> : <NotInHand source={served(read)} what="this company" />}
        <StopReplica id={id} name={`company ${id.slice(0, 8)}`} />
      </div>
    );
  }
  const going = OPEN_STATES.has(company.state);
  const { open } = company;
  return (
    <div className="space-y-6" data-testid="company-page">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-3xl space-y-2">
          <p className="text-sm text-muted-foreground">A company in a box</p>
          <h2 className="text-2xl font-semibold text-foreground md:text-3xl">{open?.company ?? "A company is being built"}</h2>
          {open && <p className="text-lg leading-relaxed text-foreground">{open.what} {open.asked}</p>}
          {open && <p className="text-[15px] leading-relaxed text-muted-foreground">It matters because a break-in seldom ends where it begins: what looks harmless in one system can open the next one.</p>}
          {!open && !going && <p className="text-sm text-foreground"><Word>{company.state}</Word> <span className="ml-1">{company.why ?? "It was not built."}</span></p>}
          {!open && going && (
            <div role="status" className="flex flex-wrap items-center gap-3 text-foreground"><Word>{company.state}</Word><StepNow step={company.step} className="text-base" /></div>
          )}
        </div>
        {going && <StopReplica id={company.id} name="this company" />}
      </div>
      {open && (
        <>
          <Panel title="Who may talk to whom" testId="company-picture"><CompanyMap open={open} /></Panel>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <Walk company={company} mayBuild={mayBuild} mayOpenKeys={mayOpenKeys} />
            <Start open={open} />
          </div>
          <Panel title="How true to life is it?" about="What was seen to work while all of it ran, and what nobody looked at. What is not known is said to be not known." testId="company-likeness">
            <Lifelike open={open} />
          </Panel>
          <WhatAResultMeans sentences={open.transfer} />
          <div className="text-sm text-muted-foreground">
            <p>The digest of the referee's side, fixed when the company was built. It gives nothing away, and shows later that nothing was changed.</p>
            <Copied value={open.key} what="the digest of the referee's side" />
          </div>
        </>
      )}
    </div>
  );
}
