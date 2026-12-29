/**
 * The AI assistants that visit for a customer and have a limit of their own (athena-engine `/api/known-assistants`),
 * which of them came by a log that is handed in, and the paths visitors looked for (`/api/looked-for`).
 *
 * A NAME ALONE PROVES NOTHING: an entry needs networks its maker published, or a signature the gateway checks. A visit
 * that only says the name is counted apart from one its address shows. An entry ends by itself, and after that the
 * assistant has the limit everybody has. An administrator states and removes one. No Stop is here or waits for it.
 */
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bot, Footprints } from "lucide-react";
import { OWN_LIMIT } from "@shared/engine-lists";
import { whole } from "@/lib/assuranceRecords";
import { EXAMPLES } from "@/lib/askExamples";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, CARD, FIELD, Labelled, NOTE, WARN, lines, useAdmin } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { Chip, Fact, Moment, Section, dayWords } from "@/components/authority/parts";
import { EngineRead, WhatBecame, useEngineWrite } from "@/components/kept/parts";
import Question, { Card, Points, Verdict, many, n } from "@/components/asked/Question";
import { SamplePanelLabel } from "@/sample";

type Write = ReturnType<typeof useEngineWrite>;
const limit = (of: Doc | null) => `${n(of?.requests)} requests in ${n(of?.seconds)} seconds`;

function NewOne({ write }: { write: Write }) {
  const [form, setForm] = useState({ name: "", says: "", networks: "", published_at: "", signature: false, requests: "60", seconds: "60", until: "", because: "" }), [problem, setProblem] = useState<string | null>(null);
  const field = (name: "name" | "says" | "networks" | "published_at" | "requests" | "seconds" | "because", label: string) => <Labelled label={label}><input className={FIELD} value={form[name]} onChange={(event) => { setForm({ ...form, [name]: event.target.value }); setProblem(null); }} data-testid={`assistant-${name}`} /></Labelled>;
  const send = (event: FormEvent) => {
    event.preventDefault();
    const networks = form.networks.split(/[\s,]+/).filter((one) => one !== ""), requests = Number(form.requests), seconds = Number(form.seconds);
    if ([form.name, form.says, form.because, form.until].some((one) => one.trim() === "")) return setProblem("Say its name, the word in its user agent, until when, and why.");
    if (networks.length === 0 && !form.signature) return setProblem("A name alone proves nothing: give the networks its maker published, or say that the gateway checks its signature.");
    if (networks.length > 0 && !form.published_at.trim().startsWith("https://")) return setProblem("Say where its maker published these networks: an address that begins with https.");
    if (!Number.isInteger(requests) || requests < OWN_LIMIT.requests[0] || requests > OWN_LIMIT.requests[1] || !Number.isInteger(seconds) || seconds < OWN_LIMIT.seconds[0] || seconds > OWN_LIMIT.seconds[1]) return setProblem("The limit is 1 to 10,000 requests in 10 to 3,600 seconds.");
    setProblem(null);
    write.send("/api/engine/known-assistants", { name: form.name.trim(), says: form.says.trim(), networks, ...(networks.length > 0 ? { published_at: form.published_at.trim() } : {}), signature: form.signature, requests, seconds, until: new Date(`${form.until}T23:59:59Z`).toISOString(), because: form.because.trim() });
  };
  return (
    <form className="space-y-2" onSubmit={send} data-testid="assistant-form">
      <div className="grid gap-2 sm:grid-cols-2">
        {field("name", "Its name")}{field("says", "The word in its user agent, as in ShopHelper/")}{field("networks", "Networks its maker published, as in 192.0.2.0/28")}{field("published_at", "Where they are published")}
        {field("requests", "Requests it may make")}{field("seconds", "in how many seconds")}
        <Labelled label="Until the end of (at most a year ahead)"><input className={FIELD} type="date" value={form.until} onChange={(event) => setForm({ ...form, until: event.target.value })} /></Labelled>{field("because", "Why it has a limit of its own")}
      </div>
      <label className="flex items-center gap-2 text-[13px] text-foreground"><input type="checkbox" checked={form.signature} onChange={(event) => setForm({ ...form, signature: event.target.checked })} />The gateway checks its signature</label>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.pending}>{write.pending ? "Sending…" : "Record this assistant"}</button>
    </form>
  );
}

