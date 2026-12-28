/** What else can be done with a saved test: change it, copy it for somebody else, take it along as a file, put it aside, delete it. Deleting asks one question, which names the test and says that its results go too. */
import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Archive, ArchiveRestore, Copy, Download, Pencil, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { Panel, replicasChanged } from "../parts";
import Fields, { FIELD, Hint, LABEL, Whom } from "./Fields";
import { changeTest, contentOf, copyTest, deleteTest, draftOf, fileOf, putAside, savedChanged, saveText, type Content, type Deleted, type ForWhom, type SavedTest } from "./model";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The parts that differ, each whole. A part that a blind test holds back is never sent. */
function changesOf(test: SavedTest, next: Omit<Content, "build">): Partial<Content> {
  const before = contentOf(draftOf(test));
  const changes: Partial<Content> = {};
  for (const name of ["name", "note", "for_whom", "label", "test", "limits"] as const) {
    if (name === "test" && test.hidden.length > 0 && test.test.kind !== "day") continue;
    const was = typeof before === "string" ? undefined : before[name];
    if (!same(was, next[name])) Object.assign(changes, { [name]: next[name] });
  }
  return changes;
}

function Change({ test, onDone }: { test: SavedTest; onDone: () => void }) {
  const heldBack = test.hidden.length > 0 && test.test.kind !== "day";
  const [draft, setDraft] = useState(() => draftOf(test));
  const [why, setWhy] = useState("");
  const next = contentOf(heldBack ? { ...draft, kind: "outside" } : draft);
  const changes = typeof next === "string" ? {} : changesOf(test, next);
  const save = useMutation({ mutationFn: () => changeTest(test.id, changes, why), onSuccess: () => { savedChanged(test.id); onDone(); } });
  const nothing = Object.keys(changes).length === 0;
  return (
    <form className="space-y-4 border-t border-border/60 pt-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} data-testid="change-test">
      <p className="text-sm leading-relaxed text-foreground">A change makes a new version. The old one stays with its results, and results of two versions are not compared.</p>
      <Fields draft={draft} heldBack={heldBack} onChange={(part) => setDraft((held) => ({ ...held, ...part }))} />
      <label className={LABEL}>Why<input className={cn(FIELD, "mt-1.5")} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="May stay empty" /></label>
      {save.isError && <p role="alert" className="text-sm text-sev-high">Not known to be changed: {errorMessage(save.error)}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={typeof next === "string" || nothing || save.isPending}>Keep as version {Math.max(...test.versions.map((one) => one.version)) + 1}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Leave it as it is</Button>
        <p role="status" className="text-sm text-muted-foreground">{typeof next === "string" ? next : nothing ? "Nothing differs yet." : ""}</p>
      </div>
    </form>
  );
}

function CopyFor({ test, onDone }: { test: SavedTest; onDone: () => void }) {
  const [, go] = useLocation();
  const [whom, setWhom] = useState<{ for_whom: ForWhom | ""; label: string }>({ for_whom: "", label: "" });
  const [name, setName] = useState(test.name);
  const copy = useMutation({
    mutationFn: () => copyTest(test.id, { for_whom: whom.for_whom as ForWhom, label: whom.label.trim(), name: name.trim(), version: test.version }),
    onSuccess: (made) => { savedChanged(); onDone(); go(`/replicas/saved/${made.id}`); },
  });
  return (
    <form className="space-y-4 border-t border-border/60 pt-5" onSubmit={(e) => { e.preventDefault(); copy.mutate(); }} data-testid="copy-test">
      <p className="text-sm leading-relaxed text-foreground">The copy holds the same test, and none of the results and notes.</p>
      <Whom whom={whom.for_whom} label={whom.label} onChange={(part) => setWhom((held) => ({ ...held, ...part }))} />
      <label className={LABEL}>Name<input className={cn(FIELD, "mt-1.5")} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
      {copy.isError && <p role="alert" className="text-sm text-sev-high">Not known to be copied: {errorMessage(copy.error)}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={whom.for_whom === "" || name.trim() === "" || copy.isPending} data-testid="button-confirm-copy">Copy it</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Not now</Button>
      </div>
    </form>
  );
}

function Delete({ test, onDeleted }: { test: SavedTest; onDeleted: (gone: Deleted) => void }) {
  const [why, setWhy] = useState("");
  const field = useId();
  const take = useMutation({ mutationFn: () => deleteTest(test.id, why.trim()), onSuccess: (gone) => { onDeleted(gone); savedChanged(); replicasChanged(); } });
  return (
    <>
      <AlertDialog>
        <AlertDialogTrigger asChild><Button variant="outline" disabled={take.isPending} data-testid="button-delete-test"><Trash2 aria-hidden="true" />{take.isPending ? "Deleting" : "Delete"}</Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">Delete &quot;{test.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              Its {test.results === 1 ? "1 result goes" : `${test.results} results go`} with it, and all its versions. No press brings them back. Who deleted it, when and why is kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label htmlFor={field} className={LABEL}>Why?<input id={field} className={cn(FIELD, "mt-1.5")} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} data-testid="input-delete-why" /></label>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction disabled={why.trim() === ""} onClick={() => take.mutate()} data-testid="button-confirm-delete">Delete it and its results</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {take.isError && <p role="alert" className="w-full text-sm text-sev-high">Not known to be deleted: {errorMessage(take.error)}</p>}
    </>
  );
}

export default function Manage({ test, onDeleted }: { test: SavedTest; onDeleted: (gone: Deleted) => void }) {
  const [open, setOpen] = useState<"change" | "copy" | null>(null);
  const aside = useMutation({ mutationFn: () => putAside(test.id, test.aside === null), onSuccess: () => savedChanged(test.id) });
  const along = useMutation({
    mutationFn: () => fileOf(test.id, test.version),
    onSuccess: (file) => saveText(`${JSON.stringify(file, null, 2)}\n`, `${test.name}.json`, "application/json"),
  });
  const blind = test.build.blind === true;
  const newest = test.version === Math.max(...test.versions.map((one) => one.version));
  return (
    <Panel title="Change, copy, put away" testId="manage">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {newest && <Button variant="outline" aria-expanded={open === "change"} onClick={() => setOpen(open === "change" ? null : "change")} data-testid="button-change"><Pencil aria-hidden="true" />Change it</Button>}
          <Button variant="outline" aria-expanded={open === "copy"} onClick={() => setOpen(open === "copy" ? null : "copy")} data-testid="button-copy"><Copy aria-hidden="true" />Copy for somebody else</Button>
          <Button variant="outline" disabled={blind || along.isPending} onClick={() => along.mutate()} data-testid="button-take-along"><Download aria-hidden="true" />Take along as a file</Button>
          <Button variant="outline" disabled={aside.isPending} onClick={() => aside.mutate()} data-testid="button-aside">
            {test.aside === null ? <><Archive aria-hidden="true" />Put aside</> : <><ArchiveRestore aria-hidden="true" />Take it back into the list</>}
          </Button>
          {test.why_not_delete === null && <Delete test={test} onDeleted={onDeleted} />}
        </div>
        <Hint>{blind ? "A file of a blind test would say what is planted, so there is none. " : "The file holds the name and the test, and neither results, notes nor whom it is for. "}{test.why_not_delete ?? ""}</Hint>
        {along.isError && <p role="alert" className="text-sm text-sev-high">No file was made: {errorMessage(along.error)}</p>}
        {aside.isError && <p role="alert" className="text-sm text-sev-high">Not known to be done: {errorMessage(aside.error)}</p>}
        {open === "change" && newest && <Change key={test.version} test={test} onDone={() => setOpen(null)} />}
        {open === "copy" && <CopyFor test={test} onDone={() => setOpen(null)} />}
      </div>
    </Panel>
  );
}
