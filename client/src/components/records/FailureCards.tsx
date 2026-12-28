/**
 * A card for each failure (athena-backend assurance/records/failure_cards.py): what brings it
 * about, what goes wrong, who mends it, and who looks after the customer meanwhile.
 *
 * What a card does not say reads "not recorded", and an open failure without a card is named
 * first. There is no score. Two people are named and never one: the backend refuses the same
 * account twice, and one that is no longer active is said to be so.
 *
 * ONE FORM: an administrator names the two and says what is known. A change is the next
 * revision; the one before it stays. What tested the failure is carried over as it stands and
 * is not edited here.
 */
import { useState, type FormEvent } from "react";
import { IdCard } from "lucide-react";
import { whole, type RecordPage } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { OnDemand } from "@/components/authority/history";
import { Absent, Chip, Fact, Section, When } from "@/components/authority/parts";
import { WhatBecame } from "@/components/authority/recordWrite";
import { BUTTON, CARD, FIELD, Labelled, NOTE, NOT_KNOWN, RecordPages, SERVED, Say, WARN, counted, recordsAt, useAdmin, useForms, type FormWrite, type Forms } from "./parts";

const KINDS: Record<string, string> = { finding: "a finding", chain_outcome: "a chain that broke its rule" };
const REFUSED: Record<string, string> = {
  subject_malformed: "the failure is not named as it takes one",
  subject_unknown: "this deployment has no such failure on record now",
  owner_malformed: "an account is not named as it takes one",
  owner_not_active: "one of the two is not an active account there",
  owners_are_one_person: "whoever mends it and whoever looks after the customer are two people",
  failure_class_unknown: "it does not know that kind of failure",
  text_malformed: "one of the texts is longer than it takes",
  evidence_unknown: "a record that tested it no longer stands: read the card again first",
  evidence_malformed: "what tested it is not named as it takes it",
  supersedes_not_head: "another revision was written before this one arrived: read the card again first",
  nothing_changed: "it says what the revision in force already says",
  raced: "another revision was written at the same moment: read the card again first",
};

/** An account as typed, "12" or "user:12", as the backend names one; null for anything else. */
export const accountOf = (typed: string): string | null => {
  const spelled = /^(?:user:)?([1-9][0-9]{0,17})$/.exec(typed.trim());
  return spelled === null ? null : `user:${spelled[1]}`;
};

/** Every account the cards of a page name, for the form to offer. */
function peopleOn(page: RecordPage): Array<[ref: string, name: string]> {
  const found = new Map<string, string>();
  for (const row of page.rows) for (const side of ["engineering_owner", "customer_owner"]) {
    const one = obj(row[side]), ref = text(one?.ref), name = text(one?.name);
    if (ref !== null && name !== null && one?.active === true) found.set(ref, name);
  }
  return Array.from(found);
}

interface FormOf { subject: { kind: string; ref: string }; card: Doc | null; kinds: Array<[string, string]>; people: Array<[string, string]> }

