/**
 * A bank's own words: the words of the trade with the meanings our paper gives, and the
 * trade's publications with what we have read. For administrators, to read.
 *
 * It is our own draft, and the sentence that says so stands on top. A word without a
 * meaning says that, each meaning says whose words it is in and where it was read, and a
 * paper we have not read stands apart from one we have, with its own words, mark and a
 * broken edge. It reads one route, when it is opened,
 * and no stop waits on it.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookA, BookOpenCheck, BookDashed, ExternalLink } from "lucide-react";

import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";
import { Input } from "@/components/ui/input";
import { loaded, notInHand } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { SampleModeBanner, SamplePanelLabel, bankWordsSample, isSampleMode } from "@/sample";
import type { BankWords, Publication, WordFile } from "@shared/bank-words";

const NO_MEANING = "Our paper gives no meaning.";

/** "2026-12-30" as December 30, 2026 and "2026-01" as January 2026; anything else as it came. */
function day(said: string): string {
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(said)) return said;
  const long = said.length === 10;
  const at = new Date(`${long ? said : `${said}-01`}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return said;
  return new Intl.DateTimeFormat("en-US", { month: "long", day: long ? "numeric" : undefined, year: "numeric", timeZone: "UTC" }).format(at);
}

function Outside({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}<ExternalLink className="ml-1 inline h-3 w-3" aria-hidden /><span className="sr-only"> (opens outside)</span>
    </>
  );
}

function Words({ file, sample }: { file: WordFile; sample: boolean }) {
  const [asked, setAsked] = useState("");
  const wanted = asked.trim().toLowerCase();
  const found = file.words.filter((word) => [word.term, word.short, word.meaning].some((said) => said?.toLowerCase().includes(wanted)));
  return (
    <GlassCard hover={false} bodyClassName="p-0">
      <section aria-label="The words">
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          <h2 className="text-lg font-semibold">The words</h2>
          {sample && <SamplePanelLabel />}
          <Input type="search" value={asked} onChange={(event) => setAsked(event.target.value)} aria-label="Search the words"
            placeholder="Search the words" className="w-full sm:ml-auto sm:w-72" data-testid="word-search" />
          <p className="w-full text-[12px] text-muted-foreground" data-testid="word-count">
            {wanted === "" ? `${file.words.length} words` : `${found.length} of ${file.words.length} words`}
          </p>
          <p className="w-full text-[12px] text-muted-foreground" data-testid="whose-words">
            Each meaning is in our own words unless it says "Quoted". Beside it stands where we read about it.
          </p>
        </div>
        <ul>
          {found.map((word) => (
            <li key={word.term} className="grid gap-1 border-t border-border/50 px-5 py-3 text-[13px] md:grid-cols-[minmax(0,3fr)_minmax(0,5fr)_minmax(0,4fr)] md:gap-4" data-testid="bank-word">
              <p className="font-semibold">{word.term}{word.short !== null && <span className="font-normal text-muted-foreground"> ({word.short})</span>}</p>
              <p className={cn(word.meaning === null && "italic text-muted-foreground")}>{word.meaning ?? NO_MEANING}</p>
              <div className="space-y-1 text-[12px] text-muted-foreground">
                {word.wordsAre === "quoted" && <p className="font-medium text-foreground">Quoted</p>}
                {word.sources.map((source) => (
                  <p key={`${source.address} ${source.place}`}>
                    <a href={source.address} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                      <Outside>{source.title}</Outside>
                    </a>
                    <span className="block">{source.publisher}{source.published === null ? "" : `, ${day(source.published)}`}. {source.place}.</span>
                  </p>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {found.length === 0 && <p className="border-t border-border/50 px-5 py-4 text-[13px]" data-testid="no-word">No word here matches.</p>}
      </section>
    </GlassCard>
  );
}

function Paper({ paper }: { paper: Publication }) {
  const Mark = paper.opened ? BookOpenCheck : BookDashed;
  const read = paper.readOn === null ? "Read by us" : `Read by us on ${day(paper.readOn)}`;
  return (
    <li className={cn("space-y-1 rounded-md border p-4 text-[13px]", paper.opened ? "border-border" : "border-dashed border-muted-foreground/70")}
      data-testid={`paper-${paper.id}`}>
      <p className="flex items-center gap-1.5 text-[12px] font-semibold">
        <Mark className="h-4 w-4 shrink-0" aria-hidden />{paper.opened ? read : "Not read by us yet"}
      </p>
      <h3 className="text-[14px] font-semibold">{paper.title}</h3>
      <p className="text-muted-foreground">
        {paper.publisher}, {day(paper.published)}{paper.edition === null || paper.edition === day(paper.published) ? "" : `, edition ${paper.edition}`}
      </p>
      {paper.publisherSays !== null && <p>It says of itself: {paper.publisherSays}</p>}
      {paper.notHeld.length > 0 && <p><span className="font-medium">Still missing:</span> {paper.notHeld.join(" ")}</p>}
      {paper.addresses.map((address) => (
        <p key={address} className="break-all pt-1">
          <a href={address} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
            <Outside>{address}</Outside>
          </a>
        </p>
      ))}
    </li>
  );
}

function File({ file, sample }: { file: WordFile; sample: boolean }) {
  // Read and unread are drawn apart, the read ones first.
  const papers = [...file.publications].sort((a, b) => Number(b.opened) - Number(a.opened));
  return (
    <>
      <Words file={file} sample={sample} />
      <section aria-label="The publications" className="space-y-3">
        <h2 className="text-lg font-semibold">The trade's publications</h2>
        {sample && <SamplePanelLabel />}
        <ul className="grid gap-3 md:grid-cols-2">{papers.map((paper) => <Paper key={paper.id} paper={paper} />)}</ul>
      </section>
      <p className="text-[12px] text-muted-foreground" data-testid="word-file">
        <span className="capitalize">{file.sector}</span>, version {file.version}, made {day(file.madeOn)}. File digest <span className="break-all font-mono">{file.sha256}</span>
      </p>
    </>
  );
}

function TheWords({ words, sample }: { words: BankWords; sample: boolean }) {
  if (words.state === "not_shown") {
    return <GlassCard hover={false}><p className="text-[13px]" data-testid="bank-words-not-shown">{words.detail}</p></GlassCard>;
  }
  return (
    <>
      <div className="rounded-md border border-primary/60 px-5 py-3 text-[13px] font-medium" role="note" data-testid="bank-words-notice">
        {words.whatThisIs} They are no publisher's definition.
      </div>
      {words.files.map((file) => <File key={file.file} file={file} sample={sample} />)}
    </>
  );
}

function Served() {
  const words$ = loaded(useQuery<BankWords>({ queryKey: ["/api/assurance/bank-words"] }));
  return words$.state === "ready"
    ? <TheWords words={words$.data} sample={false} />
    : <p className="text-[13px] text-muted-foreground" data-testid="bank-words-not-in-hand">{notInHand(words$, "the bank's words")}</p>;
}

export default function BankWordsPage() {
  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8">
      <PageHeader title="A bank's own words" icon={<BookA className="h-8 w-8" />}
        description="What a bank calls things, and the publications its trade works from." />
      {isSampleMode() ? (
        <>
          <SampleModeBanner />
          <TheWords words={bankWordsSample()} sample />
        </>
      ) : <Served />}
    </div>
  );
}
