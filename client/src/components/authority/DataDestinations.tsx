/**
 * Where data of this deployment may go (athena-backend assurance/records/destinations.py): each destination, what it
 * may take, and what is taken out first; and, for an administrator, the rules written anew.
 *
 * WITH NO RULE WRITTEN nothing is held, and the page says so first. ONCE ONE IS WRITTEN, a destination it does not
 * name is held: the form says that before it is sent. So is a record with a field that its rule says nothing of: such
 * fields are named, and a rule that is added takes every field until somebody says otherwise. A field that a sending
 * cannot do without is offered no "take out", for the whole record would be held instead. The rules are written whole, over the ones that were read:
 * where somebody wrote others meanwhile, Athena-Backend refuses these.
 *
 * A STOP DOES NOT ASK HERE. A pause is made before any ticket about it, and only the ticket can be held. No Stop is on
 * this page or waits for it.
 */
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { notKeptYet } from "@/lib/exposure";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, CARD, FIELD, NOTE, WARN, lines, useAdmin, useForms, type FormWrite } from "@/components/records/parts";
import { SamplePanelLabel } from "@/sample";
import { OnDemand } from "./history";
import { WhatBecame } from "./recordWrite";
import { Chip, Fact, Moment, NotInHand, Section, served } from "./parts";

const SYSTEMS: Record<string, string> = { jira: "Jira", github: "GitHub", mail: "E-mail", "remediation-dataset": "The remediation dataset" };
/** "jira:acme.example" as "Jira at acme.example". A name that is not in two parts stays as it is written. */
export const destinationWords = (name: string): string => {
  const at = name.indexOf(":"), system = name.slice(0, at);
  return at < 1 || at === name.length - 1 ? name : `${Object.hasOwn(SYSTEMS, system) ? SYSTEMS[system] : system} at ${name.slice(at + 1)}`;
};
const plain = (word: string) => word.replace(/_/g, " ");
const takenOut = (fields: unknown): string[] => Object.entries(obj(fields) ?? {}).filter(([, word]) => word === "remove").map(([name]) => plain(name));

interface Rule { destination: string; classes: string[]; fields: Record<string, "take" | "remove"> }
/** The rules as they were read; null where one could not be read, for writing the rest anew would drop it. */
export function rulesOf(value: unknown): Rule[] | null {
  if (!Array.isArray(value)) return null;
  const read: Rule[] = [];
  for (const one of value.map(obj)) {
    const destination = text(one?.destination), classes = list(one?.classes), fields = Object.entries(obj(one?.fields) ?? {});
    if (destination === null || classes.some((word) => typeof word !== "string") || fields.some(([, word]) => word !== "take" && word !== "remove")) return null;
    read.push({ destination, classes: classes as string[], fields: Object.fromEntries(fields) as Rule["fields"] });
  }
  return read;
}

/** What can be sent to a destination of this system, and the class of data it is. */
const kindsFor = (system: string, sent: Doc[]): Doc[] => sent.filter(({ kind }) => (system === "mail" ? kind === "scan_report" : system === "remediation-dataset" ? kind === "closure_document" : kind !== "scan_report" && kind !== "closure_document"));

const taking = (names: string[]): Rule["fields"] => Object.fromEntries(names.map((name) => [name, "take" as const]));

