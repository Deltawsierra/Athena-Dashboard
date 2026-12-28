/**
 * The lines somebody accepts ("a chance of 5 percent that a year costs more than ..."), each held
 * against the result: over, under, or cannot be said, with who set it and who confirmed it; the
 * chart they are drawn into; and how far the shape of the tail moves the bad year. A line decides
 * nothing. An unconfirmed line is listed by its number, and read and confirmed on the page of what
 * waits; an older Athena-Backend does not serve what it says, and it is then confirmed by its number.
 */
import { list, obj, text, type Doc } from "@/lib/economics";
import { MEASURES, badYear, percent, type At, type Measure } from "@/lib/exposure";
import { Chip, When, type Tone } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { NOTE, useForms } from "@/components/records/parts";
import ChanceChart from "./ChanceChart";
import { ConfirmForm, LineForm, recordedAs } from "./forms";
import { Amount, Figures, Known, Panel, Table, TEXT, ToWaiting, economicsAt, useRead, useReport } from "./parts";

const TONE: Record<string, Tone> = { over: "critical", under: "positive" };
export const verdictOf = (line: Doc) => (line.verdict === "over" || line.verdict === "under" ? line.verdict : "cannot be said");
export const VerdictOf = ({ line }: { line: Doc }) => <span className="whitespace-nowrap"><Chip tone={TONE[verdictOf(line)] ?? "neutral"}>{verdictOf(line)}</Chip></span>;

function range(value: unknown): string {
  const [low, high] = list(value).map(percent);
  return low === undefined || low === null ? "not known" : high === undefined || high === null || high === low ? low : `${low} to ${high}`;
}

/** How the bad year moves with a lighter and a heavier tail, beside the figure as reported. */
export function TailShapes({ report }: { report: Doc }) {
  const shapes = obj(report.tail_shapes), code = text(obj(report.currency)?.code);
  if (shapes === null) return <p className={NOTE}>How much rests on the shape of the tail is not known: this result holds no such reading.</p>;
  if (text(shapes.not_reported) !== null) return <p className={NOTE}>How much rests on the shape of the tail is not known: {text(shapes.not_reported)}.</p>;
  const rows = (Object.keys(MEASURES) as Measure[]).flatMap((key) => { const one = obj(obj(shapes.lines)?.[key]); return one === null ? [] : [{ key, one }]; });
  return (
    <div className="space-y-2" data-testid="tail-shapes">
      <Table caption={`The bad year (${badYear(shapes.severe_percentile)}) with three shapes of the tail`} columns={["", "With a lighter tail", "As reported", "With a heavier tail"]}
        rows={rows.map(({ key, one }) => ({ key, cells: [MEASURES[key], <Amount key="l" value={one.lighter} currency={code} />, <strong key="f"><Amount value={one.figure} currency={code} /></strong>, <Amount key="h" value={one.heavier} currency={code} />] }))} />
      {rows.map(({ key, one }) => <p key={key} className={NOTE}><span className="text-foreground">{MEASURES[key]}:</span> <Known value={text(one.sentence)} /></p>)}
    </div>
  );
}

function Found({ line }: { line: Doc }) {
  if (list(line.chance_found).length === 0) return <Known value={text(line.reason)} />;
  return <>{range(line.chance_found)}<span className="block text-[12px] text-muted-foreground">with the uncertainty of the simulation: {range(line.interval)}</span>{text(line.reason) !== null && <span className="block text-[12px] text-muted-foreground">{text(line.reason)}</span>}</>;
}

export default function Lines({ at }: { at: At }) {
  const url = economicsAt(at.deployment, "tolerance"), read = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/tolerance`], "the lines somebody accepts"), report = useReport({ ...at, scenario: read.over ? at.scenario : null });
  const forms = useForms({ what: "this", recorded: recordedAs, feeds: [url, "/api/economics/report"], refused: {} });
  const result = list(read.doc?.results).map(obj).find((one) => one?.scenario === at.scenario), held = obj(result?.held);
  const lines = list(held?.lines).map(obj).filter((one): one is Doc => one !== null), waiting = list(read.doc?.not_counted).map(obj);
  return (
    <>
      <Panel title="The lines we accept" id="lines" says="A line says how likely an expensive year may be: for example, that one year in fifty may cost more than an amount. Below, each line stands beside what the simulated years show. A line decides nothing by itself and stops nothing.">
        {read.doc === null ? read.instead : (
          <>
            {lines.length > 0 ? (
              <Table testId="lines-table" caption="Each line in force, held against the result of this scenario" columns={["Line", "Reads", "What was accepted", "What was found", "Set and confirmed"]}
                rows={lines.map((line, index) => ({ key: text(line.line) ?? String(index), cells: [
                  index + 1, <VerdictOf key="verdict" line={line} />,
                  <>A chance of {percent(line.accepted_chance) ?? "not known"} that a year costs more than <Amount value={line.amount} currency={text(line.currency)} /> <Known value={text(line.measure)} />, for <Known value={text(line.for)} /></>,
                  <Found key="found" line={line} />,
                  <>Set by <Known value={text(line.set_by)} />, confirmed by <Known value={text(line.confirmed_by)} />, from <When iso={text(line.from)} />.<span className="block text-[12px] text-muted-foreground"><Known value={text(line.why)} /></span></>,
                ] }))} />
            ) : (
              <p className={TEXT} data-testid="no-lines">{list(read.doc.in_force).length > 0 && text(held?.not_reported) !== null ? `The lines in force could not be held against this scenario: ${text(held?.not_reported)}.` : "No line is in force for this scenario. Whether a bad year is within what you accept is therefore not known."}</p>
            )}
            {waiting.length > 0 && (
              <div className="space-y-2" data-testid="lines-waiting">
                <h3 className="text-[13px] font-semibold text-foreground">Listed and not counted</h3>
                <ul className="space-y-2">
                  {waiting.map((one, index) => {
                    const line = text(one?.line), key = `line ${line}`;
                    return (
                      <li key={line ?? index} className="space-y-1 text-[13px] text-foreground">
                        Line number <Known value={line} />: <Known value={text(one?.why)} />.
                        {Array.isArray(read.doc?.waiting) ? null : line !== null && text(one?.why) === "not confirmed by a second person" && (
                          <OnDemand label="the confirmation by a second person" testId="confirm-line" open={forms.open === key} onToggle={forms.toggle(key)}>
                            {() => <ConfirmForm write={forms.form(key, `${url}/${encodeURIComponent(line)}/confirm`)} check="Athena-Backend does not show here what an unconfirmed line says. Ask the person who entered it to show it to you." agree="I was shown this line, by this number, and I accept it" />}
                          </OnDemand>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {list(read.doc.waiting).length > 0 && <ToWaiting at={at} />}
              </div>
            )}
            {forms.became}
            <OnDemand label="the form for a new line" testId="new-line" open={forms.open === "new"} onToggle={forms.toggle("new")}>
              {() => <LineForm scenario={at.scenario} write={forms.form("new", url)} inForce={list(read.doc?.in_force).map(obj).filter((one): one is Doc => one !== null)} />}
            </OnDemand>
          </>
        )}
      </Panel>
      <Panel title="How likely is an expensive year?" id="chance" says="Read it from left to right: the further right, the more a year costs; the lower the curve, the rarer such a year. The figures come from simulated years and are an estimate, not a forecast of one year.">
        <Figures read={report}>{(doc) => <><ChanceChart report={doc} lines={lines} /><TailShapes report={doc} /></>}</Figures>
      </Panel>
    </>
  );
}
