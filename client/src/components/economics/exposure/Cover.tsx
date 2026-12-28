/**
 * What the policies say about AI, by the wording somebody typed in: covered, not covered, or
 * unclear; the money that hangs on each unclear point; the questions for the broker, to copy; and
 * the changes insurers published, before a policy renews. No wording is interpreted here or there,
 * silence is no cover, and nothing here says that an insurer would pay.
 */
import { useState } from "react";
import { list, obj, text, type Doc } from "@/lib/economics";
import { dayInWords, dayOf, plainWord, type At } from "@/lib/exposure";
import { Chip, type Tone } from "@/components/authority/parts";
import { BUTTON, CARD, NOTE, WARN } from "@/components/records/parts";
import { Amount, Known, Modelled, Panel, Table, TEXT, rowsOf, useRead } from "./parts";

const ANSWER: Record<string, { words: string; tone: Tone }> = { covered: { words: "covered", tone: "positive" }, excluded: { words: "not covered", tone: "critical" }, unclear: { words: "unclear", tone: "warning" } };
const SMALL = "block text-[12px] font-normal text-muted-foreground";

function Copy({ what, label, testId }: { what: string; label: string; testId: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => void Promise.resolve(navigator.clipboard?.writeText(what) ?? Promise.reject(new Error("no clipboard"))).then(() => setCopied(true), () => setCopied(false));
  return <span className="inline-flex flex-wrap items-center gap-2"><button type="button" className={BUTTON} onClick={copy} data-testid={testId}>{label}</button><span role="status" className={NOTE}>{copied === null ? "" : copied ? "Copied" : "Not copied: select it and copy it by hand"}</span></span>;
}

function Policies({ doc }: { doc: Doc }) {
  const policies = rowsOf(doc.policies), scenarios = rowsOf(doc.scenarios);
  if (policies.length === 0) return <p className={TEXT} data-testid="no-policies">No policy is stated for this deployment, so what insurance says about AI is not known.</p>;
  const answers = scenarios.flatMap((scenario) => rowsOf(scenario.policies).flatMap((policy) => rowsOf(policy.kinds).map((kind) => ({ scenario, policy, kind }))));
  return (
    <>
      <Table testId="answers-table" caption="What each policy says where AI is the cause, by the wording that was entered" columns={["Policy and cost", "Answer", "Why", "Its words"]}
        rows={answers.filter((one) => one.kind.answer !== "not_named").map(({ scenario, policy, kind }, index) => { const answer = ANSWER[text(kind.answer) ?? ""]; return { key: String(index), cells: [
          <><Known value={text(policy.policy)} />: {plainWord(kind.kind) ?? "cost not known"}<span className={SMALL}>{text(scenario.title) ?? "scenario not known"}</span></>, <Chip key="a" tone={answer?.tone ?? "neutral"}>{answer?.words ?? "not known"}</Chip>, <Known key="w" value={text(kind.why)} />,
          rowsOf(kind.words).length === 0 ? "none entered" : <>{rowsOf(kind.words).map((said, at) => <span key={at} className="block">“{text(said.words)}”<span className={SMALL}>{text(said.place)}</span></span>)}</>,
        ] }; })} />
      <Table testId="stated-policies" caption="The policies, as they were stated" columns={["Policy", "Kind", "Its terms list", "Renews", "Its wording on AI"]}
        rows={policies.map((one, index) => { const entry = obj(one.entry); return { key: String(index), cells: [
          <Known key="p" value={text(one.policy)} />, plainWord(one.kind_of_policy) ?? "not known", <>{list(one.lists).map(plainWord).join(", ") || "not stated"}{list(one.excludes).length > 0 && <span className={SMALL}>and leave out {list(one.excludes).map(plainWord).join(", ")}</span>}</>,
          <>{dayInWords(obj(one.look_again)?.on) ?? "not known"}{obj(one.look_again)?.due === true && <span className={SMALL}>that day has come: look again</span>}</>,
          entry === null ? "nobody has entered it" : <>entered by {text(entry.by) ?? "somebody not named"}, {dayInWords(entry.on) ?? "day not known"}{one.terms_changed_since_the_check === true && <span className={SMALL}>the terms changed since: read it again</span>}</>,
        ] }; })} />
      <p className={NOTE}>A cost that the stated terms do not list is not shown above, and nothing of it is counted as paid. {rowsOf(doc.without_a_policy).length > 0 && `${rowsOf(doc.without_a_policy).length} scenario(s) state no policy. `}The wording is entered on Athena-Backend.</p>
    </>
  );
}

function AtStake({ points }: { points: Doc[] }) {
  if (points.length === 0) return <p className={TEXT}>No point is unclear by the wording that was entered. Ask before you rely on it.</p>;
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground"><Modelled />From the newest run on record. The most expensive point stands first.</p>
      <Table testId="stake-table" caption="What stays with you, by whether the policy pays. Each line asks about one policy and leaves the others as the run counted them." columns={["Unclear point", "Stays with you a year, if it pays", "If it does not", "Hangs on it a year", "In a bad year"]}
        rows={points.map((one, index) => { const money = obj(one.money), code = text(money?.currency), why = text(money?.why); return { key: String(index), cells: [
          <><Known value={text(one.policy)} />: {list(one.unclear_kinds).map(plainWord).join(", ") || "not known"}<span className={SMALL}>{text(one.title)}</span></>, <Amount key="p" value={money?.stays_with_you_if_it_pays} currency={code} why={why} />, <Amount key="n" value={money?.stays_with_you_if_it_does_not} currency={code} why={why} />,
          <strong key="s">{text(money?.reads_as)?.startsWith("at most") && "at most "}<Amount value={money?.at_stake} currency={code} why={why} /></strong>, <Amount key="b" value={money?.at_stake_in_a_bad_year} currency={code} why={why} />,
        ] }; })} />
    </>
  );
}

