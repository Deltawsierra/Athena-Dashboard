/**
 * The plan as the replica service gives it, and the yes to it. The button hands on the plan that is
 * drawn here and no other: while a newer one is being made, it waits. The weakness stands here as
 * the service names it, and where the service names none that is said.
 */
import type { ReactNode, Ref } from "react";
import { Hammer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { withFollowUps, type QuestionForm } from "@/lib/replicas";
import type { Plan } from "@/lib/replicaPrompt";
import { cn } from "@/lib/utils";
import { refusalWords, type Planned } from "./SayWhatToBuild";

const words = (name: string) => name.replace(/-/g, " ");
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function Fact({ name, children, testId }: { name: string; children: ReactNode; testId?: string }) {
  return (
    <div className="min-w-0 bg-card p-4" data-testid={testId}>
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{name}</dt>
      <dd className="mt-1.5 text-[15px] leading-snug text-foreground">{children}</dd>
    </div>
  );
}
const Small = ({ children }: { children: ReactNode }) => <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{children}</span>;

/** What a plan differs in from the one before a wish, in its parts and in what was drawn. */
function against(before: Plan, plan: Plan): string {
  const gone = before.parts.filter((one) => !plan.parts.includes(one)).map(words);
  const came = plan.parts.filter((one) => !before.parts.includes(one)).map(words);
  const parts = [gone.length > 0 && `without ${gone.join(", ")}`, came.length > 0 && `with ${came.join(", ")}`].filter(Boolean).join(" and ") || "the same parts";
  const drawn = new Map(before.drawn.map((one) => [one.question, one.label]));
  const other = plan.drawn.filter((one) => drawn.has(one.question) && drawn.get(one.question) !== one.label).length;
  return `Against the plan before: ${parts}${other > 0 ? `, and ${other} drawn ${other === 1 ? "answer is" : "answers are"} another` : ""}.`;
}

interface Props {
  planned: Planned | undefined; current: boolean; waitsFor: number; questions: QuestionForm | undefined; before: Plan | null;
  heading: Ref<HTMLHeadingElement>; changed: boolean; building: boolean; error: unknown; onYes: (plan: Plan) => void;
}

export default function PlanView({ planned, current, waitsFor, questions, before, heading, changed, building, error, onYes }: Props) {
  const plan = planned?.plan;
  const box = (children: ReactNode) => (
    <section aria-label="The plan" className="rounded-xl border-2 border-primary/40 bg-card/50 p-4 shadow-sm md:p-6" data-testid="plan">{children}</section>
  );
  const none = (said: ReactNode) => box(<>
    <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold text-foreground focus:outline-none">The plan</h2>
    <div role="status" className="mt-2 text-sm leading-relaxed text-foreground" data-testid="no-plan">{said}</div>
  </>);
  if (waitsFor > 0) return none(`There is no plan yet: ${waitsFor === 1 ? "one thing is" : `${waitsFor} things are`} to be settled above.`);
  if (planned === undefined) return none("The plan is being made.");
  if (plan === undefined) return none(current ? <>There is no plan: {refusalWords(planned.refusal)}</> : "The plan is being made.");

  const every = questions ? withFollowUps(questions.questions) : [];
  const nameOf = (id: string) => every.find((one) => one.id === id)?.text ?? words(id);
  const language = [...plan.changes, ...plan.not_said].find((one) => one.question === "languages")?.why;
  const { seconds } = plan;
  const lines = (list: Array<{ question: string; why: ReactNode }>) => (
    <dl className="grid gap-x-6 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      {list.map((one, at) => (
        <div key={at} className="contents">
          <dt className="pt-2.5 text-muted-foreground md:border-t md:border-border/60 md:pb-2.5">{nameOf(one.question)}</dt>
          <dd className="border-b border-border/60 pb-2.5 leading-relaxed text-foreground md:border-b-0 md:border-t md:pt-2.5">{one.why}</dd>
        </div>
      ))}
    </dl>
  );
  return box(
    <div aria-busy={!current}>
      {changed && (
        <p role="alert" className="mb-4 rounded-lg border border-sev-medium/60 bg-sev-medium/10 p-3 text-sm font-medium leading-relaxed text-foreground" data-testid="plan-changed">
          The plan has changed since you read it, and nothing was built. This is the plan as it is now. It needs a new yes.
        </p>
      )}
      <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold text-foreground focus:outline-none md:text-2xl">The plan: {lower(plan.what)}</h2>
      {before && current && <p className="mt-1 text-sm text-foreground" data-testid="plan-against">{against(before, plan)}</p>}
      <div className={cn(!current && "opacity-50")}>
        <dl className="mt-4 grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
          <Fact name="Language">{language ?? "Not said by the service."}<Small>It needs {plan.needs}.</Small></Fact>
          <Fact name="Weakness" testId="plan-weakness">
            {plan.weakness === undefined ? "The service named none to this console." : plan.weakness === null ? "None: nothing is changed on purpose." : <span className="font-semibold">{plan.weakness.name}</span>}
            {plan.weakness && <Small>One, planted on purpose and proven before the copy is sealed.{plan.other_weaknesses_of_that_kind.length > 0 && ` Of the same kind and not taken: ${plan.other_weaknesses_of_that_kind.map((one) => lower(one.name)).join("; ")}.`}</Small>}
          </Fact>
          <Fact name="Time">About {seconds.usual} {seconds.usual === 1 ? "second" : "seconds"}<Small>From {seconds.from} to {seconds.to} seconds, by {seconds.measured_by}. Without {seconds.without}.</Small></Fact>
          <Fact name="Cost">{Number(plan.cost_usd) === 0 ? "Nothing" : `${plan.cost_usd} US dollars`}<Small>{plan.cost_usd} US dollars: {plan.cost_why}.</Small></Fact>
        </dl>

        <h3 className="mt-6 text-sm font-semibold text-foreground">{plan.parts.length} parts, in {plan.files} files</h3>
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Parts">
          {plan.parts.map((one) => <li key={one} className="rounded-md border border-border bg-background/60 px-2 py-1 text-xs text-foreground">{words(one)}</li>)}
        </ul>

        <h3 className="mt-6 text-sm font-semibold text-foreground">What each answer changes</h3>
        <div className="mt-2" data-testid="plan-changes">{plan.changes.length === 0 ? <p className="text-sm text-muted-foreground">No answer changes the program.</p> : lines(plan.changes)}</div>
        {plan.not_said.length > 0 && (
          <details className="mt-4 text-sm"><summary className="cursor-pointer text-primary">What the program has where your words say nothing: {plan.not_said.length}</summary><div className="mt-2">{lines(plan.not_said)}</div></details>
        )}
        {plan.drawn.length > 0 && (
          <details className="mt-3 text-sm" data-testid="plan-drawn"><summary className="cursor-pointer text-primary">Drawn, and not said by you: {plan.drawn.length}</summary>
            <div className="mt-2">{lines(plan.drawn.map((one) => ({ question: one.question, why: <>{one.label}{one.did !== "built" && <span className="text-muted-foreground"> ({one.did})</span>}</> })))}</div>
          </details>
        )}
      </div>
      <div className="mt-6 border-t border-border pt-5">
        {error !== null && <p role="alert" className="mb-3 text-sm text-sev-high" data-testid="not-built">Not known to have begun: {errorMessage(error)}</p>}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button size="lg" disabled={!current || building} onClick={() => onYes(plan)} data-testid="button-build-plan"><Hammer aria-hidden="true" />{building ? "Asking for the build" : "Build this plan"}</Button>
          <p className="min-w-0 text-xs leading-relaxed text-muted-foreground" role="status">
            {current ? <>Your yes is to exactly this plan. Its number: <code className="break-all font-mono text-foreground" data-testid="plan-digest">{plan.digest}</code></> : "The plan is being made again."}
          </p>
        </div>
      </div>
    </div>,
  );
}
