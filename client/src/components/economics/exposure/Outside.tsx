/**
 * What changed the picture from outside since the figure was stated: holes that are being
 * exploited, by the newest catalogue that was read, and the outages of the declared providers, by
 * their own word. None of it changes a figure: a person looks, and states anew.
 */
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { rate, type At } from "@/lib/exposure";
import { Chip, When } from "@/components/authority/parts";
import { NOTE } from "@/components/records/parts";
import { Known, Notes, Panel, Table, TEXT, economicsAt, useRead, type ReadOf } from "./parts";

const rowsOf = (value: unknown): Doc[] => list(value).map((one) => obj(one) ?? {});
const FIX: Record<string, string> = { not_known: "not known", out: "out", installed: "installed", promised: "promised" };

/** The three reads of this page, one after the other. */
export function useOutside(at: At, enabled = true) {
  const since = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/exploited-holes`], "what became known since this was stated", { enabled: enabled && at.scenario !== null });
  const outages = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/provider-outages`], "the outages of the declared providers", { enabled: enabled && (since.over || at.scenario === null) });
  return { since, outages };
}

/** Whether a frequency was stated before a hole was known, in one sentence. */
export function SinceStated({ read, brief = false }: { read: ReadOf; brief?: boolean }) {
  if (read.doc === null) return <>{read.instead}</>;
  const events = rowsOf(read.doc.events).filter((one) => list(one.stated_before).length > 0);
  if (read.doc.state === "not_known") return <p className={TEXT} data-testid="since-stated">Not known: <Known value={text(read.doc.why)} />.</p>;
  if (events.length === 0) return <p className={TEXT} data-testid="since-stated">No event of this scenario was stated before a hole of this system was known to be exploited. A hole that is not in the catalogue may be exploited all the same.</p>;
  const holes = Array.from(new Set(events.flatMap((one) => rowsOf(one.stated_before).map((hole) => text(hole.cve) ?? "one that could not be read"))));
  return (
    <div className="space-y-2" data-testid="since-stated">
      <p className={TEXT}><strong>Look again.</strong> How often {events.length === 1 ? "one event comes" : `${events.length} events come`} was stated before {holes.join(", ")} {holes.length === 1 ? "was" : "were"} known to be exploited. The figure has not changed.</p>
      {!brief && <Notes of={events.map((one) => `${(text(one.event) ?? "an event").replace(/^ev-/, "")}: ${text(one.proposed) ?? "what is proposed is not known"}. ${text(rowsOf(one.stated_before)[0]?.bears_on_it) ?? ""}`)} />}
    </div>
  );
}

export function OutagesInShort({ read }: { read: ReadOf }) {
  if (read.doc === null) return <>{read.instead}</>;
  const providers = rowsOf(read.doc.providers);
  if (providers.length === 0) return <p className={TEXT} data-testid="outages-short">Outages of your providers: not known, because {text(read.doc.why) ?? "no reason was served"}.</p>;
  return (
    <div data-testid="outages-short">
      {providers.map((one, index) => {
        const a = obj(one.a_year), open = rowsOf(one.outages).filter((outage) => outage.still_open === true).length;
        return <p key={index} className={TEXT}><Known value={text(one.provider)} />: {a === null ? <>not known, <Known value={text(one.why)} absent="and no reason was served" /></> : <>{rate(a.outages) ?? "not known"} outages in {rate(inside(one, "window", "days")) ?? "an unknown number of"} days by its own word, about {rate(a.base) ?? "not known"} a year ({rate(a.low) ?? "not known"} to {rate(a.high) ?? "not known"} is possible){open > 0 && <>, and <strong>{open} still open</strong></>}</>}.</p>;
      })}
    </div>
  );
}