export function AssistantsView({ answer, write }: { answer: Doc; write?: Write }) {
  const all = list(answer.assistants).map(obj), now = all.filter((one) => one?.state === "in force").length;
  return (
    <div className="space-y-3">
      <Verdict tone="neutral">{all.length === 0 ? "No assistant has a limit of its own." : `${now} of ${all.length} ${all.length === 1 ? "assistant has" : "assistants have"} a limit of ${all.length === 1 ? "its" : "their"} own now.`}</Verdict>
      {answer.on !== true && <p className={WARN}>{answer.on === false ? "This is switched off" : "Whether this is switched on is not known"}{text(answer.because) === null ? "." : `: ${text(answer.because)}`}</p>}
      <ul className="grid gap-3 md:grid-cols-2">{all.map((one, i) => {
        const name = text(one?.name), networks = lines(one?.networks), proven = [networks.length > 0 ? `networks ${networks.join(", ")}` : null, one?.signature === true ? "a signature the gateway checks" : null].filter((part) => part !== null);
        return (
          <Card key={name ?? i} title={name ?? "One without a name"} chip={one?.state === "in force" ? "in force" : one?.state === "ended" ? "ended" : "not known"} tone={one?.state === "in force" ? "info" : "neutral"} testId="assistant">
            <Fact label="Its limit">{limit(one)}</Fact>
            <Fact label="Shown by">{proven.join(", and ") || "not known"}</Fact>
            <Fact label="Until"><Moment iso={text(one?.until)} absent="not known" /></Fact>
            <Fact label="Why">{text(one?.because) ?? "not said"}, by {text(one?.by_name) ?? "somebody who was not named"}</Fact>
            {write !== undefined && name !== null && <button type="button" className={BUTTON} disabled={write.pending} onClick={() => write.send("/api/engine/known-assistants/remove", { name })}>Remove {name}</button>}
          </Card>
        );
      })}</ul>
      {text(answer.everybody_else) !== null && <p className={NOTE}>{text(answer.everybody_else)}</p>}
      {write !== undefined && <OnDemand label="the form for another assistant" testId="new-assistant">{() => <NewOne write={write} />}</OnDemand>}
    </div>
  );
}
export function CameView({ made }: { made: Doc }) {
  const all = list(made.assistants).map(obj);
  return (
    <div className="space-y-3">
      <Verdict tone="neutral">{many(made.read, "line")} of {n(made.lines)} read. {all.length === 0 ? "No assistant has an entry, so none was looked for." : "A name that no address shows may be anybody's."}</Verdict>
      <ul className="grid gap-3 md:grid-cols-2">{all.map((one, i) => <Card key={i} title={text(one?.name) ?? "One without a name"}>
        <Fact label="Shown by its address">{many(one?.shown_by_its_address, "request")}</Fact><Fact label="Only said the name">{many(one?.says_so_not_shown, "request")}</Fact><Fact label="Most in one minute">{n(one?.most_in_one_minute)}, its limit is {limit(obj(one?.own_limit))}</Fact>
      </Card>)}</ul>
      {text(made.addresses) !== null && <p className={NOTE}>{text(made.addresses)}</p>}
      {text(made.a_signature_is_not_in_a_log) !== null && <p className={NOTE}>{text(made.a_signature_is_not_in_a_log)}</p>}
    </div>
  );
}

const TITLE = "AI assistants with a limit of their own", icon = <Bot className="h-4 w-4 text-primary" />;
export const AssistantsSample = ({ answer }: { answer: unknown }) => <Section title={TITLE} icon={icon} testId="visitors-section"><SamplePanelLabel /><AssistantsView answer={obj(answer) ?? {}} /></Section>;
function Known() {
  const query = useQuery<unknown>({ queryKey: ["/api/engine/known-assistants"], retry: false }), write = useEngineWrite("known-assistants", "Recorded. The list is read again."), admin = useAdmin();
  return <Section title={TITLE} icon={icon} testId="visitors-section"><p className={NOTE}>An assistant that shops or reads for your customers may make more requests than one person does. Everybody else keeps the usual limit.</p><WhatBecame became={write.became} /><EngineRead query={query} what="which assistants have a limit of their own">{(answer) => <AssistantsView answer={answer} write={admin ? write : undefined} />}</EngineRead></Section>;
}
export const Came = () => <Question title="Which assistants came?" url="/api/engine/asked/assistants" example={EXAMPLES.assistants} testId="ask-assistants" view={(made) => <CameView made={made} />}
  about="Hand in lines of your web server's log. It counts visits an address shows apart from those that only say a name."
  wants={[["log", "lines of the web server's log"], ["address_is", "peer where the log's address is the sender's own, else not_known"]]} />;
export default function Visitors() { return <><Known /><Came /></>; }

export function LookedForView({ answer }: { answer: Doc }) {
  const sites = list(answer.sites).map(obj);
  return sites.length === 0 ? <p className="text-[13px] text-foreground">No log was handed in for this yet, so nothing is on record.</p> : (
    <ul className="space-y-3">{sites.map((one, i) => <li key={i} className={CARD}>
      <h3 className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{text(one?.site) ?? "A site without a name"}{text(one?.handed_in_at) !== null && <span className="font-normal text-muted-foreground">, handed in {dayWords(text(one?.handed_in_at)!)}</span>}</h3>
      <Points title="Looked for" items={list(one?.looked_for).map(obj).map((path) => `${text(path?.path) ?? "a path that could not be read"}: ${n(path?.times)} times`)} none="No such path is on record." />
    </li>)}</ul>
  );
}
function LookedForRead() {
  const query = useQuery<unknown>({ queryKey: ["/api/engine/looked-for"], retry: false });
  return <EngineRead query={query} what="which paths visitors looked for">{(answer) => <LookedForView answer={answer} />}</EngineRead>;
}
export const LookedForPart = () => (
    <Section title="What did visitors look for?" icon={<Footprints className="h-4 w-4 text-primary" />} testId="looked-for"><p className={NOTE}>Paths that scanners ask every site for, such as an admin page you do not have. That one was asked for does not say that it is there.</p><OnDemand label="what is on record" testId="looked-for-open">{() => <LookedForRead />}</OnDemand><OnDemand label="the box that adds a log" testId="looked-for-add">{() => <Question title="Add a log to it" url="/api/engine/asked/looked-for" example={EXAMPLES["looked-for"]} testId="ask-looked-for" about="Hand in lines of one site's log." kept="One exception: the engine keeps the paths and how often each was asked for, until the end that What is kept shows."
      wants={[["site", "the site's host name, in small letters"], ["log", "lines of its web server's log"]]}
      view={(made) => { const paths = Object.entries(obj(made.looked_for) ?? {}); return <><Verdict tone="neutral">{n(made.read)} of {n(made.lines)} lines read. {paths.length === 0 ? "None asks for one of these paths." : `${paths.length} ${paths.length === 1 ? "path was" : "paths were"} looked for.`}</Verdict><Points title="Looked for" items={paths.map(([path, times]) => `${path}: ${whole(times) ?? "not known how many"} times`)} /></>; }} />}</OnDemand></Section>
);
