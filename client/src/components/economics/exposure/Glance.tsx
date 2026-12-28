/**
 * The first page: four questions about one deployment, each answered in plain words before its
 * figure, each with the way to its detail. What could a bad year cost, and is that within what we
 * accepted? How sure is it? What would insurance leave us with? What changed from outside?
 *
 * The report is read first and what was read from outside after it, one read at a time.
 */
import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { badYear, partsOf, percent, verdictsOf, viewHref, type At, type View } from "@/lib/exposure";
import { counted } from "@/components/records/parts";
import GlassCard from "@/components/GlassCard";
import { Banner } from "@/components/economics/sections";
import { Standing } from "./HowOften";
import { OutagesInShort, SinceStated, useOutside } from "./Outside";
import { Amount, Figures, Known, TEXT, useReport } from "./parts";

const BIG = "text-2xl font-semibold text-foreground sm:text-3xl [overflow-wrap:anywhere]";

function Question({ asks, means, id, view, link, at, children }: { asks: string; means: string; id: string; view: View; link: string; at: At; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-asks`} data-testid={id} className="flex">
      <GlassCard hover={false} glow={false} className="w-full" bodyClassName="flex h-full flex-col">
        <h2 id={`${id}-asks`} className="text-base font-semibold tracking-tight sm:text-lg">{asks}</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{means}</p>
        <div className="mt-4 flex-1 space-y-3">{children}</div>
        <p className="mt-4"><Link href={viewHref(view, at)} className="inline-flex items-center gap-1 text-[13px] font-medium text-foreground underline decoration-primary decoration-2 underline-offset-4">{link}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link></p>
      </GlassCard>
    </section>
  );
}

function Within({ report }: { report: Doc }) {
  const held = obj(report.tolerance), lines = list(held?.lines).map(obj).filter((one): one is Doc => one !== null), { over, under, unsaid } = verdictsOf(lines);
  const waiting = list(held?.not_counted).length;
  const said = text(held?.not_reported) !== null ? `Whether it is within a line is not known: ${text(held?.not_reported)}.` : lines.length === 0 ? "Nobody has set a line that is in force, so whether this is within what you accept is not known."
    : over > 0 ? `Over ${over === lines.length ? (over === 1 ? "the line" : `all ${over} lines`) : `${over} of ${lines.length} lines`} you accepted.` : unsaid > 0 ? `Not over a line you accepted, but for ${unsaid} of ${lines.length} it cannot be said.` : `Under ${under === 1 ? "the line" : `all ${under} lines`} you accepted.`;
  return (
    <div data-testid="within" data-over={over}>
      <p className="text-[15px] font-semibold text-foreground">{said}</p>
      {over > 0 && (under > 0 || unsaid > 0) && <p className={TEXT}>{[under > 0 ? `under ${under}` : null, unsaid > 0 ? `for ${unsaid} it cannot be said` : null].filter(Boolean).join(", ").replace(/^u/, "U").replace(/^f/, "F")}.</p>}
      {waiting > 0 && <p className="text-[12px] text-muted-foreground">{counted(waiting, "more line is", "more lines are")} listed and not counted.</p>}
    </div>
  );
}

function BadYear({ report }: { report: Doc }) {
  const code = text(inside(report, "currency", "code")), line = obj(inside(report, "summary", "lines", "gross_cash")), annual = inside(report, "summary", "basis") === "annual_loss";
  return (
    <>
      <div><p className={BIG} data-testid="bad-year"><Amount value={line?.severe_plausible} currency={code} why={text(line?.not_reported)} /></p>
        <p className="text-[12px] text-muted-foreground">{annual ? `A bad year, before insurance: ${badYear(inside(report, "summary", "severe_percentile"))}.` : "One bad incident and not a year: this result does not say how often it comes."}</p></div>
      {inside(report, "summary", "complete") !== true && <p className={TEXT}>A part of the loss is not known, so the true figure is higher or cannot be said.</p>}
      <Within report={report} />
    </>
  );
}

function Sure({ report }: { report: Doc }) {
  const shape = obj(inside(report, "tail_shapes", "lines", "gross_cash")), share = text(shape?.share_resting_on_the_shape_percent), parts = partsOf(inside(report, "occurrence", "evidence")), grade = text(report.grade);
  const guesses = parts.filter((part) => part.standing !== "measured").length;
  return (
    <>
      <p className="text-[15px] font-semibold text-foreground" data-testid="sure">
        {parts.length === 0 ? "No part of it is counted from your own records: it rests on what people stated." : guesses === 0 ? `All ${parts.length} parts of the counted frequency are measured.` : `${parts.length - guesses} of ${parts.length} parts of the counted frequency are measured, and ${guesses} ${guesses === 1 ? "is a guess" : "are guesses"}.`}
      </p>
      {parts.length > 0 && <ul className="space-y-1.5" aria-label="Measured or a guess">{parts.map((part, index) => <li key={text(part.name) ?? index} className="flex flex-wrap items-center gap-2 text-[13px] text-foreground"><Standing part={part} /><Known value={text(part.words)} /></li>)}</ul>}
      <p className={TEXT}>{share === null ? <>How much rests on the shape we chose for expensive years: not known.</> : <>The shape we chose for expensive years moves the bad year by up to {share} percent.</>}</p>
      <p className={TEXT}>Grade: <strong>{grade ?? "not known"}</strong>. It says what the figure rests on, from A (records) to D (estimates), and not that it is right.</p>
    </>
  );
}

function Insured({ report }: { report: Doc }) {
  const code = text(inside(report, "currency", "code")), line = obj(inside(report, "summary", "lines", "retained_cash")), why = text(line?.not_reported), policies = list(inside(report, "insurance", "policies")).map(obj);
  const used = policies.flatMap((one) => { const share = percent(inside(one, "yearly_maximum_used_up", "share_of_years")); return share === null ? [] : [`The yearly maximum of the policy “${text(one?.key) ?? "not named"}” is used up in ${share} of the years.`]; });
  return (
    <>
      <div><p className={BIG} data-testid="left-with"><Amount value={line?.severe_plausible} currency={code} why={why} /></p><p className="text-[12px] text-muted-foreground">Stays with you in a bad year, after insurance.</p></div>
      <p className={TEXT}>On average a year: <Amount value={line?.expected_annual_loss ?? line?.mean} currency={code} why={why} /> stays, of <Amount value={inside(report, "summary", "lines", "gross_cash", "expected_annual_loss")} currency={code} /> before insurance.</p>
      {policies.length === 0 ? <p className={TEXT}>No policy is stated by its terms.</p> : used.map((one) => <p key={one} className={TEXT}>{one}</p>)}
      {list(inside(report, "insurance", "open_questions")).length > 0 && <p className={TEXT}>A term of a policy is unclear: both readings are shown, and the costlier one is counted.</p>}
    </>
  );
}

export default function Glance({ at }: { at: At }) {
  const report = useReport(at), { since, outages } = useOutside(at, report.over);
  const bare = report.doc === null ? null : { ...report, doc: { ...report.doc, banner: null, excluded_from_totals: false, grade: "D" } };
  const figures = (children: (doc: Doc) => ReactNode) => (bare === null ? report.instead : <Figures read={bare}>{() => children(report.doc!)}</Figures>);
  return (
    <div className="space-y-4">
      {report.doc !== null && <Banner doc={report.doc} />}
      <div className="grid gap-4 lg:grid-cols-2">
        <Question id="q-bad-year" at={at} view="lines" link="The lines, and the chance of an expensive year" asks="What could a bad year cost, and is that within the line we accepted?" means="An estimate from many simulated years, held against what somebody here said is acceptable.">{figures((doc) => <BadYear report={doc} />)}</Question>
        <Question id="q-sure" at={at} view="often" link="How often each event comes, and what that rests on" asks="How sure is this figure?" means="A figure is as good as what it was given. Some of it was measured, and some of it is somebody's best guess.">{figures((doc) => <Sure report={doc} />)}</Question>
        <Question id="q-insurance" at={at} view="insurance" link="What each policy pays, and why the rest stays" asks="What would our insurance leave us with?" means="By the terms you stated. Whether an insurer would pay is not claimed.">{figures((doc) => <Insured report={doc} />)}</Question>
        <Question id="q-outside" at={at} view="outside" link="Exploited weaknesses and outages in full" asks="What has changed from outside since it was stated?" means="Weaknesses that attackers now use, and outages of the services your AI stands on. They change no figure by themselves."><SinceStated read={since} brief /><OutagesInShort read={outages} /></Question>
      </div>
    </div>
  );
}
