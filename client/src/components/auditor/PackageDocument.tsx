/**
 * One package on one workflow, as it was made (athena-backend assurance/records/workflow_packages.py), to read and to
 * print. In the backend's order: the agreement, the recommendation with its reasons, the parts, what is left aside,
 * what has changed since, the rules.
 *
 * IT ADDS NOTHING. Every word, count and sentence is the document's. "Cannot say" is a state of its own, neither fine
 * nor bad. The recommendation is of one workflow, and the release decision is of the whole system: they stand in two
 * boxes, with what the backend says of the two. A part with nothing on record says so and is never left out.
 *
 * ON PAPER the digest stands at the top, at the end and at the foot of each sheet. No Stop is on this page.
 */
import type { ReactNode } from "react";
import { State, type StateKind } from "@/components/look/marks";
import AppFileLink from "@/components/AppFileLink";
import { BUTTON, NOTE, WARN } from "@/components/records/parts";
import { Absent, Digest, Fact, Moment, Section, dayWords } from "@/components/authority/parts";
import { whole } from "@/lib/assuranceRecords";
import { at, list, obj, text, type Doc } from "@/lib/economics";
import { AgreementLines, LEAD, OfThisSystem, Unread, rowsIn, texts } from "./parts";

const WORDS: Record<string, StateKind> = { go_on: "ok", with_limits: "look", not_yet: "bad", cannot_say: "unk" };
/** The recommendation in the backend's words. One this console does not know is shown as not known here, and as no other. */
export function Recommendation({ value }: { value: unknown }) {
  const said = obj(value), word = text(said?.word), reads = text(said?.reads), kind = word !== null && Object.hasOwn(WORDS, word) ? WORDS[word] : null;
  if (word === null) return <Absent>not known</Absent>;
  return <State kind={kind ?? "unk"} testId="recommendation"><span data-word={word}>{kind === null ? `not recognized here: ${reads ?? word}` : reads ?? word.replace(/_/g, " ")}</span></State>;
}
const LEADS: Record<string, string> = { not_yet: "Do not go on yet", cannot_say: "Cannot say", with_limits: "Go on, with limits" };
const leads = (value: unknown) => { const word = text(value); return word === null ? "not said" : Object.hasOwn(LEADS, word) ? LEADS[word] : `not recognized here: ${word}`; };

const names = (value: unknown): string => rowsIn(value).rows.map((one) => text(one.name) ?? "one not named").join(", ");
const CELL = "py-1.5 pr-3 align-top [overflow-wrap:anywhere]";

function Table({ label, columns, children }: { label: string; columns: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto print:overflow-visible" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full min-w-[600px] text-left text-[12px] text-foreground print:min-w-0">
        <thead><tr className="text-muted-foreground">{columns.map((one, i) => <th key={i} scope="col" className="py-1 pr-3 align-bottom font-normal">{one}</th>)}</tr></thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-border/50">{children}</tbody>
      </table>
    </div>
  );
}

function Figures({ title, figures }: { title: string; figures: unknown }) {
  const { rows, unread } = rowsIn(figures);
  return (
    <>
      {rows.length > 0 && (
        <Table label={`${title}: what was counted`} columns={["What was counted", "How many of how many", "Where", "Whose word it rests on", "As of"]}>
          {rows.map((one, i) => (
            <tr key={i} data-testid="figure">
              <th scope="row" className={`${CELL} font-normal`}>{text(one.what) ?? "not said"}</th>
              <td className={`${CELL} font-semibold`}>{whole(one.count) === null ? <Absent>{text(one.reads) ?? "not known"}</Absent> : text(one.reads) ?? <Absent>not known</Absent>}</td>
              <td className={CELL}>{text(one.place_reads) ?? "not said"}</td>
              <td className={CELL}>{text(one.rests_on) ?? "not said"}</td>
              <td className={CELL}>{text(one.as_of) === null ? <Absent>no date</Absent> : dayWords(text(one.as_of)!)}{text(one.old) !== null && <span className="block text-amber-400">Old. {text(one.old)}</span>}</td>
            </tr>
          ))}
        </Table>
      )}
      <Unread count={unread} what="What was counted" />
    </>
  );
}

