/**
 * What was understood of a person's words: each answer with the words it came from, to be put right
 * or taken out in its place. Beside it, as large: what was said and not understood, and what was
 * understood and changes nothing in the program. What contradicts is asked back first.
 */
import { Fragment, useId, useState, type ReactNode, type Ref } from "react";
import { ArrowRight, Pencil, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { answerWords, withFollowUps, type Answer, type FormDocument, type QuestionForm } from "@/lib/replicas";
import { askable, leftOver, type Asked, type Row, type Talk } from "@/lib/replicaPrompt";
import { cn } from "@/lib/utils";
import { TD, TH } from "./parts";
import QuestionField from "./QuestionField";
import type { Planned } from "./SayWhatToBuild";

const CARD = "rounded-xl border border-card-border/60 bg-card/50 p-4 shadow-sm md:p-6";

function From({ row }: { row: Row }) {
  if (row.out) return <>taken out by you</>;
  if (row.by === "hand") return <>put right by you{row.words && <>; you wrote <q>{row.words}</q></>}</>;
  return <><q className="text-foreground">{row.words}</q>{row.by !== "rules" && `, read by the ${row.by}`}</>;
}

function Beside({ title, count, tone, children, testId }: { title: string; count: number | null; tone: string; children: ReactNode; testId: string }) {
  return (
    <section aria-label={title} className={cn(CARD, "border-l-4", tone)} data-testid={testId}>
      <h3 className="flex items-baseline justify-between gap-3 text-base font-semibold text-foreground">{title}{count !== null && <span className="tabular-nums">{count}</span>}</h3>
      <div className="mt-2 text-sm leading-relaxed">{children}</div>
    </section>
  );
}

interface Props {
  talk: Talk; form: FormDocument; questions: QuestionForm | undefined; heading: Ref<HTMLHeadingElement>;
  asks: Array<Asked & { at: number }>; planned: Planned | undefined;
  /** How many questions are open; null when that could not be counted, undefined while it is. */
  open: number | null | undefined;
  draw: boolean; onDraw: (on: boolean) => void; onTalk: (next: (talk: Talk) => Talk) => void;
}

export default function WhatWasUnderstood({ talk, form, questions, heading, asks, planned, open, draw, onDraw, onTalk }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const drawId = useId();
  const { rows, reading } = talk;
  const left = leftOver(talk);
  const every = questions ? withFollowUps(questions.questions) : [];
  const nameOf = (id: string) => rows.find((one) => one.question === id)?.text ?? every.find((one) => one.id === id)?.text ?? id;
  const put = (question: string, next: Partial<Row>) => onTalk((old) => ({ ...old, rows: old.rows.map((one) => (one.question === question ? { ...one, ...next } : one)) }));
  const answer = (row: Row, value: Answer | undefined) => (value === undefined ? put(row.question, { out: true })
    : put(row.question, { value, out: false, by: "hand", label: answerWords(every.find((one) => one.id === row.question), value) }));
  const plan = planned?.plan;
  const noted = plan?.not_built ?? [];
  // Of the kinds of weakness one can be in the program while another is not: that is said beside, and not on the row.
  const didOf = (question: string) => (question === "weakness_kinds" ? undefined : noted.find((one) => one.question === question)?.did);

  const actions = (row: Row) => {
    const question = askable(questions, row.question, form);
    return row.out ? (
      <Button size="sm" variant="outline" onClick={() => put(row.question, { out: false })} aria-label={`Put back: ${row.text}`}><Undo2 aria-hidden="true" />Put back</Button>
    ) : (
      <span className="inline-flex gap-1">
        <Button size="sm" variant="outline" disabled={!question} aria-expanded={editing === row.question} onClick={() => setEditing(editing === row.question ? null : row.question)}
          aria-label={`Put right: ${row.text}`} data-testid={`button-change-${row.question}`}><Pencil aria-hidden="true" /><span className="hidden sm:inline">{editing === row.question ? "Done" : "Change"}</span></Button>
        <Button size="sm" variant="outline" onClick={() => { setEditing(null); put(row.question, { out: true }); }} aria-label={`Take out: ${row.text}`} data-testid={`button-out-${row.question}`}><X aria-hidden="true" /></Button>
      </span>
    );
  };

  return (
    <section aria-label="What was understood" className="space-y-4" data-testid="understood">
      {reading.changed.length > 0 && (
        <div className={cn(CARD, "border-primary/50")} data-testid="wish-changes">
          <h3 className="text-base font-semibold text-foreground">What your last words change</h3>
          <ul className="mt-2 space-y-2">
            {reading.changed.map((one) => (
              <li key={one.question} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="w-full text-muted-foreground md:w-auto">{one.text}</span>
                <span className="text-muted-foreground line-through">{one.before ?? "no answer"}</span>
                <ArrowRight className="h-4 w-4 text-primary" aria-hidden="true" /><span className="sr-only">is now</span>
                <span className="font-semibold text-foreground">{one.after ?? "no answer"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {talk.asked.before !== null && reading.changed.length === 0 && <p className="text-sm text-foreground" data-testid="wish-changes">Your last words change no answer.</p>}

      {asks.length > 0 && (
        <div className={cn(CARD, "border-l-4 border-l-sev-medium")} data-testid="asked-back">
          <h3 className="text-base font-semibold text-foreground">Settle this first: there is no plan before</h3>
          <ul className="mt-2 space-y-3">
            {asks.map((one) => (
              <li key={one.at} className="text-sm text-foreground">
                <p>{one.why}{one.words.length > 0 && <span className="text-muted-foreground"> You wrote {one.words.map((word, at) => <Fragment key={at}>{at > 0 && " and "}<q>{word}</q></Fragment>)}.</span>}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {one.questions.filter((name) => askable(questions, name, form) && rows.some((row) => row.question === name)).map((name) => (
                    <Button key={name} size="sm" variant="outline" onClick={() => setEditing(name)}><Pencil aria-hidden="true" />{nameOf(name)}</Button>
                  ))}
                  {one.questions.length === 1 && rows.some((row) => row.question === one.questions[0]) && (
                    <Button size="sm" variant="outline" onClick={() => onTalk((old) => ({ ...old, settled: [...old.settled, one.at] }))}>
                      {rows.find((row) => row.question === one.questions[0])!.label} is right
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className={cn(CARD, "px-0 md:px-0")}>
          <h2 ref={heading} tabIndex={-1} className="px-4 text-lg font-semibold text-foreground focus:outline-none md:px-6">What was understood</h2>
          {/* On a small screen the two lists beside the table come after it: what they say is said here first. */}
          {left.length + noted.length > 0 && (
            <p className="mt-1.5 px-4 text-sm leading-relaxed text-foreground md:px-6 lg:hidden" data-testid="left-in-short">
              {left.length > 0 && <>Not understood: {left.map((one, at) => <Fragment key={at}>{at > 0 && ", "}<q className="font-semibold">{one.words}</q></Fragment>)}. </>}
              {noted.length > 0 && <>Changes nothing: {Array.from(new Set(noted.map((one) => rows.find((row) => row.question === one.question)?.label ?? nameOf(one.question)))).join(", ")}.</>}
            </p>
          )}
          {rows.length === 0 ? <p className="mt-3 px-4 text-sm text-foreground md:px-6">Nothing in these words is an answer that the form knows.</p> : (
            <table className="mt-3 w-full" data-testid="understood-table">
              <caption className="sr-only">Each answer, and the words it came from</caption>
              <thead className="border-y border-border">
                <tr>
                  <th scope="col" className={cn(TH, "md:pl-6")}>Question</th>
                  <th scope="col" className={cn(TH, "hidden md:table-cell")}>Answer</th>
                  <th scope="col" className={cn(TH, "hidden md:table-cell")}>From your words</th>
                  <th scope="col" className={cn(TH, "md:pr-6")}><span className="sr-only">Put right or take out</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {rows.map((row) => {
                  const question = editing === row.question && !row.out ? askable(questions, row.question, form) : undefined;
                  const applies = row.out || row.question in form.answers;
                  const label = (
                    <span className={cn("text-[15px] font-semibold", row.out || !applies ? "text-muted-foreground line-through" : "text-foreground")}>{row.label}</span>
                  );
                  const did = didOf(row.question);
                  const chip = !applies ? "does not apply any more" : did;
                  return (
                    <Fragment key={row.question}>
                      <tr data-testid={`row-${row.question}`}>
                        <td className={cn(TD, "text-muted-foreground md:pl-6")}>
                          {row.text}
                          <span className="mt-1 block md:hidden">{label}{chip && <span className="ml-2 text-xs text-foreground">{chip}</span>}</span>
                          <span className="mt-1 block text-xs md:hidden"><From row={row} /></span>
                        </td>
                        <td className={cn(TD, "hidden md:table-cell")}>{label}{chip && <span className="ml-2 whitespace-nowrap rounded border border-border px-1.5 py-0.5 text-xs text-foreground">{chip}</span>}</td>
                        <td className={cn(TD, "hidden text-muted-foreground md:table-cell")}><From row={row} /></td>
                        <td className={cn(TD, "whitespace-nowrap text-right md:pr-6")}>{actions(row)}</td>
                      </tr>
                      {question && (
                        <tr><td colSpan={4} className="bg-surface-1/40 px-4 md:px-6">
                          <QuestionField question={question} value={form.answers[row.question]} onAnswer={(value) => answer(row, value)} />
                        </td></tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border px-4 pt-4 md:px-6" data-testid="open-questions">
            <p className="text-sm text-foreground">
              {open === undefined ? "Counting the open questions." : open === null ? "How many questions are open could not be counted."
                : <><span className="font-semibold tabular-nums">{open}</span> {open === 1 ? "question is" : "questions are"} open{draw ? ". The builder draws them; the plan lists what came out." : ". They stay open."}</>}
            </p>
            <label htmlFor={drawId} className="inline-flex cursor-pointer items-center gap-3 text-sm font-medium text-foreground">
              Draw the rest<Switch id={drawId} checked={draw} onCheckedChange={onDraw} data-testid="switch-draw" />
            </label>
          </div>
        </div>

        <div className="space-y-4">
          <Beside title="Not understood" count={left.length} tone={left.length > 0 ? "border-l-sev-medium" : "border-l-border"} testId="not-understood">
            {left.length === 0 ? <p className="text-muted-foreground">Nothing you wrote was left over.</p> : (
              <ul className="space-y-2">
                {left.map((one, at) => (
                  <li key={at}><q className="break-words text-[15px] font-semibold text-foreground">{one.words}</q>
                    <span className="block text-muted-foreground">{one.why === "not understood" ? "Left out. Say it in other words, or leave it." : one.why}</span></li>
                ))}
              </ul>
            )}
          </Beside>
          <Beside title="Understood, and changes nothing" count={plan ? noted.length : null} tone={noted.length > 0 ? "border-l-gold" : "border-l-border"} testId="only-noted">
            {!plan ? <p className="text-muted-foreground">Known once there is a plan.</p> : noted.length === 0 ? <p className="text-muted-foreground">Every answer you gave changes the program.</p> : (
              <ul className="space-y-2">
                {noted.map((one, at) => (
                  <li key={at}><span className="text-[15px] font-semibold text-foreground">{rows.find((row) => row.question === one.question)?.label ?? nameOf(one.question)}</span>
                    <span className="text-foreground">: {one.did}</span><span className="block text-muted-foreground">{one.why}</span></li>
                ))}
              </ul>
            )}
          </Beside>
        </div>
      </div>
    </section>
  );
}
