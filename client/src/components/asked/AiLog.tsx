/**
 * "Who can read what the AI was asked?": for each store that keeps the questions and answers of an AI, who can read,
 * change or delete it, from the list the customer read out of it (athena-backend assurance/records/trace_stores.py).
 * First a table over all stores, a row for each question (on a narrow screen, a block for each store), then the
 * stores, closed until pressed. A store nobody read out is one cell over its column.
 *
 * THE WORDS AND COUNTS ARE THE BACKEND'S. "yes", "no" and "not known" are drawn apart, and anything that is not one
 * of the first two is "not known". No score and no mark over the whole. A word of the backend's that is no word is
 * written as one, and one this page does not know stays as it came.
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
const KIND: Record<string, string> = { person: "person", group: "group", service_key: "service key", link: "shared link" }; // pragma: allowlist secret (a word for the page)
/** The backend's words that are no words. One this page does not know stays as it came. */
const WORDS: Record<string, string> = {
  langfuse: "Langfuse", langsmith: "LangSmith", phoenix: "Arize Phoenix", helicone: "Helicone", grafana_tempo: "Grafana with Tempo",
  datadog: "Datadog", own_database: "a table of their own",
  not_looked: "nobody looked yet", not_affected: "not affected", waiting: "it waits to be checked", reading_old: "the last check is over a week old",
  locked: "from a lock file", single_sign_on: "single sign-on", everything: "everything", part: "a part", without_end: "without end",
};
const word = (value: unknown): string | null => { const served = text(value); return served === null ? null : WORDS[served] ?? served; };

/** Each question in a few words, for the table. One this page does not know is asked in full. */
const SHORT: Record<string, string> = {
  reads_everything: "Reads everything", reads_and_has_not: "Has not used it for 90 days", keys_shared: "Key used by more than one",
  keys_old: "Key older than a year", keys_without_an_end: "Key without an end", links_open_to_anybody: "Link opens without sign-in",
  ai_reads_its_own_log: "The AI reads its own log", ai_deletes_its_own_log: "The AI deletes its own log",
  deletes_what_proves_their_own_acts: "Can delete proof of their own acts", kept_longer_than_stated: "Kept longer than stated",
  not_read_out: "Not read out for 90 days",
};
const short = (one: Doc) => SHORT[text(one.question) ?? ""] ?? text(one.asks) ?? "A question that could not be read";
/** Asked of the store itself, so there is nobody to count. */
const OF_THE_STORE = ["kept_longer_than_stated", "not_read_out"];
const readsAs = (value: unknown): "yes" | "no" | "not known" => (value === "yes" || value === "no" ? value : "not known");
const unreadOf = (store: Doc) => text(store.because) !== null || obj(obj(store.said)?.read_out) === null;
const UNREAD = "Nobody has read this out";
/** "yes 5 of 6", with "or more" where some are not known. */
function inShort(one: Doc): string {
  const reads = readsAs(one.reads), count = whole(one.count), of = whole(one.of);
  if (reads !== "yes" || OF_THE_STORE.includes(text(one.question) ?? "")) return reads;
  return `yes ${count ?? "?"} of ${of ?? "?"}${(whole(one.not_known) ?? 0) > 0 ? " or more" : ""}`;
}

const day = (value: unknown, absent = "not known") => { const served = text(value); return served === null ? absent : dayWords(served); };

/** Three answers told apart by their words and their frames, not by color alone. No green: "no" is only what the list says. */
export function Reads({ value, shown }: { value: unknown; shown?: string }) {
  const reads = readsAs(value);
  const look = reads === "yes" ? "border-solid border-orange-500/60 bg-orange-500/10 text-orange-400"
    : reads === "no" ? "border-solid border-border text-foreground"
      : "border-dashed border-amber-400 text-amber-400 italic";
  return <span className={`inline-block shrink-0 rounded-md border-2 px-2 py-0.5 text-[12px] font-semibold ${look}`} data-reads={reads}>{shown ?? reads}</span>;
}

