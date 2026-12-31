/**
 * Two questions about what a person hands in (athena-engine engine/finding_reading.py): how far a finding went and
 * what could be done about it, and whether a repair was any good. The engine answers and keeps nothing, and neither
 * does this console. IT DOES NONE OF THE OPTIONS: there is no button beside one. What no record shows reads "not
 * known", and that a repair kept an attack out is said only where the answer says so. No Stop is on these pages or waits for an answer.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Scale, Search } from "lucide-react";
import { LOGS_MOST } from "@shared/engine-lists";
import { known, sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { ApiError, apiRequest } from "@/lib/queryClient";
import { BUTTON, CARD, FIELD, Labelled, NOTE, Say, WARN, lines } from "@/components/records/parts";
import { Chip, Fact, Moment, Section, type Tone } from "@/components/authority/parts";
import { DOES } from "./Policy";

export function useQuestion(url: string) {
  const ask = useMutation({ mutationFn: async (body: Record<string, unknown>) => (await apiRequest("POST", url, body)).json() as Promise<unknown> });
  const error = ask.error instanceof ApiError ? ask.error.message : ask.error !== null ? "No answer came: ask again. Nothing was kept of it." : null;
  return { pending: ask.isPending, error, answer: ask.data === undefined ? null : obj(ask.data) ?? {}, ask: (body: Record<string, unknown>) => { if (!ask.isPending) ask.mutate(body); } };
}

/** The engine's answer, or its words where it could not be worked out. */
function Answered({ read, children }: { read: Doc | null; children: (made: Doc) => ReactNode }) {
  if (read === null) return null;
  const outer = obj(read.answer), made = obj(outer?.answer);
  return (
    <div className="space-y-3 border-t border-border/50 pt-3" data-testid="asked-answer">
      {made !== null ? children(made) : <p className={WARN}>Not worked out. <Say value={outer?.page} absent="The engine did not say why." /></p>}
      <p className={NOTE}>Answered at <Moment iso={text(read.readAt)} />. Nothing of it is kept: print this page if you need it.</p>
    </div>
  );
}

const SHOWS: Record<string, string> = {
  asked_whether_it_is_there: "Somebody asked whether it is there", attack_text_in_a_request: "A request with the text of an attack", many_requests: "Many requests", answered_as_usual: "It was answered as usual",
  content_handed_over: "Content was handed over", output_in_the_answer: "The answer holds the output of a command", answers_as_slow_as_asked: "Answers came as slowly as was asked", program_started: "A program started",
  call_to_a_name_only_the_request_had: "A call to a name that only the request had", account_or_key_added: "An account or a key was added", instructions_from_outside: "Instructions came from outside", started_again_by_itself: "Something starts again by itself",
};
const WEAK: Record<string, string> = {
  not_known: "Not known", sql_injection: "SQL injection", xss: "Script in a page", directory_traversal: "A path out of its folder", probe_answered: "A probe that was answered", auth_bruteforce: "Guessed sign-ins", command_injection: "Command injection",
  unsafe_reading_of_data: "Unsafe reading of data", server_makes_the_request: "The server makes the request", file_put_where_it_runs: "A file put where it runs", missing_permission_check: "A missing permission check", stolen_key: "A stolen key",
};
const STAGES: Record<string, string> = { looked_for: "Somebody looked for it", tried: "It was tried", code_ran: "Code ran", taken_over: "It was taken over" };
const HEAD = "text-[13px] font-semibold text-foreground", TEXT = "text-[13px] text-foreground";

