/**
 * What needs somebody today, over a deployment's records: promised fixes that are overdue or to
 * be looked at, copies that hold more than their reader may see, devices that are not as they
 * should be, and failures nobody is named for. Each block is read from the record's first page,
 * by the same words as its own page, and links to it.
 *
 * WHAT WAS NOT LOOKED AT IS SAID: a block with nothing in it says what that rests on, one that
 * could not be read says so, and where there are more than were read here, that is said too.
 * There is no overall word and no sum over the four.
 *
 * ONE READ AT A TIME, each begun when the one before it is over. A browser has few connections to
 * this console and a stop needs one: while Athena-Backend is slow, this page takes one of them.
 */
import type { ReactNode } from "react";
import { Link } from "wouter";
import { CalendarClock, Copy as CopyIcon, IdCard, Thermometer } from "lucide-react";
import { whole, type RecordPage } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import type { Loaded } from "@/lib/loaded";
import { Chip, Section, UnreadableRows, type Tone } from "@/components/authority/parts";
import { copiesOf } from "./Copies";
import { needsOf } from "./Devices";
import { goneFrom } from "./FailureCards";
import { aboutOf, lateness, standOf } from "./FixPromises";
import { InHand, NOTE, RECORDS, SERVED, WARN, counted, recordHref, useRecord, type RecordKey } from "./parts";

/** The most rows one block names; the rest are counted, and on the record's own page. */
const SHOWN = 5;

interface Row { key: string; title: string; chip: string; tone: Tone; says: string[] }

function Rows({ rows, all }: { rows: Row[]; all: number }) {
  return (
    <>
      <ul className="space-y-2">
        {rows.slice(0, SHOWN).map((row) => (
          <li key={row.key} className="space-y-1 border-t border-border/40 pt-2" data-testid="needs-somebody">
            <div className="flex flex-wrap items-center gap-2 text-[13px]"><span className="font-medium text-foreground [overflow-wrap:anywhere]">{row.title}</span><Chip tone={row.tone}>{row.chip}</Chip></div>
            {row.says.map((one, index) => <p key={index} className={`${NOTE} [overflow-wrap:anywhere]`}>{one}</p>)}
          </li>
        ))}
      </ul>
      {all > Math.min(rows.length, SHOWN) && <p className={NOTE} data-testid="more-need-somebody">{all - Math.min(rows.length, SHOWN)} more on the record&apos;s own page.</p>}
    </>
  );
}

function Block({ record, title, icon, source, deployment, children }: {
  record: Exclude<RecordKey, "today">; title: string; icon: ReactNode; source: Loaded<unknown>; deployment: string; children: (page: RecordPage) => ReactNode;
}) {
  return (
    <Section title={title} icon={icon} testId={`today-${record}`}>
      <InHand source={source} deployment={deployment} named={SERVED[record]}>
        {(page) => <>{children(page)}<UnreadableRows from={page} list={SERVED[record].list} /></>}
      </InHand>
      <Link href={recordHref(deployment, record)} className="inline-block text-[12px] font-medium text-primary hover:underline" data-testid={`today-open-${record}`}>
        Open {RECORDS.find((one) => one.key === record)!.label.toLowerCase()}
      </Link>
    </Section>
  );
}

const Nothing = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-muted-foreground" data-testid="nothing-needs-somebody">{children}</p>;

function Promises({ page }: { page: RecordPage }) {
  const counts = obj(page.doc.counts), overdue = whole(counts?.overdue), look = whole(counts?.look_now), out = whole(counts?.out_not_installed);
  if (overdue === null || look === null) return <p className={WARN}>How many are overdue could not be read.</p>;
  if (page.count === 0) return <Nothing>No promised fix is recorded, so nothing is known of one that is late.</Nothing>;
  const rows = page.rows.map((row, index): Row => {
    const stand = standOf(row), late = lateness(row);
    return { key: text(row.uuid) ?? String(index), title: aboutOf(row), chip: stand.chip, tone: stand.tone, says: [`${text(row.said_by) ?? "Somebody not named"} said: ${text(row.words) ?? "their words were not served"}`, ...(late === null ? [] : [`${late}.`])] };
  }).filter((_row, index) => ["overdue", "look_now"].includes(standOf(page.rows[index]).state));
  return (
    <>
      <p className="text-[13px] text-foreground">{overdue + look === 0 ? "By the days on record, none is overdue and none is to be looked at today." : `${overdue} overdue, ${look} to be looked at today.`}</p>
      <Rows rows={rows} all={overdue + look} />
      {out !== 0 && <p className={WARN}>{out === null ? "How many fixes are out and not installed here is not known." : `${counted(out, "fix is", "fixes are")} out and not installed here.`}</p>}
    </>
  );
}

function CopiesBlock({ page }: { page: RecordPage }) {
  const coverage = obj(page.doc.coverage), read = copiesOf(coverage);
  if (coverage?.reported === false) return <Nothing>No table of copies is recorded, so what each copy holds is not known.</Nothing>;
  if (read === null) return <p className={WARN}>The newest table of copies could not be read, so what each copy holds is not known.</p>;
  const more = read.copies.filter((one) => one.more.length > 0), unread = read.copies.filter((one) => one.read !== true).length + read.unreadable;
  return (
    <>
      {more.length === 0 && <Nothing>In the copies that were read, nothing was seen that a reader may not see.</Nothing>}
      <Rows all={more.length} rows={more.map((one, index) => ({ key: `${one.name} ${index}`, title: one.name, chip: "holds more than its reader may see", tone: "critical", says: [`Read by ${one.reader ?? "somebody not named"}. Holds more of ${one.more.join(", ")}.`] }))} />
      {unread > 0 && <p className={WARN}>{counted(unread, "copy was", "copies were")} not read whole: what is in {unread === 1 ? "it" : "them"} is not known.</p>}
      {coverage?.complete !== true && unread === 0 && <p className={WARN}>Not every copy and field was judged.</p>}
    </>
  );
}