function RulesForm({ answer, write }: { answer: Doc; write: FormWrite }) {
  const begun = rulesOf(answer.destinations) ?? [], sent = list(answer.sent_out).map((one) => obj(one) ?? {}), classes = obj(answer.classes) ?? {};
  const connected = list(answer.connected).flatMap((one) => text(obj(one)?.destination) ?? []);
  const [rules, setRules] = useState<Rule[]>(begun), [host, setHost] = useState(""), [why, setWhy] = useState(""), [agreed, setAgreed] = useState(false), [problem, setProblem] = useState<string | null>(null);
  const change = (at: number, next: Partial<Rule>) => setRules(rules.map((one, i) => (i === at ? { ...one, ...next } : one)));
  const add = (destination: string) => {
    if (rules.some((one) => one.destination === destination)) return setProblem("This destination is in the list already.");
    const kinds = kindsFor(destination.slice(0, destination.indexOf(":")), sent), classesOf = Array.from(new Set(kinds.flatMap((one) => text(one.data_class) ?? [])));
    setProblem(null); setRules([...rules, { destination, classes: classesOf, fields: taking(kinds.flatMap((one) => lines(one.fields))) }]);
  };
  const addMail = () => {
    const named = host.trim().toLowerCase().replace(/^.*@/, "");
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(named)) return setProblem("Give the part of the address after the @, as in example.com.");
    add(`mail:${named}`); setHost("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (why.trim() === "") return setProblem("Say why these are the rules.");
    if (!agreed) return setProblem("Tick the box first: a destination that is not in the list is held from then on.");
    setProblem(null);
    write.send({ destinations: rules, why: why.trim(), supersedes: text(answer.digest) });
  };
  const offered = connected.filter((name) => !rules.some((one) => one.destination === name));
  return (
    <form className="space-y-3" onSubmit={submit} data-testid="destinations-form">
      {rules.length === 0 && <p className={WARN} data-testid="empty-holds-all">The list is empty. Recorded like this, it holds everything.</p>}
      <ul className="space-y-3">{rules.map((rule, at) => {
        const kinds = kindsFor(rule.destination.slice(0, rule.destination.indexOf(":")), sent), needed = new Set(kinds.flatMap((one) => lines(one.not_without)));
        const fields = Array.from(new Set([...kinds.flatMap((one) => lines(one.fields)), ...Object.keys(rule.fields)])), undecided = fields.filter((name) => !Object.hasOwn(rule.fields, name));
        return (
          <li key={rule.destination} className={CARD} data-testid="rule-form">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[13px] font-medium text-foreground [overflow-wrap:anywhere]">{destinationWords(rule.destination)}</p>
              <button type="button" className={BUTTON} onClick={() => setRules(rules.filter((_, i) => i !== at))}>Take off the list</button></div>
            <fieldset><legend className={NOTE}>It may take data that is</legend><div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-foreground">{Array.from(new Set([...Object.keys(classes), ...rule.classes])).map((word) => (
              <label key={word} className="inline-flex items-center gap-1.5" title={text(classes[word]) ?? undefined}><input type="checkbox" checked={rule.classes.includes(word)} onChange={(event) => change(at, { classes: event.target.checked ? [...rule.classes, word] : rule.classes.filter((one) => one !== word) })} />{plain(word)}</label>
            ))}</div></fieldset>
            <fieldset><legend className={NOTE}>Taken out first</legend><div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-foreground">{fields.filter((name) => !needed.has(name)).map((name) => (
              <label key={name} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={rule.fields[name] === "remove"} onChange={(event) => change(at, { fields: { ...rule.fields, [name]: event.target.checked ? "remove" : "take" } })} />{plain(name)}</label>
            ))}</div>{needed.size > 0 && <p className={NOTE}>It cannot be sent without: {Array.from(needed).map(plain).join(", ")}.</p>}
              {undecided.length > 0 && <p className={WARN}>The rule says nothing of {undecided.map(plain).join(", ")}, so a record with {undecided.length === 1 ? "it" : "one of them"} is held. <button type="button" className="font-medium underline underline-offset-2" onClick={() => change(at, { fields: { ...rule.fields, ...taking(undecided) } })}>Let them go</button></p>}</fieldset>
          </li>
        );
      })}</ul>
      <div className="flex flex-wrap items-end gap-2">
        {offered.map((name) => <button key={name} type="button" className={BUTTON} onClick={() => add(name)}>Add {destinationWords(name)}</button>)}
        <label className="block min-w-0 grow space-y-1 text-[12px] text-muted-foreground sm:max-w-xs"><span>An e-mail domain</span><input className={FIELD} value={host} placeholder="example.com" onChange={(event) => setHost(event.target.value)} /></label>
        <button type="button" className={BUTTON} onClick={addMail}>Add it</button>
      </div>
      <label className="block space-y-1 text-[12px] text-muted-foreground"><span>Why these are the rules</span><input className={FIELD} maxLength={2000} value={why} onChange={(event) => setWhy(event.target.value)} data-testid="destinations-why" /></label>
      <label className="flex items-start gap-2 text-[13px] text-foreground"><input type="checkbox" className="mt-1" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} data-testid="destinations-agreed" /><span>From then on, anything meant for a destination that is not in this list is held.</span></label>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : "Record these rules"}</button>
      <WhatBecame said={write.said} testId="destinations-became" />
    </form>
  );
}