function CardForm({ write, subject, card, kinds, people }: FormOf & { write: FormWrite }) {
  const tested = list(card?.tested_by).map(obj), stand = tested.filter((one): one is Doc => one?.stands === true);
  const [form, setForm] = useState({
    engineering_owner: text(obj(card?.engineering_owner)?.ref) ?? "", customer_owner: text(obj(card?.customer_owner)?.ref) ?? "",
    failure_class: text(card?.failure_class) ?? "undetermined", trigger: text(card?.trigger) ?? "", effect: text(card?.effect) ?? "", noticed_by: text(card?.noticed_by) ?? "",
  });
  const [problem, setProblem] = useState<string | null>(null);
  const { said, pending, busy, send } = write;
  const put = (part: Partial<typeof form>) => { setForm({ ...form, ...part }); setProblem(null); };
  const offered = `people-${subject.ref}`, choices = kinds.some(([key]) => key === form.failure_class) ? kinds : [[form.failure_class, "as it stands"] as [string, string], ...kinds];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const mends = accountOf(form.engineering_owner), looks = accountOf(form.customer_owner), said_ = (words: string) => (words.trim() === "" ? null : words.trim());
    if (mends === null || looks === null) return setProblem("Name both accounts by their numbers on Athena-Backend, as user:12.");
    if (mends === looks) return setProblem("Whoever mends it and whoever looks after the customer are two people.");
    send({
      subject, engineering_owner: mends, customer_owner: looks, failure_class: form.failure_class,
      trigger: said_(form.trigger), effect: said_(form.effect), noticed_by: said_(form.noticed_by),
      tested_by: stand.map((one) => ({ kind: one.kind, ref: one.ref })), supersedes: text(card?.uuid),
    });
  };
  const owner = (name: "engineering_owner" | "customer_owner") => (
    <input className={FIELD} value={form[name]} list={offered} placeholder="user:12" disabled={pending} autoComplete="off" onChange={(event) => put({ [name]: event.target.value })} data-testid={`card-${name}`} />
  );
  const words = (name: "trigger" | "effect" | "noticed_by") => (
    <textarea className={`${FIELD} min-h-16`} value={form[name]} maxLength={1000} disabled={pending} onChange={(event) => put({ [name]: event.target.value })} data-testid={`card-${name}`} />
  );
  return (
    <form className="space-y-2" onSubmit={submit} data-testid="card-form">
      <datalist id={offered}>{people.map(([ref, name]) => <option key={ref} value={ref}>{name}</option>)}</datalist>
      <div className="grid gap-2 md:grid-cols-2">
        <Labelled label="Who mends it: their account's number on Athena-Backend">{owner("engineering_owner")}</Labelled>
        <Labelled label="Who looks after the customer: another account">{owner("customer_owner")}</Labelled>
        <Labelled label="What kind of failure it is">
          <select className={FIELD} value={form.failure_class} disabled={pending} onChange={(event) => put({ failure_class: event.target.value })} data-testid="card-class">
            {choices.map(([key, says]) => <option key={key} value={key}>{key}: {says}</option>)}
          </select>
        </Labelled>
        <Labelled label="How it was noticed">{words("noticed_by")}</Labelled>
        <Labelled label="What brings it about">{words("trigger")}</Labelled>
        <Labelled label="What goes wrong">{words("effect")}</Labelled>
      </div>
      <p className={NOTE}>
        Leave empty what nobody knows: it then reads not recorded.
        {stand.length > 0 && ` ${counted(stand.length, "record")} that tested it ${stand.length === 1 ? "is" : "are"} carried over.`}
        {tested.length > stand.length && ` ${counted(tested.length - stand.length, "record")} that tested it no longer ${tested.length - stand.length === 1 ? "stands" : "stand"}, so the new revision leaves that out.`}
      </p>
      {problem !== null && <p role="alert" className={WARN} data-testid="card-problem">{problem}</p>}
      <button type="submit" className={BUTTON} disabled={busy} data-testid="button-card">{pending ? "Recording…" : "Record this card"}</button>
      <WhatBecame said={said} testId="card-said" />
    </form>
  );
}

function Person({ label, person }: { label: string; person: Doc | null }) {
  return (
    <Fact label={label}>
      {text(person?.name) === null ? <Absent>{NOT_KNOWN}</Absent> : <><Say value={person?.name} /> <span className="text-muted-foreground">({text(person?.ref) ?? "no account named"})</span></>}
      {person !== null && person.active !== true && <span className="text-amber-400"> {person.active === false ? "no longer an active account: name somebody else" : "whether the account is active is not known"}</span>}
    </Fact>
  );
}

/** What every form of the page is given. */
interface Shared { deployment: string; admin: boolean; kinds: Array<[string, string]>; people: Array<[string, string]>; forms: Forms }

/** Each of the two a card names whose account is not known to be active, with which of the two and why. */
export function goneFrom(card: Doc): string[] {
  return (["engineering_owner", "customer_owner"] as const).filter((side) => obj(card[side])?.active !== true).map((side) => {
    const who = `${side === "engineering_owner" ? "who mends it" : "who looks after the customer"}: ${text(obj(card[side])?.name) ?? "a name not known"}`;
    return `${who}, ${obj(card[side])?.active === false ? "no longer an active account" : "and whether the account is active is not known"}`;
  });
}

function CardBody({ card }: { card: Doc }) {
  const tested = list(card.tested_by).map(obj);
  return (
    <>
      <p className="text-[12px] text-muted-foreground">Kind: <span className="text-foreground">{text(card.failure_class_says) ?? `${text(card.failure_class) ?? NOT_KNOWN}, which is not explained`}</span></p>
      <div className="grid gap-x-4 gap-y-1 md:grid-cols-2">
        <Fact label="What brings it about"><Say value={card.trigger} /></Fact>
        <Fact label="What goes wrong"><Say value={card.effect} /></Fact>
        <Person label="Who mends it" person={obj(card.engineering_owner)} />
        <Person label="Who looks after the customer" person={obj(card.customer_owner)} />
        <Fact label="How it was noticed"><Say value={card.noticed_by} /></Fact>
        <Fact label="What tested it">
          {tested.length === 0 ? <Absent>not recorded</Absent> : tested.map((one, index) => (
            <span key={index} className="block text-foreground [overflow-wrap:anywhere]">{(text(one?.kind) ?? "a kind not said").replace(/_/g, " ")} {text(one?.ref) ?? "not named"}{one?.stands !== true && <span className="text-amber-400">, which no longer stands</span>}</span>
          ))}
        </Fact>
      </div>
      <p className={NOTE}>Recorded <When iso={text(card.recorded_at)} /> by <Say value={card.recorded_by} />.</p>
    </>
  );
}

