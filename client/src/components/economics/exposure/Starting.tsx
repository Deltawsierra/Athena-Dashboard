/**
 * Starting values and prices from outside (athena-backend assurance/economics/reading: starting_api.py
 * and used_api.py). First the release in force, or that there is none and why; then what a newer
 * release would change in this scenario; then the prices somebody stated beside the published ones.
 *
 * A starting value is made from what happened to others. Its mark, the count of its cases and what is
 * known to be missing stand beside every one, and one without enough cases has no value and says so.
 * NOTHING HERE CHANGES A FIGURE: a person puts a newer value into a new version. What it would change
 * is drawn at a person's press and recorded nowhere. Releases are made, confirmed and withdrawn on
 * Athena-Backend, and so are values taken over.
 */
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { list, obj, text, type Doc } from "@/lib/economics";
import { badYear, dayInWords, dayOf, figureWords, grouped, plainWord, type At } from "@/lib/exposure";
import { apiRequest } from "@/lib/queryClient";
import { Chip } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { BUTTON, NOTE, WARN, counted } from "@/components/records/parts";
import { Amount, Difference, Known, Modelled, Notes, PageLink, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

const STATE: Record<string, string> = { waits_for_a_second_person: "waits for a second person", in_force: "in force", older: "older", withdrawn: "withdrawn" };
const said = (one: Doc | null, key: string) => text(one?.[key]);

/** A value in the unit it was stated in: money with its currency, anything else as it was served. */
function Figure({ value, currency }: { value: unknown; currency: string | null }) {
  const digits = text(value);
  return currency !== null ? <Amount value={value} currency={currency} /> : digits === null ? <Known value={null} /> : <span className="tabular-nums">{grouped(digits)}</span>;
}
const Mark = ({ value }: { value: unknown }) => <p className="rounded-lg border border-border p-3 text-[13px] text-foreground" data-testid="mark"><Known value={text(value)} absent="This is made from what happened to others, and is not yours." /></p>;
const counts = (of: unknown) => Object.entries(obj(of) ?? {}).map(([name, n]) => `${plainWord(name) ?? "not known"} (${String(n)})`).join(", ");

function Cases({ value }: { value: Doc }) {
  return (
    <Table testId="cases" caption="Each case, as it was reported and in today's money." columns={["Case", "As reported", "In today's money", "Reported by"]} rows={rowsOf(value.case_list).map((one, index) => {
      const then = obj(one.as_stated), now = obj(one.todays_money), both = (of: Doc | null, code: string | null) => (of?.low === of?.high ? <Amount value={of?.low} currency={code} /> : <><Amount value={of?.low} currency={code} /> to <Amount value={of?.high} currency={code} /></>);
      return { key: text(one.loss) ?? String(index), cells: [<>{plainWord(one.kind) ?? "a kind not known"}, {dayInWords(one.happened) ?? "day not known"}<span className="block text-[12px] font-normal text-muted-foreground">{[plainWord(one.industry) ?? "industry not known", text(one.country) ?? "country not known", `size ${plainWord(one.size) ?? "not known"}`].join(", ")}</span></>,
        <>{both(then, said(then, "currency"))}<span className="block text-[12px] text-muted-foreground">money of {dayInWords(then?.of) ?? "a time not known"}</span></>,
        text(now?.because) !== null ? <Known value={null} absent={`not known: ${text(now?.because)}`} /> : <>{both(now, text(value.currency))}<span className="block text-[12px] text-muted-foreground">index {text(now?.index_then) ?? "not known"} then, {text(now?.index_now) ?? "not known"} in {dayInWords(now?.of) ?? "a month not known"}</span></>,
        <><Known value={text(one.publisher)} /><span className="block break-all text-[12px] text-muted-foreground">{text(one.address)}</span></>] };
    })} />
  );
}

function Value({ value }: { value: Doc }) {
  const range = obj(value.range), code = text(value.currency), rests = obj(value.rests_on), years = obj(rests?.years);
  return (
    <section className="space-y-3 border-t border-border/60 pt-4" data-testid="starting-value" data-key={text(value.key) ?? ""}>
      <h3 className="text-[15px] font-semibold text-foreground"><Known value={text(value.asks)?.replace(/^./, (letter) => letter.toUpperCase()) ?? null} /></h3>
      <Mark value={value.mark} />
      {range === null ? <p className={TEXT} data-testid="no-value">There is no value: {text(value.no_value_because) ?? "why was not said"}. It rests on {typeof value.cases === "number" ? counted(value.cases, "case") : "a number of cases not known"} so far.</p> : (
        <Table testId="value-range" caption={`What it rests on: ${typeof value.cases === "number" ? counted(value.cases, "case") : "a number of cases not known"} with a confirmed amount, in ${text(value.money_is) ?? "money of a time not known"}.`} columns={["", "Low", "Middle", "High"]}
          rows={[{ key: "range", cells: ["Starting value", <Figure key="l" value={range.low} currency={code} />, <Figure key="m" value={range.base} currency={code} />, <Figure key="h" value={range.high} currency={code} />] }]} />
      )}
      {obj(value.held_between) !== null && <p className={TEXT} data-testid="how-sure">How sure? <Known value={text(obj(value.held_between)?.says)?.replace(/^./, (letter) => letter.toUpperCase()) ?? null} />.</p>}
      <p className={TEXT}>Where from? Industries: {counts(rests?.industries) || "not known"}. Countries: {counts(rests?.countries) || "not known"}. Sizes: {counts(rests?.sizes) || "not known"}. Years: {years?.from === years?.to ? text(years?.from) ?? "not known" : `${text(years?.from) ?? "not known"} to ${text(years?.to) ?? "not known"}`}.</p>
      <div data-testid="known-missing"><p className={TEXT}>Known to be missing:</p><Notes of={list(value.known_missing).map(text)} /></div>
      <p className={NOTE}><Known value={text(obj(value.grade)?.says)} /></p>
      {rowsOf(value.case_list).length > 0 && <OnDemand label="the cases" testId="open-cases">{() => <Cases value={value} />}</OnDemand>}
    </section>
  );
}

function Changes({ release }: { release: Doc }) {
  const changes = rowsOf(release.changes);
  return changes.length === 0 ? <p className={NOTE}>No change was recorded with it.</p> : (
    <Table testId="release-changes" caption={`What changed with release ${String(release.number ?? "not known")}.`} columns={["Value", "Before", "After", "Cases", "Why"]} rows={changes.map((one, index) => {
      const key = text(one.key) ?? "", code = /;([A-Z]{3})$/.exec(key)?.[1] ?? null, of = (range: Doc | null) => (range === null ? "none" : <><Figure value={range.low} currency={code} />, <Figure value={range.base} currency={code} />, <Figure value={range.high} currency={code} /></>);
      return { key: key || String(index), cells: [figureWords(key.replace(/^.*#/, "").replace(/;.*$/, "")), of(obj(one.before)), of(obj(one.after)), `${one.cases_before === null ? "none" : String(one.cases_before ?? "not known")} before, ${String(one.cases_after ?? "not known")} now`, <Known key="w" value={text(one.because)} />] };
    })} />
  );
}

/** The release in force, and whether its read is over: the scenario's own begins then. */
function useRelease() {
  const read = useRead(["/api/assurance/economics/starting-values"], "the starting values"), doc = read.doc, now = obj(doc?.in_force), releases = rowsOf(doc?.releases);
  return { over: read.over, panel: (
    <Panel title="Starting values" id="starting" says="Where nobody here has a figure, what happened to others can stand in. It is a place to begin, and it is never evidence about you.">
      {doc === null ? read.instead : now === null ? <p className="text-[15px] font-medium text-foreground" data-testid="no-release"><Known value={text(doc.says)} absent="No release is in force, and why was not said." /></p> : (
        <>
          <p className="text-lg font-semibold text-foreground" data-testid="release">Release {String(now.number ?? "without a number")} is in force, published on {dayInWords(now.published_on) ?? "a day not known"}.</p>
          {now.verified !== true && <p role="alert" className={WARN}>It no longer matches its own digest, so do not rely on it.</p>}
          {rowsOf(now.values).map((one, index) => <Value key={text(one.key) ?? index} value={one} />)}
          <Changes release={now} />
        </>
      )}
      {doc !== null && (
        <OnDemand label="every release, and how a value is made" testId="releases">{() => (
          <div className="space-y-2">
            <p className={NOTE}><Known value={text(doc.method_says)} /></p>
            {releases.length === 0 ? <p className={TEXT}>No release was ever made.</p> : <ul className="space-y-1">{releases.map((one) => <li key={text(one.uuid) ?? ""} className={TEXT}>Release {String(one.number ?? "without a number")}, {dayInWords(one.published_on) ?? "day not known"}: {STATE[text(one.state) ?? ""] ?? "its state is not known"}. {typeof one.questions === "number" ? `${String(one.values_with_a_range ?? "an unknown number")} of ${counted(one.questions, "question")} with a value.` : ""}</li>)}</ul>}
          </div>
        )}</OnDemand>
      )}
    </Panel>
  ) };
}

/** One question at a time in the whole console: each takes up to two minutes, and a page never holds so many that a Stop finds no connection. */
const WORTH = ["starting-value-worth"] as const;
function Worth({ at, figure }: { at: At; figure: string }) {
  const url = `/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/outside-values/worth`;
  const busy = useIsMutating({ mutationKey: WORTH }) > 0;
  const ask = useMutation({ mutationKey: WORTH, mutationFn: async () => obj(await (await apiRequest("POST", url, { figure, seed: 7, policy: "standard_100k" })).json()) });
  const doc = ask.data ?? null, ours = doc !== null && doc.scenario === at.scenario && doc.figure === figure, code = text(doc?.currency);
  const row = (name: string, held: Doc | null) => ({ key: name, cells: [name, <Amount key="n" value={held?.now} currency={code} />, <Amount key="t" value={held?.then} currency={code} />, held?.can_be_told === false ? <Known key="d" value={null} absent={text(held.says) ?? "no difference that can be told"} /> : <Difference key="d" value={held?.difference} currency={code} />] });
  return (
    <div className="space-y-2" data-testid="worth">
      <button type="button" className={BUTTON} disabled={busy} onClick={() => ask.mutate()} data-testid="button-worth">{ask.isPending ? "Working it out…" : "Work out what it would change"}</button>
      {ask.isPending && <p role="status" className={NOTE}>Athena-Backend draws the years with both values. This can take up to two minutes. Nothing is recorded by asking.</p>}
      {ask.isError && <p role="alert" className={WARN}>Not known: there is no answer. {ask.error instanceof Error ? ask.error.message : "No reason came back"}.</p>}
      {ask.isSuccess && !ours && <p role="alert" className={WARN}>Not known: the answer was not about this figure, so it is not shown.</p>}
      {ours && doc !== null && (
        <>
          <Table testId="worth-table" caption={`From ${typeof doc.draws === "number" ? grouped(String(doc.draws)) : "an unknown number of"} simulated years, ${doc.after_insurance === true ? "after" : "before"} insurance.`} columns={["", "With your value now", "With the newer one", "Difference"]}
            rows={[row("An average year", obj(doc.average_year)), row(`A bad year: ${badYear(obj(doc.bad_year)?.percentile)}`, obj(doc.bad_year))]} />
          <p className={TEXT}><Modelled /> It was worked out and recorded nowhere.</p>
        </>
      )}
    </div>
  );
}

function Price({ price }: { price: Doc }) {
  const stated = obj(price.price), published = obj(price.published), unit = obj(price.unit), each = obj(price.price_of_a_unit), again = obj(published?.look_again), code = text(stated?.currency), other = text(published?.currency);
  const row = (name: string, key: string) => ({ key, cells: [name, <Amount key="s" value={stated?.[key]} currency={code} />, <Amount key="p" value={published?.[key]} currency={other} />] });
  return (
    <section className="space-y-3 border-t border-border/60 pt-4 first:border-0 first:pt-0" data-testid="price">
      <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-foreground"><span><Known value={text(price.model)} />, {text(price.provider) ?? "a provider not named"}</span>{price.differs === true && <Chip tone="caution">another price is published</Chip>}</h3>
      <p className="text-[15px] font-medium text-foreground" data-testid="price-says"><Known value={text(price.says)} absent="Whether the published price is still the same is not known." /></p>
      <Table testId="price-table" caption="The price of a million tokens." columns={["", `Stated for ${dayInWords(price.on) ?? "a day not known"}`, published === null ? "Published: none on record" : `Published, in force from ${dayOf(published.from) ?? "a day not known"}`]} rows={[row("Tokens in", "in"), row("Tokens out", "out")]} />
      {each !== null && unit !== null && <p className={TEXT} data-testid="price-of-a-unit">For {grouped(String(unit.tokens_in))} tokens in and {grouped(String(unit.tokens_out))} out: <Amount value={each.stated} currency={code} /> stated, <Amount value={each.published} currency={other} /> published.</p>}
      <p className={NOTE}>{text(price.by) ?? "Somebody not named"} stated it, because: “<Known value={text(price.because)} />”{published !== null && <span className="block">Published by {text(published.publisher) ?? "a publisher not named"}, read on {dayOf(published.published) ?? "a day not known"}: <span className="break-all">{text(published.address) ?? "address not known"}</span></span>}</p>
      {price.verified !== true && <p className={WARN}>What was stated no longer matches its own digest.</p>}
      {again?.is_due === true && <p className={WARN}>{text(again.says) ?? "The published price is due to be looked at again."}</p>}
    </section>
  );
}

function InScenario({ at, enabled }: { at: At; enabled: boolean }) {
  const read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/scenarios/${encodeURIComponent(at.scenario ?? "")}/outside-values`], "the values from outside in this scenario", { enabled }), doc = read.doc, used = rowsOf(doc?.starting_values), prices = rowsOf(doc?.prices);
  return (
    <>
      <Panel title="What a newer release would change here" id="newer" says="The scenario keeps the value it was built with, until a person puts another into a new version.">
        {doc === null ? read.instead : used.length === 0 ? <p className={TEXT} data-testid="uses-none">No figure of this scenario is a starting value.</p> : used.map((one, index) => {
          const has = obj(one.uses), newer = obj(one.newer), code = text(obj(one.stated)?.currency), name = text(one.figure), row = (words: string, held: Doc | null, cases: unknown) => { const range = obj(held?.range); return { key: words, cells: [words, <Figure key="l" value={range?.low} currency={code} />, <Figure key="m" value={range?.base} currency={code} />, <Figure key="h" value={range?.high} currency={code} />, typeof cases === "number" ? String(cases) : "not known"] }; };
          return (
            <section key={name ?? index} className="space-y-3 border-t border-border/60 pt-4 first:border-0 first:pt-0" data-testid="used-value">
              <h3 className="text-[15px] font-semibold text-foreground">{figureWords(one.figure)}</h3>
              <Mark value={one.mark} />
              <p className="text-[15px] font-medium text-foreground" data-testid="used-says"><Known value={text(one.says)} absent={newer === null ? "No newer release holds a value for it." : "What the newer release says of it was not said."} /></p>
              {has !== null && has.withdrawn !== null && <p role="alert" className={WARN} data-testid="used-withdrawn">The release it came from was withdrawn on {dayInWords(obj(has.withdrawn)?.on) ?? "a day not known"}: {text(obj(has.withdrawn)?.why) ?? "why was not said"}.</p>}
              <Table testId="used-ranges" caption="The value of this scenario, and the newer one." columns={["", "Low", "Middle", "High", "Cases"]} rows={[row(`Release ${String(has?.number ?? "not known")}, in this scenario`, has, has?.cases), ...(newer === null || obj(newer.range) === null ? [] : [row(`Release ${String(newer.number ?? "not known")}, newer`, newer, newer.cases)])]} />
              {newer !== null && obj(newer.range) === null && <p className={TEXT}>The newer release holds no value for it: {text(newer.no_value_because) ?? "why was not said"}.</p>}
              {has !== null && has.is_the_releases_own === false && <p className={NOTE}>Somebody changed the value of the release before it was used here.</p>}
              {text(obj(newer?.said_of_the_change)?.because) !== null && <p className={TEXT}>Why it changed: {text(obj(newer?.said_of_the_change)?.because)}.</p>}
              {one.differs === true && name !== null && <Worth key={`${at.scenario} ${name}`} at={at} figure={name} />}
            </section>
          );
        })}
        {doc !== null && used.length > 0 && <p className={NOTE}><Known value={text(doc.statement)} /></p>}
      </Panel>
      <Panel title="Prices that somebody stated" id="prices" says="What an AI provider charges, as it was stated here, beside the provider's own published price.">
        {doc === null ? read.instead : prices.length === 0 ? <p className={TEXT} data-testid="no-prices">No price is stated for this scenario, so none can be compared.</p> : prices.map((one, index) => <Price key={text(one.uuid) ?? index} price={one} />)}
        <p className="flex flex-wrap gap-4"><PageLink view="others" at={at}>The losses of others that values are made from</PageLink></p>
      </Panel>
    </>
  );
}

export default function Starting({ at }: { at: At }) {
  const { over, panel } = useRelease();
  return <>{panel}{at.scenario !== null && <InScenario at={at} enabled={over} />}</>;
}
