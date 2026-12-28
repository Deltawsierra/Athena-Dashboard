/**
 * Promised fixes (athena-backend assurance/advisories/watch.py): what somebody said of when a
 * fix will be out, in their words, and how it stands today.
 *
 * HOW IT STANDS IS THE BACKEND'S and is never worked out here. "installed" is said only with the
 * day of the component list that shows it; without one, it reads not known. Where a promise was
 * made is a text and never a link: nobody follows an address from here.
 *
 * ONE FORM: an administrator records what they saw when they looked. A new promise is recorded
 * on Athena-Backend. One promise's looks and one form are open at a time.
 */
import { useState, type FormEvent } from "react";
import { CalendarClock } from "lucide-react";
import { known, whole, type RecordPage } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { OnDemand } from "@/components/authority/history";
import { Chip, Fact, Section, When, type Tone } from "@/components/authority/parts";
import { WhatBecame } from "@/components/authority/recordWrite";
import { BUTTON, CARD, FIELD, Labelled, NOTE, NOT_KNOWN, RecordPages, SERVED, Say, WARN, counted, recordsAt, useAdmin, useForms, type FormWrite, type Forms } from "./parts";

const STANDS: Record<string, { chip: string; tone: Tone }> = {
  overdue: { chip: "overdue", tone: "critical" },
  look_now: { chip: "look now", tone: "warning" },
  out_not_installed: { chip: "out, and not installed here", tone: "warning" },
  out_not_known_here: { chip: "out; whether it is installed here is not known", tone: "caution" },
  no_date_promised: { chip: "no day was promised", tone: "caution" },
  waiting: { chip: "waiting for its day", tone: "neutral" },
  withdrawn: { chip: "taken back", tone: "neutral" },
  installed: { chip: "installed", tone: "info" },
};

export interface Stand { state: string; chip: string; tone: Tone }
/** How a promise stands, as served; "installed" only with the day of the list that shows it. */
export function standOf(promise: Doc): Stand {
  const stands = obj(promise.stands), state = text(stands?.state) ?? "";
  if (state === "installed" && text(stands?.list_day) === null) return { state: NOT_KNOWN, chip: "whether it is installed is not known", tone: "caution" };
  const word = known(STANDS, state);
  return { state, chip: word?.chip ?? `not recognised here: ${state || "nothing served"}`, tone: word?.tone ?? "critical" };
}

/** What a promise is about, in one line. */
export const aboutOf = (promise: Doc) =>
  text(promise.product_id) ?? text(promise.advisory_id) ?? (text(promise.finding) === null ? "a product that was not named" : `finding ${promise.finding}`);

/** How late a promise is, in words, or null where it is not overdue. */
export function lateness(promise: Doc): string | null {
  const stands = obj(promise.stands), days = whole(stands?.days_overdue);
  if (stands?.state !== "overdue") return null;
  return `${days === null ? "overdue by a number of days that was not said" : `${counted(days, "day")} overdue`}${stands.nobody_looked_since === true ? "; nobody has looked since that day" : ""}`;
}

const FOUND: Record<string, string> = {
  out: "The fix is out", not_out: "The fix is not out", moved: "The day was moved", withdrawn: "The promise was taken back", could_not_look: "Nobody could look",
};
const ENDS = new Set(["out", "withdrawn"]);

const REFUSED: Record<string, string> = {
  text_malformed: "one of the texts is not one line of the length it takes",
  day_malformed: "one of the days is not one it takes",
  address_not_taken: "where you looked cannot be read, or has a login in it: leave the login out",
  day_out_of_reach: "the day you looked is before the promise or still to come",
  days_out_of_order: "the days are not in order: the next look comes after this one, and a new day not before the promise",
  look_again_on_not_taken: "a next look is needed until the fix is out or taken back, and not taken after",
  new_date_not_taken: "a new day goes only with a day that was moved",
  promise_not_current: "a later promise corrects this one: look for that one",
  too_many_looks: "this promise has as many looks as it takes",
};