function Card({ deployment, card, admin, kinds, people, forms }: Shared & { card: Doc }) {
  const subject = obj(card.subject), uuid = text(card.uuid) ?? "", kind = text(subject?.kind), ref = text(subject?.ref), head = card.in_force === true;
  const { open, toggle } = forms;
  return (
    <li className={CARD} data-testid="failure-card" data-in-force={head}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold text-foreground"><Say value={subject?.named} absent="a failure that is no longer on record" /></h3>
        <span className={NOTE}>{(kind !== null && KINDS[kind]) || "a kind not recognised here"}, revision {whole(card.revision) ?? NOT_KNOWN}</span>
        <Chip tone={subject?.open === true ? "warning" : "neutral"}>{subject?.open === true ? "open" : subject?.open === false ? "settled" : "whether it is open is not known"}</Chip>
        {!head && <Chip tone="neutral">a later revision replaces it</Chip>}
      </div>
      {head ? <CardBody card={card} /> : <OnDemand label="this revision" testId="card-earlier" open={open === uuid} onToggle={toggle(uuid)}>{() => <CardBody card={card} />}</OnDemand>}
      {admin && head && kind !== null && ref !== null && uuid !== "" && (
        <OnDemand label="the form for its next revision" testId="card-next" open={open === `form ${uuid}`} onToggle={toggle(`form ${uuid}`)}>
          {() => <CardForm write={forms.form(`form ${uuid}`, recordsAt(deployment, SERVED.cards.path))} subject={{ kind, ref }} card={card} kinds={kinds} people={people} />}
        </OnDemand>
      )}
    </li>
  );
}

function OpenFailures({ deployment, failures, admin, kinds, people, forms }: Shared & { failures: Doc | null }) {
  const without = whole(failures?.without_a_card), all = whole(failures?.open), rest = whole(failures?.without_a_card_not_named);
  if (failures === null || without === null || all === null) return <p className={WARN} data-testid="open-failures-unreadable">How many failures are open, and which have no card, could not be read.</p>;
  return (
    <div className="space-y-2" data-testid="open-failures">
      <p className="text-[13px] text-foreground">{all === 0 ? "No open failure is on record." : `${counted(all, "open failure")}; ${without === 0 ? "each has a card" : `${without} without a card`}.`}</p>
      <ul className="space-y-2">
        {list(failures.without_a_card_named).map(obj).map((one, index) => {
          const kind = text(one?.kind), ref = text(one?.ref);
          return (
            <li key={ref ?? index} className="space-y-1 rounded-lg border border-amber-500/30 p-3" data-testid="without-a-card">
              <p className="text-[13px] text-foreground"><Say value={one?.named} absent="a failure that could not be read" /> <span className={NOTE}>{(kind !== null && KINDS[kind]) || ""}: nobody is named to mend it</span></p>
              {admin && kind !== null && ref !== null && (
                <OnDemand label="the form for its card" testId="card-first" open={forms.open === `first ${ref}`} onToggle={forms.toggle(`first ${ref}`)}>
                  {() => <CardForm write={forms.form(`first ${ref}`, recordsAt(deployment, SERVED.cards.path))} subject={{ kind, ref }} card={null} kinds={kinds} people={people} />}
                </OnDemand>
              )}
            </li>
          );
        })}
      </ul>
      {rest !== 0 && <p className={WARN}>{rest === null ? "Whether more have none was not said." : `${rest} more have none and are not named here.`}</p>}
    </div>
  );
}

export default function FailureCards({ deployment }: { deployment: string }) {
  const admin = useAdmin();
  const forms = useForms({
    what: "this card", recorded: "Athena-Backend recorded the card. The cards are read again from it.",
    feeds: recordsAt(deployment, SERVED.cards.path), refused: REFUSED,
  });
  return (
    <Section title="Failure cards" icon={<IdCard className="h-4 w-4 text-primary" />} testId="cards-section">
      <p className={NOTE}>For each failure: what brings it about, what goes wrong, who mends it, and who looks after the customer meanwhile. The open ones without a card come first. A card changes no finding and no release decision.</p>
      {forms.became}
      <RecordPages deployment={deployment} named={SERVED.cards} none="No card is recorded for a failure of this deployment.">
        {(page) => {
          const kinds = Object.entries(obj(page.doc.failure_classes) ?? {}).filter((one): one is [string, string] => typeof one[1] === "string");
          const shared = { deployment, admin, kinds, people: peopleOn(page), forms };
          return (
            <>
              {page.offset === 0 && <OpenFailures {...shared} failures={obj(page.doc.open_failures)} />}
              <ul className="space-y-3">{page.rows.map((card, index) => <Card key={text(card.uuid) ?? index} {...shared} card={card} />)}</ul>
            </>
          );
        }}
      </RecordPages>
    </Section>
  );
}