function Listed({ table }: { table: Doc }) {
  const rows = list(table.rows), title = text(table.title) ?? "A list not named", more = whole(table.not_shown);
  return (
    <div className="space-y-1">
      <h4 className="pt-1 text-[13px] font-semibold text-foreground">{title}</h4>
      {rows.length === 0 ? <p className="text-[13px]"><Absent>{text(table.reads) ?? "not known"}</Absent></p> : (
        <Table label={title} columns={texts(table.columns)}>
          {rows.map((row, i) => <tr key={i}>{Array.isArray(row) ? texts(row).map((cell, j) => <td key={j} className={CELL}>{cell}</td>) : <td className={`${CELL} text-amber-400`}>a row that could not be read</td>}</tr>)}
        </Table>
      )}
      {more !== 0 && <p className={NOTE}>{more === null ? "Whether more are on record was not said." : `${rows.length} of ${whole(table.count) ?? "a number not said"} are shown.`}</p>}
    </div>
  );
}

function PartOf({ part, number }: { part: Doc; number: number }) {
  const reads = text(part.reads), title = text(part.title) ?? "A part not named", tables = rowsIn(part.tables), notes = texts(part.notes), old = texts(part.old);
  return (
    <Section title={`${number}. ${title}`} testId="package-part">
      <p className={LEAD}>{text(part.asks)}</p>
      {reads !== "on record" && <p className="rounded-md border-2 border-dashed border-border p-3 text-[13px] font-semibold text-foreground" data-testid="part-not-on-record">{reads === null ? "Whether anything is on record was not said." : `${reads.charAt(0).toUpperCase()}${reads.slice(1)}. That does not mean that there is none.`}</p>}
      <Figures title={title} figures={part.figures} />
      {tables.rows.map((one, i) => <Listed key={i} table={one} />)}
      <Unread count={tables.unread} what="The lists of this part" />
      {notes.length > 0 && <ul className="list-disc pl-5 text-[13px] text-foreground [overflow-wrap:anywhere]">{notes.map((one, i) => <li key={i}>{one}</li>)}</ul>}
      {old.length > 0 && <ul className="list-disc pl-5 text-[13px] text-amber-400 [overflow-wrap:anywhere]">{old.map((one, i) => <li key={i}>{one}</li>)}</ul>}
      <p className="border-l-2 border-amber-400/70 pl-3 text-[12px] leading-relaxed text-foreground"><strong>What this does not show.</strong> {text(part.does_not_show) ?? "It was not said."}</p>
    </Section>
  );
}

function Box({ title, note, children, testId }: { title: string; note: string; children: ReactNode; testId: string }) {
  return <div className="min-w-0 space-y-1.5 p-4" data-testid={testId}><h3 className="text-[12px] text-muted-foreground">{title}</h3><div className="text-[16px] font-semibold text-foreground [overflow-wrap:anywhere]">{children}</div><p className={NOTE}>{note}</p></div>;
}

function Why({ advice, parts }: { advice: Doc; parts: Doc[] }) {
  const because = rowsIn(advice.because), word = text(advice.word), led = because.rows.filter((one) => text(one.leads_to) === word), rest = because.rows.filter((one) => text(one.leads_to) !== word);
  const inPart = (served: unknown) => { const i = parts.findIndex((one) => text(one.part) === text(served)); return i < 0 ? text(served) ?? "not said" : `${i + 1}. ${text(parts[i].title) ?? ""}`; };
  const limits = rowsIn(advice.limits);
  return (
    <Section title="Why it is recommended" testId="package-why">
      {because.rows.length === 0 && because.unread === 0 && <p className={LEAD}>{text(advice.because_nothing) ?? "No reason was served."}</p>}
      {([[`What leads to "${text(advice.reads) ?? "it"}"`, led], ["What was found besides", rest]] as const).map(([title, some]) => some.length > 0 && (
        <div key={title}>
          <h4 className="text-[13px] font-semibold text-foreground">{title}</h4>
          <Table label={title} columns={["Found", "In part"]}>{some.map((one, i) => <tr key={i}><td className={CELL}>{text(one.says) ?? "not said"}</td><td className={`${CELL} w-1/3`}>{inPart(one.part)}</td></tr>)}</Table>
        </div>
      ))}
      <Unread count={because.unread} what="The reasons" />
      {limits.rows.length > 0 && <div><h4 className="text-[13px] font-semibold text-foreground">{word === "with_limits" ? "Limits to go on with" : "Limits that apply in any case"}</h4><ul className="list-disc pl-5 text-foreground">{limits.rows.map((one, i) => <li key={i}>{text(one.asks) ?? "a limit that could not be read"}</li>)}</ul></div>}
      <Unread count={limits.unread} what="The limits" />
      {text(advice.is_not) !== null && <p className={NOTE}>{text(advice.is_not)}</p>}
    </Section>
  );
}