function LookForm({ write }: { write: FormWrite }) {
  const [form, setForm] = useState({ looked_on: new Date().toISOString().slice(0, 10), found: "not_out", saw: "", where: "", new_date: "", said_by: "", look_again_on: "" });
  const [problem, setProblem] = useState<string | null>(null);
  const { said, pending, busy, send } = write;
  const moved = form.found === "moved", ends = ENDS.has(form.found), looked = form.found !== "could_not_look";
  const put = (part: Partial<typeof form>) => { setForm({ ...form, ...part }); setProblem(null); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const missing = form.looked_on === "" ? "Say the day you looked." : form.saw.trim() === "" ? "Say what you saw."
      : looked && form.where.trim() === "" ? "Say where you looked: an address or the name of a document."
        : moved && (form.new_date === "" || form.said_by.trim() === "") ? "Say the new day, and who said it."
          : !ends && form.look_again_on === "" ? "Say when to look again."
            : !ends && form.look_again_on <= form.looked_on ? "The next look is after the day of this one." : null;
    if (missing !== null) return setProblem(missing);
    const kept: Array<[string, string]> = [
      ["looked_on", form.looked_on], ["found", form.found], ["saw", form.saw.trim()], ["where", form.where.trim()],
      ["new_date", moved ? form.new_date : ""], ["said_by", form.said_by.trim()], ["look_again_on", ends ? "" : form.look_again_on],
    ];
    send(Object.fromEntries(kept.filter(([, value]) => value !== "")));
  };
  const input = (name: keyof typeof form, type: "text" | "date", most?: number) => (
    <input className={FIELD} type={type} value={form[name]} maxLength={most} disabled={pending} autoComplete="off" onChange={(event) => put({ [name]: event.target.value })} data-testid={`look-${name}`} />
  );
  return (
    <form className="space-y-2" onSubmit={submit} data-testid="look-form">
      <div className="grid gap-2 md:grid-cols-2">
        <Labelled label="The day you looked">{input("looked_on", "date")}</Labelled>
        <Labelled label="What you found">
          <select className={FIELD} value={form.found} disabled={pending} onChange={(event) => put({ found: event.target.value })} data-testid="look-found">
            {Object.entries(FOUND).map(([key, words]) => <option key={key} value={key}>{words}</option>)}
          </select>
        </Labelled>
        <Labelled label="What you saw, in your words">{input("saw", "text", 300)}</Labelled>
        <Labelled label={looked ? "Where: an address or the name of a document" : "Where you tried, if anywhere"}>{input("where", "text", 500)}</Labelled>
        {moved && <Labelled label="The new day">{input("new_date", "date")}</Labelled>}
        {moved && <Labelled label="Who said so">{input("said_by", "text", 200)}</Labelled>}
        {!ends && <Labelled label="Look again on">{input("look_again_on", "date")}</Labelled>}
      </div>
      <p className={NOTE}>A fix that is out is not yet installed: that is read from the next component list, and never from this form.</p>
      {problem !== null && <p role="alert" className={WARN} data-testid="look-problem">{problem}</p>}
      <button type="submit" className={BUTTON} disabled={busy} data-testid="button-look">{pending ? "Recording…" : "Record this look"}</button>
      <WhatBecame said={said} testId="look-said" />
    </form>
  );
}

function Look({ row }: { row: Doc | null }) {
  if (row === null) return <li className={WARN}>A look that could not be read.</li>;
  return (
    <li className="border-t border-border/40 pt-1 text-[12px]" data-testid="look">
      <When iso={text(row.looked_on)} />: <span className="text-foreground">{known(FOUND, text(row.found)) ?? "what was found is not recognised here"}</span>. <Say value={row.saw} />
      <span className="text-muted-foreground">
        .{text(row.where) !== null && <> Seen at <Say value={row.where} />.</>}
        {text(row.new_date) !== null && <> Moved to <When iso={text(row.new_date)} /> by <Say value={row.said_by} />.</>}
      </span>
    </li>
  );
}

