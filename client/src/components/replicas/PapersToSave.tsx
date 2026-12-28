/**
 * The papers of a replica to save, each with its size and digest, and the proof pack. What the
 * service says has to be read before the pack stands above its buttons.
 */
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import AppFileLink from "@/components/AppFileLink";
import { Button, buttonVariants } from "@/components/ui/button";
import type { PaperList } from "@/lib/replicasAround";
import { cn } from "@/lib/utils";
import { Copied, Panel, notReadWords } from "./parts";

const WHAT: Record<string, string> = {
  "papers.txt": "Parts, origin and licences, to read", "papers.json": "The same, for a program",
  "proof-pack.md": "The proof pack, to read", "proof-pack.json": "The same, for a program", "ended.json": "What stays of a copy that was taken away",
};
const isPack = (name: string) => name.startsWith("proof-pack");

function Files({ id, papers, reader }: { id: string; papers: PaperList["papers"]; reader: string }) {
  return (
    <ul className="divide-y divide-border/60">
      {papers.map((one) => (
        <li key={one.name} className="grid gap-x-4 gap-y-2 py-3 first:pt-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid={`paper-${one.name}`}>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{WHAT[one.name] ?? one.name}</p>
            <p className="text-xs text-muted-foreground">{one.name}, {one.bytes.toLocaleString("en-US")} bytes</p>
            <Copied value={one.digest} what={`the digest of ${one.name}`} />
          </div>
          <AppFileLink path={`/api/replicas/${id}/papers/${encodeURIComponent(one.name)}${reader !== "" && isPack(one.name) ? `?for=${encodeURIComponent(reader)}` : ""}`}
            fileName={`replica-${id.slice(0, 8)}-${one.name}`} testId={`save-${one.name}`} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "justify-self-start")}>
            <Download aria-hidden="true" />Save<span className="sr-only"> {one.name}</span>
          </AppFileLink>
        </li>
      ))}
    </ul>
  );
}

export default function PapersToSave({ id }: { id: string }) {
  const [reader, setReader] = useState("");
  const field = useId();
  // Read again whenever the page is opened: a pack made after another repair, or on another day, has another digest.
  const read = useQuery<PaperList>({ queryKey: [`/api/replicas/${id}/papers`, { for: reader }], placeholderData: (old) => old, refetchOnMount: "always" });
  const list = read.data;
  const failed = read.error;
  return (
    <Panel title="Papers to hand on" testId="papers-to-save"
      about="Whoever buys, checks or insures software asks what was tested and how that is known. These files answer it for this copy, and the digest shows that a file is the one that was made here.">
      {list === undefined && !failed && read.fetchStatus === "idle" ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-foreground"><p>The papers are read when the day is over.</p><Button size="sm" variant="outline" onClick={() => { void read.refetch(); }}>Read them now</Button></div>
      ) : list === undefined ? <p role="status" className="text-sm text-foreground">{failed ? notReadWords(failed, "the papers") : "Reading the papers…"}</p>
        : list.papers.length === 0 ? <p className="text-sm text-foreground">There are no papers of this copy.</p> : (
          <>
            <Files id={id} papers={list.papers.filter((one) => !isPack(one.name))} reader={reader} />
            {list.papers.some((one) => isPack(one.name)) && (
              <div className="mt-4 border-t border-border/60 pt-4" data-testid="proof-pack">
                <h3 className="text-base font-semibold text-foreground">The proof pack</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Points of the rules that buyers ask about, and beside each what was shown on a copy.</p>
                <p className="my-4 border-l-2 border-gold/60 pl-4 text-[15px] font-medium leading-relaxed text-foreground" data-testid="read-first">{list.read_first}</p>
                <label htmlFor={field} className="text-sm font-medium text-foreground">Who is it for?</label>
                <select id={field} value={reader} onChange={(e) => setReader(e.target.value)} data-testid="input-reader"
                  className="mb-4 mt-1 block h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">Everybody: all points</option>
                  {Object.entries(list.readers).map(([name, label]) => <option key={name} value={name}>{label}</option>)}
                </select>
                {read.isPlaceholderData ? <p role="status" className="text-sm text-muted-foreground">{failed ? notReadWords(failed, "this pack") : "Reading the pack…"}</p> : <Files id={id} papers={list.papers.filter((one) => isPack(one.name))} reader={reader} />}
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">The pack bears its day, so its digest is another one tomorrow.</p>
              </div>
            )}
          </>
        )}
    </Panel>
  );
}