function Decisions({ served }: { served: unknown }) {
  const { rows, unread } = rowsIn(served);
  return (
    <Section title="The customer's decision" testId="package-decisions">
      {rows.length === 0 && unread === 0 && <p className={LEAD}>Nobody has recorded a decision on this package yet.</p>}
      {rows.map((one, i) => (
        <div key={i} className="space-y-1 rounded-lg border border-border/60 p-3 text-[13px] text-foreground [overflow-wrap:anywhere]">
          <p><strong>{text(one.reads) ?? "not known"}</strong>{one.ended === true && <span className="text-amber-400"> It has ended.</span>}{one.newest === false && <span className="text-muted-foreground"> A later decision replaced it.</span>}</p>
          {text(one.reason) !== null && <p className="whitespace-pre-line">{text(one.reason)}</p>}
          {texts(one.limits).length > 0 && <ul className="list-disc pl-5">{texts(one.limits).map((limit, j) => <li key={j}>{limit}</li>)}</ul>}
          <p className={NOTE}>{text(one.by) ?? "Somebody not named"}, <Moment iso={text(one.at)} />.{one.same_person === true && " The person who decided is the person who had the package made."}</p>
        </div>
      ))}
      <Unread count={unread} what="The decisions" />
    </Section>
  );
}

const MOVED = [["tested_under", "What it says of the agreement"], ["recommendation", "The recommendation"], ["release_decision", "The release decision"]] as const;
function Since({ since }: { since: Doc | null }) {
  const parts = rowsIn(since?.parts);
  return (
    <Section title="What has changed since" testId="package-since">
      {since === null ? <p className={WARN}>What has changed since it was made is not known.</p> : (
        <>
          <p className={LEAD}>{text(since.says) ?? "What has changed since it was made is not known."}</p>
          <p className={NOTE}>Read again <Moment iso={text(since.as_of)} />{text(at(since, "read", "says")) !== null && `, ${text(at(since, "read", "says"))}`}.</p>
          {MOVED.map(([field, title]) => { const moved = obj(since[field]); return moved === null ? null : <p key={field} className={LEAD}>{title} was “{text(moved.was) ?? "not known"}” and would now read “{text(moved.reads) ?? "not known"}”.</p>; })}
          {parts.rows.map((one, i) => <div key={i}><h4 className="text-[13px] font-semibold text-foreground">{text(one.title) ?? "A part not named"}</h4><ul className="list-disc pl-5 text-foreground [overflow-wrap:anywhere]">{texts(one.says).map((line, j) => <li key={j}>{line}</li>)}</ul></div>)}
        </>
      )}
    </Section>
  );
}

