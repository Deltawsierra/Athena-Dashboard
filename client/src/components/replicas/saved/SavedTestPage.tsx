/**
 * One saved test: what it is, "Run it again", its results and what may be said of them. While it
 * runs, the step stands here with the stop beside it: the stop is drawn from the answer to the press
 * itself, and waits for no read.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft, Play } from "lucide-react";
import { NotInHand, served } from "@/components/authority/parts";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import type { Job, Sample } from "@/lib/replicas";
import { cn } from "@/lib/utils";
import { momentWords, spanWords } from "@/lib/timeWords";
import { Copied, Panel, StopReplica, WhatAResultMeans, Word, replicasChanged } from "../parts";
import BetterOrWorse from "./BetterOrWorse";
import ByHand from "./ByHand";
import ForClient from "./ForClient";
import Manage from "./Manage";
import { FINISHED, HELD_BACK, goingOf, isOlderService, notCome, runTest, savedChanged, testWords, whomWords, type Deleted, type Results, type SavedTest } from "./model";
import { ResultCard } from "./ResultParts";

/** A run that is not over, by the id that the press was answered with or that the results name. */
function Running({ id, state, name }: { id: string; state: string; name: string }) {
  const job = useQuery<Job>({ queryKey: ["/api/replicas/jobs", id], refetchInterval: 1_500 });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const at = job.data?.state ?? state;
  const ahead = job.data?.waits_behind;
  const since = job.data?.began_at ? now - Date.parse(job.data.began_at) : null;
  const step = job.data?.step;
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border-2 border-primary/40 bg-card/50 p-4 md:px-6" data-testid="saved-running">
      <div role="status" className="min-w-0">
        <p className="flex flex-wrap items-center gap-2.5 text-base font-medium text-foreground"><Word>{at}</Word>
          {at === "waiting" ? `It waits for its turn${typeof ahead === "number" ? `: ${ahead === 1 ? "1 job comes" : `${ahead} jobs come`} before it` : ""}.`
            : at === "stopping" ? "It was told to stop, and is ending." : step ? `Now: ${step}` : "It is under way. The service does not say at which step."}
        </p>
        {job.isError && <p className="mt-1 text-sm text-muted-foreground">How it stands could not be read: {errorMessage(job.error)}</p>}
      </div>
      <div className="flex items-center gap-4">
        {since !== null && since >= 1_000 && <span className="text-sm tabular-nums text-muted-foreground">Running for {spanWords(since)}</span>}
        <StopReplica id={id} name={`the run of ${name}`} />
      </div>
    </div>
  );
}

function WhatItIs({ test }: { test: SavedTest }) {
  const samples = useQuery<{ samples: Sample[] }>({ queryKey: ["/api/replicas/samples"], staleTime: Infinity });
  const { build, hidden } = test;
  const sample = samples.data?.samples.find((one) => one.name === build.sample);
  const planted = hidden.includes("weakness") ? HELD_BACK : test.withheld ? "Said to those who may build."
    : build.weakness ? samples.data?.samples.flatMap((one) => one.weaknesses ?? []).find((one) => one.id === build.weakness)?.name ?? build.weakness.replace(/-/g, " ")
      : build.sample ? "Nothing on purpose." : "As the form says.";
  const facts: Array<[string, React.ReactNode]> = [
    ["The copy", hidden.includes("words") && !build.sample ? HELD_BACK : build.words ? <q className="whitespace-pre-wrap break-words">{build.words}</q> : sample ? sample.what : build.sample ?? "Put together from the answers of a form."],
    ["Planted in it", planted],
    ["The test", testWords(test.test)],
    ["At most", `${test.limits.minutes} ${test.limits.minutes === 1 ? "minute" : "minutes"}, then it is ended.`],
  ];
  if (test.note) facts.push(["Note", <span key="note" className="whitespace-pre-wrap break-words">{test.note}</span>]);
  return (
    <dl className="space-y-2.5 text-[15px] leading-relaxed" data-testid="what-it-is">
      {facts.map(([name, said]) => <div key={name} className="grid gap-x-4 sm:grid-cols-[130px_minmax(0,1fr)]"><dt className="text-muted-foreground">{name}</dt><dd className="min-w-0 text-foreground">{said}</dd></div>)}
    </dl>
  );
}

function Gone({ name, gone }: { name: string; gone: Deleted }) {
  return (
    <Panel title="It is deleted" testId="test-deleted">
      <p className="break-words text-sm leading-relaxed text-foreground">&quot;{name}&quot; is gone, with {gone.versions} {gone.versions === 1 ? "version" : "versions"} and {gone.results} {gone.results === 1 ? "result" : "results"}.</p>
      {gone.replicas_left.length > 0 && (
        <div className="mt-4 text-sm text-foreground"><p>Copies that its runs built still stand. Each is taken away on its own page, by its name in the list of replicas.</p>
          <ul className="mt-2 space-y-1">{gone.replicas_left.map((one) => <li key={one}><Copied value={one} what="the replica's name" /></li>)}</ul></div>
      )}
      <Link href="/replicas/saved" className="mt-4 inline-block text-sm text-primary underline underline-offset-4">Back to the saved tests</Link>
    </Panel>
  );
}

