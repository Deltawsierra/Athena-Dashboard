/**
 * Ways to a bank: every way software of this system can send money, as it was entered, and whether anybody outside
 * that software approves (athena-backend assurance/records/money_ways.py).
 *
 * THE LIST IS NO PROOF that there is no other way, and that sentence stands above it. On top are the ways nobody
 * outside is known to approve, the ones that pay the most first, one ranking for each currency and never one over two;
 * those whose amount nobody knows stand beside them, not below as small. The word for who approves is the backend's.
 *
 * Nothing here sends, holds or approves a payment. No Stop is on this page, reads it or waits for it.
 */
import { useState } from "react";
import { useSearch } from "wouter";
import { list, obj, text, type Doc } from "@/lib/economics";
import type { At } from "@/lib/exposure";
import { sentence, whole } from "@/lib/assuranceRecords";
import { Moment } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { Pager } from "@/components/asked/FromTheBackend";
import { CARD, NOTE, WARN, lines, useAdmin, useForms, type Forms } from "@/components/records/parts";
import { UUID } from "./forms";
import { Amount, Known, PageLink, Panel, TEXT, rowsOf, useRead } from "./parts";
import { EndForm, WayForm } from "./WayForm";
import { APPROVED, Approved, FIELD_NAMES, approvalLines, fieldLines } from "./wayParts";

const HEAD = "text-[13px] font-semibold text-foreground";
const Money = ({ value }: { value: unknown }) => { const both = obj(value); return <Amount value={both?.amount ?? null} currency={text(both?.currency)} />; };

function First({ top, total }: { top: Doc; total: number | null }) {
  const currencies = rowsOf(top.by_currency), unknown = rowsOf(top.amount_not_known), count = whole(top.count);
  if (count === null || !Array.isArray(top.by_currency) || !Array.isArray(top.amount_not_known)) return <p className={WARN} data-testid="first-unreadable">Not known: which ways to look at first could not be read.</p>;
  if (count === 0) return <p className={TEXT}>{total === 0 ? "No way is entered yet, so there is none to look at first." : "Every way on this list reads as approved outside the software that writes the order."}</p>;
  return (
    <>
      <p className={NOTE}><Known value={text(top.says)} /></p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {currencies.length > 0 && <div className={unknown.length > 0 ? "space-y-4" : "grid items-start gap-4 lg:col-span-2 lg:grid-cols-2"}>{currencies.map((group) => (
          <section key={text(group.currency)} className={CARD} data-testid="ways-of-currency" data-currency={text(group.currency) ?? ""}>
            <h3 className={HEAD}>In {text(group.currency) ?? "a currency not known"}, the most first</h3>
            <ol className="space-y-3">{rowsOf(group.ways).map((way, i) => (
              <li key={text(way.ref) ?? i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 border-t border-border/50 pt-3 first:border-0 first:pt-0" data-testid="way-first">
                <span className="text-[13px] tabular-nums text-muted-foreground" aria-hidden="true">{i + 1}.</span>
                <div className="space-y-1.5">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px] font-medium text-foreground"><Known value={text(way.name)} /><span className="text-[15px] font-semibold"><Money value={way.at_most} /></span></p>
                  <p className="flex flex-wrap items-center justify-between gap-2"><Approved word={way.approved} reads={way.reads} /><span className={NOTE}>at most in {text(way.in) ?? "a time not known"}</span></p>
                </div>
              </li>
            ))}</ol>
          </section>
        ))}</div>}
        {unknown.length > 0 && (
          <section className={CARD} data-testid="ways-amount-not-known">
            <h3 className={HEAD}>Nobody knows how much these can pay</h3>
            <p className={NOTE}>They can be larger than any amount beside them.</p>
            <ul className="space-y-3">{unknown.map((way, i) => <li key={text(way.ref) ?? i} className="space-y-1.5 border-t border-border/50 pt-3"><p className="text-[14px] font-medium text-foreground"><Known value={text(way.name)} /></p><Approved word={way.approved} reads={way.reads} /></li>)}</ul>
          </section>
        )}
      </div>
    </>
  );
}

