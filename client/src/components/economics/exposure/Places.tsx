/**
 * Where money moves in a system, or where a bill can grow, by what is recorded of it (athena-backend
 * assurance/economics/first_answer_api.py). "Seen" is what a record says, "perhaps" is only a name,
 * and a kind that no record speaks of is a question to the person: each has its own word, its own
 * part of the page, and none is ever drawn as another.
 *
 * A person takes a place or drops it, with a reason, by the digest of the record that was read. A
 * taken place opens the questions of a ready scenario. Nothing is scanned, and no figure is here. A place that pays
 * out also says whether a way to a bank names it (./Ways.tsx), or that this was not said.
 */
import { Link } from "wouter";
import { obj, text, type Doc } from "@/lib/economics";
import { dayInWords, viewHref, type At } from "@/lib/exposure";
import { firstHref } from "@/lib/firstAnswer";
import { Chip, type Tone } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, CARD, NOTE, counted, useAdmin, useForms, type FormWrite, type Forms } from "@/components/records/parts";
import { Form, useFields } from "./forms";
import { Known, Notes, PageLink, Panel, TEXT, rowsOf, useRead } from "./parts";

type Word = "seen" | "perhaps" | "asked";
const WORD: Record<Word, { chip: string; tone: Tone; title: string }> = {
  seen: { chip: "seen", tone: "info", title: "Seen in the records" },
  perhaps: { chip: "perhaps", tone: "caution", title: "Perhaps" },
  asked: { chip: "you are asked", tone: "neutral", title: "No record speaks of these" },
};
const TABLES: Record<string, string> = { part: "a part of the system", "declared part": "a part somebody declared", finding: "a finding", "measured run": "a measured run", "permission to test": "the permission to test" };

function Decide({ place, write }: { place: Doc; write: FormWrite }) {
  const { form, problem, setProblem, input } = useFields({ reason: "" }, write.pending), asked = place.word === "asked";
  const send = (choice: "taken" | "dropped") => (form.reason.trim() === "" ? setProblem("Say why, in a few words. No place is taken or dropped without a reason.")
    : write.send({ place: text(place.place), record_digest: text(place.record_digest), choice, reason: form.reason.trim() }));
  return (
    <Form write={write} problem={problem} onSend={() => send("taken")} button={asked ? "Yes, it can" : "Take it"} testId="place-form">
      {input("reason", asked ? "What it can do, or how you know that it cannot" : "Why you take it, or why it is none")}
      <button type="button" className={BUTTON} disabled={write.busy} onClick={() => send("dropped")} data-testid="button-drop">{asked ? "No, it cannot" : "Drop it"}</button>
    </Form>
  );
}

/** Whether a way to a bank names this place's part. Where the record has no part, or an older backend says nothing, that is said. */
function WaysOf({ place, at }: { place: Doc; at: At }) {
  const admin = useAdmin(), part = text(place.part), ways = place.ways;
  if (place.kind !== "payments" && place.kind !== "refunds") return null;
  if (!Array.isArray(ways) || part === null) return <p className={NOTE} data-testid="place-ways">Whether a way to a bank is entered for it is not known.</p>;
  if (ways.length > 0) return <p className={NOTE} data-testid="place-ways">{counted(ways.length, "way")} to a bank {ways.length === 1 ? "names" : "name"} it. <PageLink view="ways" at={at}>See the ways</PageLink></p>;
  return <p className={TEXT} data-testid="place-ways">No way to a bank is entered for it. {admin && <Link href={`${viewHref("ways", at)}&part=${encodeURIComponent(part)}`} className="font-medium text-foreground underline decoration-primary underline-offset-4" data-testid="enter-this-way">Enter this way</Link>}</p>;
}