/** `deployment` null: a sample, which has no file to save. */
export default function PackageDocument({ answer, deployment }: { answer: Doc; deployment: string | null }) {
  const document = obj(answer.document), digest = text(answer.digest), uuid = text(answer.uuid);
  if (answer.readable !== true || document === null) return <p className={WARN} data-testid="package-unreadable">This package cannot be read{text(answer.because) === null ? "" : `: ${text(answer.because)}`}. None of it is shown.</p>;
  const advice = obj(document.recommendation), release = obj(document.release_decision), scope = obj(document.scope), period = obj(scope?.period), decisions = rowsIn(answer.decisions), parts = rowsIn(document.parts), since = obj(answer.since), newer = obj(answer.newer), rules = rowsIn(advice?.rules);
  const file = (what: "file" | "page") => `/api/assurance/deployments/${encodeURIComponent(deployment ?? "")}/workflow-packages/${encodeURIComponent(uuid ?? "")}/${what}`;
  const day = (value: unknown) => dayWords(text(value) ?? "not said");
  return (
    <OfThisSystem served={at(document, "system", "uuid")} deployment={deployment}>
      <div className="on-paper print:table print:w-full" data-testid="package">
        <div className="space-y-4 print:table-row-group">
          <header className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={NOTE}>Assurance package on one workflow</p>
                <h2 className="text-[24px] font-semibold leading-tight text-foreground [overflow-wrap:anywhere]">{text(at(document, "workflow", "title")) ?? "A workflow not named"}</h2>
                <p className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{text(at(document, "system", "name")) ?? "a system not named"}, {text(at(document, "system", "environment")) ?? "environment not said"}</p>
              </div>
              <div className="no-print flex flex-wrap gap-2">
                <button type="button" className={BUTTON} onClick={() => window.print()}>Print</button>
                {deployment !== null && uuid !== null && (
                  <>
                    <AppFileLink path={file("page")} fileName={`package-${uuid}.html`} className={BUTTON} testId="save-page">Save the page</AppFileLink>
                    <AppFileLink path={file("file")} fileName={`package-${uuid}.json`} className={BUTTON} testId="save-file">Save the file to check</AppFileLink>
                  </>
                )}
              </div>
            </div>
            {Object.hasOwn(document, "tested_under") ? <AgreementLines said={obj(document.tested_under)} /> : <p className={LEAD} data-testid="made-before-agreements">This package does not say which agreement its tests ran under. It was made before that was recorded.</p>}
          </header>
          {newer !== null && <p className="rounded-md border-2 border-amber-400 p-3 text-[13px] text-amber-400">{text(newer.says) ?? "There is a newer package."} It was read <Moment iso={text(newer.read_at)} />.</p>}
          {since?.changed !== false && <p className="rounded-md border border-amber-400/70 p-3 text-[13px] text-amber-400" data-testid="changed-since">{text(since?.says) ?? "What has changed since it was made is not known."}</p>}
          <div className="grid divide-y divide-border rounded-lg border border-border bg-surface-0/50 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Box title="Recommendation" note="By written rules, for this workflow." testId="box-recommendation"><Recommendation value={advice} /></Box>
            <Box title="Release decision" note="Another thing: for the whole system, by rules of its own." testId="box-release">{text(release?.reads) ?? <Absent>not known</Absent>}</Box>
            <Box title="The customer's decision" note="By a person of the customer, on this package." testId="box-customer">{decisions.unread > 0 ? <Absent>not known</Absent> : decisions.rows.length === 0 ? <Absent>not decided yet</Absent> : text(decisions.rows[0].reads) ?? <Absent>not known</Absent>}</Box>
          </div>
          {text(release?.says) !== null && <p className={LEAD}>{text(release?.says)}</p>}
          <Section title="What it is about" testId="package-scope">
            <p className={LEAD}>{text(document.says)}</p>
            <div className="grid gap-x-6 gap-y-1 md:grid-cols-2">
              <Fact label="Period"><span className="text-foreground">{day(period?.from)} to {day(period?.to)}</span></Fact>
              <Fact label="Read at"><Moment iso={text(document.read_at)} />{text(at(document, "read", "says")) !== null && `, ${text(at(document, "read", "says"))}`}</Fact>
              <Fact label="Approved workflows"><span className="text-foreground">{names(scope?.workflows) || "none named"}</span></Fact>
              <Fact label="Tools"><span className="text-foreground">{names(scope?.tools) || "nothing recorded"}</span></Fact>
              <Fact label="Test runs"><span className="text-foreground">{texts(scope?.families).join(", ") || "none named"}</span></Fact>
              <Fact label="Made by"><span className="text-foreground">{text(at(document, "made_by", "name")) ?? "not said"}</span></Fact>
              <Fact label="Digest"><Digest value={digest} testId="package-digest" /></Fact>
            </div>
          </Section>
          {advice === null ? <p className={WARN}>The recommendation could not be read, so none is shown.</p> : <Why advice={advice} parts={parts.rows} />}
          <Decisions served={answer.decisions} />
          {parts.rows.map((one, i) => <PartOf key={i} part={one} number={i + 1} />)}
          <Unread count={parts.unread} what="The parts" />
          <Section title="What this package leaves aside"><ul className="list-disc pl-5 text-foreground [overflow-wrap:anywhere]">{texts(document.left_aside).map((one, i) => <li key={i}>{one}</li>)}</ul></Section>
          <Since since={since} />
          <Section title="The rules" testId="package-rules">
            <Table label="The rules" columns={["Rule", "Leads to", "Applies"]}>{rules.rows.map((one, i) => <tr key={i}><td className={CELL}>{text(one.when) ?? "not said"}</td><td className={`${CELL} w-1/5`}>{leads(one.leads_to)}</td><td className={CELL}>{one.applies === true ? "yes" : one.applies === false ? "no" : "not known"}</td></tr>)}</Table>
            <Unread count={rules.unread} what="The rules" />
          </Section>
          <Section title="How to check this package" testId="package-check">
            <p className={LEAD}>{text(at(answer, "signature", "reads")) ?? "Whether it is signed was not said."}</p>
            <p className={LEAD}>{text(answer.how_to_check)}</p>
            <p><Digest value={digest} /></p>
          </Section>
        </div>
        <div className="hidden break-inside-avoid print:table-footer-group" data-testid="sheet-foot"><p className="pt-2 font-mono text-[9px]">Package {uuid ?? "not numbered"}, {digest ?? "no digest"}</p></div>
      </div>
    </OfThisSystem>
  );
}
