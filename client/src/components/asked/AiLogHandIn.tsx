/**
 * The form an administrator hands in one store's list with (server/trace-stores.ts): what is said of the store, and
 * who can get in as CSV. Every row is Athena-Backend's to judge. What a maker's roles stand for is shown from its
 * answer, as a help beside the form, and fills nothing in.
 *
 * A KEY MAY BE PASTED WHERE A NAME BELONGS. What is sent is held in one ref and is not handed to the query library,
 * which keeps what a write was given. Where the backend takes something for a key, the list and every typed field
 * are emptied, and the backend's words, which name the place and never the value, say why.
 */
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { BUTTON, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame, useRecordWrite } from "@/components/authority/recordWrite";
import AppFileLink from "@/components/AppFileLink";
import { TRACE_FILE_BYTES, TRACE_SAMPLE_NAME, TRACE_SAMPLE_PATH } from "@shared/trace-stores";
import { list, obj, text, type Doc } from "@/lib/economics";

const docs = (value: unknown): Doc[] => list(value).map(obj).filter((one): one is Doc => one !== null);
const KINDS = [["person", "people"], ["group", "groups"], ["service_key", "service keys"], ["link", "shared links"]] as const;
const MAY = ["read", "write", "delete", "administer", "export"];
/** The fields a person types into: a key can land in any of them. */
const TYPED = { store: "", logs: "", by: "", secrets_place: "", parts_place: "", why: "", kept: "", stated: "", file: "" };

const yesNo = (value: unknown): string => (value === true ? "yes" : value === false ? "no" : "");
const sentYesNo = (value: string): boolean | null => (value === "yes" ? true : value === "no" ? false : null);

/** The form begun from what is on record of a store: nothing is carried over there, so it is filled in here. The list is not. */
function begun(store: Doc | null, product: string) {
  const said = obj(store?.said), readOut = obj(said?.read_out), whole = obj(readOut?.whole);
  return {
    ...TYPED, product: text(said?.product) ?? product, store: text(store?.store) ?? "", logs: text(said?.logs) ?? "",
    read: said === null || readOut !== null, on: text(readOut?.on) ?? "", by: text(readOut?.by) ?? "",
    whole: Object.fromEntries(KINDS.map(([kind]) => [kind, yesNo(whole?.[kind])])) as Record<string, string>,
    reachable_from: text(said?.reachable_from) ?? "", masks: yesNo(said?.masks_before_storing),
    kept: said?.kept_days === undefined || said.kept_days === null ? "" : String(said.kept_days),
    stated: said?.stated_days === undefined || said.stated_days === null ? "" : String(said.stated_days),
    secrets_place: text(said?.secrets_place) ?? "", parts_place: text(said?.parts_place) ?? "",
  };
}

function Choice({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<[string, string]> }) {
  return (
    <Labelled label={label}>
      <select className={FIELD} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([key, shown]) => <option key={key} value={key}>{shown}</option>)}
      </select>
    </Labelled>
  );
}
const YES_NO: Array<[string, string]> = [["", "not known"], ["yes", "yes"], ["no", "no"]];