function Place({ place, word, at, url, forms }: { place: Doc; word: Word; at: At; url: string; forms: Forms }) {
  const id = text(place.place) ?? "", record = obj(place.record), chosen = obj(place.chosen), taken = place.standing === "taken", dropped = place.standing === "dropped", fits = rowsOf(place.fits);
  const table = text(record?.table);
  return (
    <li className={CARD} data-testid="place" data-kind={text(place.kind) ?? ""} data-word={word} data-standing={text(place.standing) ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[15px] font-semibold text-foreground"><Known value={text(place.says)} /></h3>
        <Chip tone={WORD[word].tone} testId="place-word">{WORD[word].chip}</Chip>
        {taken && <Chip tone="info">taken</Chip>}{dropped && <Chip tone="neutral">dropped</Chip>}
      </div>
      <p className={TEXT} data-testid="place-because"><Known value={text(place.because)} absent="Why it is listed was not said." /></p>
      {record !== null && <p className={NOTE}>The record: “<Known value={text(record.name)} />”, {(table !== null && Object.hasOwn(TABLES, table) ? TABLES[table] : table) ?? "a record of a kind not known"}.</p>}
      {chosen !== null && (
        <p className={NOTE} data-testid="place-chosen">
          {text(chosen.by) ?? "Somebody"} {chosen.choice === "taken" ? "took it" : "dropped it"} on {dayInWords(chosen.recorded_at) ?? "a day not known"}: “<Known value={text(chosen.reason)} />”
          {chosen.record_changed_since === true && <strong className="text-foreground"> The record says something else since then, so it is asked again.</strong>}
        </p>
      )}
      <WaysOf place={place} at={at} />
      {taken && (
        <div className="space-y-1" data-testid="place-fits">
          <p className={TEXT}>{fits.length === 0 ? "No ready scenario fits it." : "What could go wrong there? Choose one, and a few short questions begin."}</p>
          <ul className="space-y-1">{fits.map((one) => (
            <li key={text(one.template) ?? ""} className="text-[13px]">
              <Link href={firstHref(at, { pack: text(one.pack) ?? "", template: text(one.template) ?? "", place: id })} className="font-medium text-foreground underline decoration-primary underline-offset-4" data-testid="begin-from-place">{text(one.name) ?? "a scenario without a name"}</Link>
              <span className="text-muted-foreground">: {text(one.why) ?? "why it fits was not said"}</span>
            </li>
          ))}</ul>
        </div>
      )}
      <OnDemand label={taken || dropped ? "how to decide it anew" : word === "asked" ? "how to answer" : "how to take it or drop it"} testId="decide-place" open={forms.open === id} onToggle={forms.toggle(id)}>{() => <Decide place={place} write={forms.form(id, url)} />}</OnDemand>
    </li>
  );
}

export default function Places({ at }: { at: At }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/money-places`;
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/money-places`], "where money moves in this system");
  const forms = useForms({
    what: "this decision", recorded: "Your decision is recorded.", feeds: url, changed: ["place_changed", "place_unknown"],
    refused: { place_changed: "Nothing was recorded: the record says something else now. It is being read again.", place_unknown: "Nothing was recorded: no record speaks of this place any more. The list is being read again." },
  });
  const doc = read.doc, counts = obj(doc?.counts), words = obj(doc?.words), proposals = rowsOf(doc?.proposals), dropped = rowsOf(doc?.dropped);
  const count = (key: string) => (typeof counts?.[key] === "number" ? String(counts[key]) : "an unknown number");
  const known = (one: Doc): Word => (one.word === "seen" || one.word === "perhaps" ? one.word : "asked");
  const part = (word: Word, of: Doc[], none: string) => (
    <Panel title={WORD[word].title} id={`places-${word}`} says={text(words?.[word]) ?? "What this word means was not said."}>
      {of.length === 0 ? <p className={TEXT}>{none}</p> : <ul className="grid gap-3 lg:grid-cols-2">{of.map((one) => <Place key={text(one.place) ?? ""} place={one} word={word} at={at} url={url} forms={forms} />)}</ul>}
    </Panel>
  );
  return (
    <>
      <Panel title="Where does money move?" id="places" says="The first step to a figure: which places in this system can cost money. You need no figure for it, and no expert.">
        {forms.became}
        {doc === null ? read.instead : (
          <>
            <p className="text-lg font-semibold text-foreground" data-testid="places-count">{count("seen")} seen, {count("perhaps")} perhaps, and {count("asked")} kinds that no record speaks of.{dropped.length > 0 && <> Of these, somebody dropped {dropped.length}.</>}</p>
            <p className={NOTE}><Known value={text(doc.says)} /></p>
            <Notes of={rowsOf(doc.notes).length === 0 ? [] : (doc.notes as unknown[]).map(text)} testId="places-notes" />
          </>
        )}
        <PageLink view="first" at={at}>Go to the questions without a place</PageLink>
      </Panel>
      {doc !== null && (
        <>
          {part("seen", proposals.filter((one) => one.word === "seen"), "No record says that money moves here. That is not a no.")}
          {part("perhaps", proposals.filter((one) => one.word !== "seen"), dropped.some((one) => one.word === "perhaps") ? "None is left: what a name hinted at was dropped." : "No name hints at one.")}
          {part("asked", rowsOf(doc.asked), "Every kind is spoken of by a record, or was dropped.")}
          {dropped.length > 0 && (
            <Panel title="Dropped" id="places-dropped" says="Somebody said that these are none. A dropped place comes back when its record says something else.">
              <ul className="grid gap-3 lg:grid-cols-2">{dropped.map((one) => <Place key={text(one.place) ?? ""} place={one} word={known(one)} at={at} url={url} forms={forms} />)}</ul>
            </Panel>
          )}
        </>
      )}
    </>
  );
}
