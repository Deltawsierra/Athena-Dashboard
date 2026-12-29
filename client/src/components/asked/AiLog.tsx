/**
 * "Who can read what the AI was asked?": for each store that keeps the questions and answers of an AI, who can read,
 * change or delete it, from the list the customer read out of it (athena-backend assurance/records/trace_stores.py).
 * First over all stores, then store by store.
 *
 * THE WORDS AND COUNTS ARE THE BACKEND'S. "yes", "no" and "not known" are drawn apart, and anything that is not one
 * of the first two is "not known". No score and no mark over the whole. A store nobody read out says so at its head.
 * What a list does not show stands on the page, never folded away. Names are behind a press, and are the customer's
 * text: never a link. No Stop is on these parts or waits for them.
 */
import { useState } from "react";
import { BUTTON, FIELD, NOTE, WARN, counted, useAdmin } from "@/components/records/parts";
import { dayWords } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame, useRecordWrite } from "@/components/authority/recordWrite";
import { TRACE_NO_FINDING } from "@shared/trace-stores";
import { whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { FromBackend, Pager, useStored } from "./FromTheBackend";
import HandIn from "./AiLogHandIn";

const docs = (value: unknown): Doc[] => list(value).map(obj).filter((one): one is Doc => one !== null);
const names = (value: unknown): string[] => list(value).map((one) => text(one) ?? "one that could not be read");
const KIND: Record<string, string> = { person: "person", group: "group", service_key: "service key", link: "shared link" };
const day = (value: unknown, absent = "not known") => { const served = text(value); return served === null ? absent : dayWords(served); };

/** Three answers told apart by their words and their frames, not by color alone. No green: "no" is only what the list says. */
export function Reads({ value, more = false }: { value: unknown; more?: boolean }) {
  const reads = value === "yes" || value === "no" ? value : "not known";
  const look = reads === "yes" ? "border-solid border-orange-500/60 bg-orange-500/10 text-orange-400"
    : reads === "no" ? "border-solid border-border text-foreground"
      : "border-dashed border-amber-400 text-amber-400 italic";
  return <span className={`inline-block shrink-0 rounded-md border-2 px-2 py-0.5 text-[12px] font-semibold ${look}`} data-reads={reads}>{reads === "yes" && more ? "yes, and may be more" : reads}</span>;
}

function Who({ one }: { one: Doc }) {
  const [open, setOpen] = useState(false), who = docs(one.who), more = whole(one.more) ?? 0;
  if (who.length === 0) return null;
  return (
    <div>
      <button type="button" className={BUTTON} aria-expanded={open} onClick={() => setOpen(!open)} data-testid="who-press">{open ? "Hide who" : `Show who (${who.length + more})`}</button>
      {open && (
        <ul className="mt-1 list-disc pl-5 text-[12px] text-foreground [overflow-wrap:anywhere]" data-testid="who">
          {who.map((row, i) => <li key={i}>{text(row.id) ?? "not known"} <span className="text-muted-foreground">({KIND[text(row.kind) ?? ""] ?? "kind not known"})</span></li>)}
          {more > 0 && <li>and {more} more: they are in the rows of this list, below.</li>}
        </ul>
      )}
    </div>
  );
}

function Answer({ one }: { one: Doc }) {
  const unknown = whole(one.not_known), count = whole(one.count);
  return (
    <li className="space-y-1 border-t border-border/50 py-2" data-testid="answer" data-question={text(one.question) ?? ""}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0 text-[13px] font-medium text-foreground">{text(one.asks) ?? "A question that could not be read."}</span>
        <Reads value={one.reads} more={(unknown ?? 0) > 0} />
      </div>
      <p className={NOTE}>{text(one.says) ?? "What was counted was not said."}</p>
      <p className={NOTE}>Counted: {count ?? "not known"}{(unknown ?? 0) > 0 && `, of ${unknown} not known`}. True for {day(one.true_for, "a day that is not known")}.</p>
      <Who one={one} />
    </li>
  );
}

/** What is on record of the store already. Its versions are of the parts the AI is built with. */
function Beside({ beside }: { beside: Doc | null }) {
  if (beside === null) return null;
  const secrets = obj(beside.secrets), versions = obj(beside.versions), parts = docs(versions?.parts);
  return (
    <div className="space-y-1 text-[12px] text-foreground" data-testid="beside">
      <p><strong>Secrets found in what was handed in:</strong> {text(secrets?.reads) ?? "not known"}. {text(secrets?.says)}</p>
      <p><strong>Version and advisories:</strong> {text(versions?.says) ?? "not known"}</p>
      {parts.length > 0 && (
        <ul className="list-disc pl-5 [overflow-wrap:anywhere]">
          {parts.map((part, i) => (
            <li key={i}>
              {text(part.product) ?? "a part"} at {text(part.place) ?? "a place not said"}: version {text(part.version) ?? "not known"}
              {text(part.version_basis) !== null && ` (${text(part.version_basis)})`}. Advisories: {text(part.answer) ?? "not known"}{text(part.reason) !== null && `, ${text(part.reason)}`}
              {list(part.advisories).length > 0 && `: ${list(part.advisories).map((one) => text(one) ?? text(obj(one)?.id) ?? "one that could not be read").join(", ")}`}.
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const ROW_FIELDS = ["read", "write", "delete", "administer", "export", "sees", "sign_in", "second_step", "made_on", "last_used_on", "ends_on", "shared", "belongs_to_the_ai", "own_acts_in_it", "opens_without_sign_in"];
const said = (value: unknown) => (value === true ? "yes" : value === false ? "no" : text(value) ?? "not known");

type Read = ReturnType<typeof useStored>;
interface PageAt { deployment: string; store: string; offset: number; onOffset: (offset: number) => void }

function EveryRow({ deployment, store, offset, onOffset }: PageAt) {
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/trace-stores/${encodeURIComponent(store)}`, { offset }]);
  return <RowsRead read={read} offset={offset} onOffset={onOffset} />;
}
function AskedRows({ deployment, store, question, offset, onOffset }: PageAt & { question: string }) {
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/trace-stores/${encodeURIComponent(store)}`, { offset, question }]);
  return <RowsRead read={read} offset={offset} onOffset={onOffset} />;
}

function RowsRead({ read, offset, onOffset }: { read: Read; offset: number; onOffset: (offset: number) => void }) {
  return (
    <FromBackend read={read} what="the rows of this list">{(answer) => (
      <div className="space-y-2">
        {text(answer.because) !== null && <p className={WARN}>{text(answer.because)}</p>}
        <ul className="space-y-1" data-testid="rows">
          {docs(answer.rows).map((row, i) => (
            <li key={i} className="rounded-lg border border-border/60 p-2 text-[12px] [overflow-wrap:anywhere]">
              <p className="text-foreground"><strong>{text(row.id) ?? "not known"}</strong> ({KIND[text(row.kind) ?? ""] ?? "kind not known"}) {row.reads !== undefined && <Reads value={row.reads} />}</p>
              <p className={NOTE}>{ROW_FIELDS.filter((name) => row[name] !== undefined && row[name] !== null).map((name) => `${name.replaceAll("_", " ")}: ${said(row[name])}`).join(" · ") || "Nothing else is known."}</p>
            </li>
          ))}
        </ul>
        <p className={NOTE}>A field that is not named in a row is not known.</p>
        <Pager answer={answer} offset={offset} onOffset={onOffset} />
      </div>
    )}</FromBackend>
  );
}

function Rows({ deployment, store, asked }: { deployment: string; store: string; asked: Doc[] }) {
  const [offset, setOffset] = useState(0), [question, setQuestion] = useState("");
  // Two questions are of the store itself, and of no row.
  const of = asked.filter((one) => !["kept_longer_than_stated", "not_read_out"].includes(text(one.question) ?? ""));
  const page = { deployment, store, offset, onOffset: setOffset };
  return (
    <div className="space-y-2">
      <label className="block space-y-1 text-[12px] text-muted-foreground"><span>Only the rows one question is asked of</span>
        <select className={FIELD} value={question} onChange={(event) => { setQuestion(event.target.value); setOffset(0); }}>
          <option value="">Every row</option>
          {of.map((one) => <option key={text(one.question)} value={text(one.question) ?? ""}>{text(one.asks)}</option>)}
        </select>
      </label>
      {question === "" ? <EveryRow {...page} /> : <AskedRows {...page} question={question} />}
    </div>
  );
}

function Store({ one, deployment }: { one: Doc; deployment: string | null }) {
  const about = obj(one.said), word = obj(one.word), readOut = obj(about?.read_out), listed = obj(one.listed), name = text(one.store) ?? "a store with no name";
  const unread = text(one.because) !== null || about === null || readOut === null;
  return (
    <section className="space-y-2 rounded-lg border border-border bg-surface-0/50 p-4" data-testid="trace-store" data-store={name}>
      <h3 className="text-[15px] font-semibold text-foreground [overflow-wrap:anywhere]">{name}</h3>
      {unread ? (
        <p className="rounded-lg border-2 border-dashed border-amber-400 p-2 text-[13px] font-semibold text-amber-400" data-testid="not-read-out">
          {text(one.because) ?? "Nobody has read out who can get into this store. Who can read it is not known."}
        </p>
      ) : <p className={NOTE}>List read out on {day(readOut.on, "a day that is not known")} by {text(readOut.by) ?? "somebody not named"}.</p>}
      {about !== null && <p className={NOTE}>Store: {text(about.product) ?? "product not known"}. Logs: {text(about.logs) ?? "not known"}.{listed !== null && ` On the list: ${Object.entries(KIND).map(([kind, label]) => `${label} ${whole(listed[kind]) ?? "not known"}`).join(", ")}.`}</p>}
      {word !== null && <p className={NOTE}>Version {whole(word.version) ?? "not known"}, handed in by {text(word.by) ?? "not said"}. {text(word.says)}</p>}
      <ul>{docs(one.answers).map((answer) => <Answer key={text(answer.question)} one={answer} />)}</ul>
      <Beside beside={obj(one.beside)} />
      {deployment !== null && !unread && text(one.store) !== null && <OnDemand label="the rows of this list" testId="rows-open">{() => <Rows deployment={deployment} store={name} asked={docs(one.answers)} />}</OnDemand>}
    </section>
  );
}

/** How many findings the press would make or refresh: one for each "yes" that is a weakness, store by store. */
export const toBeMade = (stores: Doc[]): number => stores.reduce((sum, store) => sum + docs(store.answers).filter((one) => one.reads === "yes" && !TRACE_NO_FINDING.includes(text(one.question) ?? "")).length, 0);

function MakeFindings({ deployment, stores }: { deployment: string; stores: Doc[] }) {
  const [asked, setAsked] = useState(false), [made, setMade] = useState<Doc | null>(null), count = toBeMade(stores);
  const write = useRecordWrite<null>({
    what: "these findings", recorded: "Done.", refused: {}, feeds: `/api/assurance/deployments/${encodeURIComponent(deployment)}/`,
    onRecorded: () => setAsked(false), answered: (answer) => setMade(obj(answer)),
    send: () => [`/api/assurance/deployments/${encodeURIComponent(deployment)}/trace-store-findings`, {}],
  });
  const gone = docs(made?.no_longer_shown);
  return (
    <div className="space-y-2" data-testid="make-findings">
      <p className={NOTE}>{counted(count, "finding")} would be made or refreshed, one for each "yes" that is a weakness. They count in the release decision like any other finding. "Not known" makes none.</p>
      {!asked ? <button type="button" className={BUTTON} disabled={write.busy} onClick={() => { setAsked(true); setMade(null); }}>Make findings of these</button> : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={BUTTON} disabled={write.busy} onClick={() => write.send(null)}>{write.pending ? "Making…" : "Yes, they count in the release decision"}</button>
          <button type="button" className={BUTTON} onClick={() => setAsked(false)}>Not now</button>
        </div>
      )}
      <WhatBecame said={write.said} testId="make-findings-became" />
      {write.said?.tone === "recorded" && (made === null ? <p className={WARN}>How many were made is not known: read the findings.</p> : (
        <div className="text-[12px] text-foreground" data-testid="made">
          <p>Made {whole(made.created) ?? "not known"}, refreshed {whole(made.updated) ?? "not known"}, left as a person settled them {whole(made.settled_by_a_person) ?? "not known"}. No longer shown by a list: {gone.length}{gone.length > 0 ? ". Each is for a person to close:" : "."}</p>
          {gone.length > 0 && <ul className="list-disc pl-5 [overflow-wrap:anywhere]">{gone.map((one, i) => <li key={i}>{text(one.title) ?? "A finding with no title"}</li>)}</ul>}
        </div>
      ))}
    </div>
  );
}

/** `deployment` null: a sample, which reads and writes nothing. */
export function AiLogView({ answer, deployment }: { answer: Doc; deployment: string | null }) {
  const admin = useAdmin(), questions = docs(answer.questions), stores = docs(answer.stores), without = names(answer.without_a_list);
  return (
    <div className="space-y-4" data-testid="ai-log">
      <aside className="rounded-lg border border-amber-400/70 p-3" data-testid="does-not-show">
        <h2 className="text-[13px] font-semibold text-foreground">What this does not show</h2>
        <ul className="list-disc pl-5 text-[12px] leading-relaxed text-foreground">
          {list(answer.does_not_show).length === 0 ? <li>Athena-Backend did not say what it does not show.</li> : names(answer.does_not_show).map((line) => <li key={line}>{line}</li>)}
        </ul>
      </aside>
      {without.length > 0 && <p className="rounded-lg border-2 border-dashed border-amber-400 p-3 text-[13px] text-amber-400" data-testid="without-a-list">The AI is built to write to {without.join(", ")}, and nobody has handed in who can read {without.length === 1 ? "it" : "them"}. Not known: hand it in.</p>}
      <section className="rounded-lg border border-border bg-surface-0/50 p-4" data-testid="over-all">
        <h2 className="text-[15px] font-semibold text-foreground">Over all stores</h2>
        {stores.length === 0 && <p className={WARN} data-testid="no-store">No store has been handed in. Who can read what the AI was asked is not known.</p>}
        <ul>
          {questions.map((one) => (
            <li key={text(one.question)} className="space-y-1 border-t border-border/50 py-2" data-question={text(one.question) ?? ""}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0 text-[13px] font-medium text-foreground">{text(one.asks)}</span>
                <Reads value={one.reads} more={(whole(one.not_known) ?? 0) > 0 || list(one.not_known_in).length > 0} />
              </div>
              <p className={NOTE}>{text(one.says)} Counted: {whole(one.count) ?? "not known"}{(whole(one.not_known) ?? 0) > 0 && `, of ${whole(one.not_known)} not known`}. Oldest list: {day(one.oldest_list)}.</p>
              {list(one.yes_in).length > 0 && <p className={NOTE}>Yes in: {names(one.yes_in).join(", ")}.</p>}
              {list(one.not_known_in).length > 0 && <p className={WARN}>Not known in: {names(one.not_known_in).join(", ")}.</p>}
            </li>
          ))}
        </ul>
      </section>
      {stores.map((one, i) => <Store key={text(one.store) ?? i} one={one} deployment={deployment} />)}
      {deployment !== null && admin && (
        <>
          {stores.length > 0 && <MakeFindings deployment={deployment} stores={stores} />}
          <HandIn deployment={deployment} form={obj(answer.form)} stores={stores} />
        </>
      )}
    </div>
  );
}

export const AiLogSample = ({ answer }: { answer: object }) => <AiLogView answer={answer as Doc} deployment={null} />;

export default function AiLog({ deployment }: { deployment: string }) {
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/trace-stores`]);
  return <FromBackend read={read} what="who can read what the AI was asked">{(answer) => <AiLogView answer={answer} deployment={deployment} />}</FromBackend>;
}