export function DestinationsView({ answer, form }: { answer: Doc; form?: JSX.Element }) {
  const rules = rulesOf(answer.destinations), written = answer.written === true, classes = obj(answer.classes) ?? {}, connected = list(answer.connected).map(obj);
  const uncovered = lines(answer.not_covered), named = new Set((rules ?? []).map((one) => one.destination));
  return (
    <div className="space-y-4">
      <p className="text-[16px] font-semibold leading-snug text-foreground" data-testid="destinations-verdict">
        {answer.written === false ? "No rule is written, so nothing is held." : !written ? "Whether a rule is written is not known." : rules === null ? "A rule is written, and it could not be read here." : rules.length === 0 ? "A rule is written that names no destination, so everything is held." : `Data may go to ${rules.length} ${rules.length === 1 ? "destination" : "destinations"}. Anything else is held.`}
      </p>
      {text(answer.said) !== null && written && rules !== null && list(answer.destinations).length === 0 && <p className={NOTE}>{text(answer.said)}</p>}
      {written && <Fact label="Written">by {text(answer.by) ?? "somebody who was not named"} on <Moment iso={text(answer.at)} />. Why: {text(answer.why) ?? "not said"}</Fact>}
      {rules !== null && rules.length > 0 && <ul className="grid gap-3 md:grid-cols-2" data-testid="rules">{rules.map((rule) => (
        <li key={rule.destination} className={CARD}>
          <p className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{destinationWords(rule.destination)}</p>
          <Fact label="May take">{rule.classes.length === 0 ? "nothing, so all of it is held" : <>data that is {rule.classes.map(plain).join(", ")}</>}</Fact>
          <Fact label="Taken out first">{takenOut(rule.fields).join(", ") || "nothing"}</Fact>
        </li>
      ))}</ul>}
      <section className="space-y-2"><h4 className="text-[13px] font-semibold text-foreground">What is connected now</h4>
        {!Array.isArray(answer.connected) ? <p className={WARN}>What is connected is not known.</p> : connected.length === 0 ? <p className={NOTE}>No destination is connected to this deployment.</p> : (
          <ul className="space-y-2">{connected.map((one, i) => {
            const name = text(one?.destination), said = obj(one?.answer), out = lines(said?.fields_taken_out).map(plain);
            return (
              <li key={i} className="text-[13px] text-foreground [overflow-wrap:anywhere]" data-testid="connected">
                <span className="mr-2 font-medium">{name === null ? "A destination without a name" : destinationWords(name)}</span>
                <Chip tone={said?.goes === false ? "warning" : "neutral"}>{said?.goes === true ? "goes" : said?.goes === false ? "held" : "not known"}</Chip>
                {out.length > 0 && <span className="ml-2 text-[12px] text-muted-foreground">without {out.join(", ")}</span>}
                {said?.goes === false && <p className={NOTE}>Why: {name !== null && written && rules !== null && !named.has(name) ? "no rule names it" : text(said.said) ?? "it was not said"}</p>}
              </li>
            );
          })}</ul>
        )}
      </section>
      {form}
      <details className={NOTE}><summary className="cursor-pointer font-medium text-foreground">What is sent out, the kinds of data, and what no rule covers</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">{list(answer.sent_out).map(obj).map((one, i) => <li key={i}>{text(one?.is) ?? "something that was not named"}: {plain(text(one?.data_class) ?? "of a kind that is not known")}. It holds {lines(one?.fields).map(plain).join(", ") || "fields that were not named"}.</li>)}</ul>
        <dl className="mt-2 space-y-1">{Object.entries(classes).map(([word, means]) => <div key={word}><dt className="inline font-medium text-foreground">{plain(word)}</dt>: <dd className="inline">{text(means) ?? "not said"}</dd></div>)}</dl>
        {uncovered.length > 0 && <><p className="mt-2 font-medium text-foreground">No rule covers</p><ul className="list-disc space-y-1 pl-5">{uncovered.map((one, i) => <li key={i}>{one}</li>)}</ul></>}
      </details>
      <p className={NOTE}>A pause or a stop never asks these rules. Only the ticket that is sent about one can be held.</p>
    </div>
  );
}

const TITLE = "Where data of this deployment may go", icon = <Send className="h-4 w-4 text-primary" />;
export const DestinationsSample = ({ answer }: { answer: unknown }) => <Section title={TITLE} icon={icon} testId="destinations-section"><SamplePanelLabel /><DestinationsView answer={obj(answer) ?? {}} /></Section>;

export default function DataDestinationsScreen({ deployment }: { deployment: string }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(deployment)}/data-destinations`, admin = useAdmin();
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/data-destinations`] });
  const forms = useForms({ what: "these rules", recorded: "Recorded. A destination that is not named is held from now on.", feeds: url, refused: {} });
  const source = served(query), answer = source.state === "ready" ? obj(source.data) : null;
  return (
    <Section title={TITLE} icon={icon} testId="destinations-section">
      {forms.became}
      {notKeptYet(query.error) ? <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend has no rules about where data may go yet. A newer version does.</p>
        : source.state !== "ready" ? <NotInHand source={source} what="where data may go" />
          : answer === null ? <p className={WARN}>The answer could not be read, so where data may go is not known here.</p>
            : <DestinationsView answer={answer} form={!admin ? <p className={NOTE}>An administrator adds or changes a rule.</p> : rulesOf(answer.destinations) === null || (answer.written === true && list(answer.destinations).length === 0 && text(answer.digest) === null)
              ? <p className={WARN}>The rules in force could not be read whole, so they cannot be changed from here: a change would drop what was not read.</p>
              : <OnDemand label="the form that writes the rules" testId="destinations-write" open={forms.open === "rules"} onToggle={forms.toggle("rules")}>{() => <RulesForm key={text(answer.digest) ?? "first"} answer={answer} write={forms.form("rules", url)} />}</OnDemand>} />}
    </Section>
  );
}
