/**
 * Recorded results on public tests, for who the service gives them to (pages/Replicas.tsx shows this
 * page to nobody else). No number stands here without its test, version and licence and without what
 * it does not show; one that came without them is left out, and that is said.
 */
import type { YardstickNumber, Yardsticks } from "@/lib/replicasAround";
import { dayWords } from "@/lib/timeWords";
import { Panel, TD, TH } from "./parts";

type Result = NonNullable<Yardsticks["results"]>[number];
const termed = (one: YardstickNumber): boolean => [one.test, one.version, one.licence, one.does_not_show].every((word) => typeof word === "string" && word !== "");

function Suite({ name, numbers }: { name: string; numbers: YardstickNumber[] }) {
  const outcomes = Array.from(new Set(numbers.map((one) => one.outcome)));
  const rows = Array.from(new Set(numbers.map((one) => `${one.side} ${one.unit}`)));
  const terms = Array.from(new Set(numbers.map((one) => `${one.test} ${one.version}, licence ${one.licence}`))).join("; ");
  return (
    <div role="region" aria-label={`Numbers: ${name}`} tabIndex={0} className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <table className="w-full min-w-[640px]">
        <caption className="pb-2 text-left text-sm text-foreground"><span className="font-semibold">{name === "all" ? "All parts together" : `Part: ${name}`}</span> <span className="text-muted-foreground">({terms})</span></caption>
        <thead className="border-b border-border"><tr><th scope="col" className={`${TH} pl-0`}>What was asked</th>{outcomes.map((one) => <th key={one} scope="col" className={TH}>{one}</th>)}</tr></thead>
        <tbody className="divide-y divide-border/60">
          {rows.map((row) => (
            <tr key={row}>
              <th scope="row" className={`${TD} pl-0 text-left font-medium text-foreground first-letter:uppercase`}>{row}</th>
              {outcomes.map((outcome) => {
                const one = numbers.find((two) => two.outcome === outcome && `${two.side} ${two.unit}` === row);
                return <td key={outcome} className={`${TD} text-foreground`}>{one?.said ?? "not counted"}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OneResult({ result }: { result: Result }) {
  const numbers = result.numbers.filter(termed);
  const suites = Array.from(new Set(numbers.map((one) => one.suite)));
  const first = suites.includes("all") ? "all" : suites[0];
  const others = suites.filter((one) => one !== first);
  const limits = Array.from(new Set([result.does_not_show, ...numbers.map((one) => one.does_not_show)]));
  const of = (suite: string) => numbers.filter((one) => one.suite === suite);
  const fact = (name: string, value: string) => <div><dt className="text-xs text-muted-foreground">{name}</dt><dd className="mt-0.5 break-words text-sm text-foreground">{value}</dd></div>;
  return (
    <Panel title={result.test.name} about={result.what_it_is} testId="yardstick">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {fact("Version of the test", result.test.version)}
        {fact("Licence", result.test.licence.name)}
        {fact("What was tested", `${result.product.name} ${result.product.version}`)}
        {fact("On", dayWords(result.date))}
      </dl>
      <div className="mt-5 border-l-2 border-gold/60 pl-4" data-testid="does-not-show">
        <h3 className="text-sm font-semibold text-foreground">What these numbers do not show</h3>
        {limits.map((one) => <p key={one} className="mt-1 max-w-4xl text-[15px] leading-relaxed text-foreground">{one}</p>)}
      </div>
      {first !== undefined && <div className="mt-6"><Suite name={first} numbers={of(first)} /></div>}
      {others.length > 0 && (
        <details className="mt-5"><summary className="cursor-pointer text-sm font-medium text-foreground">The parts of the test: {others.length}</summary>
          <div className="mt-4 space-y-8">{others.map((one) => <Suite key={one} name={one} numbers={of(one)} />)}</div>
        </details>
      )}
      {numbers.length < result.numbers.length && <p className="mt-4 text-sm text-foreground">{result.numbers.length - numbers.length} numbers came without their terms and are not shown.</p>}
      {result.left_out > 0 && <p className="mt-4 text-sm text-muted-foreground">Left out of the test: {result.left_out}.</p>}
      <p className="mt-2 break-words text-xs leading-relaxed text-muted-foreground">{result.citation}</p>
    </Panel>
  );
}

export default function YardsticksPage({ held }: { held: Yardsticks }) {
  return (
    <div className="space-y-6" data-testid="yardsticks">
      <p className="max-w-3xl text-lg leading-relaxed text-foreground">A yardstick is a public test that anybody can run. It asks every product the same questions, so a number can be held against another one, as long as one also reads what it leaves open.</p>
      {(held.results ?? []).map((one, n) => <OneResult key={n} result={one} />)}
      {(held.not_read ?? 0) > 0 && <p className="text-sm text-foreground">{held.not_read} recorded results could not be read and are not shown.</p>}
      {(held.tests ?? []).length > 0 && (
        <Panel title="The tests" about="What each of them measures, and what it does not.">
          <ul className="divide-y divide-border/60">
            {held.tests!.map((one) => (
              <li key={one.test} className="grid gap-x-8 gap-y-2 py-4 text-sm leading-relaxed first:pt-0 last:pb-0 md:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)]">
                <div><h3 className="font-medium text-foreground">{one.name}</h3><p className="text-xs text-muted-foreground">{one.version}, licence {one.licence.name}</p></div>
                <p className="text-foreground"><span className="block text-xs text-muted-foreground">Measures</span>{one.measures}</p>
                <p className="text-foreground"><span className="block text-xs text-muted-foreground">Does not measure</span>{one.does_not_measure}</p>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