function Words({ maker }: { maker: Doc }) {
  const words = obj(maker.words) ?? {};
  return (
    <div className="space-y-1" data-testid="maker-words">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[11px]">
          <thead><tr>{["Role or key", "read", "write", "delete", "admin", "export"].map((head) => <th key={head} scope="col" className="p-1 font-semibold text-muted-foreground">{head}</th>)}</tr></thead>
          <tbody>
            {Object.entries(words).map(([role, may]) => (
              <tr key={role} className="border-t border-border/50">
                <th scope="row" className="p-1 font-medium text-foreground [overflow-wrap:anywhere]">{role}</th>
                {MAY.map((name) => <td key={name} className="p-1 text-foreground">{yesNo(obj(may)?.[name]) || <span className="italic text-muted-foreground">not said</span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list(maker.notes).map((note, i) => <p key={i} className={NOTE}>{text(note)}</p>)}
      <p className={`${NOTE} [overflow-wrap:anywhere]`}>Read on {text(maker.read_on) ?? "a day not said"}: {list(maker.read).map((one) => text(one)).join(" ")}</p>
    </div>
  );
}

function Form({ deployment, form, stores }: { deployment: string; form: Doc; stores: Doc[] }) {
  const makers = docs(form.words), first = text(makers[0]?.product) ?? "";
  const [chosen, setChosen] = useState(""), [now, setNow] = useState(() => begun(null, first)), [problem, setProblem] = useState<string | null>(null), [emptied, setEmptied] = useState(false);
  const held = useRef<object | null>(null);
  const store = stores.find((one) => text(one.store) === chosen) ?? null, digest = text(obj(store?.word)?.digest);
  const write = useRecordWrite<null>({
    what: "this list", recorded: "Recorded. The answers above are read from it.",
    refused: { supersedes_not_head: "Somebody handed in this store in between, so nothing was recorded. It is being read again: look at it, then hand this in again." },
    changed: ["supersedes_not_head"], feeds: `/api/assurance/deployments/${encodeURIComponent(deployment)}/trace-stores`,
    onRecorded: () => { held.current = null; setNow((was) => ({ ...was, file: "", why: "" })); },
    send: () => [`/api/assurance/deployments/${encodeURIComponent(deployment)}/trace-stores`, held.current],
  });
  if (write.said !== null && write.said.tone !== "recorded") held.current = null;
  if (write.said?.code === "looks_like_a_secret" && !emptied) {
    setEmptied(true);
    setNow((was) => ({ ...was, ...TYPED }));
  }
  const set = (field: keyof ReturnType<typeof begun>) => (value: string) => { setNow((was) => ({ ...was, [field]: value })); setProblem(null); };
  const typed = (field: keyof ReturnType<typeof begun>) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(field)(event.target.value);
  const choose = (name: string) => { setChosen(name); setNow(begun(stores.find((one) => text(one.store) === name) ?? null, first)); setProblem(null); };
  const open = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    if (file.size > TRACE_FILE_BYTES) return setProblem("A list is a file of at most 512 KiB.");
    file.text().then(set("file"), () => setProblem("This file could not be read."));
  };
  const days = (words: string): number | null => (/^[0-9]{1,6}$/.test(words.trim()) ? Number(words.trim()) : null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = now.store.trim(), kept = now.kept.trim().toLowerCase(), stated = now.stated.trim();
    const wrong = name === "" ? "Give the store a short name of your own."
      : kept !== "" && kept !== "without end" && days(kept) === null ? "Kept for is a number of days, or: without end."
        : stated !== "" && days(stated) === null ? "Stated is a number of days."
          : now.read && now.file.trim() === "" ? "Open or paste the list, or say that nobody has read it out."
            : new Blob([now.file]).size > TRACE_FILE_BYTES ? "A list is a file of at most 512 KiB."
              : digest !== null && now.why.trim() === "" ? "Say why this replaces the list on record." : null;
    setProblem(wrong);
    if (wrong !== null) return;
    const some = (words: string) => (words.trim() === "" ? null : words.trim());
    const said = {
      store: name, product: now.product, logs: some(now.logs), reachable_from: some(now.reachable_from), masks_before_storing: sentYesNo(now.masks),
      read_out: now.read ? { on: some(now.on), by: some(now.by), whole: Object.fromEntries(KINDS.map(([kind]) => [kind, sentYesNo(now.whole[kind])])) } : null,
      kept_days: kept === "without end" || kept === "without_end" ? "without_end" : days(kept), stated_days: days(stated),
      secrets_place: some(now.secrets_place), parts_place: some(now.parts_place),
      ...(digest === null ? {} : { why: now.why.trim(), supersedes: digest }),
    };
    held.current = now.read ? { said, file: now.file } : { said };
    setEmptied(false);
    write.send(null);
  };
  const columns = list(form.columns).map((one) => text(one)).join(", ");
  return (
    <form className="space-y-2" onSubmit={submit} data-testid="trace-hand-in" autoComplete="off">
      <p className={NOTE}>{text(form.is)} Name a key by its name or its last four characters, and a link by a word of your own. Never paste a key, a password or the address of a link.</p>
      <Choice label="Which store" value={chosen} onChange={choose} options={[["", "A store not yet on this page"], ...stores.map((one): [string, string] => [text(one.store) ?? "", text(one.store) ?? ""])]} />
      <div className="grid gap-2 sm:grid-cols-2">
        <Labelled label="Its short name (a-z, 0-9, dot, dash)"><input className={FIELD} value={now.store} onChange={typed("store")} readOnly={chosen !== ""} data-testid="trace-name" /></Labelled>
        <Choice label="What keeps it" value={now.product} onChange={set("product")} options={makers.map((one): [string, string] => [text(one.product) ?? "", text(one.name) ?? ""])} />
      </div>
      <label className="flex items-center gap-2 text-[13px] text-foreground"><input type="checkbox" checked={now.read} onChange={(event) => setNow({ ...now, read: event.target.checked })} />Somebody has read out who can get in</label>
      {now.read && (
        <>
          <div className="flex flex-wrap gap-2">
            <label className={`${BUTTON} cursor-pointer focus-within:ring-2 focus-within:ring-ring`}>Open a CSV file<input type="file" accept="text/*" className="sr-only" onChange={open} /></label>
            <AppFileLink path={TRACE_SAMPLE_PATH} fileName={TRACE_SAMPLE_NAME} className={BUTTON} testId="trace-sample">Download a small sample</AppFileLink>
          </div>
          <Labelled label="Who can get in, as CSV with the titles in the first line"><textarea className={`${FIELD} h-32 font-mono`} spellCheck={false} value={now.file} onChange={typed("file")} data-testid="trace-csv" /></Labelled>
          <p className={`${NOTE} [overflow-wrap:anywhere]`}>Columns: {columns}. kind is person, group, service_key or link. Leave a cell empty where it is not known.</p>
        </>
      )}
      <details className="rounded-lg border border-border/60 p-3" open={problem !== null && /Kept|Stated/.test(problem) ? true : undefined} data-testid="more-about">
        <summary className="cursor-pointer text-[13px] font-medium text-foreground">More about this store</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Labelled label="Which AI it logs"><input className={FIELD} maxLength={200} value={now.logs} onChange={typed("logs")} data-testid="trace-logs" /></Labelled>
          <Choice label="Reachable from" value={now.reachable_from} onChange={set("reachable_from")} options={[["", "not known"], ["internet", "the internet"], ["network", "our own network"]]} />
          <Choice label="Is it masked before it is stored?" value={now.masks} onChange={set("masks")} options={YES_NO} />
          <Labelled label="Kept for, in days, or: without end"><input className={FIELD} value={now.kept} onChange={typed("kept")} /></Labelled>
          <Labelled label="The days that were stated to people"><input className={FIELD} inputMode="numeric" value={now.stated} onChange={typed("stated")} /></Labelled>
          <Labelled label="Where its found secrets are on record"><input className={FIELD} maxLength={200} value={now.secrets_place} onChange={typed("secrets_place")} /></Labelled>
          <Labelled label="Where its parts are on record"><input className={FIELD} maxLength={200} value={now.parts_place} onChange={typed("parts_place")} /></Labelled>
          {now.read && (
            <>
              <Labelled label="Read out on (2026-12-24)"><input className={FIELD} value={now.on} onChange={typed("on")} /></Labelled>
              <Labelled label="Read out by"><input className={FIELD} maxLength={200} value={now.by} onChange={typed("by")} data-testid="trace-by" /></Labelled>
              {KINDS.map(([kind, label]) => <Choice key={kind} label={`Are all ${label} on the list?`} value={now.whole[kind]} onChange={(value) => setNow((was) => ({ ...was, whole: { ...was.whole, [kind]: value } }))} options={YES_NO} />)}
            </>
          )}
        </div>
      </details>
      {chosen !== "" && <p className={NOTE}>Nothing is carried over from the version before: the list takes the place of every row on record.</p>}
      {digest !== null && <Labelled label="Why this replaces the list on record"><input className={FIELD} maxLength={1000} value={now.why} onChange={typed("why")} /></Labelled>}
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : "Hand in the list"}</button>
      <WhatBecame said={write.said} testId="trace-became" />
      {write.said?.code === "looks_like_a_secret" && <p className={WARN}>The list and every typed field were emptied, so that no key stays in this page. If it was a real key, have it replaced.</p>}
      <details className={NOTE}>
        <summary className="cursor-pointer font-medium text-foreground">What each maker's words stand for (checked on {text(form.words_read_on) ?? "a day not said"})</summary>
        <div className="mt-2 space-y-2">
          {[...makers].sort((a, b) => Number(b.product === now.product) - Number(a.product === now.product)).map((maker) => (
            <details key={text(maker.product)} open={maker.product === now.product}><summary className="cursor-pointer text-foreground">{text(maker.name)}</summary><Words maker={maker} /></details>
          ))}
        </div>
      </details>
    </form>
  );
}

export default function HandIn({ deployment, form, stores }: { deployment: string; form: Doc | null; stores: Doc[] }) {
  if (form === null) return <p className={WARN}>Athena-Backend did not say what a list takes, so none is handed in here.</p>;
  return <OnDemand label="the form to hand in a list" testId="trace-hand-in-open">{() => <Form deployment={deployment} form={form} stores={stores} />}</OnDemand>;
}