/** Every version of one way, the newest first, and what each changed: only the lines that differ. */
export function History({ of }: { of: Doc[] }) {
  return (
    <ol className="space-y-3" data-testid="way-history">{of.map((one, i) => (
      <li key={text(one.digest) ?? i} className="space-y-1 text-[12px]">
        <p className="text-foreground"><strong>{one.says === "gone" ? "Said to be gone" : one.was === null || one.was === undefined ? "Entered" : one.was === "gone" ? "Entered again" : "Changed"}</strong> by <Known value={text(one.by)} />, <Moment iso={text(one.at)} />{text(one.why) ? <>: “{text(one.why)}”</> : "."}</p>
        {rowsOf(one.changed).map((change, at) => {
          const field = text(change.field) ?? "", was = fieldLines(field, change.from), now = fieldLines(field, change.to), gone = was.filter((line) => !now.includes(line)), added = now.filter((line) => !was.includes(line));
          return <p key={at} className="text-muted-foreground [overflow-wrap:anywhere]">{Object.hasOwn(FIELD_NAMES, field) ? FIELD_NAMES[field] : "A field this page does not know"}: {gone.length > 0 && <>before “{gone.join("; ")}”, </>}now {added.length === 0 ? "that is left out" : `“${added.join("; ")}”`}</p>;
        })}
      </li>
    ))}</ol>
  );
}

