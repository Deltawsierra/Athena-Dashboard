/** The map of what was tested: how often each answer stood in the form of a sealed build, and what never did. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { NotInHand, served } from "@/components/authority/parts";
import { valueWords, withFollowUps, type Question, type QuestionForm, type TestedMap, type Value } from "@/lib/replicas";
import { Panel, WhatAResultMeans } from "./parts";

const SHOWN: Array<[string, string]> = [
  ["software_type", "Software type"], ["languages", "Language"], ["client_size", "Client size"], ["team_level", "Team level"],
];

function Coverage({ name, title, counts, questions }: { name: string; title: string; counts: Record<string, number>; questions: Question[] }) {
  const words = (value: string) => valueWords(questions, { question: name, value });
  const all = Object.entries(counts);
  const tested = all.filter(([, times]) => times > 0).sort(([, a], [, b]) => b - a);
  const never = all.filter(([, times]) => times === 0).map(([value]) => words(value));
  const most = Math.max(1, ...tested.map(([, times]) => times));
  return (
    <Panel title={title} about={`${tested.length} of ${all.length} tested`} testId={`coverage-${name}`}>
      {tested.length > 0 && (
        <ul className="space-y-2.5">
          {tested.map(([value, times]) => (
            <li key={value} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm">
              <span className="text-foreground">{words(value)}</span>
              <span className="tabular-nums text-muted-foreground">{times === 1 ? "1 test" : `${times} tests`}</span>
              <span aria-hidden="true" className="col-span-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-full rounded-full bg-primary" style={{ width: `${(times / most) * 100}%` }} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {never.length > 0 && (
        <details className="mt-4 text-sm" open={never.length <= 8}>
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Never tested: {never.length}</summary>
          <p className="mt-2 leading-relaxed text-muted-foreground">{never.join(", ")}</p>
        </details>
      )}
    </Panel>
  );
}

const linkOf = (values: Value[]) => `/replicas/new?with=${values.map((one) => `${encodeURIComponent(one.question)}:${encodeURIComponent(String(one.value))}`).join(",")}`;

export default function WhatWasTested({ mayBuild }: { mayBuild: boolean }) {
  const map = useQuery<TestedMap>({ queryKey: ["/api/replicas/map"] });
  const form = useQuery<QuestionForm>({ queryKey: ["/api/replicas/questions"], staleTime: Infinity });
  if (map.data === undefined || map.isError) return <NotInHand source={served(map)} what="the map of what was tested" />;
  if (form.data === undefined || form.isError) return <NotInHand source={served(form)} what="the questions of the map" />;
  const read = map.data;
  const questions = withFollowUps(form.data.questions);
  const said = (one: Value) => valueWords(questions, one);
  const pairs = read.pairs_tested + read.pairs_never_tested;
  return (
    <div className="space-y-6" data-testid="what-was-tested">
      <WhatAResultMeans />
      <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-card-border/60 bg-border/60 sm:grid-cols-3">
        {[
          ["Tests on the map", read.tests.toLocaleString("en-US"), "One for each sealed build that was made with a form."],
          ["Pairs tested", `${read.pairs_tested.toLocaleString("en-US")} of ${pairs.toLocaleString("en-US")}`, "Two main answers that stood in one form."],
          ["Pairs never tested", read.pairs_never_tested.toLocaleString("en-US"), "Nothing is known here about these together."],
        ].map(([name, figure, about]) => (
          <div key={name} className="bg-card p-4 md:p-5">
            <dt className="text-sm text-muted-foreground">{name}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{figure}</dd>
            <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">{about}</dd>
          </div>
        ))}
      </dl>
      {Object.keys(read.results).length > 0 && (
        <p className="text-sm text-muted-foreground">
          What the tests on the map showed: {Object.entries(read.results).map(([word, times]) => `${word} (${times})`).join("; ")}.
        </p>
      )}
      {read.lines_not_read > 0 && <p className="text-sm text-muted-foreground">{read.lines_not_read} lines of the map could not be read, and are not counted.</p>}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {SHOWN.map(([name, title]) => (
          <Coverage key={name} name={name} title={title} counts={read.values[name] ?? {}} questions={questions} />
        ))}
      </div>
      <Panel title="What to test next" about="Pairs of answers that never stood in one form. The service names them; it does not rank their risk." testId="next-suggestions">
        {read.never_together.length === 0 ? <p className="text-sm text-muted-foreground">The service names none.</p> : (
          <ul className="divide-y divide-border/60">
            {read.never_together.map((pair) => (
              <li key={linkOf(pair)} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                <span className="text-foreground">{pair.map(said).join(" with ")}</span>
                {mayBuild && (
                  <Link href={linkOf(pair)} className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline" aria-label={`Begin a form with ${pair.map(said).join(" and ")}`}>
                    Begin a form <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        {read.thinnest.length > 0 && (
          <div className="mt-6 border-t border-border/60 pt-4">
            <h3 className="text-sm font-medium text-foreground">Tested least on their own</h3>
            <dl className="mt-2 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
              {Array.from(new Set(read.thinnest.map((one) => one.question))).map((name) => (
                <div key={name}>
                  <dt className="text-xs text-muted-foreground">{questions.find((one) => one.id === name)?.text ?? name}</dt>
                  <dd className="text-foreground">{read.thinnest.filter((one) => one.question === name).map((one) => `${said(one)} (${one.times === 0 ? "never" : one.times})`).join(", ")}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </Panel>
    </div>
  );
}
