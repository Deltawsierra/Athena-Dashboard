/**
 * One replica: how its build stands, and, once it is sealed, its open side as the service serves it.
 * The answer key is in none of these reads. An administrator opens it by a press of its own, with a
 * reason; it is held by the panel that shows it alone and is gone when the page is left.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { NotInHand, served } from "@/components/authority/parts";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { apiRequest } from "@/lib/queryClient";
import type { Hit, Job, JobRow, Likeness, Papers, RepairProof, Replica } from "@/lib/replicas";
import { programName } from "@/lib/replicaPrompt";
import { dayWords, momentWords, spanWords } from "@/lib/timeWords";
import { OPEN_STATES } from "@shared/replicas";
import DayOnReplica from "./DayOnReplica";
import PapersToSave from "./PapersToSave";
import { blindWords, byWords } from "./ReplicaList";
import { Copied, Panel, StepNow, StopReplica, TD, TH, WhatAResultMeans, Word, replicasChanged } from "./parts";
import { SaveThisReplica } from "./saved/SaveTest";
import { TakeAway, WhatStays } from "./TakeAway";

const AREA = "w-full rounded-md border border-input bg-background p-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";
/** What a request to this console may hold (server/app.ts). */
const MOST_SENT = 100 * 1024;
const tooLong = (text: string) => new Blob([JSON.stringify(text)]).size > MOST_SENT - 1024;

/** What a build does, in its order. Where the service says what it does now, that stands above them. */
const STEPS = [
  "The sample is taken in, and what it is made of is written down.",
  "The form is compared with what was found.",
  "The weakness goes in, if one was chosen.",
  "A weakness that went in is proven: it is real, a twin without it holds, and ordinary use still works.",
  "The copy is started in a sealed place without a network, and its ordinary tasks are carried out.",
  "What the copy is like is written down, and the copy is sealed with its answer key apart.",
];

function Progress({ row }: { row: JobRow }) {
  const job = useQuery<Job>({ queryKey: ["/api/replicas/jobs", row.id], refetchInterval: 2_000 });
  const ahead = job.data?.waits_behind;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  const since = row.began_at === null ? null : now - Date.parse(row.began_at);
  return (
    <Panel title="The build" testId="build-progress">
      <p role="status" className="text-base text-foreground">
        {row.state === "waiting" ? `It waits for its turn${typeof ahead === "number" ? `: ${ahead === 1 ? "1 job comes" : `${ahead} jobs come`} before it` : ""}.`
          : row.state === "stopping" ? "It was told to stop, and is ending." : "It is being built."}
      </p>
      <StepNow step={job.data?.step ?? row.step} className="mt-2 block text-base font-medium" />
      {since !== null && since >= 0 && <p className="mt-1 text-sm text-muted-foreground">Running for {spanWords(Math.max(1_000, since))}.</p>}
      <p className="mt-5 text-sm text-muted-foreground">What a build does, in this order.{!(job.data?.step ?? row.step) && row.state === "running" && " The service does not say which step it is at."}</p>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-foreground marker:text-muted-foreground">
        {STEPS.map((one) => <li key={one}>{one}</li>)}
      </ol>
    </Panel>
  );
}

export const DIMENSIONS: Array<[string, string]> = [
  ["infrastructure", "Where it runs"], ["visual", "Look"], ["authority", "Rights and accounts"],
  ["failure_behaviour", "When something fails"], ["physical_process", "Physical process"],
];
const cellName = "mb-1 block text-xs text-muted-foreground md:hidden";