function Way({ way, url, forms, admin }: { way: Doc; url: string; forms: Forms; admin: boolean }) {
  const ref = text(way.ref) ?? "", writes = obj(way.writes_the_order), carried = obj(way.carried_by), most = obj(way.pays_at_most), approval = obj(way.approval), stands = obj(approval?.stands_in), source = obj(way.source), readable = way.readable === true;
  const steps: Array<[string, unknown, string | null]> = [["Writes the order", writes?.software, text(writes?.asset_name) === null ? null : `part “${text(writes?.asset_name)}”`], ["Carries it", carried?.what, text(carried?.connection) === null ? null : `connection “${text(carried?.connection)}”`], ["Pays", way.pays_from, null], ["Takes it", way.taken_by, null]];
  return (
    <li className={`${CARD} space-y-3`} data-testid="way" data-word={text(way.approved) ?? ""}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[15px] font-semibold text-foreground"><Known value={text(way.name)} /></h3><Approved word={way.approved} reads={way.reads} /></div>
      <p className={TEXT} data-testid="way-because">{sentence(text(way.because) ?? "why it reads so was not said")}</p>
      {!readable ? <p className={WARN}>The rest of this entry could not be read.</p> : <>
        <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{steps.map(([label, value, more]) => <li key={label} className="min-w-0 border-l-2 border-border pl-2.5"><p className="text-[11px] text-muted-foreground">{label}</p><p className="text-[13px] text-foreground"><Known value={text(value)} /></p>{more !== null && <p className="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{more}</p>}</li>)}</ol>
        <p className={TEXT}>At most <Money value={most?.in_one_order} /> in one order, and <Money value={most?.in_one_day} /> in one day.</p>
        {approval?.there_is === "yes" && <OnDemand label="what is known of the approval" testId="way-approval">{() => <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-foreground">{approvalLines(approval).map((line) => <li key={line}>{line}</li>)}{text(stands?.asset_name) !== null && <li>That is the part “{text(stands?.asset_name)}”</li>}</ul>}</OnDemand>}
        <ul className="space-y-0.5" data-testid="way-says">{lines(way.says).map((line) => <li key={line} className={source?.old === true && line.includes("look again") ? WARN : NOTE}>{line}</li>)}</ul>
        <p className={NOTE}>{source?.kind === "evidence" ? "From evidence" : "A person said so"}: “<Known value={text(source?.says)} />”{list(source?.rests_on).length > 0 && <> It rests on {rowsOf(source?.rests_on).map((one) => `${(text(one.kind) ?? "a record").replace(/_/g, " ")} ${text(one.ref) ?? "not known"}`).join(", ")}.</>}</p>
      </>}
      <OnDemand label="the history" testId="way-versions">{() => <History of={rowsOf(way.history)} />}</OnDemand>
      {admin && ref !== "" && <div className="flex flex-wrap gap-x-6 gap-y-2">
        <OnDemand label="the form to correct it" testId="correct-way" open={forms.open === `${ref} change`} onToggle={forms.toggle(`${ref} change`)}>{() => <WayForm way={way} write={forms.form(`${ref} change`, url)} />}</OnDemand>
        <OnDemand label="the form to say it is gone" testId="end-way" open={forms.open === `${ref} gone`} onToggle={forms.toggle(`${ref} gone`)}>{() => <EndForm way={way} write={forms.form(`${ref} gone`, url)} />}</OnDemand>
      </div>}
    </li>
  );
}

/** The form for a new way, begun from the place the money finder found, where the address names its part. */
function Enter({ at, part, forms, url }: { at: At; part: string | null; forms: Forms; url: string }) {
  const places = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/money-places`], "the place this way is for", { enabled: part !== null });
  if (part === null) return <WayForm way={null} write={forms.form("new", url)} />;
  if (!places.over) return <>{places.instead}</>;
  const place = [...rowsOf(places.doc?.proposals), ...rowsOf(places.doc?.dropped)].find((one) => one.part === part), name = text(obj(place?.record)?.name);
  return <div className="space-y-2">{name === null ? <p className={WARN}>The place this way is for could not be read. Say yourself which software writes the order.</p> : <p className={TEXT}>For the place “{name}”.</p>}<WayForm way={null} part={name === null ? null : { name, uuid: part }} write={forms.form("new", url)} /></div>;
}

export default function Ways({ at }: { at: At }) {
  const [offset, setOffset] = useState(0), admin = useAdmin(), asked = new URLSearchParams(useSearch()).get("part") ?? "", part = UUID.test(asked) ? asked : null;
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/money-ways`;
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/money-ways`, { offset: offset === 0 ? undefined : String(offset) }], "the ways to a bank");
  const forms = useForms({
    what: "this way", recorded: "Athena-Backend recorded it. The page is read again from it.", feeds: [url, `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/money-places`], changed: ["supersedes_not_head", "raced"],
    refused: {
      looks_like_an_account: "Not recorded: this looks like the number of an account. Write the name the account goes by.", looks_like_a_key: "Not recorded: this looks like a key. Write the name it goes by, never the key. If it was a real key, treat it as seen by others.",
      amount_malformed: "Not recorded: an amount was not taken. Write digits such as 2500.00 and a currency such as USD. One order cannot be more than one day.", subject_unknown: "Not recorded: it names a part, a connection or a record that this system does not have. Check the spelling.",
      supersedes_not_head: "Not recorded: somebody has said something new of this way. It is being read again: read it, then decide.", raced: "Not recorded: somebody else recorded something at the same moment. It is being read again: read it first.",
    },
    // A place that no way names opens the form at once.
  }, part === null ? null : "new");
  const doc = read.doc, counts = obj(doc?.counts), top = obj(doc?.on_top), total = whole(doc?.total), ways = doc === null ? [] : rowsOf(doc.ways), gone = rowsOf(doc?.gone);
  const enter = admin && (
    <OnDemand label="the form to enter a way" testId="enter-way" open={forms.open === "new"} onToggle={forms.toggle("new")}>{() => <Enter at={at} part={part} forms={forms} url={url} />}</OnDemand>
  );
  return (
    <>
      <Panel title="Ways to a bank" id="ways" says={text(doc?.is) ?? "How software of this system can send money, and whether anybody outside it approves."}>
        {forms.became}
        {doc === null ? read.instead : !Array.isArray(doc.ways) ? <p className={WARN}>Not known: the list of ways could not be read.</p> : <>
          <p className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-[13px] text-foreground" data-testid="ways-no-proof">{text(doc.holds) ?? "It holds what was entered and is no proof that there is no other way."}</p>
          <p className="text-lg font-semibold text-foreground" data-testid="ways-count">{total === null ? "How many ways are entered is not known." : total === 0 ? "No way is entered. That does not say that there is none." : `${total} ${total === 1 ? "way is" : "ways are"} entered.`}</p>
          {total !== 0 && <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.keys(APPROVED).map((word) => <div key={word} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2"><dt className="min-w-0"><Approved word={word} reads={obj(doc.words)?.[word]} /></dt><dd className="text-lg font-semibold tabular-nums text-foreground">{whole(counts?.[word]) ?? <span className={NOTE}>not known</span>}</dd></div>)}</dl>}
          <p className={NOTE}><Known value={text(doc.look_also)} absent="" /> <PageLink view="places" at={at}>See where money moves</PageLink></p>
        </>}
        {enter}
      </Panel>
      {doc !== null && Array.isArray(doc.ways) && <>
        <Panel title="Look at these first" id="ways-first">{top === null ? <p className={WARN}>Not known: which ways to look at first could not be read.</p> : <First top={top} total={total} />}</Panel>
        {total !== 0 && <Panel title="All the ways" id="ways-all" says={text(doc.holds) ?? undefined}>
          <ul className="space-y-3">{ways.map((way, i) => <Way key={text(way.ref) ?? i} way={way} url={url} forms={forms} admin={admin} />)}</ul>
          <Pager answer={doc} offset={offset} onOffset={setOffset} words={["Earlier ones", "Further ones"]} />
        </Panel>}
        {gone.length > 0 && <Panel title="No longer there" id="ways-gone" says="Somebody said that these are gone. This page does not check it."><ul className="grid gap-3 lg:grid-cols-2">{gone.map((one, i) => <li key={text(one.ref) ?? i} className={CARD}><h3 className={HEAD}><Known value={text(one.name)} /></h3><p className={NOTE}>“<Known value={text(obj(one.word)?.why)} />”, <Known value={text(obj(one.word)?.by)} />, <Moment iso={text(obj(one.word)?.at)} /></p><OnDemand label="the history" testId="gone-versions">{() => <History of={rowsOf(one.history)} />}</OnDemand></li>)}</ul></Panel>}
      </>}
    </>
  );
}
