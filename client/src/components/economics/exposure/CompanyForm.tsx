/**
 * The form for one figure of several systems: which scenarios, why, a cause that some of them share,
 * and the line somebody accepts for all of them. The scenarios of each system are read one system
 * after the other once the form is open. Only a version in force with a completed run is offered.
 * One policy that covers several systems, and more than one shared cause, are stated on Athena-Backend.
 */
import { useState, type ReactNode } from "react";
import { list, obj, text, type Doc } from "@/lib/economics";
import { type At } from "@/lib/exposure";
import { NOTE, WARN, type FormWrite } from "@/components/records/parts";
import { AMOUNT, Form, chanceFrom, useFields } from "./forms";
import { Known, TEXT, useRead } from "./parts";

const GRID = "grid gap-2 md:grid-cols-2";
type Chosen = Record<string, { shares: boolean }>;

/** The scenarios of one system, and the next system's once these are read. */
function OfSystems({ systems, row }: { systems: Doc[]; row: (scenario: Doc) => ReactNode }) {
  const [now, ...rest] = systems, uuid = text(now?.system);
  const read = useRead(["/api/economics/scenarios", { deployment: uuid ?? undefined }], "the scenarios of this system", { enabled: uuid !== null });
  if (now === undefined) return null;
  const entries = list(read.doc?.scenarios).map(obj).filter((one): one is Doc => one !== null && text(one.uuid) !== null), old = new Set(entries.map((one) => one.supersedes));
  const usable = entries.filter((one) => !old.has(one.uuid) && obj(one.latest_exposure_run)?.status === "completed");
  return (
    <>
      <fieldset className="space-y-1" data-testid="of-system"><legend className="text-[13px] font-semibold text-foreground"><Known value={text(now.name)} /></legend>
        {uuid === null ? <p className={NOTE}>Its scenarios cannot be read: it has no number.</p> : read.doc === null ? read.instead : usable.length === 0 ? <p className={NOTE}>No scenario of it has a completed run, so it cannot be in the figure.</p> : usable.map(row)}
        {typeof read.doc?.next === "number" && <p className={NOTE}>It has more scenarios than the {entries.length} listed here.</p>}
      </fieldset>
      {(uuid === null || read.over) && rest.length > 0 && <OfSystems systems={rest} row={row} />}
    </>
  );
}

export default function CompanyForm({ at, systems, kinds, write }: { at: At; systems: Doc[]; kinds: Doc; write: FormWrite }) {
  const [chosen, choose] = useState<Chosen>({});
  const { form, problem, setProblem, input, select } = useFields({ why: "", currency: "", cause: "", kind: "provider", because: "", percent: "", amount: "", measure: "before_insurance", from: "", line_why: "" }, write.pending);
  const put = (id: string, next: { shares: boolean } | null) => { setProblem(null); choose((held) => { const { [id]: _gone, ...others } = held; return next === null ? others : { ...others, [id]: next }; }); };
  const all = systems.some((one) => one.system === at.deployment) ? systems : [{ system: at.deployment, name: "this system" }, ...systems];
  const send = () => {
    const ids = Object.keys(chosen), sharing = ids.filter((id) => chosen[id].shares), currency = form.currency.trim().toUpperCase(), chance = chanceFrom(form.percent.trim()), amount = form.amount.trim();
    if (ids.length < 2) return setProblem("Choose at least two scenarios.");
    if (form.why.trim() === "" || !/^[A-Z]{3}$/.test(currency)) return setProblem("Say what the figure is for, and its currency by its three letters, as USD.");
    const named = form.cause.trim() !== "" || sharing.length > 0, lined = form.percent.trim() !== "" || amount !== "";
    if (named && (form.cause.trim() === "" || form.because.trim() === "" || sharing.length < 2)) return setProblem("A shared cause needs its name, why it hits them, and at least two scenarios marked as hit by it.");
    if (lined && (chance === null || !AMOUNT.test(amount) || form.from === "" || form.line_why.trim() === "")) return setProblem("A line needs a chance in percent, an amount in digits alone, a day and why it is the line. Or leave all of it empty.");
    write.send({
      scenarios: ids, why: form.why.trim(), currency, seed: 7, policy: "standard_100k",
      ...(named ? { causes: [{ name: form.cause.trim(), kind: form.kind, because: form.because.trim(), scenarios: sharing }] } : {}),
      ...(lined ? { line: { chance, amount, currency, measure: form.measure, why: form.line_why.trim(), from: form.from } } : {}),
    });
  };
  return (
    <Form write={write} problem={problem} onSend={send} button="Draw one figure" testId="company-form">
      <p className={TEXT}>Choose what goes into the figure. Mark what one shared cause hits at the same time.</p>
      <OfSystems systems={all} row={(one) => { const id = text(one.uuid)!, held = chosen[id]; return (
        <div key={id} className="flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-foreground">
          <label className="flex items-center gap-2"><input type="checkbox" checked={held !== undefined} disabled={write.pending} onChange={(event) => put(id, event.target.checked ? { shares: false } : null)} data-testid="choose-scenario" /><Known value={text(one.title)} /></label>
          {held !== undefined && <label className="flex items-center gap-2 text-muted-foreground"><input type="checkbox" checked={held.shares} disabled={write.pending} onChange={(event) => put(id, { shares: event.target.checked })} data-testid="choose-shared" />hit by the shared cause</label>}
        </div>
      ); }} />
      <div className={GRID}>{input("why", "What the figure is for")}{input("currency", "Currency, by its three letters", { most: 3 })}</div>
      <fieldset className="space-y-2"><legend className="text-[13px] font-semibold text-foreground">The cause they share, where there is one</legend><div className={GRID}>{input("cause", "Its name, such as the model provider", { most: 200 })}{select("kind", "What it is", Object.fromEntries(Object.entries(kinds).map(([key, words]) => [key, text(words) ?? key])))}{input("because", "Why it hits them at the same time")}</div></fieldset>
      <fieldset className="space-y-2"><legend className="text-[13px] font-semibold text-foreground">The line you accept for all of them, where there is one</legend><div className={GRID}>{input("percent", "The chance you accept, in percent", { most: 12 })}{input("amount", "That a year costs more than", { most: 24 })}{select("measure", "Counted", { before_insurance: "before insurance", after_insurance: "after insurance" })}{input("from", "In force from", { type: "date" })}{input("line_why", "Why this is the line, and who decided it")}</div></fieldset>
      {write.pending && <p role="status" className={NOTE}>Athena-Backend is drawing 100,000 years of every system together. This can take up to two minutes.</p>}
      {Object.keys(kinds).length === 0 && <p className={WARN}>The kinds of a shared cause are not known, so none can be named here.</p>}
    </Form>
  );
}
