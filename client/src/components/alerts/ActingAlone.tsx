/**
 * What Athena may do alone (athena-engine engine/acting_alone.py): for slowing a sender down, holding an address and
 * refusing a request, the step it has shown it can be trusted on, what is missing for the next one, and the cases a
 * person judges. The first sentence says whether the steps decide.
 *
 * Running beside is never drawn as taken, and a record that cannot be read is never drawn as fine. A step down needs
 * one press and is offered even where the rest of the page cannot be read. The engine works everything out: this page
 * computes no share, no number of cases and no missing thing of its own.
 *
 * Nothing here is a stop, and no Stop reads or waits for it.
 */
import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Check, Eye, Minus, ShieldCheck, ShieldQuestion, Square, TriangleAlert } from "lucide-react";
import { ACT_KINDS, AGREED_MOST, type ActKind } from "@shared/acting-alone";
import { changesClients } from "@shared/roles";
import type { PublicUser } from "@shared/schema";
import { ENGINE_NOT_SERVED } from "@shared/engine-lists";
import { obj, text, type Doc } from "@/lib/economics";
import { cn } from "@/lib/utils";
import { BUTTON, CARD, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { Moment, served } from "@/components/authority/parts";
import { SampleModeBanner, actingAloneSample, isSampleMode } from "@/sample";
import ActingCases, { CasesView } from "./ActingCases";
import { AT, KIND_WORDS, NO_SUCH_STEP, Waiting, WasSaid, docs, lines, n, useAct, type Act } from "./actingParts";

export type Standing = "nothing" | "beside" | "taken" | "not_known";
/** Not known unless the engine says it read its record: what it last read is never drawn as what stands. */
export function standingOf(answer: Doc | null): Standing {
  const state = answer?.state;
  return answer?.record_readable === true && (state === "nothing" || state === "beside" || state === "taken") ? state : "not_known";
}

const HEAD: Record<Standing, { word: string; says: string; more: string; box: string; icon: typeof Eye }> = {
  nothing: { word: "No ladder", says: "Athena decides as it did before. No ladder was begun.", more: "A ladder can run beside Athena first. That takes nothing away.", box: "border border-border bg-surface-1/50", icon: Minus },
  beside: { word: "Running beside", says: "Athena decides as before. The steps only run beside it.", more: "What it does is written down as cases to judge. The steps below decide nothing yet.", box: "border-2 border-sky-500/50 bg-sky-500/5", icon: Eye },
  taken: { word: "Taken", says: "The steps decide.", more: "Each kind does what its step lets it do, and no more.", box: "border-2 border-emerald-500/60 bg-emerald-500/10", icon: ShieldCheck },
  not_known: { word: "Not known", says: "Not known: the record of the steps cannot be read.", more: "", box: "border-2 border-dashed border-sev-medium bg-sev-medium/10", icon: ShieldQuestion },
};

export function Headline({ standing, more }: { standing: Standing; more?: string }) {
  const head = HEAD[standing], Icon = head.icon, under = more ?? head.more;
  return (
    <div className={cn("rounded-xl p-4 md:p-5", head.box)} data-testid="acting-headline" data-standing={standing}>
      <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground"><Icon className="h-4 w-4" aria-hidden="true" />{head.word}</p>
      <p className="mt-1 text-[22px] font-semibold leading-[28px] text-foreground md:text-[26px] md:leading-[32px]">{head.says}</p>
      {under && <p className="mt-2 text-[13px] text-muted-foreground">{under}</p>}
    </div>
  );
}

const STEP_WORDS = ["only looks", "proposes", "does it, and it can be taken back", "does it alone"];

function Rungs({ kind, step, unsure }: { kind: ActKind; step: number | null; unsure: boolean }) {
  return (
    <ol className="space-y-1" aria-label={`Steps of: ${KIND_WORDS[kind]}`} data-testid="rungs" data-step={step ?? "none"}>
      {[3, 2, 1, 0].map((at) => {
        const none = kind === "refuse_request" && at === 2, here = !none && step === at;
        return (
          <li key={at} aria-current={here ? "step" : undefined} data-rung={at}
            className={cn("flex items-center gap-2 rounded-md border px-2 py-1.5 text-[13px]", here ? (unsure ? "border-2 border-dashed border-sev-medium font-semibold text-foreground" : "border-2 border-primary bg-primary/10 font-semibold text-foreground") : "border-border/60 text-muted-foreground", none && "border-dashed text-[12px]")}>
            <span className="w-3 shrink-0 text-center tabular-nums">{at}</span>
            <span className="min-w-0 flex-1">{none ? NO_SUCH_STEP : STEP_WORDS[at]}</span>
            {here && <span className="inline-flex shrink-0 items-center gap-1 text-[11px] uppercase"><Check className="h-3.5 w-3.5" aria-hidden="true" />{unsure ? "last said" : "here"}</span>}
          </li>
        );
      })}
    </ol>
  );
}

type Form = "numbers" | "way-back" | "risk" | "up";
/** Which button a line of the engine's missing list gets. A line this console does not know has none. */
const FOR: ReadonlyArray<[RegExp, Form | "judge", string]> = [
  [/how many cases it takes/i, "numbers", "Agree the numbers"],
  [/were judged|how many are wrong|count as wrong/i, "judge", "Judge cases"],
  [/way back/i, "way-back", "Rehearse the way back"],
  [/which risk remains/i, "risk", "Accept the risk"],
];

function Why({ value, set }: { value: string; set: (value: string) => void }) {
  return <Labelled label="Why"><input className={FIELD} value={value} maxLength={500} onChange={(event) => set(event.target.value)} data-testid="field-why" /></Labelled>;
}

/** A form of one press: a line of why, where asked, and its button. */
function Ask({ label, needsWhy = true, note, act, url, body, words, testId }: { label: string; needsWhy?: boolean; note?: string; act: Act; url: string; body: Record<string, unknown>; words: (answer: Doc) => string[]; testId: string }) {
  const [because, setBecause] = useState("");
  const ready = !needsWhy || because.trim() !== "";
  return (
    <form className="space-y-2" data-testid={testId} onSubmit={(event) => { event.preventDefault(); if (ready) act.send(url, needsWhy ? { ...body, because: because.trim() } : body, words); }}>
      {note && <p className={NOTE}>{note}</p>}
      {needsWhy && <Why value={because} set={setBecause} />}
      <button type="submit" className={BUTTON} disabled={act.pending || !ready}>{act.pending ? "Sending…" : label}</button>
    </form>
  );
}

const said = (answer: Doc) => [text(answer.because) ?? text(answer.says) ?? "Recorded."];

function NumbersForm({ kind, act }: { kind: ActKind; act: Act }) {
  const [cases, setCases] = useState(""), [percent, setPercent] = useState(""), [because, setBecause] = useState("");
  const ready = /^[1-9][0-9]{0,3}$/.test(cases) && Number(cases) <= AGREED_MOST && /^[0-9]{1,2}(\.[0-9]{1,2})?$/.test(percent) && because.trim() !== "";
  return (
    <form className="space-y-2" data-testid="form-numbers" onSubmit={(event) => {
      event.preventDefault();
      if (ready) act.send(`${AT}/numbers`, { kind, cases: Number(cases), wrong_at_most_percent: percent, because: because.trim() },
        (done) => [`Recorded: ${n(done.cases)} cases, at most ${text(done.wrong_at_most_percent)} in 100 wrong. Of those cases ${n(done.wrong_ones_allowed)} may be wrong. Only cases first seen from now on count.`]);
    }}>
      <p className={NOTE}>The count begins again. If the share needs more cases than you name, the engine says how many it needs.</p>
      <Labelled label={`How many cases must be judged (1 to ${AGREED_MOST.toLocaleString("en-US")})`}><input className={FIELD} inputMode="numeric" value={cases} onChange={(event) => setCases(event.target.value.trim())} data-testid="field-cases" /></Labelled>
      <Labelled label="At most how many in 100 may be wrong"><input className={FIELD} inputMode="decimal" value={percent} onChange={(event) => setPercent(event.target.value.trim())} data-testid="field-percent" /></Labelled>
      <Why value={because} set={setBecause} />
      <button type="submit" className={BUTTON} disabled={act.pending || !ready}>Agree these numbers</button>
    </form>
  );
}

function RiskForm({ kind, steps, next, act }: { kind: ActKind; steps: number[]; next: number | null; act: Act }) {
  const [step, setStep] = useState(String(next ?? steps[steps.length - 1])), [remains, setRemains] = useState(""), [until, setUntil] = useState("");
  const ready = remains.trim() !== "" && until !== "";
  return (
    <form className="space-y-2" data-testid="form-risk" onSubmit={(event) => {
      event.preventDefault();
      if (ready) act.send(`${AT}/risk`, { kind, step: Number(step), remains: remains.trim(), until }, (done) => [`Recorded: accepted until ${text(done.until)}, for step ${n(done.step)}.`]);
    }}>
      <Labelled label="For which step"><select className={FIELD} value={step} onChange={(event) => setStep(event.target.value)}>{steps.map((one) => <option key={one} value={one}>{one}: {STEP_WORDS[one]}</option>)}</select></Labelled>
      <Labelled label="What can still go wrong"><input className={FIELD} value={remains} maxLength={500} onChange={(event) => setRemains(event.target.value)} data-testid="field-remains" /></Labelled>
      <Labelled label="I accept this until (at most a year ahead)"><input className={FIELD} type="date" value={until} onChange={(event) => setUntil(event.target.value)} data-testid="field-until" /></Labelled>
      <button type="submit" className={BUTTON} disabled={act.pending || !ready}>Accept it in my name</button>
    </form>
  );
}

function Counts({ kind }: { kind: Doc }) {
  const counted = obj(kind.counted), numbers = obj(kind.numbers);
  if (counted === null) return null;
  const judged = n(counted.judged), of = n(counted.of), bad = n(counted.count_as_wrong), bound = n(counted.at_most_percent_wrong), waits = n(counted.without_a_word) ?? 0;
  const apart = (n(counted.cannot_tell) ?? 0) + (n(counted.passed_over) ?? 0) > 0;
  return (
    <div className="space-y-1 text-[13px] text-foreground" data-testid="counts">
      {numbers !== null && <p><span className="font-semibold tabular-nums">{judged ?? "not known"} of {n(numbers.cases) ?? "not known"}</span> agreed cases judged.</p>}
      {of !== null && of > 0 && <p>{bad} of {of} {bad === 1 ? "counts" : "count"} as wrong{apart ? ` (${n(counted.wrong)} wrong, ${n(counted.cannot_tell)} nobody could judge, ${n(counted.passed_over)} skipped)` : ""}{bound === null ? "." : <>: at most <span className="font-semibold">{bound} in 100</span> are wrong, with 95 percent certainty.</>}{numbers !== null && <span className="text-muted-foreground"> Agreed: at most {text(numbers.wrong_at_most_percent)} in 100.</span>}</p>}
      {waits > 0 && <p className="text-muted-foreground">{waits} {waits === 1 ? "case waits" : "cases wait"} for a word.</p>}
    </div>
  );
}

function RestsOn({ kind }: { kind: Doc }) {
  const numbers = obj(kind.numbers), back = obj(kind.way_back), risks = docs(kind.risks);
  return (
    <div className="space-y-2 text-[12px] text-muted-foreground">
      <p>If it is wrong: {text(kind.could_break) ?? "not said"}</p>
      <p>Taking it back: {text(kind.taken_back) ?? "not said"}</p>
      {numbers && <p>Numbers agreed by {text(numbers.by)}, <Moment iso={text(numbers.at)} />: {text(numbers.because)}</p>}
      {back && <div><p>Way back rehearsed by {text(back.by)}, <Moment iso={text(back.at)} />: {back.worked === true ? "it worked" : "it did not work"}.</p><ul className="list-disc pl-5">{lines(back.saw).map((one, i) => <li key={i}>{one}</li>)}</ul></div>}
      {risks.map((one, i) => <p key={i}>Risk on step {n(one.step)}: {text(one.remains)}. Accepted by {text(one.by)} until {text(one.until)}{one.stands === true ? "" : ", no longer"}.</p>)}
    </div>
  );
}

interface CardProps { name: ActKind; kind: Doc | null; standing: Standing; waiting: Doc[]; me: string | null; canWrite: boolean; down: Act; judge: (kind: ActKind) => void }

function KindCard({ name, kind, standing, waiting, me, canWrite, down, judge }: CardProps) {
  const [open, setOpen] = useState<Form | null>(null), act = useAct(), second = useAct();
  const step = n(kind?.step), next = obj(kind?.next), to = n(next?.step), missing = next === null ? [] : lines(next.missing);
  const running = standing === "beside" || standing === "taken";
  const because = text(kind?.because), now = text(kind?.now)?.replace(/^The engine does this as without a ladder\. /, "") ?? null;
  const steps = (Array.isArray(kind?.steps) ? (kind.steps as unknown[]) : []).map(n).filter((one): one is number => one !== null && one > 0);
  const given = new Set<string>();
  const press = (form: Form) => (form === open ? setOpen(null) : setOpen(form));
  const forms: Record<Form, ReactNode> = {
    numbers: <NumbersForm kind={name} act={act} />,
    "way-back": <Ask label="Rehearse now" needsWhy={false} note={text(kind?.rehearsal_shows) ?? undefined} act={act} url={`${AT}/way-back`} body={{ kind: name }} testId="form-way-back"
      words={(done) => [done.worked === true ? "The way back worked." : "The way back did not work, so this kind only looks now.", ...lines(done.saw)]} />,
    risk: <RiskForm kind={name} steps={steps.length > 0 ? steps : [1]} next={to} act={act} />,
    up: <Ask label={`Take it to step ${to}`} act={act} url={`${AT}/up`} body={{ kind: name }} words={said} testId="form-up" />,
  };
  return (
    <section className={cn(CARD, "flex min-w-0 flex-col !space-y-3")} data-testid="kind-card" data-kind={name}>
      <div>
        <h3 className="text-[15px] font-semibold text-foreground">{KIND_WORDS[name]}</h3>
        {text(kind?.does) && <p className={NOTE}>{text(kind?.does)}</p>}
      </div>
      <Rungs kind={name} step={standing === "nothing" ? null : step} unsure={standing === "not_known"} />
      {running && step === null && <p className={WARN}>Which step it stands on is not known.</p>}
      {running && (
        <div className="space-y-1">
          {now && <p className="text-[13px] text-foreground" data-testid="now">{now}</p>}
          {because && <p className={NOTE}>Why this step: {because}{text(kind?.by) ? <> ({text(kind?.by)}, <Moment iso={text(kind?.since)} />)</> : null}</p>}
        </div>
      )}
      {running && kind && <Counts kind={kind} />}
      {waiting.map((one, i) => <Waiting key={n(one.id) ?? i} change={one} title={`A step up to ${n(one.to)} waits for a second person.`} me={me} canWrite={canWrite} act={second} />)}
      {running && waiting.length === 0 && next !== null && (
        <div className="space-y-2" data-testid="next-step">
          <h4 className="text-[13px] font-semibold text-foreground">{missing.length === 0 ? `Nothing is missing for step ${to}.` : `Missing for step ${to}`}</h4>
          <ul className="space-y-2">
            {missing.map((one, i) => {
              const found = FOR.find(([pattern]) => pattern.test(one)), button = found && !given.has(found[1]) ? found : undefined;
              if (button) given.add(button[1]);
              return (
                <li key={i} className="flex gap-2 text-[12px] text-foreground">
                  <Square className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="not done yet" />
                  <div className="min-w-0 space-y-1">
                    <p>{one}</p>
                    {button && (button[1] === "judge" || canWrite) && <button type="button" className={BUTTON} data-testid={`fix-${button[1]}`} aria-expanded={button[1] === "judge" ? undefined : open === button[1]} onClick={() => (button[1] === "judge" ? judge(name) : press(button[1] as Form))}>{button[2]}</button>}
                  </div>
                </li>
              );
            })}
          </ul>
          {canWrite && missing.length === 0 && <button type="button" className={BUTTON} data-testid="button-up" aria-expanded={open === "up"} onClick={() => press("up")}>One step up{next.needs_a_second_operator === true ? " (needs a second person)" : ""}</button>}
        </div>
      )}
      {running && kind && next === null && <p className={NOTE}>{kind.on_record === false ? "A step down is not written yet, so no step up is offered." : "This is the last step."}</p>}
      {open && canWrite && forms[open]}
      <WasSaid act={act} />
      <div className="mt-auto space-y-2 pt-1">
        {canWrite && standing !== "nothing" && <DownButton name={name} act={down} />}
        {kind && <OnDemand label="what it rests on" testId="rests-on">{() => (
          <div className="space-y-2">
            <RestsOn kind={kind} />
            {canWrite && running && <div className="flex flex-wrap gap-2">
              <button type="button" className={BUTTON} onClick={() => press("numbers")}>Agree new numbers</button>
              <button type="button" className={BUTTON} onClick={() => press("way-back")}>Rehearse again</button>
              <button type="button" className={BUTTON} onClick={() => press("risk")}>Accept or renew a risk</button>
            </div>}
          </div>
        )}</OnDemand>}
      </div>
    </section>
  );
}

/** One press, no question first. */
function DownButton({ name, act, named = false }: { name: ActKind; act: Act; named?: boolean }) {
  return (
    <div className="space-y-1">
      <button type="button" className={BUTTON} data-testid={`down-${name}`} onClick={() => act.send(`${AT}/down`, { kind: name }, (done) => [
        text(done.because) ?? "It is down.",
        ...(done.written === false && done.step !== null ? ["It could not be written yet."] : []),
        ...(done.in_force_here === false ? ["What Athena does has not changed."] : ["An address that is refused already is let in again at its own time, or when an operator lets it go."]),
      ])}>{named ? `${KIND_WORDS[name]}: down to “only looks”` : "Down to “only looks”"}</button>
      <WasSaid act={act} />
    </div>
  );
}

/** The steps down where the rest cannot be read: three presses that need nothing from the page. */
export function DownAlone({ downs }: { downs: Record<ActKind, Act> }) {
  return (
    <div className="space-y-2" data-testid="down-alone">
      <h3 className="text-[14px] font-semibold text-foreground">Bring a kind down</h3>
      <p className={NOTE}>One press each. It does not need the rest of this page.</p>
      <div className="flex flex-wrap items-start gap-2">{ACT_KINDS.map((name) => <DownButton key={name} name={name} act={downs[name]} named />)}</div>
    </div>
  );
}

function Ladder({ standing, waiting, me, canWrite }: { standing: Standing; waiting: Doc[]; me: string | null; canWrite: boolean }) {
  const act = useAct(), second = useAct(), [to, setTo] = useState("beside");
  if (standing === "not_known") return null;
  const take = () => <Ask label="Ask that the steps decide" note="A second person reads what Athena will no longer do, and agrees or says no." act={act} url={`${AT}/take`} body={{}} words={said} testId="form-take" />;
  return (
    <div className="space-y-3">
      {waiting.map((one, i) => <Waiting key={n(one.id) ?? i} change={one} title={one.to === "taken" ? "Somebody asks that the steps decide from now on." : `Somebody asks to go back to ${one.to === "beside" ? "running beside" : "no ladder"}.`} me={me} canWrite={canWrite} act={second} />)}
      {canWrite && standing === "nothing" && <div className={CARD}><Ask label="Begin beside" note="Athena goes on as before and writes down what it does. One person is enough." act={act} url={`${AT}/beside`} body={{}} words={said} testId="form-beside" /></div>}
      {canWrite && waiting.length === 0 && (
        <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
          {standing !== "taken" && <OnDemand label="the form to let the steps decide" testId="ladder-take">{take}</OnDemand>}
          {standing === "beside" && <OnDemand label="the form to end running beside" testId="ladder-end">{() => <Ask label="End it" note="Nothing Athena does changes. The steps and what was counted end." act={act} url={`${AT}/leave`} body={{ to: "nothing" }} words={said} testId="form-leave" />}</OnDemand>}
          {standing === "taken" && <OnDemand label="the form to go back" testId="ladder-leave">{() => (
            <div className="space-y-2">
              <Labelled label="Back to"><select className={FIELD} value={to} onChange={(event) => setTo(event.target.value)}><option value="beside">running beside</option><option value="nothing">no ladder</option></select></Labelled>
              <Ask label="Ask to go back" note="Athena then acts by itself again, so a second person agrees." act={act} url={`${AT}/leave`} body={{ to }} words={said} testId="form-leave" />
            </div>
          )}</OnDemand>}
        </div>
      )}
      <WasSaid act={act} />
    </div>
  );
}

const moved = (one: Doc): string => {
  const what = one.kind === "the ladder" ? "The ladder" : KIND_WORDS[one.kind as ActKind] ?? "A kind this console does not know";
  const word = (at: unknown) => (typeof at === "number" ? `step ${at}` : at === "nothing" ? "no ladder" : text(at) ?? "not known");
  return `${what}: ${word(one.from)} to ${word(one.to)}, ${text(one.state) ?? "what became of it is not known"}`;
};

function History({ answer }: { answer: Doc }) {
  const changes = docs(answer.changes);
  return changes.length === 0 ? null : (
    <OnDemand label="who changed what and why" testId="acting-history">{() => (
      <ul className="space-y-2">
        {changes.map((one, i) => <li key={n(one.id) ?? i} className={NOTE}><Moment iso={text(one.at)} />: {moved(one)}. By {text(one.by) || "not named"}{text(one.second) ? `, answered by ${text(one.second)}` : ""}. {text(one.because)}</li>)}
        {answer.more_changes === true && <li className={WARN}>There are older ones that are not listed.</li>}
      </ul>
    )}</OnDemand>
  );
}

const StopIsElsewhere = () => <p className={NOTE} data-testid="stop-is-elsewhere">Nothing on this page is a stop. To stop, go to <Link href="/stops" className="underline">Stops</Link>.</p>;

/** The page from one answer of the engine. `cases` draws the list to judge. */
export function ActingView({ answer, me, canWrite, downs, cases }: { answer: Doc; me: string | null; canWrite: boolean; downs: Record<ActKind, Act>; cases: (kind: ActKind | "") => ReactNode }) {
  const standing = standingOf(answer), kinds = docs(answer.kinds), waiting = docs(answer.waiting), fell = lines(answer.fell);
  const [chosen, setChosen] = useState<ActKind | "">(""), list = useRef<HTMLDivElement>(null);
  const judge = (kind: ActKind) => { setChosen(kind); list.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); list.current?.focus({ preventScroll: true }); };
  return (
    <div className="space-y-5">
      <Headline standing={standing} more={standing === "not_known" ? text(answer.says) ?? "What Athena does meanwhile was not said." : undefined} />
      {fell.length > 0 && <div className="space-y-1 rounded-lg border border-sev-medium/60 bg-sev-medium/10 p-3" data-testid="fell">{fell.map((one, i) => <p key={i} className="flex gap-2 text-[13px] text-foreground"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{one}</p>)}</div>}
      <Ladder standing={standing} waiting={waiting.filter((one) => one.kind === "the ladder")} me={me} canWrite={canWrite} />
      <div className="grid gap-4 lg:grid-cols-3">
        {ACT_KINDS.map((name) => <KindCard key={name} name={name} kind={kinds.find((one) => one.kind === name) ?? null} standing={standing} waiting={waiting.filter((one) => one.kind === name)} me={me} canWrite={canWrite} down={downs[name]} judge={judge} />)}
      </div>
      {standing !== "nothing" && <div ref={list} tabIndex={-1} className="outline-none">{cases(chosen)}</div>}
      <History answer={answer} />
    </div>
  );
}