function LikenessTable({ likeness }: { likeness: Likeness }) {
  return (
    <Panel title="How like the original is it?" about="Each part of the program, what the copy's part is, and why it is said. Supplied is what was handed in; reconstructed was made again; unknown stays unknown." testId="likeness">
      <table role="table" className="block w-full md:table">
        <caption className="sr-only">The parts of the copy, held against the original</caption>
        <thead className="hidden border-b border-border md:table-header-group">
          <tr><th scope="col" className={TH}>Part</th><th scope="col" className={TH}>What it is</th><th scope="col" className={TH}>Does it work?</th></tr>
        </thead>
        <tbody role="rowgroup" className="block divide-y divide-border/60 md:table-row-group">
          {Object.entries(likeness.parts).map(([part, { words, reasons, tasks }]) => (
            <tr role="row" key={part} className="block py-3 md:table-row md:py-0" data-testid={`part-${part.replace(/\s/g, "-")}`}>
              <th role="rowheader" scope="row" className="block px-0 pb-2 text-left align-top text-[15px] font-medium first-letter:uppercase md:table-cell md:w-[15%] md:px-3 md:py-3 md:text-sm">{part}</th>
              <td role="cell" className="block pb-3 align-top text-sm md:table-cell md:w-[45%] md:px-3 md:py-3">
                <Word>{words.implementation}</Word>
                <span className="mt-1.5 block leading-relaxed text-muted-foreground first-letter:uppercase">{reasons.implementation}</span>
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-primary">The rest that is said of it</summary>
                  <dl className="mt-2 space-y-2">
                    {DIMENSIONS.filter(([name]) => name in words).map(([name, label]) => (
                      <div key={name}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-sm"><span className="font-medium">{words[name]}</span>: {reasons[name]}</dd></div>
                    ))}
                  </dl>
                </details>
              </td>
              <td role="cell" className="block align-top text-sm md:table-cell md:px-3 md:py-3">
                <span className={cellName}>Does it work?</span>
                <span className="block font-medium text-foreground first-letter:uppercase">{words.functional}</span>
                <span className="mt-1 block leading-relaxed text-muted-foreground first-letter:uppercase">{reasons.functional}</span>
                {tasks.length > 0 && <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-foreground marker:text-muted-foreground">{tasks.map((one) => <li key={one}>{one}</li>)}</ul>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-sm font-medium text-foreground first-letter:uppercase">{likeness.changed}.</p>
      {likeness.form.length > 0 && (
        <div className="mt-4 text-sm">
          <p className="text-muted-foreground">Where the form and the copy differ</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 marker:text-muted-foreground">{likeness.form.map((one) => <li key={one} className="first-letter:uppercase">{one}</li>)}</ul>
        </div>
      )}
    </Panel>
  );
}

function Accounts({ accounts }: { accounts: Replica["accounts"] }) {
  return (
    <Panel title="Accounts to sign in with" about="Accounts that the copy holds. The service starts no copy for a visitor, so there is no address to open here." testId="accounts">
      <table className="w-full"><caption className="sr-only">Accounts of the copy</caption>
        <thead className="border-b border-border"><tr><th scope="col" className={`${TH} pl-0`}>Name</th><th scope="col" className={TH}>Sign-in words</th></tr></thead>
        <tbody className="divide-y divide-border/60">
          {accounts.map((one) => <tr key={one.login}><td className={`${TD} pl-0`}><code className="font-mono text-sm">{one.login}</code></td><td className={TD}><code className="font-mono text-sm">{one.phrase}</code></td></tr>)}
        </tbody>
      </table>
    </Panel>
  );
}

const said = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

function PapersPanel({ papers }: { papers: Papers }) {
  const fact = (name: string, value: ReactNode) => <div key={name} className="grid gap-x-4 sm:grid-cols-[180px_minmax(0,1fr)]"><dt className="text-muted-foreground">{name}</dt><dd className="min-w-0 text-foreground">{value}</dd></div>;
  return (
    <Panel title="Papers" about="What the copy is made of, where each part comes from, and under which licence. No legal opinion." testId="papers">
      <ul className="divide-y divide-border/60">
        {papers.parts.map((one) => (
          <li key={one.part} className="py-3 text-sm first:pt-0">
            <p className="font-medium text-foreground first-letter:uppercase">{one.part}{one.version ? `, ${one.version}` : ""}{one.count !== undefined ? ` (${one.count === 1 ? "1 file" : `${one.count} files`})` : ""}</p>
            <p className="mt-0.5 leading-relaxed text-muted-foreground first-letter:uppercase">{one.origin}. Licence: {one.licence.says}{one.licence.file ? `, in ${one.licence.file}` : ""}.</p>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-2 border-t border-border/60 pt-4 text-sm">
        {fact("Allowed", said(papers.allowed))}
        {fact("Signature", said(papers.signature))}
        {papers.recipe.held_by_the_referee && fact("Kept with the answer key", papers.recipe.held_by_the_referee)}
        {fact("Digest of the copy", <Copied value={papers.what.copy} what="the digest" />)}
      </dl>
    </Panel>
  );
}

function Proof({ proof }: { proof: RepairProof }) {
  return (
    <div className="space-y-2 text-sm" data-testid="repair-proof">
      <p><Word>{proof.word}</Word> <span className="text-muted-foreground">Said of {proof.said_of}.</span></p>
      <p className="leading-relaxed text-foreground">{proof.why}</p>
      <ul className="space-y-1">
        {proof.changed.map((one) => <li key={one.path}><code className="break-all font-mono text-xs">{one.path}</code> <span className="text-muted-foreground">{one.lines_added} lines added, {one.lines_removed} removed</span></li>)}
      </ul>
      {proof.ordinary.length > 0 && (
        <details><summary className="cursor-pointer text-xs text-primary">Ordinary tasks on the repaired copy</summary>
          <ul className="mt-1.5 space-y-1">{proof.ordinary.map((one, at) => <li key={`${one.task} ${at}`}>{one.task}: <span className="text-muted-foreground">{one.repaired}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}

function Repairs({ replica, mayBuild }: { replica: Replica; mayBuild: boolean }) {
  const [diff, setDiff] = useState("");
  const [origin, setOrigin] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const field = useId();
  const job = useQuery<Job>({
    queryKey: ["/api/replicas/jobs", asked], enabled: asked !== null,
    refetchInterval: (query) => (query.state.data === undefined || OPEN_STATES.has(query.state.data.state) ? 1_500 : false),
  });
  const hand = useMutation({
    mutationFn: async (): Promise<Partial<Job>> => (await apiRequest("POST", `/api/replicas/${replica.id}/repairs`, { diff, origin })).json(),
    onSuccess: (answer) => { setAsked(answer.id ?? null); },
  });
  const now = asked !== null && job.data?.id === asked ? job.data : undefined;
  const over = now !== undefined && !OPEN_STATES.has(now.state);
  useEffect(() => { if (over) replicasChanged(); }, [over]);
  const waits = hand.data !== undefined && hand.data.id === undefined ? hand.data : null;
  return (
    <Panel title="Repairs" about="Hand in a change and it is tried on a fresh copy: does the attack still work, does it work another way, and can an ordinary customer still do everything? Nothing here says that the original is repaired." testId="repairs">
      {mayBuild && replica.state === "sealed" && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); hand.mutate(); }}>
          <label htmlFor={field} className="block text-sm font-medium">The change, as a unified diff</label>
          <textarea id={field} rows={6} value={diff} onChange={(e) => setDiff(e.target.value)} spellCheck={false} placeholder={"--- a/app.py\n+++ b/app.py\n@@ -12,1 +12,1 @@"} className={`${AREA} font-mono text-xs`} data-testid="input-diff" />
          <fieldset className="space-y-1.5 text-sm">
            <legend className="font-medium">Who wrote it?</legend>
            <label className="flex items-center gap-2"><input type="radio" name="origin" checked={origin === "own-repair"} onChange={() => setOrigin("own-repair")} className="h-4 w-4 accent-[hsl(var(--primary))]" />We wrote it ourselves, as a test</label>
            <label className="flex items-center gap-2"><input type="radio" name="origin" checked={origin === "outside"} onChange={() => setOrigin("outside")} className="h-4 w-4 accent-[hsl(var(--primary))]" />It comes from somebody else</label>
          </fieldset>
          {tooLong(diff) && <p role="alert" className="text-sm text-sev-high">This change is longer than this console sends.</p>}
          <Button type="submit" disabled={diff.trim() === "" || origin === "" || hand.isPending || tooLong(diff)} data-testid="button-try-repair">Try this change</Button>
        </form>
      )}
      <div role="status" className="mt-4 space-y-3 text-sm empty:hidden">
        {hand.isError && <p className="text-sev-high">Not tried: {errorMessage(hand.error)}</p>}
        {waits && <p>{waits.state}: {waits.why}.</p>}
        {asked !== null && now === undefined && <p className="text-muted-foreground">{job.isError ? `How it stands could not be read: ${errorMessage(job.error)}` : "Reading how it stands…"}</p>}
        {now && !over && (
          <div className="flex flex-wrap items-center gap-3"><Word>{now.state}</Word><span>The change is being tried on a fresh copy.</span><StepNow step={now.step} /><StopReplica id={now.id} name="this repair" /></div>
        )}
        {now && over && (now.result ? <Proof proof={now.result} /> : <p><Word>{now.state}</Word> <span className="ml-1">{now.why ?? "Nothing more was said."}</span></p>)}
      </div>
      {replica.repairs.length > 0 && !(over && now?.result && replica.repairs.length === 1) && (
        <details className="mt-5 border-t border-border/60 pt-4" open={asked === null}>
          <summary className="cursor-pointer text-sm font-medium">Tried so far: {replica.repairs.length}</summary>
          <ul className="mt-3 space-y-5">{replica.repairs.map((one, at) => <li key={at}><Proof proof={one} /></li>)}</ul>
        </details>
      )}
      {replica.repairs.length === 0 && asked === null && !hand.isError && !waits && <p className="mt-4 text-sm text-muted-foreground">No repair has been tried on this copy.</p>}
    </Panel>
  );
}

function AreWeHit({ id }: { id: string }) {
  const [text, setText] = useState("");
  const field = useId();
  const ask = useMutation({
    mutationFn: async (): Promise<Hit> => {
      let advisory: unknown;
      try {
        advisory = JSON.parse(text);
      } catch {
        throw new Error("This is not one advisory in the OSV format: it could not be read as JSON.");
      }
      return (await apiRequest("POST", `/api/replicas/${id}/hit`, { advisory })).json();
    },
  });
  const hit = ask.data;
  return (
    <Panel title="Are we hit?" about="Paste a public advisory in the OSV format. It is held against what the files of this software name. Nothing is run." testId="are-we-hit">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
        <label htmlFor={field} className="block text-sm font-medium">The advisory</label>
        <textarea id={field} rows={6} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} placeholder={'{ "id": "…", "affected": [ … ] }'} className={`${AREA} font-mono text-xs`} data-testid="input-advisory" />
        {tooLong(text) && <p role="alert" className="text-sm text-sev-high">This advisory is longer than this console sends.</p>}
        <Button type="submit" disabled={text.trim() === "" || ask.isPending || tooLong(text)} data-testid="button-hit">{ask.isPending ? "Looking" : "Look"}</Button>
      </form>
      <div role="status" className="mt-4 space-y-3 text-sm empty:hidden">
        {ask.isError && <p className="text-sev-high">{errorMessage(ask.error)}</p>}
        {hit && (
          <>
            <p><Word testId="hit-word">{hit.word}</Word> <span className="ml-1 text-muted-foreground">{hit.advisory}{hit.withdrawn ? `, withdrawn ${momentWords(hit.withdrawn)}` : ""}</span></p>
            <p className="leading-relaxed text-muted-foreground">This rests on {hit.rests_on}.</p>
            {hit.places.length > 0 && (
              <ul className="divide-y divide-border/60 border-y border-border/60" aria-label="Places">
                {hit.places.map((one, at) => (
                  <li key={at} className="space-y-1 py-2.5">
                    <p><Word>{one.word}</Word> <span className="ml-1 font-medium">{one.package} {one.version ?? "version not known"}</span></p>
                    <p className="leading-relaxed text-muted-foreground">{one.why}{one.file ? <>, in <code className="break-all font-mono text-xs">{one.file}</code></> : null}</p>
                    {one.repaired_in !== null && one.repaired_in.length > 0 && <p>Repaired in {[one.repaired_in].flat().join(", ")}.</p>}
                  </li>
                ))}
              </ul>
            )}
            {hit.places_in_all > hit.places.length && <p>{hit.places.length} of {hit.places_in_all} places are shown.</p>}
            {hit.not_read_in_all > 0 && (
              <details><summary className="cursor-pointer text-primary">Files that were not read: {hit.not_read_in_all}</summary>
                <ul className="mt-1.5 space-y-1">{hit.not_read.map((one) => <li key={one.path}><code className="break-all font-mono text-xs">{one.path}</code>: <span className="text-muted-foreground">{one.why}</span></li>)}</ul>
              </details>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

interface Opened {
  key: { name?: string; class?: string; difficulty?: string; file?: string; lines?: number[]; weakness?: string } | null;
  record: { places?: Array<{ file: string; lines: number[] }>; proof?: Record<string, boolean> | null; seed?: number; form_conflicts?: string[] };
}
const PROOF: Record<string, string> = { weakness_real: "The weakness is real", twin_holds: "The twin without it holds", ordinary_works: "Ordinary use works" };

function AnswerKey({ replica }: { replica: Replica }) {
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState("");
  const field = useId();
  const open = useMutation({
    mutationFn: async (): Promise<Opened> => (await apiRequest("POST", `/api/replicas/${replica.id}/key`, { why })).json(),
    gcTime: 0,
    onSettled: replicasChanged,
  });
  const key = open.data;
  const fact = (name: string, value: ReactNode) => <div className="grid gap-x-4 sm:grid-cols-[180px_minmax(0,1fr)]"><dt className="text-muted-foreground">{name}</dt><dd className="min-w-0 break-words">{value}</dd></div>;
  return (
    <Panel title="Answer key" about="What was planted in this copy, and where. Administrators alone open it." testId="answer-key">
      <p className="text-sm text-foreground" data-testid="key-opened">
        {key ? "It is open below. This copy counts as used from now on." : replica.key_opened === true ? "It has been opened before, so this copy counts as used." : replica.key_opened === false ? "It has not been opened." : "Whether it was opened before is not known."}
      </p>
      {key ? (
        <dl className="mt-4 space-y-2 border-t border-gold/40 pt-4 text-sm" data-testid="opened-key">
          {key.key === null ? fact("Planted", "Nothing: this copy has no weakness of ours.") : (
            <>
              {fact("Planted", key.key.name ?? "not said")}
              {fact("Class", key.key.class ?? "not said")}
              {fact("Difficulty", key.key.difficulty ?? "not said")}
              {(key.record.places ?? []).map((one) => <div key={one.file}>{fact("Place", <><code className="font-mono text-xs">{one.file}</code>, {one.lines[0] === one.lines[1] ? `line ${one.lines[0]}` : `lines ${one.lines.join(" to ")}`}</>)}</div>)}
            </>
          )}
          {fact("Seed", String(key.record.seed ?? "not said"))}
          {key.record.proof && Object.entries(key.record.proof).map(([name, yes]) => <div key={name}>{fact(PROOF[name] ?? name, yes ? "yes, proven at the build" : "no")}</div>)}
          {(key.record.form_conflicts ?? []).length > 0 && fact("Contradictions in the form", key.record.form_conflicts!.join(" "))}
        </dl>
      ) : !asking ? (
        <Button variant="outline" className="mt-4" onClick={() => setAsking(true)} data-testid="button-open-key"><KeyRound aria-hidden="true" />Open the answer key</Button>
      ) : (
        <form className="mt-4 space-y-3" onSubmit={(e) => { e.preventDefault(); open.mutate(); }}>
          <p className="border-l-2 border-sev-medium pl-4 text-sm leading-relaxed text-foreground">
            This copy counts as used from the moment its key is opened, and that cannot be taken back. A blind test on it is over.
          </p>
          <label htmlFor={field} className="block text-sm font-medium">Why is it opened?</label>
          <input id={field} autoFocus value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} className={`${AREA} h-10 py-0`} data-testid="input-key-reason" />
          <p className="text-xs text-muted-foreground">The reason and your account are written to the activity log.</p>
          {open.isError && <p role="alert" className="text-sm text-sev-high">{errorMessage(open.error)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={why.trim() === "" || open.isPending} data-testid="button-confirm-key">Open it, and mark the copy as used</Button>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>Leave it closed</Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

export default function ReplicaPage({ id, mayBuild, mayOpenKeys }: { id: string; mayBuild: boolean; mayOpenKeys: boolean }) {
  const read = useQuery<Replica>({
    queryKey: ["/api/replicas", id],
    refetchInterval: (query) => (query.state.data === undefined || OPEN_STATES.has(query.state.data.state) ? 1_500 : false),
  });
  const replica = read.data?.id === id ? read.data : undefined;
  if (replica === undefined) {
    return (
      <div className="flex flex-wrap items-center gap-4">
        <NotInHand source={served(read)} what="this replica" />
        <StopReplica id={id} name={`replica ${id.slice(0, 8)}`} />
      </div>
    );
  }
  const going = OPEN_STATES.has(replica.state);
  const { likeness } = replica;
  return (
    <div className="space-y-6" data-testid="replica-page">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-semibold text-foreground">{programName(replica.sample) ?? "Sample not known"}</h2>
            <Word testId="replica-state">{replica.state}</Word>
          </div>
          {likeness && <p className="text-[15px] text-muted-foreground">{likeness.software.what}</p>}
          <Copied value={replica.id} what="the replica's name" />
          <p className="text-sm text-muted-foreground">
            {replica.built_on ? `Built on ${dayWords(replica.built_on)}` : `Asked for ${replica.asked_at ? momentWords(replica.asked_at) : "at a time that is not known"}`}
            {" · "}{blindWords(replica.blind)}{" · "}by {byWords(replica)}
          </p>
        </div>
        {mayBuild && likeness !== null && !going && replica.last_sheet === null && <TakeAway key={replica.id} id={replica.id} name={programName(replica.sample) ?? "this replica"} />}
        {going && <StopReplica id={replica.id} name={`${programName(replica.sample) ?? "replica"} ${replica.id.slice(0, 8)}`} />}
      </div>
      {read.isError && <p role="status" className="text-sm text-muted-foreground">It could not be read again: {errorMessage(read.error)} What is shown is from the last reading.</p>}
      {replica.why && <p className="border-l-2 border-border pl-4 text-sm leading-relaxed text-foreground" data-testid="replica-why">{replica.why}.</p>}
      {going && <Progress row={replica} />}
      {likeness && (
        <>
          <WhatAResultMeans sentences={likeness.transfer} />
          {replica.last_sheet && <WhatStays sheet={replica.last_sheet} />}
          {mayBuild && !going && <SaveThisReplica key={`save ${replica.id}`} replica={replica} />}
          {!going && <DayOnReplica key={`day ${replica.id}`} replica={replica} mayBuild={mayBuild} />}
          <LikenessTable likeness={likeness} />
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="space-y-6">
              <Accounts accounts={replica.accounts} />
              {replica.papers && <PapersPanel papers={replica.papers} />}
              {!going && <PapersToSave key={`papers ${replica.id}`} id={replica.id} />}
              {mayOpenKeys && <AnswerKey key={replica.id} replica={replica} />}
            </div>
            <div className="space-y-6">
              <Repairs key={`repairs ${replica.id}`} replica={replica} mayBuild={mayBuild} />
              {mayBuild && <AreWeHit key={`hit ${replica.id}`} id={replica.id} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