function Who({ one, shown = false }: { one: Doc; shown?: boolean }) {
  const [open, setOpen] = useState(shown), who = docs(one.who), more = whole(one.more) ?? 0;
  if (who.length === 0) return null;
  return (
    <div>
      {!shown && <button type="button" className={BUTTON} aria-expanded={open} onClick={() => setOpen(!open)} data-testid="who-press">{open ? "Hide who" : `Show who (${who.length + more})`}</button>}
      {open && (
        <ul className="mt-1 list-disc pl-5 text-[12px] text-foreground [overflow-wrap:anywhere]" data-testid="who">
          {who.map((row, i) => <li key={i}>{text(row.id) ?? "not known"} <span className="text-muted-foreground">({KIND[text(row.kind) ?? ""] ?? "kind not known"})</span></li>)}
          {more > 0 && <li>and {more} more: they are in the rows of this list, below.</li>}
        </ul>
      )}
    </div>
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
              {word(part.version_basis) !== null && ` (${word(part.version_basis)})`}. Advisories: {word(part.answer) ?? "not known"}{word(part.reason) !== null && `, ${word(part.reason)}`}
              {list(part.advisories).length > 0 && `: ${list(part.advisories).map((one) => text(one) ?? text(obj(one)?.id) ?? "one that could not be read").join(", ")}`}.
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const ROW_FIELDS = ["read", "write", "delete", "administer", "export", "sees", "sign_in", "second_step", "made_on", "last_used_on", "ends_on", "shared", "belongs_to_the_ai", "own_acts_in_it", "opens_without_sign_in"];
const said = (value: unknown) => (value === true ? "yes" : value === false ? "no" : word(value) ?? "not known");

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

/** "3 people, 1 group, 2 keys, 2 links on the list", leaving out what there is none of. */
function onTheList(listed: Doc | null): string {
  if (listed === null) return "How many are on the list is not known.";
  const parts = [["person", "person", "people"], ["group", "group", "groups"], ["service_key", "key", "keys"], ["link", "link", "links"]].flatMap(([kind, one, more]) => {
    const n = whole(listed[kind]);
    return n === 0 ? [] : [n === null ? `${more} not known` : counted(n, one, more)];
  });
  return parts.length === 0 ? "Nobody is on the list." : `${parts.join(", ")} on the list.`;
}

function Store({ one, deployment }: { one: Doc; deployment: string | null }) {
  const [open, setOpen] = useState(false);
  const about = obj(one.said), record = obj(one.word), readOut = obj(about?.read_out), name = text(one.store) ?? "a store with no name";
  const unread = unreadOf(one), answers = docs(one.answers);
  const of = (reads: string) => answers.filter((answer) => readsAs(answer.reads) === reads);
  const yes = of("yes"), unknown = of("not known"), no = of("no");
  const tally = [[yes, "yes"], [unknown, "not known"], [no, "no"]].flatMap(([some, label]) => ((some as Doc[]).length === 0 ? [] : [`${(some as Doc[]).length} ${label}`])).join(", ");
  return (
    <section className="rounded-lg border border-border bg-surface-0/50" data-testid="trace-store" data-store={name}>
      <h3>
        <button type="button" className="w-full space-y-0.5 p-3 text-left [overflow-wrap:anywhere]" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="store-press">
          <span className="block text-[15px] font-semibold text-foreground">{open ? "\u25BE" : "\u25B8"} {name}</span>
          <span className={`block ${NOTE}`}>{word(about?.product) ?? "what keeps it is not known"} · logs {text(about?.logs) ?? "not known"}{!unread && <> · read out {day(readOut?.on, "on a day that is not known")} by {text(readOut?.by) ?? "somebody not named"}</>} · {tally}</span>
          {unread && <span className="block rounded-md border-2 border-dashed border-amber-400 px-2 py-1 text-[13px] font-semibold text-amber-400" data-testid="not-read-out">{text(one.because) ?? `${UNREAD}. Who can read it is not known.`}</span>}
        </button>
      </h3>
      {open && (
        <div className="space-y-3 border-t border-border/50 p-3">
          {yes.length > 0 && (
            <ul className="space-y-2" data-testid="store-yes">
              {yes.map((answer) => (
                <li key={text(answer.question)} className="space-y-1" data-question={text(answer.question) ?? ""}>
                  <div className="flex flex-wrap items-start justify-between gap-2"><span className="min-w-0 text-[13px] font-medium text-foreground">{text(answer.asks)}</span><Reads value={answer.reads} shown={inShort(answer)} /></div>
                  <p className={NOTE}>{text(answer.says)}{text(answer.true_for) !== null && text(answer.true_for) !== text(readOut?.on) && ` True for ${day(answer.true_for)}.`}</p>
                  <Who one={answer} />
                </li>
              ))}
            </ul>
          )}
          {unknown.length > 0 && (
            <div data-testid="store-not-known">
              <p className="text-[13px] text-foreground"><Reads value="not known" /> {unread ? "Nobody has read out who can get in, so these cannot be answered:" : "The list leaves a field open, or does not say that every one is on it, for these:"}</p>
              <ul className="mt-1 list-disc pl-5 text-[12px] text-foreground sm:columns-2">{unknown.map((answer) => <li key={text(answer.question)} title={text(answer.asks) ?? undefined}>{short(answer)}</li>)}</ul>
            </div>
          )}
          {no.length > 0 && <p className="text-[12px] text-foreground" data-testid="store-no"><Reads value="no" /> {no.map(short).join(" · ")}</p>}
          {about !== null && <p className={NOTE}>{onTheList(obj(one.listed))}</p>}
          <Beside beside={obj(one.beside)} />
          {record !== null && <p className={NOTE}>Version {whole(record.version) ?? "not known"}, handed in by {text(record.by) ?? "not said"}. {text(record.says)}</p>}
          {deployment !== null && !unread && text(one.store) !== null && <OnDemand label="the rows of this list" testId="rows-open">{() => <Rows deployment={deployment} store={name} asked={answers} />}</OnDemand>}
        </div>
      )}
    </section>
  );
}

interface Pressed { store: string; question: string }
type Press = (next: Pressed | null) => void;
const same = (a: Pressed | null, store: string, question: string) => a?.store === store && a.question === question;

/** One answer of one store as a press: who is behind it shows below. */
function Cell({ store, answer, pressed, press, label }: { store: string; answer: Doc; pressed: Pressed | null; press: Press; label?: string }) {
  const question = text(answer.question) ?? "", open = same(pressed, store, question);
  return (
    <button type="button" className="flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-1 text-left hover:bg-surface-2 aria-expanded:bg-surface-2" aria-expanded={open} title={text(answer.asks) ?? undefined} onClick={() => press(open ? null : { store, question })} data-question={question}>
      {label !== undefined && <span className="text-[13px] text-foreground">{label}</span>}
      <span className="sr-only">{store}: {text(answer.asks)} </span>
      <Reads value={answer.reads} shown={inShort(answer)} />
    </button>
  );
}

function Behind({ stores, pressed }: { stores: Doc[]; pressed: Pressed | null }) {
  const store = stores.find((one) => text(one.store) === pressed?.store), answer = docs(store?.answers).find((one) => text(one.question) === pressed?.question);
  if (pressed === null || store === undefined || answer === undefined) return null;
  return (
    <div className="space-y-1 rounded-lg border border-border p-3" role="status" data-testid="behind">
      <p className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{pressed.store}: {text(answer.asks)}</p>
      <p className={NOTE}>{text(answer.says) ?? "What was counted was not said."}</p>
      {docs(answer.who).length === 0 ? <p className={NOTE}>Nobody is named for this.</p> : <Who key={`${pressed.store} ${pressed.question}`} one={answer} shown />}
    </div>
  );
}

/** The rows of the table: a question with a yes in a store that was read out first, then not known, then no; inside that the backend's order. */
function ordered(questions: Doc[], stores: Doc[]): Doc[] {
  const read = stores.filter((store) => !unreadOf(store));
  const rank = (question: Doc) => {
    const all = read.map((store) => readsAs(docs(store.answers).find((one) => one.question === question.question)?.reads));
    return all.includes("yes") ? 0 : all.includes("not known") || all.length === 0 ? 1 : 2;
  };
  return [...questions].sort((a, b) => rank(a) - rank(b));
}

function OverAll({ questions, stores }: { questions: Doc[]; stores: Doc[] }) {
  const [pressed, press] = useState<Pressed | null>(null), [rest, setRest] = useState<string | null>(null);
  const rows = ordered(questions, stores);
  const answerOf = (store: Doc, question: Doc): Doc => docs(store.answers).find((one) => one.question === question.question) ?? { question: question.question, asks: question.asks };
  return (
    <section className="space-y-2" data-testid="over-all">
      <h2 className="text-[15px] font-semibold text-foreground">Over all stores</h2>
      <div className="hidden overflow-x-auto rounded-lg border border-border bg-surface-0/50 md:block">
        <table className="w-full border-collapse text-left" data-testid="over-table">
          <thead>
            <tr>
              <th scope="col" className="p-2 text-[12px] font-semibold text-muted-foreground">Question</th>
              {stores.map((store) => <th key={text(store.store)} scope="col" className="p-2 text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{text(store.store)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((question, at) => (
              <tr key={text(question.question)} className="border-t border-border/50">
                <th scope="row" className="p-2 text-[13px] font-medium text-foreground" title={text(question.asks) ?? undefined}>
                  <span aria-hidden="true">{short(question)}</span><span className="sr-only">{text(question.asks)}</span>
                </th>
                {stores.map((store) => {
                  const name = text(store.store) ?? "";
                  if (!unreadOf(store)) return <td key={name} className="p-1"><Cell store={name} answer={answerOf(store, question)} pressed={pressed} press={press} /></td>;
                  return at > 0 ? null : (
                    <td key={name} rowSpan={rows.length} className="border-2 border-dashed border-amber-400 p-3 text-center align-middle text-[13px] font-semibold text-amber-400" data-testid="unread-column">{text(store.because) ?? UNREAD}</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-2 md:hidden" data-testid="over-blocks">
        {stores.map((store) => {
          const name = text(store.store) ?? "", answers = rows.map((question) => answerOf(store, question)), open = rest === name;
          const unknown = answers.filter((one) => readsAs(one.reads) === "not known").length, no = answers.filter((one) => readsAs(one.reads) === "no").length;
          return (
            <div key={name} className="space-y-1 rounded-lg border border-border bg-surface-0/50 p-3" data-store={name}>
              <h3 className="text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]">{name}</h3>
              {unreadOf(store) ? <p className="rounded-md border-2 border-dashed border-amber-400 p-2 text-[13px] font-semibold text-amber-400">{text(store.because) ?? UNREAD}</p> : (
                <>
                  {answers.filter((one) => open || readsAs(one.reads) === "yes").map((one) => <Cell key={text(one.question)} store={name} answer={one} pressed={pressed} press={press} label={short(one)} />)}
                  {unknown + no > 0 && (
                    <button type="button" className={BUTTON} aria-expanded={open} onClick={() => setRest(open ? null : name)}>
                      {[unknown > 0 ? `${unknown} not known` : "", no > 0 ? `${no} no` : ""].filter(Boolean).join(", ")}: {open ? "hide" : "show"}
                    </button>
                  )}
                </>
              )}
              {pressed?.store === name && <div className="md:hidden"><Behind stores={stores} pressed={pressed} /></div>}
            </div>
          );
        })}
      </div>
      <div className="hidden md:block"><Behind stores={stores} pressed={pressed} /></div>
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
      {without.length > 0 && <p className="rounded-lg border-2 border-dashed border-amber-400 p-3 text-[13px] text-amber-400" data-testid="without-a-list">The AI is built to write to {without.join(", ")}, and nobody has handed in who can read {without.length === 1 ? "it" : "them"}. Not known: hand it in.</p>}
      {stores.length === 0 ? <p className={WARN} data-testid="no-store">No store has been handed in. Who can read what the AI was asked is not known.</p> : <OverAll questions={questions} stores={stores} />}
      {deployment !== null && admin && stores.length > 0 && <MakeFindings deployment={deployment} stores={stores} />}
      <aside className="rounded-lg border border-amber-400/70 p-3" data-testid="does-not-show">
        <h2 className="text-[13px] font-semibold text-foreground">What this does not show</h2>
        <ul className="list-disc pl-5 text-[12px] leading-relaxed text-foreground">
          {list(answer.does_not_show).length === 0 ? <li>Athena-Backend did not say what it does not show.</li> : names(answer.does_not_show).map((line) => <li key={line}>{line}</li>)}
        </ul>
      </aside>
      {stores.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-[15px] font-semibold text-foreground">Each store</h2>
          {stores.map((one, i) => <Store key={text(one.store) ?? i} one={one} deployment={deployment} />)}
        </div>
      )}
      {deployment !== null && admin && <HandIn deployment={deployment} form={obj(answer.form)} stores={stores} />}
    </div>
  );
}

export const AiLogSample = ({ answer }: { answer: object }) => <AiLogView answer={answer as Doc} deployment={null} />;

export default function AiLog({ deployment }: { deployment: string }) {
  const read = useStored([`/api/assurance/deployments/${encodeURIComponent(deployment)}/trace-stores`]);
  return <FromBackend read={read} what="who can read what the AI was asked">{(answer) => <AiLogView answer={answer} deployment={deployment} />}</FromBackend>;
}
