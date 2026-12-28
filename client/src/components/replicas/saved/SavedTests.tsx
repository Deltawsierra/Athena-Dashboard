/**
 * The tests that were kept, the one with the newest result first, and bringing one in as a file.
 * What came of the last run is read for the rows on the screen alone; a row whose run is not over
 * has its stop. Those put aside stand behind a switch.
 */
import { useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { FileUp, Search } from "lucide-react";
import { NotInHand, served } from "@/components/authority/parts";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { momentWords } from "@/lib/timeWords";
import { REPLICA_ID } from "@shared/replicas";
import { Panel, StopReplica, TD, TH, Word } from "../parts";
import { FIELD, Hint, LABEL, Whom } from "./Fields";
import { BY_HAND, FINISHED, bringIn, goingOf, isOlderService, notCome, outcomeWords, productWords, savedChanged, whenWords, whomWords, type ForWhom, type Results, type SavedRow } from "./model";
import { ByHandMark } from "./ResultParts";
import SavedTestPage from "./SavedTestPage";

const AT_ONCE = 25;
/** What a request to this console may hold is 100 KB (server/app.ts); the service takes a test of at most 40 KB. */
const LARGEST_FILE = 90 * 1024;

function LastRun({ row }: { row: SavedRow }) {
  const read = useQuery<Results>({
    queryKey: [`/api/replicas/saved/${row.id}/results`, { limit: 5 }], staleTime: 10_000,
    refetchInterval: (query) => (query.state.data?.results.some(goingOf) ? 2_000 : false),
  });
  const last = read.data?.results[0];
  const newest = row.newest_result;
  const finished = read.data?.results.find((one) => one.ended === FINISHED);
  return (
    <div className="space-y-1">
      {last && goingOf(last) ? <span className="flex flex-wrap items-center gap-2"><Word>{last.state ?? "running"}</Word><StopReplica id={last.id} name={`the run of ${row.name}`} /></span>
        : last && last.ended !== FINISHED ? <span className="block text-foreground">The last run: {last.ended ?? "not known"}.</span> : null}
      {newest === null ? !last && <span className="text-muted-foreground">{read.data ? "Never run" : "No result yet"}</span> : (
        <>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium text-foreground">{productWords(newest.product)}</span>{newest.how === BY_HAND && <ByHandMark />}</span>
          {finished?.same_copy === false && <span className="block font-medium text-sev-high">Not the same copy as the first.</span>}
          {finished && <span className="block leading-snug text-foreground">{outcomeWords(finished)}</span>}
          <span className="block text-xs text-muted-foreground">{finished ? whenWords(finished) : newest.ended_at ? momentWords(newest.ended_at) : "at a time that is not known"}</span>
        </>
      )}
    </div>
  );
}

function BringIn({ onDone }: { onDone: () => void }) {
  const [, go] = useLocation();
  const [file, setFile] = useState<{ name: string; holds: unknown } | string | null>(null);
  const [whom, setWhom] = useState<{ for_whom: ForWhom | ""; label: string }>({ for_whom: "", label: "" });
  const bring = useMutation({
    mutationFn: () => bringIn({ file: (file as { holds: unknown }).holds, for_whom: whom.for_whom as ForWhom, label: whom.label.trim() }),
    onSuccess: (test) => { savedChanged(); go(`/replicas/saved/${test.id}`); },
  });
  const choose = async (chosen: File | undefined) => {
    bring.reset();
    if (chosen === undefined) return setFile(null);
    if (chosen.size > LARGEST_FILE) return setFile("This file is larger than 90 KB, and no saved test is. It was not read.");
    try {
      setFile({ name: chosen.name, holds: JSON.parse(await chosen.text()) });
    } catch {
      setFile("This file could not be read as JSON, so it is no saved test.");
    }
  };
  return (
    <Panel title="Bring in a saved test" about="A file that &quot;Take along as a file&quot; made. It is kept as a new test without results, and nothing is built." testId="bring-in">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); bring.mutate(); }}>
        <label className={LABEL}>The file
          <input type="file" accept=".json,application/json" onChange={(e) => { void choose(e.target.files?.[0]); }} data-testid="input-file"
            className="mt-1.5 block w-full text-sm font-normal text-foreground file:mr-3 file:min-h-10 file:rounded-md file:border file:border-solid file:border-border file:bg-background file:px-3 file:text-sm file:text-foreground" />
          {typeof file === "string" && <span role="alert" className="mt-1.5 block font-normal text-sev-high">{file}</span>}
        </label>
        <Whom whom={whom.for_whom} label={whom.label} onChange={(part) => setWhom((held) => ({ ...held, ...part }))} />
        {bring.isError && <p role="alert" className="text-sm text-sev-high" data-testid="not-brought-in">Not brought in: {errorMessage(bring.error)}</p>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={file === null || typeof file === "string" || whom.for_whom === "" || bring.isPending} data-testid="button-confirm-bring-in">Bring it in</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Not now</Button>
        </div>
      </form>
    </Panel>
  );
}

