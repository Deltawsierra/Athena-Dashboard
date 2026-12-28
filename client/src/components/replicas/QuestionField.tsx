/** One question of the form with its lock, or without one where no draw is made from the form. The answers it offers are the service's; "Any" leaves the question open. */
import { useId } from "react";
import { Lock, LockOpen } from "lucide-react";
import { ANY, NOT_APPLICABLE, type Answer, type Question } from "@/lib/replicas";
import { cn } from "@/lib/utils";

const FIELD = "h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";
/** The most answers shown as buttons side by side; a longer list is a menu. */
const MOST_SIDE_BY_SIDE = 8;

interface Props {
  question: Question;
  value: Answer | undefined;
  locked?: boolean;
  changed?: boolean;
  onAnswer: (value: Answer | undefined) => void;
  onLock?: (locked: boolean) => void;
}

function Choice({ kind, name, label, on, onPick }: { kind: "radio" | "checkbox"; name: string; label: string; on: boolean; onPick: () => void }) {
  return (
    <label className={cn(
      "relative inline-flex min-h-9 cursor-pointer items-center rounded-md border px-3 py-1.5 text-sm transition-colors focus-within:ring-1 focus-within:ring-ring",
      on ? "border-primary bg-primary/15 font-medium text-foreground" : "border-border bg-background/60 text-muted-foreground hover:border-primary/50 hover:text-foreground",
    )}>
      <input type={kind} name={name} checked={on} onChange={onPick} className="absolute inset-0 cursor-pointer appearance-none rounded-md opacity-0" />
      {label}
    </label>
  );
}

export default function QuestionField({ question, value, locked = false, changed = false, onAnswer, onLock }: Props) {
  const id = useId();
  const { kind, values = [] } = question;
  const special = [...(question.any ? [[ANY, "Any"]] : []), ...(question.not_applicable && !question.only_if ? [[NOT_APPLICABLE, "Does not apply"]] : [])];
  const chosen: unknown[] = Array.isArray(value) ? value : [];
  const range = kind === "range" && Array.isArray(value) ? (value as number[]) : null;

  const toggle = (one: string) => {
    if (chosen.includes(one)) {
      const left = (chosen as string[]).filter((each) => each !== one);
      return onAnswer(left.length > 0 ? left : undefined);
    }
    const alone = question.exclusive ?? [];
    onAnswer(alone.includes(one) ? [one] : [...(chosen as string[]).filter((each) => !alone.includes(each)), one].sort());
  };
  const number = (text: string): number | undefined => (/^\d+$/.test(text.trim()) ? Number(text) : undefined);
  const within = (n: number | undefined) => n !== undefined && n >= (question.min ?? 0) && n <= (question.max ?? Infinity);

  let field: JSX.Element | null = null;
  if (kind === "choice" && values.length > MOST_SIDE_BY_SIDE) {
    field = (
      <select aria-labelledby={id} className={cn(FIELD, "w-full max-w-md")} value={typeof value === "string" ? value : ""} onChange={(e) => onAnswer(e.target.value || undefined)}>
        <option value="">No answer</option>
        {special.map(([one, label]) => <option key={one} value={one}>{label}</option>)}
        {values.map((one) => <option key={one.id} value={one.id}>{one.label}</option>)}
      </select>
    );
  } else if (kind === "choice" || kind === "yes_no" || kind === "choices") {
    const offered: Array<[Answer, string]> = kind === "yes_no" ? [[true, "Yes"], [false, "No"]] : values.map((one) => [one.id, one.label]);
    field = (
      <>
        {offered.map(([one, label]) => (kind === "choices"
          ? <Choice key={String(one)} kind="checkbox" name={id} label={label} on={chosen.includes(one)} onPick={() => toggle(String(one))} />
          : <Choice key={String(one)} kind="radio" name={id} label={label} on={value === one} onPick={() => onAnswer(one)} />))}
        {special.map(([one, label]) => (
          <Choice key={one} kind={kind === "choices" ? "checkbox" : "radio"} name={id} label={label} on={value === one} onPick={() => onAnswer(value === one ? undefined : one)} />
        ))}
      </>
    );
  } else {
    const text = value === ANY || value === NOT_APPLICABLE || value === undefined ? "" : value;
    field = (
      <>
        {kind === "number" && (
          <input type="number" inputMode="numeric" aria-labelledby={id} min={question.min} max={question.max} className={cn(FIELD, "w-36")} value={String(text)}
            onChange={(e) => { const n = number(e.target.value); onAnswer(within(n) ? n : undefined); }} />
        )}
        {kind === "range" && ([0, 1] as const).map((at) => (
          <label key={at} className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            {at === 0 ? "from" : "to"}
            <input type="number" inputMode="numeric" min={question.min} max={question.max} className={cn(FIELD, "w-24")} value={range?.[at] ?? ""}
              onChange={(e) => {
                const n = number(e.target.value);
                if (n === undefined || !within(n)) return onAnswer(undefined);
                const other = range?.[1 - at] ?? n;
                onAnswer([Math.min(n, other), Math.max(n, other)]);
              }} />
          </label>
        ))}
        {kind === "text" && (
          <input type="text" aria-labelledby={id} maxLength={question.max_length} className={cn(FIELD, "w-full max-w-md")} value={String(text)}
            onChange={(e) => onAnswer(e.target.value === "" ? undefined : e.target.value)} />
        )}
        {special.map(([one, label]) => <Choice key={one} kind="checkbox" name={id} label={label} on={value === one} onPick={() => onAnswer(value === one ? undefined : one)} />)}
      </>
    );
  }

  const answered = value !== undefined;
  return (
    <div className={cn("py-4", question.only_if && "border-l-2 border-primary/30 pl-4")} data-testid={`question-${question.id}`}>
      <div className="flex items-start justify-between gap-3">
        <p id={id} className="pt-1.5 text-[15px] font-medium leading-snug text-foreground">
          {question.text}
          {changed && <span className="ml-2 whitespace-nowrap rounded bg-gold/10 px-1.5 py-0.5 text-xs font-normal text-gold">changed</span>}
        </p>
        {onLock && <button type="button" disabled={!answered} aria-pressed={locked} onClick={() => onLock(!locked)}
          aria-label={`Lock the answer to: ${question.text}`}
          title={!answered ? "Only an answer can be locked" : locked ? "Locked: the scramble leaves it as it is" : "Not locked: the scramble may change it"}
          className={cn("inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-40",
            locked ? "border-gold/60 bg-gold/10 font-medium text-gold" : "border-border text-muted-foreground hover:text-foreground")}
        >
          {locked ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />}
          <span className="hidden sm:inline">{locked ? "Locked" : "Lock"}</span>
        </button>}
      </div>
      <div role={kind === "choice" || kind === "yes_no" ? "radiogroup" : "group"} aria-labelledby={id} className="mt-2.5 flex flex-wrap items-center gap-2">{field}</div>
      {(kind === "number" || kind === "range") && (
        <p className="mt-1.5 text-xs text-muted-foreground">A whole number from {question.min?.toLocaleString("en-US")} to {question.max?.toLocaleString("en-US")}.</p>
      )}
    </div>
  );
}
