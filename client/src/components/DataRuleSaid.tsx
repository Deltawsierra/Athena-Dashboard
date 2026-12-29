/**
 * What the rule about where data may go said of one sending: held, with why, or sent with fields taken out. It stands
 * under the press it belongs to. Where the backend did not say, nothing is claimed of a rule.
 */
import { Link } from "wouter";

export interface DataRuleAnswer { goes: boolean | null; said: string | null; destination: string | null; reasons: string[]; fieldsTakenOut: string[] }

export default function DataRuleSaid({ deployment, sent, rule }: { deployment: string; sent: boolean; rule: DataRuleAnswer | null | undefined }) {
  if (!rule || (rule.goes !== false && rule.fieldsTakenOut.length === 0)) return null;
  const held = rule.goes === false, where = rule.destination ?? "a destination that is not named";
  return (
    <div role="status" className="mt-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-2.5 text-[12px] leading-relaxed text-foreground [overflow-wrap:anywhere]" data-testid="data-rule-said" data-held={String(held)}>
      <p className="font-medium">{held ? `Held by a data rule: nothing went to ${where}.` : `${sent ? `Sent to ${where} without` : `Taken out before ${where} was asked`}: ${rule.fieldsTakenOut.join(", ")}.`}</p>
      {held && <p className="text-muted-foreground">Why: {rule.said ?? (rule.reasons.length > 0 ? rule.reasons.join("; ").replace(/_/g, " ") : "it was not said")}</p>}
      <Link href={`/authority/destinations?deployment=${encodeURIComponent(deployment)}`} className="text-primary underline-offset-2 hover:underline">Where data may go</Link>
    </div>
  );
}
