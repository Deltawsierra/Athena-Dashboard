/**
 * What the stated policies pay, how often a yearly maximum is used up, what stays and why, and both
 * figures where a term is unclear. By the terms stated: whether an insurer would pay is not
 * claimed. Policies are long documents: they are shown here, and recorded on Athena-Backend.
 */
import { at as inside, list, obj, text, type Doc } from "@/lib/economics";
import { badYear, percent, type At } from "@/lib/exposure";
import { NOTE } from "@/components/records/parts";
import { Amount, Figures, Known, Notes, Panel, Table, TEXT, useReport } from "./parts";

const plainWord = (value: unknown) => (typeof value === "string" ? value.replace(/_/g, " ") : null);

export function BeforeAndAfter({ report }: { report: Doc }) {
  const code = text(inside(report, "currency", "code")), line = (key: string) => obj(inside(report, "summary", "lines", key));
  return (
    <Table testId="before-after" caption={`A year before and after insurance. In a bad year here, ${badYear(inside(report, "summary", "severe_percentile"))}.`} columns={["", "On average", "In a bad year"]}
      rows={[["gross_cash", "Before insurance"], ["retained_cash", "Stays with you after insurance"]].map(([key, label]) => {
        const why = text(line(key)?.not_reported);
        return { key, cells: [label, <Amount key="a" value={line(key)?.expected_annual_loss ?? line(key)?.mean} currency={code} why={why} />, <Amount key="b" value={line(key)?.severe_plausible} currency={code} why={why} />] };
      })} />
  );
}

function Policies({ insurance, code }: { insurance: Doc; code: string | null }) {
  const policies = list(insurance.policies).map((one) => obj(one) ?? {}), kept = list(insurance.kept).map((one) => obj(one) ?? {}), open = list(insurance.open_questions).map((one) => obj(one) ?? {});
  return (
    <>
      <Table testId="policies-table" caption="What each policy pays" columns={["Policy", "Covers", "Pays on average a year", "Pays in a bad year", "Yearly maximum used up"]}
        rows={policies.map((one, index) => ({ key: text(one.key) ?? String(index), cells: [
          <Known key="key" value={text(one.key)} />, text(one.above) !== null ? `what ${text(one.above)} covers, once that one is used up` : list(one.covers).map(plainWord).filter(Boolean).join(", ") || "not known",
          <Amount key="a" value={inside(one, "paid", "on_average")} currency={code} />, <Amount key="b" value={inside(one, "paid", "in_a_bad_year")} currency={code} />,
          one.yearly_maximum_used_up === null ? "no yearly maximum is stated" : <>in {percent(inside(one, "yearly_maximum_used_up", "share_of_years")) ?? "an unknown share"} of the years, and in {percent(inside(one, "yearly_maximum_used_up", "share_of_bad_years")) ?? "an unknown share"} of the bad ones</>,
        ] }))} />
      {policies.some((one) => list(one.not_stated).length > 0) && (
        <div className="space-y-1"><h3 className="text-[13px] font-semibold text-foreground">What the terms do not state</h3><Notes of={policies.flatMap((one) => list(one.not_stated).map((said) => `${text(one.key) ?? "a policy"}: ${text(said) ?? "not known"}`))} /></div>
      )}
      <Table testId="kept-table" caption="What stays with you, and why" columns={["Why it stays", "Kind of cost", "On average a year", "In a bad year"]}
        rows={kept.map((one, index) => ({ key: `${text(one.why)} ${text(one.policy)} ${text(one.kind)} ${index}`, cells: [
          <><Known value={text(one.words)} />{text(one.policy) !== null && <span className="block text-[12px] font-normal text-muted-foreground">policy: {text(one.policy)}</span>}</>,
          plainWord(one.kind) ?? "every kind", <Amount key="a" value={one.on_average} currency={code} />, <Amount key="b" value={one.in_a_bad_year} currency={code} />,
        ] }))} />
      {open.map((one, index) => (
        <div key={index} className="space-y-2" data-testid="open-question">
          <h3 className="text-[13px] font-semibold text-foreground">A term nobody could state: the {plainWord(one.question) ?? "term"} of {text(one.policy) ?? "a policy"}</h3>
          <Table caption="Both readings, as what stays with you. The report counts the one that keeps more with you." columns={["Reading", "On average a year", "In a bad year"]}
            rows={([["counted", "counted_figures"], ["otherwise", "otherwise_figures"], ["difference", "difference"]] as const).map(([key, figures]) => ({ key, mark: key === "counted", cells: [
              key === "difference" ? "The difference" : <>{plainWord(inside(one, "words", key)) ?? "not known"}{key === "counted" && <strong> (counted)</strong>}</>,
              <Amount key="a" value={inside(one, figures, "mean")} currency={code} />, <Amount key="b" value={inside(one, figures, "severe_plausible")} currency={code} />,
            ] }))} />
        </div>
      ))}
      <p className={NOTE}>The figures are <Known value={text(insurance.statement)} />.</p>
    </>
  );
}

export default function Insurance({ at }: { at: At }) {
  const report = useReport(at);
  return (
    <Panel title="What would our insurance leave us with?" id="insurance" says="Insurance pays part of a loss: not the first part, not above its limit, and not what it does not cover. This page takes the terms you stated and applies them to every simulated year. It does not say that an insurer would pay.">
      <Figures read={report}>
        {(doc) => (
          <>
            <BeforeAndAfter report={doc} />
            {obj(doc.insurance) === null ? <p className={TEXT} data-testid="no-policies">No policy is stated by its terms for this scenario, so what each policy would pay, and why the rest stays, is not known.</p>
              : <Policies insurance={obj(doc.insurance)!} code={text(inside(doc, "currency", "code"))} />}
          </>
        )}
      </Figures>
      <p className={NOTE}>The terms of a policy are recorded on Athena-Backend, in the deployment&apos;s set of parameters. They are not written here.</p>
    </Panel>
  );
}