function DevicesBlock({ page }: { page: RecordPage }) {
  if (page.count === 0) return <Nothing>No device is recorded, so what the devices are set to is not known.</Nothing>;
  const read = page.rows.map((row) => ({ row, ...needsOf(row) })), needing = read.filter((one) => one.needs.length > 0);
  const open = read.filter((one) => one.needs.length === 0 && one.notKnown !== 0).length;
  return (
    <>
      {needing.length === 0 && page.rows.length > 0 && <Nothing>No device that was read here is set to something else than its sheet says.</Nothing>}
      <Rows all={needing.length} rows={needing.map(({ row, needs, notKnown }, index) => ({
        key: text(row.uuid) ?? String(index), title: text(row.name) ?? "A device with no name", chip: obj(row.reading)?.readable === true ? "not as it should be" : "cannot be read", tone: "critical",
        says: [...needs.slice(0, 3).map((one) => `${one[0].toUpperCase()}${one.slice(1)}.`), ...(needs.length > 3 ? [`${needs.length - 3} more on its page.`] : []), ...(notKnown === null || notKnown === 0 ? [] : [`${counted(notKnown, "answer")} not known.`])],
      }))} />
      {open > 0 && <p className={WARN}>{counted(open, "more device has", "more devices have")} something that is not known.</p>}
      {page.truncated !== false && <p className={WARN}>Only the first {page.rows.length} of {page.count ?? "a number that was not said"} were looked at here.</p>}
    </>
  );
}

function CardsBlock({ page }: { page: RecordPage }) {
  const failures = obj(page.doc.open_failures), without = whole(failures?.without_a_card), all = whole(failures?.open);
  const gone = page.rows.filter((card) => card.in_force === true && obj(card.subject)?.open !== false && goneFrom(card).length > 0);
  if (failures === null || without === null || all === null) return <p className={WARN}>Which failures have nobody named could not be read.</p>;
  const nameless = list(failures.without_a_card_named).map(obj).filter((one): one is Doc => one !== null);
  return (
    <>
      <p className="text-[13px] text-foreground">{all === 0 ? "No open failure is on record." : without === 0 ? `Each of the ${counted(all, "open failure")} has a card.` : `${without} of ${counted(all, "open failure")} without a card.`}</p>
      <Rows all={without + gone.length} rows={[
        ...gone.map((card, index): Row => ({ key: text(card.uuid) ?? String(index), title: text(obj(card.subject)?.named) ?? "A failure no longer on record", chip: "an account it names is not active", tone: "warning", says: goneFrom(card).map((one) => `${one[0].toUpperCase()}${one.slice(1)}.`) })),
        ...nameless.map((one, index): Row => ({ key: text(one.ref) ?? `n${index}`, title: text(one.named) ?? "A failure with no name", chip: "nobody is named", tone: "warning", says: [] })),
      ]} />
      {page.truncated !== false && <p className={NOTE}>Whether a named account is still active was looked at for the newest {page.rows.length} of {page.count ?? "an unknown number of"} revisions.</p>}
    </>
  );
}

export default function Today({ deployment }: { deployment: string }) {
  const promises = useRecord(deployment, SERVED.promises.path);
  const copies = useRecord(deployment, SERVED.copies.path, { enabled: promises.over });
  const devices = useRecord(deployment, SERVED.devices.path, { enabled: promises.over && copies.over });
  const cards = useRecord(deployment, SERVED.cards.path, { enabled: promises.over && copies.over && devices.over });
  const icon = "h-4 w-4 text-primary";
  return (
    <div className="space-y-4" data-testid="today">
      <div className="space-y-1">
        <h2 className="text-[16px] font-semibold text-foreground">What needs somebody today</h2>
        <p className={NOTE}>Read from this deployment&apos;s records, one after another. What nobody wrote down is not in it.</p>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Block record="promises" title="Promised fixes that are due" icon={<CalendarClock className={icon} />} source={promises.source} deployment={deployment}>{(page) => <Promises page={page} />}</Block>
        <Block record="copies" title="Copies that show too much" icon={<CopyIcon className={icon} />} source={copies.source} deployment={deployment}>{(page) => <CopiesBlock page={page} />}</Block>
        <Block record="devices" title="Devices that differ" icon={<Thermometer className={icon} />} source={devices.source} deployment={deployment}>{(page) => <DevicesBlock page={page} />}</Block>
        <Block record="cards" title="Failures nobody is named for" icon={<IdCard className={icon} />} source={cards.source} deployment={deployment}>{(page) => <CardsBlock page={page} />}</Block>
      </div>
      <p className={NOTE}>
        Not looked at here: questions still open on a <Link href={recordHref(deployment, "suppliers")} className="text-primary hover:underline">supplier&apos;s sheet</Link>, and
        a <Link href={recordHref(deployment, "people")} className="text-primary hover:underline">count of people</Link> with a source missing.
      </p>
    </div>
  );
}