function Questions({ questions }: { questions: Doc[] }) {
  const whole = (one: Doc) => [text(one.question), text(one.background), text(one.at_stake)].filter(Boolean).join("\n");
  if (questions.length === 0) return <p className={TEXT}>There is no question: no point is unclear, and no published change matches a policy.</p>;
  return (
    <>
      <Copy what={questions.map((one, index) => `${index + 1}. ${whole(one)}`).join("\n\n")} label="Copy all questions" testId="copy-all" />
      <ol className="space-y-3">{questions.map((one, index) => (
        <li key={index} className={CARD} data-testid="question"><p className="text-[13px] font-medium text-foreground [overflow-wrap:anywhere]">{index + 1}. {text(one.question) ?? "A question that could not be read"}</p><p className={`${NOTE} [overflow-wrap:anywhere]`}>{text(one.background)} {text(one.at_stake)}</p><Copy what={whole(one)} label="Copy this question" testId="copy-one" /></li>
      ))}</ol>
    </>
  );
}

const change = (one: Doc, index: number) => ({ key: text(one.entry) ?? String(index), cells: [
  <><Known value={text(one.in_short)} /><span className={SMALL}>{text(one.what_means) ?? plainWord(one.what)}</span></>, <>{text(one.who) ?? "not known"}<span className={SMALL}>{text(one.form)}</span></>, plainWord(one.standing) ?? "not known", dayOf(one.from) ?? "not known", <>{text(one.publisher) ?? "not known"}<span className={`${SMALL} break-all`}>{text(one.address)}</span></>,
] });
const COLUMNS = ["Published change", "Whose", "Standing", "From", "Read at"];

export default function Cover({ at }: { at: At }) {
  const check = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/insurance-check`], "what the policies say about AI");
  const watch = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/insurance-watch`], "the published changes of insurance", { enabled: check.over });
  return (
    <>
      <Panel title="What do our policies say about AI?" id="cover" says="Where a policy says nothing about AI, the answer is unclear: silence is no cover.">{check.doc === null ? check.instead : <Policies doc={check.doc} />}</Panel>
      {check.doc !== null && <Panel title="How much hangs on the unclear points?" id="stake"><AtStake points={rowsOf(check.doc.unclear_points)} /></Panel>}
      {check.doc !== null && <Panel title="Questions for your broker" id="questions" says="Only the insurer or the broker can answer these. Ask before you rely on a policy."><Questions questions={rowsOf(check.doc.questions)} /></Panel>}
      <Panel title="What changes before a policy renews?" id="changes" says="Changes that insurers have published and that a person read in the source. A published change is worth asking about: whether it will be in your policy, only the insurer or broker can say.">
        {watch.doc === null ? watch.instead : (
          <>
            {rowsOf(watch.doc.policies).map((one, index) => (
              <div key={index} className="space-y-3" data-testid="renewal">
                <p className="text-[15px] font-semibold text-foreground">{text(one.says) ?? "Not known"}</p>
                {rowsOf(one.changes).length > 0 && <Table caption="To ask about before it renews" columns={COLUMNS} rows={rowsOf(one.changes).map(change)} />}
                {rowsOf(one.after_this_renewal).length > 0 && <Table caption="Shown apart and not counted: these start after this renewal" columns={COLUMNS} rows={rowsOf(one.after_this_renewal).map(change)} />}
              </div>
            ))}
            {rowsOf(watch.doc.policies).length === 0 && <p className={TEXT}>No policy could be compared with the published changes.</p>}
            {rowsOf(watch.doc.not_compared).map((one, index) => <p key={index} className={TEXT} data-testid="not-compared">Not compared: the policy “{text(one.policy) ?? "not named"}”, because {text(one.why) ?? "of a reason that is not known"}.</p>)}
            {typeof watch.doc.entries_that_do_not_verify === "number" && watch.doc.entries_that_do_not_verify > 0 && <p className={WARN}>{watch.doc.entries_that_do_not_verify} published change(s) no longer match their own digest and are left out.</p>}
          </>
        )}
      </Panel>
    </>
  );
}