function Holes({ doc }: { doc: Doc }) {
  const holes = rowsOf(doc.holes), catalogue = obj(doc.catalogue), places = rowsOf(doc.places);
  if (catalogue === null) return <p className={TEXT} data-testid="holes-unknown">Not known: <Known value={text(doc.why)} />.</p>;
  return (
    <>
      <p className={TEXT}>By the catalogue of <When iso={text(catalogue.made_on)} />. {(text(catalogue.does_not_say) ?? "").replace(/^a/, "A")}.</p>
      {holes.length > 0 && (
        <Table testId="holes-table" caption="Holes of this system's own components and findings that the catalogue names" columns={["Hole", "Where", "Standing", "Known since", "Fix", "The catalogue's due date"]}
          rows={holes.map((one, index) => ({ key: text(one.source) ?? String(index), cells: [
            <Known key="cve" value={text(one.cve)} />, text(inside(one, "where", "component")) !== null ? `${text(inside(one, "where", "component"))} ${text(inside(one, "where", "version")) ?? ""}, ${text(inside(one, "where", "place")) ?? "place not known"}` : text(inside(one, "where", "finding")) !== null ? "an open finding" : "not known",
            <><Chip tone={one.state === "exploited" ? "critical" : "caution"}>{one.state === "exploited" ? "exploited" : "perhaps"}</Chip><span className="mt-1 block text-[12px] text-muted-foreground"><Known value={text(one.how)} /></span></>,
            <When key="since" iso={text(one.known_since)} absent="not known" />, <>{FIX[text(inside(one, "fix", "state")) ?? ""] ?? "not known"}{list(inside(one, "fix", "fixed_in")).length > 0 && `, in ${list(inside(one, "fix", "fixed_in")).map(text).join(", ")}`}</>, <When key="due" iso={text(inside(one, "catalogue_due_date", "day"))} absent="not known" />,
          ] }))} />
      )}
      {holes.length > 0 && <p className={NOTE}>The due date is <Known value={text(inside(holes[0], "catalogue_due_date", "is"))} />.</p>}
      <Notes of={places.map((one) => `${text(one.place) ?? "a place"}: compared by number, ${rate(one.compared_by_number) ?? "not known"} components; not known, ${rate(one.not_known) ?? "how many"}`)} />
    </>
  );
}

function Outages({ doc }: { doc: Doc }) {
  return (
    <>
      {rowsOf(doc.providers).map((one, index) => (
        <Table key={index} testId="outages-table" caption={`What ${text(one.provider) ?? "the provider"} says of itself`} columns={["Began (UTC)", "Lasted", "The provider's words"]}
          rows={rowsOf(one.outages).map((outage, at) => ({ key: String(at), cells: [(text(outage.began) ?? "not known").slice(0, 16).replace("T", ", "), outage.still_open === true ? "still open" : text(outage.hours) !== null ? `${outage.hours} hours` : "not known", list(outage.providers_own_words).map(text).join(", ") || "none"] }))} />
      ))}
      <p className={NOTE}><Known value={text(doc.own_word)} />.</p>
    </>
  );
}

export default function Outside({ at }: { at: At }) {
  const { since, outages } = useOutside(at), holes = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/exploited-holes`], "which holes are being exploited", { enabled: outages.over });
  return (
    <>
      <Panel title="Has anything changed since the figure was stated?" id="outside" says="A figure is only as fresh as what it was given. If a weakness of your system became known to be exploited afterwards, somebody should look again. Nothing here changes a figure by itself.">
        <SinceStated read={since} />
      </Panel>
      <Panel title="Weaknesses that are being exploited" id="holes" says="A public catalogue lists weaknesses that attackers are using now. This is where it meets the parts and findings of your own system.">
        {holes.doc === null ? holes.instead : <Holes doc={holes.doc} />}
      </Panel>
      <Panel title="How often were our providers away?" id="outages" says="If your AI stands on somebody else's service, their outage is your outage. This is the provider's own status page, so it is the provider's own word.">
        <OutagesInShort read={outages} />
        {outages.doc !== null && <Outages doc={outages.doc} />}
        <p className={NOTE}>A frequency from this history is offered and never stated by itself: a person states it on Athena-Backend, and it is marked as an estimate.</p>
      </Panel>
    </>
  );
}
