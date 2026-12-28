/**
 * What each route does when Athena-Backend's gateway gets no answer (athena-backend audit/gateway_routes.py): the
 * request goes on, or it waits, as somebody chose beforehand; and beside it the delay the gateway added, as measured
 * by the one process that answered. A delay nobody measured reads not known, never 0. A route with a stop on it is
 * not among them: no choice is taken for one, and the page says so.
 *
 * The press that turns the gateway's blocking off is a stop, and is on the Gateway screen: never on this one.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Timer } from "lucide-react";
import { known, sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { BUTTON, CARD, FIELD, Labelled, NOTE, Say, WARN, useAdmin, useForms, type FormWrite, type Forms } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame } from "@/components/authority/recordWrite";
import { Chip, Moment, NotInHand, Section, served } from "@/components/authority/parts";

const ROUTES = "/api/assurance/gateway/routes", SHOWN = 25;
const DOES: Record<string, string> = { go_on: "the request goes on", wait: "the request waits" };
const ms = (value: unknown): string | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} ms` : null);

function ChooseForm({ route, method, now, write }: { route: string; method: string; now: string | null; write: FormWrite }) {
  const other = now === "wait" ? "go_on" : "wait", [why, setWhy] = useState("");
  return (
    <form className="space-y-2" data-testid="route-form" onSubmit={(event) => { event.preventDefault(); if (why.trim() !== "") write.send({ route, method, choice: other, why: why.trim() }); }}>
      <p className={NOTE}>{other === "wait" ? "Without an answer, a request on this route is then held and answered “try again”. Whoever sent it has to send it again." : "Without an answer, a request on this route then goes on unjudged."}</p>
      <Labelled label="Why"><input className={FIELD} value={why} maxLength={500} onChange={(event) => setWhy(event.target.value)} data-testid="route-why" /></Labelled>
      <button type="submit" className={BUTTON} disabled={write.busy || why.trim() === ""} data-testid="button-route">{write.pending ? "Recording…" : other === "wait" ? "Let it wait" : "Let it go on"}</button>
      <WhatBecame said={write.said} testId="route-became" />
    </form>
  );
}

export function RoutesView({ answer, admin, forms }: { answer: unknown; admin: boolean; forms: Forms }) {
  const [look, setLook] = useState(""), said = obj(answer), rows = said?.routes;
  if (!Array.isArray(rows)) return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so what a route does without an answer is not known here.</p>;
  const delay = obj(said!.added_delay_last_hour), middle = ms(delay?.middle_ms), worst = ms(delay?.worst_ms), rests = whole(delay?.middle_rests_on), requests = whole(delay?.requests), held = whole(said!.held), on = whole(said!.went_on_without_a_decision);
  const wanted = look.trim().toLowerCase(), routes = rows.map(obj).filter((one): one is Doc => one !== null), found = routes.filter((one) => `${text(one.method)} ${text(one.route)}`.toLowerCase().includes(wanted));
  const sorted = [...found].sort((a, b) => Number(b.chosen !== null) - Number(a.chosen !== null));
  return (
    <div className="space-y-3">
      <div className={CARD} data-testid="added-delay">
        <p className="text-[14px] font-semibold text-foreground">{middle === null ? `The delay the gateway added in the last hour is not known${text(delay?.reads) === null ? "" : `: ${text(delay?.reads)}`}.` : `In the last hour the gateway added ${middle} in the middle and ${worst ?? "a time not known"} at worst, over ${rests ?? "an unknown number of"} requests.`}</p>
        <p className={NOTE}>{on === null ? "How many requests went on without a decision is not known." : `${on.toLocaleString("en-US")} ${on === 1 ? "request" : "requests"} went on without a decision.`} {held === null ? "How many were held is not known." : `${held.toLocaleString("en-US")} ${held === 1 ? "was" : "were"} held.`} {requests !== null && rests !== null && requests !== rests && `Measured on ${rests} of ${requests}.`} Counted by <Say value={said!.counted_by} absent="a process that was not named" />.</p>
      </div>
      <p className="text-[13px] font-medium text-foreground" data-testid="always-pass">A stop always passes. No choice is taken for a route with a stop on it.</p>
      <Labelled label={`Look for one of ${routes.length} routes`}><input className={FIELD} value={look} onChange={(event) => setLook(event.target.value)} data-testid="route-look" /></Labelled>
      <ul className="space-y-2">
        {sorted.slice(0, SHOWN).map((one) => {
          const route = text(one.route), method = text(one.method), does = text(one.does), chosen = obj(one.chosen), ended = text(chosen?.ended_by_a_press_at), key = `${method} ${route}`;
          return (
            <li key={key} className={CARD} data-testid="gateway-route" data-does={does ?? "not known"}>
              <p className="flex flex-wrap items-center gap-2 text-[13px] text-foreground"><span className="font-medium [overflow-wrap:anywhere]">{method ?? "?"} <Say value={route} /></span><Chip tone={does === "wait" ? "warning" : "neutral"}>{known(DOES, does) ?? "not known"}</Chip></p>
              <p className={NOTE}>{one.chosen === null ? "Nobody chose. This is how the gateway comes." : chosen === null ? "Who chose it is not known." : <>{sentence(text(chosen.why) ?? "why was not said")} Chosen by <Say value={chosen.by} />, <Moment iso={text(chosen.at)} />{ended !== null && <>. A press ended this wait, <Moment iso={ended} /></>}</>}</p>
              {admin && route !== null && method !== null && does !== null && <OnDemand label="the form to change it" testId="route-change" open={forms.open === key} onToggle={forms.toggle(key)}>{() => <ChooseForm route={route} method={method} now={does} write={forms.form(key, ROUTES)} />}</OnDemand>}
            </li>
          );
        })}
      </ul>
      {sorted.length > SHOWN && <p className={NOTE}>{SHOWN} of {sorted.length} are shown, those somebody chose for first. Look for another by its name.</p>}
      {rows.length > routes.length && <p className={WARN}>{rows.length - routes.length} could not be read.</p>}
    </div>
  );
}

export default function WithoutAnAnswerScreen() {
  const admin = useAdmin(), query = useQuery<unknown>({ queryKey: ["/api/assurance/gateway/routes"] }), source = served(query);
  const forms = useForms({ what: "this choice", recorded: "Athena-Backend recorded the choice. The process that took it keeps to it now, and each other one within seconds.", feeds: ROUTES, refused: {} });
  return (
    <Section title="When the gateway gets no answer" icon={<Timer className="h-4 w-4 text-primary" />} testId="no-answer-section">
      {forms.became}
      {notKeptYet(query.error) ? <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not take a choice for each route yet. A newer version does.</p>
        : source.state !== "ready" ? <NotInHand source={source} what="what each route does without an answer" /> : <RoutesView answer={source.data} admin={admin} forms={forms} />}
    </Section>
  );
}