function List({ mayBuild }: { mayBuild: boolean }) {
  const [sought, setSought] = useState("");
  const [aside, setAside] = useState(false);
  const [many, setMany] = useState(AT_ONCE);
  const [bringing, setBringing] = useState(false);
  const field = useId();
  const words = sought.trim();
  const list = useQuery<{ count: number; there_are: number; saved: SavedRow[] }>({
    queryKey: ["/api/replicas/saved", { sort: "newest_result", limit: 100, aside: aside ? "yes" : "no" }], refetchInterval: 15_000,
  });
  // The service gives a hundred at most. Beyond them it is asked by name; a client is sought among the hundred.
  const cut = list.data !== undefined && list.data.there_are > list.data.count;
  const named = useQuery<{ saved: SavedRow[] }>({
    queryKey: ["/api/replicas/saved", { sort: "newest_result", limit: 100, aside: aside ? "yes" : "no", name: words }], enabled: cut && words !== "", staleTime: 10_000,
  });
  if (isOlderService(list.error)) return <p className="text-sm text-foreground" data-testid="older-service">{errorMessage(list.error)}</p>;
  if (list.data === undefined) return <NotInHand source={served(list)} what="the saved tests" />;
  const has = (text: string) => text.toLowerCase().includes(words.toLowerCase());
  const known = list.data.saved.filter((row) => has(row.name) || has(whomWords(row)));
  const rows = [...known, ...(cut && words !== "" ? named.data?.saved ?? [] : []).filter((row) => !known.some((one) => one.id === row.id))];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="relative w-full sm:w-80">
          <label htmlFor={field} className="sr-only">Search by name or client</label>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input id={field} type="search" className={cn(FIELD, "pl-9")} value={sought} onChange={(e) => setSought(e.target.value)} placeholder="Name or client" data-testid="input-search-saved" />
        </div>
        <label className="flex items-center gap-2.5 text-sm text-foreground">
          <Switch checked={aside} onCheckedChange={(on) => { setAside(on); setMany(AT_ONCE); }} data-testid="switch-aside" />Those put aside
        </label>
        {mayBuild && <Button variant="outline" className="sm:ml-auto" aria-expanded={bringing} onClick={() => setBringing(!bringing)} data-testid="button-bring-in"><FileUp aria-hidden="true" />Bring in a file</Button>}
      </div>
      {bringing && <BringIn onDone={() => setBringing(false)} />}
      {list.isError && <p role="status" className="text-sm text-muted-foreground">{notCome(list.error, "the list again")} What is shown is from the last reading.</p>}
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center" data-testid="no-saved-tests">
          <p className="text-base font-medium text-foreground">{words !== "" ? "No saved test has these words in its name or its client" : aside ? "None is put aside" : "No test has been saved yet"}</p>
          {words === "" && !aside && <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">A saved test keeps how a copy is built and what is run on it, so that a later version of a product can be held against today&apos;s.{mayBuild ? " Save one under \"New replica\", or on the page of a replica." : ""}</p>}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-card-border/60 bg-card/50 shadow-sm">
          <table className="w-full" data-testid="saved-list">
            <caption className="sr-only">Saved tests, the one with the newest result first</caption>
            <thead className="border-b border-border">
              <tr><th scope="col" className={TH}>Name</th><th scope="col" className={cn(TH, "hidden md:table-cell")}>For</th><th scope="col" className={TH}>Last run</th><th scope="col" className={cn(TH, "hidden text-right md:table-cell")}>Results</th></tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.slice(0, many).map((row) => (
                <tr key={row.id} className="hover:bg-surface-1/40" data-testid={`saved-${row.id}`}>
                  <td className={cn(TD, "w-[42%] md:w-[32%]")}>
                    <Link href={`/replicas/saved/${encodeURIComponent(row.id)}`} className="break-words font-medium text-foreground underline-offset-4 hover:text-primary hover:underline">{row.name}</Link>
                    <span className="mt-1 block break-words text-xs text-muted-foreground md:hidden">{whomWords(row)}</span>
                    {row.version > 1 && <span className="mt-0.5 block text-xs text-muted-foreground">Version {row.version}</span>}
                  </td>
                  <td className={cn(TD, "hidden break-words md:table-cell md:w-[22%]")}>{whomWords(row)}</td>
                  <td className={TD}><LastRun row={row} /></td>
                  <td className={cn(TD, "hidden text-right tabular-nums md:table-cell")}>{row.results}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > many && <Button variant="outline" onClick={() => setMany(many + AT_ONCE)}>Show more: {rows.length - many} are left</Button>}
      {cut && <Hint>The {list.data.count} with the newest results of {list.data.there_are} are read. A name is sought among all of them, a client among these {list.data.count}.</Hint>}
    </div>
  );
}

export default function SavedTests({ mayBuild }: { mayBuild: boolean }) {
  const { part } = useParams<{ part?: string }>();
  if (part === undefined) return <List mayBuild={mayBuild} />;
  return REPLICA_ID.test(part) ? <SavedTestPage key={part} id={part} mayBuild={mayBuild} /> : <p className="text-sm text-foreground">There is no saved test of that name.</p>;
}