function PromiseCard({ deployment, row, admin, forms }: { deployment: string; row: Doc; admin: boolean; forms: Forms }) {
  const stand = standOf(row), stands = obj(row.stands), uuid = text(row.uuid), looks = list(row.looks).map(obj), count = whole(row.look_count);
  const moved = whole(stands?.moved), late = lateness(row), { open, toggle } = forms;
  return (
    <li className={CARD} data-testid="promise" data-state={stand.state}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{aboutOf(row)}</h3>
        <Chip tone={stand.tone}>{stand.chip}</Chip>
        {text(row.product_id) !== null && text(row.advisory_id) !== null && <span className={NOTE}>{text(row.advisory_id)}</span>}
      </div>
      {late !== null && <p className="text-[12px] text-sev-high">{late}.</p>}
      <blockquote className="border-l-2 border-border pl-3 text-[13px] text-foreground [overflow-wrap:anywhere]">
        {text(row.words) === null ? <Say value={null} absent="their words were not served" /> : `“${row.words}”`}
      </blockquote>
      <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-2">
        <Fact label="Said by"><Say value={row.said_by} />{text(row.said_by_role) !== null && <>, <Say value={row.said_by_role} /></>}, on <When iso={text(row.said_on)} /></Fact>
        <Fact label="Where"><Say value={row.said_where} /></Fact>
        <Fact label="Promised for"><When iso={text(stands?.present_date)} absent="no day was given" /></Fact>
        {moved !== 0 && <Fact label="First promised for"><When iso={text(stands?.first_date)} absent="no day was given" />; {moved === null ? "how often it was moved is not known" : `moved ${counted(moved, "time")}`}</Fact>}
        <Fact label="Last looked"><When iso={text(stands?.last_looked_on)} absent="nobody has looked yet" /></Fact>
        {text(stands?.look_again_on) !== null && <Fact label="Look again on"><When iso={text(stands?.look_again_on)} /></Fact>}
        {stand.state === "installed" && <Fact label="Shown by the component list of"><When iso={text(stands?.list_day)} /></Fact>}
        {stand.state === "out_not_installed" && <Fact label="The component list that still shows it"><When iso={text(stands?.list_day)} absent="its day was not said" /></Fact>}
      </div>
      {looks.length > 0 && <ul className="space-y-1">{looks.map((one, index) => <Look key={text(one?.uuid) ?? index} row={one} />)}</ul>}
      {uuid !== null && (count === null || count > looks.length) && (
        <OnDemand label={count === null ? "every look" : `all ${count} looks`} testId="promise-looks" open={open === `looks ${uuid}`} onToggle={toggle(`looks ${uuid}`)}>
          {() => (
            <RecordPages deployment={deployment} named={{ path: SERVED.promises.path, list: "looks", counted: "look_count", what: "the looks for this promise", inner: { list: "looks", id: uuid } }} none="Nobody has looked for this fix yet.">
              {(page) => <ul className="space-y-1">{page.rows.map((one, index) => <Look key={text(one.uuid) ?? index} row={one} />)}</ul>}
            </RecordPages>
          )}
        </OnDemand>
      )}
      {admin && uuid !== null && (
        <OnDemand label="the form for what you saw when you looked" testId="promise-look" open={open === `form ${uuid}`} onToggle={toggle(`form ${uuid}`)}>
          {() => <LookForm write={forms.form(`form ${uuid}`, recordsAt(deployment, `${SERVED.promises.path}/${encodeURIComponent(uuid)}/looks`))} />}
        </OnDemand>
      )}
    </li>
  );
}

function Counts({ page }: { page: RecordPage }) {
  const counts = obj(page.doc.counts);
  if (counts === null) return <p className={WARN}>How many stand at each state could not be read.</p>;
  const said = Object.entries(STANDS).filter(([state]) => whole(counts[state]) !== 0);
  return said.length === 0 ? null : (
    <p className={NOTE} data-testid="promise-counts">
      On <When iso={text(page.doc.as_of)} absent="a day that was not said" />: {said.map(([state, { chip }]) => `${whole(counts[state]) ?? NOT_KNOWN} ${chip}`).join("; ")}.
    </p>
  );
}

export default function FixPromises({ deployment }: { deployment: string }) {
  const admin = useAdmin();
  const forms = useForms({
    what: "this look", recorded: "Athena-Backend recorded what you saw. How the promise stands is read again from it.",
    feeds: recordsAt(deployment, SERVED.promises.path), refused: REFUSED,
  });
  return (
    <Section title="Promised fixes" icon={<CalendarClock className="h-4 w-4 text-primary" />} testId="promises-section">
      <p className={NOTE}>
        What somebody said of when a fix will be out, in their words, and what people saw when they looked. The ones to act on come first.
        A day ends at midnight UTC. Nothing here asks a supplier or sends a mail.
      </p>
      {forms.became}
      <RecordPages deployment={deployment} named={SERVED.promises} none="No promised fix is recorded for this deployment. Fixes that somebody promised and nobody wrote down are not known here.">
        {(page) => (
          <>
            {page.offset === 0 && page.rows.length > 0 && <Counts page={page} />}
            <ul className="space-y-3">{page.rows.map((row, index) => <PromiseCard key={text(row.uuid) ?? index} deployment={deployment} row={row} admin={admin} forms={forms} />)}</ul>
          </>
        )}
      </RecordPages>
    </Section>
  );
}