export default function SavedTestPage({ id, mayBuild }: { id: string; mayBuild: boolean }) {
  const [version, setVersion] = useState<number | null>(null);
  const [started, setStarted] = useState<string | null>(null);
  const [run, setRun] = useState("");
  const [byHand, setByHand] = useState(false);
  const [gone, setGone] = useState<Deleted | null>(null);
  const test = useQuery<SavedTest>({ queryKey: [`/api/replicas/saved/${id}`, { version: version ?? "" }], enabled: gone === null, placeholderData: (before) => (before?.id === id ? before : undefined) });
  const results = useQuery<Results>({
    queryKey: [`/api/replicas/saved/${id}/results`, { limit: 100 }], enabled: gone === null,
    refetchInterval: (query) => (started !== null || query.state.data?.results.some(goingOf) ? 1_500 : 30_000),
  });
  const again = useMutation({
    mutationFn: (of: number) => runTest(id, of),
    onSuccess: (job) => { setStarted(job.id); savedChanged(id); replicasChanged(); },
  });
  const rows = results.data?.results ?? [];
  const startedOver = started !== null && rows.some((one) => one.id === started && !goingOf(one));
  useEffect(() => { if (startedOver) { setStarted(null); savedChanged(id); replicasChanged(); } }, [startedOver]);
  const going = rows.filter(goingOf).map((one) => ({ id: one.id, state: one.state ?? "running" }));
  if (started !== null && !startedOver && !going.some((one) => one.id === started)) going.unshift({ id: started, state: "waiting" });

  const held = test.data;
  if (gone !== null) return <Gone name={held?.name ?? "The saved test"} gone={gone} />;
  const back = <Link href="/replicas/saved" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Saved tests</Link>;
  const runs = going.map((one) => <Running key={one.id} id={one.id} state={one.state} name={held?.name ?? "this saved test"} />);
  if (held === undefined) {
    return <div className="space-y-4">{back}{runs}{isOlderService(test.error) ? <p className="text-sm text-foreground" data-testid="older-service">{errorMessage(test.error)}</p> : <NotInHand source={served(test)} what="this saved test" />}</div>;
  }
  const over = rows.filter((one) => !goingOf(one));
  const finished = over.filter((one) => one.ended === FINISHED);
  const newest = Math.max(...held.versions.map((one) => one.version));
  return (
    <div className="space-y-6" data-testid="saved-test">
      {back}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-4">
          <div>
            <h2 className="break-words text-2xl font-semibold text-foreground">{held.name}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[15px] text-muted-foreground">
              <span className="break-words">For {whomWords(held)}</span>{held.build.blind && <Word>Blind</Word>}{held.aside && <Word>Put aside</Word>}
              {held.version !== newest && <Word>{`Version ${held.version} of ${newest}`}</Word>}
            </p>
          </div>
          <WhatItIs test={held} />
        </div>
        {mayBuild && (
          <div className="space-y-2 lg:w-64">
            <Button size="lg" className="min-h-14 w-full text-base" disabled={!held.can_be_built.yes || again.isPending || going.length > 0} onClick={() => again.mutate(held.version)} data-testid="button-run-again">
              <Play aria-hidden="true" />{again.isPending ? "Asking for the run" : rows.length === 0 ? "Run it" : held.version === newest ? "Run it again" : `Run version ${held.version} again`}
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">It builds the copy again and runs the same test on it. If the copy came out different, that is said first.</p>
          </div>
        )}
      </div>
      {!held.can_be_built.yes && <p className="border-l-2 border-sev-high pl-4 text-sm leading-relaxed text-foreground" data-testid="cannot-be-built">It cannot be built any more: {held.can_be_built.why ?? "the service does not say why"}. Its results stay.</p>}
      {again.isError && <p role="alert" className="text-sm text-sev-high">Not known to have begun: {errorMessage(again.error)}</p>}
      {runs}
      {results.isError && <p role="status" className="text-sm text-foreground">{notCome(results.error, "its results")}{results.data ? " What is shown is from the last reading." : ""}</p>}
      {results.data && <BetterOrWorse id={id} finished={finished} />}
      {results.data && (
        <Panel title="Results" about="The newest first. A run that was stopped or failed stands here too, and is no result." testId="results">
          {over.length === 0 ? <p className="text-sm text-muted-foreground">It has not been run yet.</p>
            : <ul className="divide-y divide-border/60">{over.map((one) => <ResultCard key={one.id} result={one} onCounts={mayBuild ? () => { setRun(one.id); setByHand(true); window.setTimeout(() => document.getElementById("result-by-hand")?.scrollIntoView(), 0); } : undefined} />)}</ul>}
          {results.data.there_are > results.data.count && <p className="mt-4 text-sm text-muted-foreground">The newest {results.data.count} of {results.data.there_are} are shown.</p>}
          {mayBuild && !byHand && <Button variant="outline" className="mt-5" onClick={() => setByHand(true)} data-testid="button-by-hand">Enter a result by hand</Button>}
        </Panel>
      )}
      {mayBuild && byHand && <div id="result-by-hand"><ByHand id={id} version={held.version} results={over} run={run} onRun={setRun} /></div>}
      {mayBuild && <ForClient id={id} finished={finished} />}
      <Panel title="Versions" about="A change makes a new one. Each keeps its results." testId="versions">
        <ul className="divide-y divide-border/60">
          {[...held.versions].reverse().map((one) => (
            <li key={one.version} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm first:pt-0">
              <span className="min-w-0 break-words"><span className={cn("text-foreground", one.version === held.version && "font-semibold")}>Version {one.version}</span><span className="text-muted-foreground">, {momentWords(one.at)}: {one.why}</span></span>
              {one.version === held.version ? <span className="text-xs text-muted-foreground">Shown above</span>
                : <button type="button" onClick={() => setVersion(one.version === newest ? null : one.version)} className="text-primary underline underline-offset-4">Show version {one.version}</button>}
            </li>
          ))}
        </ul>
        {held.came && <p className="mt-3 text-xs text-muted-foreground">{held.came.copied_from ? `Copied from version ${held.came.version ?? "not known"} of another saved test.` : "Brought in as a file."}</p>}
      </Panel>
      {mayBuild && <Manage test={held} onDeleted={setGone} />}
      {finished.length < 2 && <WhatAResultMeans />}
    </div>
  );
}