export function FindingView({ made }: { made: Doc }) {
  const far = obj(made.how_far), proposal = obj(made.proposal), evidence = obj(made.evidence), options = list(proposal?.options).map(obj), begin = text(proposal?.begin_with), most = whole(evidence?.at_most_seconds);
  return (
    <>
      <p className="text-[15px] font-semibold text-foreground" data-testid="probably"><Say value={proposal?.what_probably_happened} absent="What probably happened was not said." /></p>
      <Fact label="The weakness"><Say value={made.mechanism} /></Fact>
      <ul className="grid gap-2 md:grid-cols-2" data-testid="how-far">
        {Object.entries(STAGES).map(([stage, label]) => {
          const one = obj(far?.[stage]), state = text(one?.state) ?? "not known";
          return (
            <li key={stage} className={CARD} data-stage={stage} data-state={state}>
              <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">{label} <Chip tone={state === "shown" ? "warning" : "neutral"}>{state}</Chip></p>
              {text(one?.because) !== null && <p className={NOTE}>{sentence(text(one?.because)!)}</p>}
              {list(one?.shown_by).map(obj).map((by, i) => <p key={i} className={NOTE}>By <Say value={by?.what} /> (<Say value={by?.source} />, <Say value={by?.record} />, <Moment iso={text(by?.at)} />)</p>)}
            </li>
          );
        })}
      </ul>
      <Fact label="What an alert like this may do by itself"><span className="text-foreground">{lines(evidence?.may_do_by_itself).map((one) => known(DOES, one) ?? "something this console does not know").join(", ") || "not known"}{most !== null && most > 0 ? `, for at most ${most} seconds` : ""}</span></Fact>
      <div className="grid gap-3 md:grid-cols-2">
        <section><h4 className={HEAD}>What else could explain it</h4><ul className={`list-disc pl-5 ${TEXT}`}>{lines(proposal?.what_else_could_explain_it).map((one, i) => <li key={i}>{sentence(one)}</li>)}</ul></section>
        <section><h4 className={HEAD}>What is not known</h4><ul className={`list-disc pl-5 ${TEXT}`}>{lines(proposal?.not_known).map((one, i) => <li key={i}>{sentence(one)}</li>)}</ul></section>
      </div>
      <section className="space-y-2">
        <h4 className="text-[14px] font-semibold text-foreground">What could be done</h4>
        <p className={NOTE}>This console does none of these. A person decides, and does it where it is done.</p>
        <ol className="space-y-2" data-testid="options">
          {options.map((one, i) => (
            <li key={i} className={CARD} data-testid="option">
              <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground"><Say value={one?.what} absent="An option that was not named" />{begin !== null && one?.option === begin && <Chip tone="info">begin here</Chip>}</p>
              <Fact label="Reaches"><Say value={one?.reaches} /></Fact>
              <Fact label="Could break"><Say value={one?.could_break} /></Fact>
              <Fact label="To take it back"><Say value={one?.taking_it_back} /></Fact>
              <Fact label="Before it"><Say value={one?.needs_first} /></Fact>
              <Fact label="By itself"><Say value={one?.by_itself} /></Fact>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

interface Row { shows: string; source: string; record: string; at: string; tied: string }
const EMPTY: Row = { shows: "", source: "", record: "", at: "", tied: "" };

export function AskFinding() {
  const { pending, error, answer, ask } = useQuestion("/api/engine/ask/finding");
  const [form, setForm] = useState({ finding: "", service: "", path: "", weakness: "not_known", also: "" }), [rows, setRows] = useState<Row[]>([EMPTY]), [looked, setLooked] = useState<string[]>([]), [problem, setProblem] = useState<string | null>(null);
  const put = (at: number, some: Partial<Row>) => { setRows(rows.map((row, i) => (i === at ? { ...row, ...some } : row))); setProblem(null); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const given = rows.filter((row) => Object.values(row).some((value) => value.trim() !== ""));
    if (form.finding.trim() === "" || form.service.trim() === "") return setProblem("Name the finding and the service.");
    if (given.some((row) => row.shows === "" || row.source.trim() === "" || row.record.trim() === "" || Number.isNaN(new Date(row.at).getTime()))) return setProblem("Each record says what it shows, who says so, where it is and when.");
    ask({
      finding: form.finding.trim(), service: form.service.trim(), weakness: form.weakness, ...(form.path.trim() === "" ? {} : { path: form.path.trim() }),
      looked_through: looked, could_also_be: form.also.trim() === "" ? [] : [form.also.trim()],
      records: given.map((row) => ({ shows: row.shows, source: row.source.trim(), record: row.record.trim(), at: new Date(row.at).toISOString(), ...(row.tied.trim() === "" ? {} : { tied_by: row.tied.trim() }) })),
    });
  };
  const input = (name: "finding" | "service" | "path" | "also", label: string) => <Labelled label={label}><input className={FIELD} value={form[name]} maxLength={200} onChange={(event) => { setForm({ ...form, [name]: event.target.value }); setProblem(null); }} data-testid={`finding-${name}`} /></Labelled>;
  return (
    <Section title="A finding, and what could be done" icon={<Search className="h-4 w-4 text-primary" />} testId="ask-finding">
      <p className={NOTE}>Hand in what you have on record. The engine says how far it went, by which record, and what each answer could break. What no record shows stays not known.</p>
      <form className="space-y-3" onSubmit={submit}>
        <div className="grid gap-2 md:grid-cols-2">
          {input("finding", "The finding, in your words")}{input("service", "The service")}{input("path", "The path, if there is one")}
          <Labelled label="Which weakness"><select className={FIELD} value={form.weakness} onChange={(event) => setForm({ ...form, weakness: event.target.value })} data-testid="finding-weakness">{Object.entries(WEAK).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></Labelled>
        </div>
        {rows.map((row, i) => (
          <fieldset key={i} className="grid gap-2 rounded-md border border-border/60 p-3 md:grid-cols-5">
            <legend className="px-1 text-[12px] font-medium text-foreground">Record {i + 1}</legend>
            <Labelled label="What it shows"><select className={FIELD} value={row.shows} onChange={(event) => put(i, { shows: event.target.value })} data-testid={`record-shows-${i + 1}`}><option value="">Choose</option>{Object.entries(SHOWS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></Labelled>
            <Labelled label="Who says so"><input className={FIELD} value={row.source} maxLength={200} onChange={(event) => put(i, { source: event.target.value })} data-testid={`record-source-${i + 1}`} /></Labelled>
            <Labelled label="Where it is"><input className={FIELD} value={row.record} maxLength={200} onChange={(event) => put(i, { record: event.target.value })} data-testid={`record-record-${i + 1}`} /></Labelled>
            <Labelled label="When (your time)"><input className={FIELD} type="datetime-local" step={1} value={row.at} onChange={(event) => put(i, { at: event.target.value })} data-testid={`record-at-${i + 1}`} /></Labelled>
            <Labelled label="What ties it to this"><input className={FIELD} value={row.tied} maxLength={200} onChange={(event) => put(i, { tied: event.target.value })} data-testid={`record-tied-${i + 1}`} /></Labelled>
          </fieldset>
        ))}
        <button type="button" className={BUTTON} disabled={rows.length >= 20} onClick={() => setRows([...rows, EMPTY])} data-testid="button-add-record">Add a record</button>
        <fieldset className="flex flex-wrap gap-4">
          <legend className={NOTE}>Tick a stage only if every record of it was looked through</legend>
          {Object.entries(STAGES).map(([stage, label]) => <label key={stage} className="flex items-center gap-2 text-[12px] text-foreground"><input type="checkbox" checked={looked.includes(stage)} data-testid={`looked-${stage}`} onChange={(event) => setLooked(event.target.checked ? [...looked, stage] : looked.filter((one) => one !== stage))} />{label}</label>)}
        </fieldset>
        {input("also", "What you already know could explain it, such as a test somebody ordered")}
        {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
        <button type="submit" className={BUTTON} disabled={pending} data-testid="button-ask">{pending ? "Asking…" : "Ask the engine"}</button>
        {error !== null && <p role="alert" className={WARN} data-testid="asked-error">{error}</p>}
      </form>
      <Answered read={answer}>{(made) => <FindingView made={made} />}</Answered>
    </Section>
  );
}

const VERDICT: Record<string, [words: string, tone: Tone]> = { held: ["It kept the attack out.", "positive"], "did not hold": ["It did not keep the attack out.", "critical"], "not known": ["Whether it was any good is not known.", "neutral"] };
const n = (value: unknown) => whole(value)?.toLocaleString("en-US") ?? "not known";
export function RepairView({ made }: { made: Doc }) {
  const verdict = known(VERDICT, text(made.verdict)) ?? VERDICT["not known"];
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-foreground" data-testid="repair-verdict"><Chip tone={verdict[1]}>{text(made.change) ?? "the change"}</Chip> {verdict[0]}</p>
      <ul className={`list-disc pl-5 ${TEXT}`}>{lines(made.because).map((one, i) => <li key={i}>{sentence(one)}</li>)}</ul>
      <ul className="grid gap-2 md:grid-cols-2">
        {(["before", "after"] as const).map((name) => {
          const one = obj(made[name]);
          return (
            <li key={name} className={CARD} data-testid={`log-${name}`}>
              <h4 className={HEAD}>The log from {name}</h4>
              <p className={NOTE}><Say value={one?.first} absent="time not known" /> to <Say value={one?.last} absent="time not known" /></p>
              <Fact label="Lines read">{n(one?.read)} of {n(one?.lines)}</Fact>
              <Fact label="Tried">{n(one?.tried)}, worked {n(one?.worked)}</Fact>
              <Fact label="Other requests">{n(one?.ordinary)}, answered {n(one?.ordinary_answered)}</Fact>
            </li>
          );
        })}
      </ul>
      <p className={NOTE}><Say value={made.cannot_tell} absent="What this cannot tell was not said." /></p>
    </>
  );
}

export function AskRepair() {
  const { pending, error, answer, ask } = useQuestion("/api/engine/ask/repair"), [form, setForm] = useState({ name: "", at: "", path: "", mark: "", before: "", after: "" }), [problem, setProblem] = useState<string | null>(null);
  const put = (some: Partial<typeof form>) => { setForm({ ...form, ...some }); setProblem(null); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const missing = form.name.trim() === "" || Number.isNaN(new Date(form.at).getTime()) ? "Name the change and when it was made."
      : !form.path.trim().startsWith("/") ? "Name the path, from its first slash."
        : form.before.trim() === "" || form.after.trim() === "" ? "Both logs are needed."
          : new Blob([form.before, form.after]).size > LOGS_MOST ? `The two logs are longer than this console sends: at most ${LOGS_MOST.toLocaleString("en-US")} bytes together. Hand in the lines around the change.` : null;
    if (missing !== null) return setProblem(missing);
    ask({ change: { name: form.name.trim(), at: new Date(form.at).toISOString() }, path: form.path.trim(), ...(form.mark.trim().length < 2 ? {} : { marked_by: form.mark.trim() }), before: form.before, after: form.after });
  };
  const field = (name: "name" | "path" | "mark", label: string) => <Labelled label={label}><input className={FIELD} value={form[name]} maxLength={200} onChange={(event) => put({ [name]: event.target.value })} data-testid={`repair-${name}`} /></Labelled>;
  return (
    <Section title="Was the repair any good" icon={<Scale className="h-4 w-4 text-primary" />} testId="ask-repair">
      <p className={NOTE}>Hand in the web server&apos;s log from before the change and from after it. If nobody tried again after the change, that does not show that it held.</p>
      <form className="space-y-3" onSubmit={submit}>
        <div className="grid gap-2 md:grid-cols-2">
          {field("name", "What was changed")}
          <Labelled label="When (your time)"><input className={FIELD} type="datetime-local" value={form.at} onChange={(event) => put({ at: event.target.value })} data-testid="repair-at" /></Labelled>
          {field("path", "The path that was attacked")}{field("mark", "What marks the attack in a request, if you know it")}
        </div>
        <div className="grid gap-2 md:grid-cols-2">{(["before", "after"] as const).map((name) => <Labelled key={name} label={`The log from ${name}`}><textarea className={`${FIELD} h-32 font-mono`} value={form[name]} onChange={(event) => put({ [name]: event.target.value })} data-testid={`repair-${name}`} /></Labelled>)}</div>
        {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
        <button type="submit" className={BUTTON} disabled={pending} data-testid="button-ask">{pending ? "Asking…" : "Compare the two"}</button>
        {error !== null && <p role="alert" className={WARN} data-testid="asked-error">{error}</p>}
      </form>
      <Answered read={answer}>{(made) => <RepairView made={made} />}</Answered>
    </Section>
  );
}
