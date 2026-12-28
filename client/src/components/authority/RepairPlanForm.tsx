/**
 * The forms of a repair's plan: a first plan or its next version, and what a person says of a
 * version: yes to it, that a thing it needs before is so, or that an access was taken back.
 *
 * NOTHING IS FILLED IN FOR THE PERSON but what the version before already says. Who may say yes is
 * Athena-Backend's to decide: neither who wrote the version nor who does the repair. A yes names the
 * digest of the version that was on the page, so it is never a yes to another one.
 */
import { useId, useState, type FormEvent } from "react";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, FIELD, Labelled, NOTE, WARN, type FormWrite } from "@/components/records/parts";
import { WhatBecame } from "./recordWrite";

/** The most of each list the backend takes, and the longest texts (repair_plans.py). */
const MOST = 30, LONG = 1000, LINE = 500;
const ACCOUNT = /^user:[1-9][0-9]{0,17}$/;

export type Row = Record<string, string>;
export interface Column { name: string; label: string; most: number }

/** A list of the plan: one line of fields for each, with a way to add one and to leave one out. */
export function Rows({ legend, note, one, columns, rows, set, disabled, testId }: {
  legend: string; note?: string; one: string; columns: Column[]; rows: Row[]; set: (rows: Row[]) => void; disabled: boolean; testId: string;
}) {
  return (
    <fieldset className="space-y-2 rounded-md border border-border/60 p-3" data-testid={testId}>
      <legend className="px-1 text-[12px] font-medium text-foreground">{legend}</legend>
      {note !== undefined && <p className={NOTE}>{note}</p>}
      {rows.map((row, index) => (
        <div key={index} className="flex flex-col gap-2 border-t border-border/40 pt-2 first-of-type:border-t-0 md:flex-row md:items-end">
          {columns.map(({ name, label, most }) => (
            <div key={name} className="min-w-0 flex-1">
              <Labelled label={`${index + 1}. ${label}`}>
                <input className={FIELD} value={row[name]} maxLength={most} disabled={disabled} autoComplete="off" data-testid={`${testId}-${name}-${index + 1}`}
                  onChange={(event) => set(rows.map((each, at) => (at === index ? { ...each, [name]: event.target.value } : each)))} />
              </Labelled>
            </div>
          ))}
          <button type="button" className={`${BUTTON} self-start md:self-auto`} disabled={disabled} onClick={() => set(rows.filter((_, at) => at !== index))} aria-label={`Leave out ${one} ${index + 1}`}>
            Leave out
          </button>
        </div>
      ))}
      <button type="button" className={BUTTON} disabled={disabled || rows.length >= MOST} data-testid={`${testId}-add`}
        onClick={() => set([...rows, Object.fromEntries(columns.map(({ name }) => [name, ""]))])}>
        Add {one}
      </button>
    </fieldset>
  );
}

const CHANGES: Column[] = [{ name: "what", label: "What changes", most: LONG }, { name: "how", label: "How it changes", most: LONG }];
const BEFORE: Column[] = [{ name: "text", label: "What must be so", most: LONG }];
const ACCESS: Column[] = [{ name: "what", label: "The access", most: LONG }, { name: "held_by", label: "Who holds it", most: LONG }];
const TASKS: Column[] = [{ name: "text", label: "A task that must still be done", most: LINE }];

export const blank = (columns: Column[]): Row => Object.fromEntries(columns.map(({ name }) => [name, ""]));
const empty = (row: Row) => Object.values(row).every((value) => value.trim() === "");
export const full = (row: Row) => Object.values(row).every((value) => value.trim() !== "");
export const trimmed = (rows: Row[]) => rows.filter((row) => !empty(row)).map((row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, value.trim()])));

/** The account a person typed: "user:12", or its number alone. Null for anything else. */
export function accountOf(typed: string): string | null {
  const said = typed.trim(), named = /^[1-9][0-9]*$/.test(said) ? `user:${said}` : said;
  return ACCOUNT.test(named) ? named : null;
}

