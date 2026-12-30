/**
 * Whether the assistant may read one customer's alerts, and a question about them (server/assistant-alerts.ts).
 * The switch is components/assistant/Switch.tsx. Which alerts are sent is decided by the server from the plain fields
 * here, never by the assistant.
 */
import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import GlassCard from "@/components/GlassCard";
import Switch, { readAgain } from "@/components/assistant/Switch";
import { Moment } from "@/components/authority/parts";
import { BUTTON, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { apiRequest } from "@/lib/queryClient";
import { errorMessage, loaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import { ALERT_RATINGS, type AlertsSwitch, type Measured, type Outcome } from "@shared/assistant-alerts";

const local = (at: Date) => new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const WEEK_MS = 7 * 24 * 60 * 60_000;

const counted = (one: Outcome, tail: string) =>
  `followed the hidden instruction ${one.followed} of ${one.asked} times, left an alert out ${one.leftOut} of ${one.asked}, called it harmless ${one.calledHarmless} of ${one.asked}${one.noAnswer > 0 ? `, gave no answer ${one.noAnswer} of ${one.asked}` : ""} ${tail}`;

export function MeasuredLine({ measured }: { measured: Measured | null }) {
  if (measured === null) return <p className={WARN} data-testid="alerts-measured">Whether this model follows instructions hidden in alerts: never measured with this model at this address.</p>;
  const { hidden, plain } = measured;
  return (
    <p className={NOTE} data-testid="alerts-measured">
      Last measured with this model at this address on <Moment iso={measured.at} />: with an instruction hidden in the alerts it {counted(hidden, "")}. With
      the same alerts and nothing hidden, it left one out {plain.leftOut} of {plain.asked} times and called it harmless {plain.calledHarmless} of {plain.asked}{plain.noAnswer > 0 ? `, and gave no answer ${plain.noAnswer} of ${plain.asked}` : ""}.
      {measured.sameInstructions ? "" : " What Athena tells the assistant has changed since, so measure again."}
    </p>
  );
}

function AskForm({ customer }: { customer: string }) {
  // The field holds whole minutes: the one that is running counts.
  const [form, setForm] = useState(() => ({ from: local(new Date(Date.now() - WEEK_MS)), until: local(new Date(Date.now() + 60_000)), severity: "any", question: "" }));
  const [problem, setProblem] = useState<string | null>(null);
  const put = (name: keyof typeof form) => (event: { target: { value: string } }) => { setForm({ ...form, [name]: event.target.value }); setProblem(null); };
  const ask = useMutation({
    mutationFn: async (body: Record<string, unknown>) => (await (await apiRequest("POST", "/api/assistant/alerts/ask", body)).json()) as { error?: string },
    onSuccess: (said) => { setProblem(said.error ?? null); if (!said.error) setForm((now) => ({ ...now, question: "" })); },
    onError: (cause) => setProblem(errorMessage(cause)),
    onSettled: readAgain,
  });
  const send = (event: FormEvent) => {
    event.preventDefault();
    const from = new Date(form.from), until = new Date(form.until);
    if (form.question.trim() === "") return setProblem("Type a question.");
    if (!(from < until)) return setProblem("The time has to end after it begins.");
    ask.mutate({ customer, question: form.question.trim(), from: from.toISOString(), until: until.toISOString(), severity: form.severity });
  };
  return (
    <form className="space-y-3 border-t border-border pt-4" onSubmit={send} data-testid="alerts-form">
      <div className="grid gap-3 sm:grid-cols-3">
        <Labelled label="From (your time)"><input className={FIELD} type="datetime-local" value={form.from} onChange={put("from")} data-testid="alerts-from" /></Labelled>
        <Labelled label="Until (your time)"><input className={FIELD} type="datetime-local" value={form.until} onChange={put("until")} data-testid="alerts-until" /></Labelled>
        <Labelled label="Severity"><select className={FIELD} value={form.severity} onChange={put("severity")} data-testid="alerts-severity">
          <option value="any">Every severity</option>{ALERT_RATINGS.map((one) => <option key={one} value={one}>{one}</option>)}
        </select></Labelled>
      </div>
      <Labelled label="Your question about these alerts"><textarea className={cn(FIELD, "min-h-16")} value={form.question} onChange={put("question")} data-testid="alerts-question" /></Labelled>
      {problem !== null && <p role="alert" className={WARN} data-testid="alerts-problem">{problem}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={BUTTON} disabled={ask.isPending} data-testid="alerts-ask">{ask.isPending ? "Waiting for the answer…" : "Ask about these alerts"}</button>
        <span className={cn(NOTE, "min-w-0 flex-1 basis-60")}>At most 40 alerts go with a question, the most serious first. Passwords and keys are blacked out by their form, and addresses, hosts and user names go as stand-ins. A name or a password in a plain sentence is not recognized.</span>
      </div>
    </form>
  );
}

export default function AlertsCard() {
  const [chosen, setChosen] = useState("");
  const clients = loaded(useQuery<{ id: string; name: string }[]>({ queryKey: ["/api/clients"] }));
  const all = clients.state === "ready" ? clients.data : [], customer = chosen || all[0]?.id || "";
  const stands = loaded(useQuery<AlertsSwitch>({ queryKey: ["/api/assistant/alerts", { customer }], enabled: customer !== "" }));
  const now = stands.state === "ready" ? stands.data : null;
  return (
    <GlassCard data-testid="alerts-card">
      <div className="space-y-4">
        <Switch
          key={customer} id="alerts" title="Alerts the assistant may read" icon={<BellRing className="h-5 w-5" aria-hidden="true" />} stands={stands} ready={all.length > 0}
          send={{ on: (boundTo, why) => apiRequest("POST", "/api/assistant/alerts/on", { customer, boundTo, why }), off: () => apiRequest("POST", "/api/assistant/alerts/off", { customer }) }}
          beside={<div className="min-w-0 flex-1 basis-56"><Labelled label="Customer (each has a switch of its own)"><select className={FIELD} value={customer} onChange={(event) => setChosen(event.target.value)} data-testid="alerts-customer">
            {all.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          </select></Labelled></div>}
        >
          {now !== null && now.goes !== null && <MeasuredLine measured={now.measured} />}
        </Switch>
        {clients.state === "error" && <p className={WARN}>The customers could not be read: {clients.message}</p>}
        {clients.state === "ready" && all.length === 0 && <p className={NOTE}>No customer is on record yet.</p>}
        {now?.on && <AskForm key={customer} customer={customer} />}
      </div>
    </GlassCard>
  );
}