function Live() {
  const who = useQuery<{ authenticated: boolean; user: PublicUser | null }>({ queryKey: ["/api/auth/check"] });
  const user = who.data?.user ?? null, me = user?.username ?? null;
  // Where the role is not known the buttons stand: the server asks it again on every write.
  const canWrite = user === null || changesClients(user.role);
  const query = useQuery<unknown>({ queryKey: ["/api/engine/acting-alone"], retry: false });
  const downs: Record<ActKind, Act> = { slow_down: useAct(true), hold_address: useAct(true), refuse_request: useAct(true) };
  const source = served(query), code = (query.error as { body?: { code?: unknown } | null } | null)?.body?.code;
  const read = source.state === "ready" ? obj(source.data) : null, answer = obj(read?.answer);
  if (code === ENGINE_NOT_SERVED) return <><p className="text-[15px] text-foreground" data-testid="older-engine">This engine has no ladder yet: a newer version of Athena does.</p><StopIsElsewhere /></>;
  return (
    <>
      {answer !== null ? (
        <ActingView answer={answer} me={me} canWrite={canWrite} downs={downs} cases={(kind) => <ActingCases key={kind} kind={kind} canWrite={canWrite} />} />
      ) : (
        <>
          {source.state === "loading" ? <p className={NOTE} data-testid="read-loading">Reading what Athena may do alone…</p>
            : <Headline standing="not_known" more={source.state === "error" ? source.message : "The answer could not be read."} />}
          {canWrite && <DownAlone downs={downs} />}
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BUTTON} data-testid="button-read-again" disabled={query.isFetching} onClick={() => void query.refetch()}>{query.isFetching ? "Reading" : "Read again"}</button>
        {answer !== null && <span className={NOTE}>Read from the engine at <Moment iso={text(read?.readAt)} absent="a moment that was not said" />.</span>}
      </div>
      <StopIsElsewhere />
    </>
  );
}

function Sample() {
  const { report, cases } = actingAloneSample();
  const downs = { slow_down: useAct(), hold_address: useAct(), refuse_request: useAct() };
  return (
    <>
      <SampleModeBanner />
      <ActingView answer={report as unknown as Doc} me={null} canWrite={false} downs={downs} cases={() => <CasesView answer={cases as unknown as Doc} canWrite={false} />} />
      <StopIsElsewhere />
    </>
  );
}

export default function ActingAlone() {
  return <div className="space-y-5" data-testid="acting-alone">{isSampleMode() ? <Sample /> : <Live />}</div>;
}