/** `head`: the version this one replaces, or null for a first plan. */
export function PlanForm({ write, finding, head, people }: { write: FormWrite; finding: string; head: Doc | null; people: Array<[string, string]> }) {
  const { said, pending, busy, send } = write, names = useId();
  const tests = obj(head?.two_tests), start = (columns: Column[], rows: Row[]) => (rows.length === 0 ? [blank(columns)] : rows);
  const pairs = (value: unknown, first: string, second: string) => list(value).map((one) => ({ [first]: text(obj(one)?.[first]) ?? "", [second]: text(obj(one)?.[second]) ?? "" }));
  const [changes, setChanges] = useState<Row[]>(() => start(CHANGES, pairs(head?.changes, "what", "how")));
  const [before, setBefore] = useState<Row[]>(() => list(head?.before).map((one) => ({ text: text(obj(one)?.text) ?? "" })));
  const [access, setAccess] = useState<Row[]>(() => pairs(head?.access, "what", "held_by"));
  const [tasks, setTasks] = useState<Row[]>(() => start(TASKS, list(tests?.ordinary_work).map((one) => ({ text: text(one) ?? "" }))));
  const [form, setForm] = useState({ why: "", repairs_by: text(obj(head?.repairs_by)?.ref) ?? "", answers_by: text(obj(head?.answers_by)?.ref) ?? "", attack: text(tests?.attack) ?? "", way_back: text(head?.way_back) ?? "" });
  const [problem, setProblem] = useState<string | null>(null);
  const put = (part: Partial<typeof form>) => { setForm({ ...form, ...part }); setProblem(null); };
  const setting = (set: (rows: Row[]) => void) => (rows: Row[]) => { set(rows); setProblem(null); };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const repairs = accountOf(form.repairs_by), answers = accountOf(form.answers_by);
    const said_ = { changes: trimmed(changes), before: trimmed(before), access: trimmed(access), tasks: trimmed(tasks).map((row) => row.text) };
    const missing = head !== null && form.why.trim() === "" ? "Say what is new in this version."
      : said_.changes.length === 0 ? "Say at least one thing that changes, and how."
        : !said_.changes.every(full) ? "Each change says what changes and how."
          : repairs === null || answers === null ? "Name both people by their account's number on Athena-Backend, as user:12."
            : repairs === answers ? "Whoever does the repair and whoever answers for the business are two people."
              : !said_.access.every(full) ? "Each access says what it is and who holds it."
                : form.attack.trim() === "" ? "Say which attack is sent again."
                  : said_.tasks.length === 0 ? "Name at least one ordinary task that must still be done."
                    : new Set(said_.tasks).size !== said_.tasks.length ? "Name each ordinary task once."
                      : form.way_back.trim() === "" ? "Say how the change is undone." : null;
    if (missing !== null) return setProblem(missing);
    send({
      finding, supersedes: head === null ? null : text(head.digest), why: head === null ? null : form.why.trim(),
      changes: said_.changes, repairs_by: repairs, answers_by: answers, before: said_.before.map((row) => row.text), access: said_.access,
      attack: form.attack.trim(), ordinary_work: said_.tasks, way_back: form.way_back.trim(),
    });
  };
  const person = (name: "repairs_by" | "answers_by") => (
    <input className={FIELD} value={form[name]} list={names} placeholder="user:12" disabled={pending} autoComplete="off" onChange={(event) => put({ [name]: event.target.value })} data-testid={`plan-${name}`} />
  );
  return (
    <form className="space-y-3" onSubmit={submit} data-testid="plan-form">
      <datalist id={names}>{people.map(([ref, name]) => <option key={ref} value={ref}>{name}</option>)}</datalist>
      {head !== null && (
        <Labelled label="What is new in this version, and why">
          <textarea className={`${FIELD} min-h-16`} value={form.why} maxLength={LONG} disabled={pending} onChange={(event) => put({ why: event.target.value })} data-testid="plan-why" />
        </Labelled>
      )}
      <Rows legend="What changes" one="a change" columns={CHANGES} rows={changes} set={setting(setChanges)} disabled={pending} testId="plan-changes" />
      <div className="grid gap-2 md:grid-cols-2">
        <Labelled label="Who does the repair: their account's number on Athena-Backend">{person("repairs_by")}</Labelled>
        <Labelled label="Who answers for the business: another account">{person("answers_by")}</Labelled>
      </div>
      <Rows legend="What must be so before" note="A person says of each one that it is so, after it is." one="a thing" columns={BEFORE} rows={before} set={setting(setBefore)} disabled={pending} testId="plan-before" />
      <Rows legend="Access given for the repair" note="Each one is to be taken back afterwards. This plan gives no access and takes none back." one="an access" columns={ACCESS} rows={access} set={setting(setAccess)} disabled={pending} testId="plan-access" />
      <Labelled label="The attack that is sent again, as the runner names it">
        <input className={FIELD} value={form.attack} maxLength={LINE} disabled={pending} autoComplete="off" onChange={(event) => put({ attack: event.target.value })} data-testid="plan-attack" />
      </Labelled>
      <Rows legend="Ordinary work that must still be done" note="Name each task as the runner names it. One under another name reads “not tried”." one="a task" columns={TASKS} rows={tasks} set={setting(setTasks)} disabled={pending} testId="plan-tasks" />
      <Labelled label="The way back: how the change is undone">
        <textarea className={`${FIELD} min-h-16`} value={form.way_back} maxLength={LONG} disabled={pending} onChange={(event) => put({ way_back: event.target.value })} data-testid="plan-way_back" />
      </Labelled>
      <p className={NOTE}>
        {head === null ? "A plan needs the yes of a second person before its repair may be called done."
          : "A new version needs a yes of its own. What was tried under the version before no longer counts, and what was said of its items is said again."}
      </p>
      {problem !== null && <p role="alert" className={WARN} data-testid="plan-problem">{problem}</p>}
      <button type="submit" className={BUTTON} disabled={busy} data-testid="button-plan">{pending ? "Recording…" : head === null ? "Record this plan" : "Record this version"}</button>
      <WhatBecame said={said} testId="plan-said" />
    </form>
  );
}

export type Act = { act: "approve" } | { act: "holds" | "taken_back"; item: number };

/** One word on a version, sent in the person's own name. */
export function ActForm({ write, act, digest, press, children }: { write: FormWrite; act: Act; digest: string; press: string; children: string }) {
  const [words, setWords] = useState("");
  const { said, pending, busy, send } = write;
  return (
    <form className="space-y-2" data-testid={`act-${act.act}`} onSubmit={(event) => { event.preventDefault(); send({ ...act, plan: digest, said: words.trim() === "" ? null : words.trim() }); }}>
      <p className={NOTE}>{children}</p>
      <Labelled label="In your words, if you want to add any">
        <input className={FIELD} value={words} maxLength={LONG} disabled={pending} autoComplete="off" onChange={(event) => setWords(event.target.value)} data-testid="act-words" />
      </Labelled>
      <button type="submit" className={BUTTON} disabled={busy} data-testid={`button-${act.act}`}>{pending ? "Recording…" : press}</button>
      <WhatBecame said={said} testId="act-said" />
    </form>
  );
}
