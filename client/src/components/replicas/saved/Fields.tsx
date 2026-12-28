/** The few fields of a saved test: name, whom it is for, a note, what is tested and its limits. The rest has a sensible start. */
import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { FOR_WHOM, type Draft, type ForWhom } from "./model";

export const FIELD = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const AREA = "w-full rounded-md border border-input bg-background p-3 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const LABEL = "block text-sm font-medium text-foreground";
export const Hint = ({ children }: { children: ReactNode }) => <span className="mt-1 block text-xs font-normal leading-relaxed text-muted-foreground">{children}</span>;

/** Whom it is for: one of three, and a name. */
export function Whom({ whom, label, onChange }: { whom: ForWhom | ""; label: string; onChange: (next: { for_whom?: ForWhom; label?: string }) => void }) {
  const group = useId();
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <fieldset>
        <legend className={LABEL}>Whom is it for?</legend>
        <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg border border-border bg-background/60 p-1">
          {FOR_WHOM.map(([name, words]) => (
            <label key={name} className={cn("relative flex cursor-pointer items-center justify-center rounded-md px-1.5 py-2 text-center text-xs leading-tight focus-within:ring-2 focus-within:ring-ring sm:text-sm",
              whom === name ? "bg-primary/15 font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
              <input type="radio" name={group} className="absolute inset-0 cursor-pointer appearance-none opacity-0" checked={whom === name} onChange={() => onChange({ for_whom: name })} data-testid={`for-${name.replace(/ /g, "-")}`} />
              {words}
            </label>
          ))}
        </div>
      </fieldset>
      <label className={LABEL}>Their name
        <input className={cn(FIELD, "mt-1.5")} maxLength={80} value={label} onChange={(e) => onChange({ label: e.target.value })} placeholder="May stay empty" data-testid="input-saved-label" />
      </label>
    </div>
  );
}

const KINDS: Array<[Draft["kind"], string]> = [
  ["defended", "Invented days, with a defender in the seat"], ["alone", "Invented days, with nobody defending"],
  ["outside", "A product tried outside, counts entered by hand"], ["steps", "Fixed steps, from a file"],
];

/** `heldBack`: the steps of a blind test, which stay as they are and are not shown. */
export default function Fields({ draft, onChange, heldBack = false }: { draft: Draft; onChange: (next: Partial<Draft>) => void; heldBack?: boolean }) {
  const number = (name: "people" | "days" | "seconds" | "minutes", words: string, low: number, high: number) => (
    <label className={LABEL}>{words}
      <input type="number" inputMode="numeric" min={low} max={high} className={cn(FIELD, "mt-1.5")} value={draft[name]} onChange={(e) => onChange({ [name]: e.target.value })} data-testid={`input-saved-${name}`} />
    </label>
  );
  const days = draft.kind === "defended" || draft.kind === "alone";
  return (
    <div className="space-y-4">
      <label className={LABEL}>Name
        <input className={cn(FIELD, "mt-1.5")} maxLength={120} value={draft.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="First look at their shop" data-testid="input-saved-name" />
      </label>
      <Whom whom={draft.for_whom} label={draft.label} onChange={onChange} />
      <label className={LABEL}>Note
        <textarea rows={2} className={cn(AREA, "mt-1.5")} maxLength={2000} value={draft.note} onChange={(e) => onChange({ note: e.target.value })} placeholder="For us alone. It is in no page and no file." data-testid="input-saved-note" />
      </label>
      {heldBack ? <p className="text-sm text-muted-foreground">The steps of this blind test are held back, so what is tested stays as it is.</p> : (
        <>
          <label className={LABEL}>What is tested
            <select className={cn(FIELD, "mt-1.5")} value={draft.kind} onChange={(e) => onChange({ kind: e.target.value as Draft["kind"] })} data-testid="select-saved-kind">
              {KINDS.map(([name, words]) => <option key={name} value={name}>{words}</option>)}
            </select>
          </label>
          {draft.kind === "outside" && (
            <label className={LABEL}>What kind of product is it?
              <select className={cn(FIELD, "mt-1.5")} value={draft.outside} onChange={(e) => onChange({ outside: e.target.value })}>
                <option value="defender">A defender</option><option value="gate">A gate</option><option value="scanner">A scanner</option>
              </select>
            </label>
          )}
          {draft.kind === "steps" && (
            <label className={LABEL}>The steps, as JSON
              <textarea rows={5} spellCheck={false} className={cn(AREA, "mt-1.5 font-mono text-xs")} value={draft.steps} onChange={(e) => onChange({ steps: e.target.value })} placeholder={'{ "schema": "minotaur.replica-steps/1", … }'} />
            </label>
          )}
        </>
      )}
      <div className="grid grid-cols-2 items-end gap-4 md:grid-cols-4">
        {days && !heldBack && <>{number("days", "Days", 1, 20)}{number("seconds", "Seconds for each day", 2, 300)}{number("people", "People at work", 0, 40)}</>}
        {number("minutes", "At most, in minutes", 1, 30)}
      </div>
      {days && !heldBack && <Hint>More days say more than longer ones: with few tries most comparisons end in &quot;cannot be said&quot;.</Hint>}
    </div>
  );
}
