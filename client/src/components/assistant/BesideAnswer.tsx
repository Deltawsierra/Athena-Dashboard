/**
 * What Athena counted, beside what the assistant said about alerts: how many, by severity, and the highest by name.
 *
 * The numbers are the server's and never the assistant's. Nothing here says that an answer is right: where it names none
 * of the highest, or calls the time quiet while they stand on record, that is said and they are listed.
 */
import { Link } from "wouter";
import { SeverityPill, type Severity } from "@/components/mythos/atoms";
import { Moment } from "@/components/authority/parts";
import { cn } from "@/lib/utils";
import { ALERT_RATINGS, type AlertRating, type AlertsBeside, type NamedAlert } from "@shared/assistant-alerts";

const pill = (rating: AlertRating): Severity => (rating === "not rated" ? "unrated" : rating);

/** Text with the real values in place of the words that stood for them. It is text, and drawn as text. */
export const turnedBack = (text: string, standIns: Record<string, string> | undefined): string =>
  text.replace(/\b(?:address|host|user|customer)-[0-9a-f]{8}\b/gi, (word) => (standIns && Object.hasOwn(standIns, word.toLowerCase()) ? standIns[word.toLowerCase()] : word));

function Names({ alerts, testId }: { alerts: NamedAlert[]; testId: string }) {
  return (
    <ul className="space-y-1.5" data-testid={testId}>{alerts.map((one) => (
      <li key={one.id} className="flex flex-wrap items-center gap-2">
        <SeverityPill severity={pill(one.severity)} />
        <Link href={one.href} className="min-w-0 text-foreground underline underline-offset-2 [overflow-wrap:anywhere]">{one.name}</Link>
      </li>
    ))}</ul>
  );
}

export default function BesideAnswer({ alerts, answered }: { alerts: AlertsBeside; answered: boolean }) {
  const missing = alerts.highest.filter((one) => alerts.notMentioned.includes(one.id));
  const unnamed = alerts.notMentioned.length - missing.length, warn = answered && (alerts.notMentioned.length > 0 || alerts.quiet);
  return (
    <div className="mt-2 space-y-3 rounded-lg border border-border bg-surface-0/50 p-3 text-left text-[12px] text-muted-foreground" data-testid="beside-answer">
      <p className="font-medium text-foreground">Counted by Athena, not by the assistant</p>
      <p data-testid="beside-counts">
        {alerts.customer}, <Moment iso={alerts.from} /> to <Moment iso={alerts.until} />{alerts.severity === "any" ? "" : `, only ${alerts.severity}`}:{" "}
        <span className="text-foreground">{alerts.total} {alerts.total === 1 ? "alert" : "alerts"}</span>
        {" "}({ALERT_RATINGS.filter((one) => alerts.counts[one] > 0).map((one) => `${alerts.counts[one]} ${one}`).join(", ")}).{" "}
        {!answered ? `${alerts.sent} of ${alerts.total} were chosen for the assistant.` : alerts.sent < alerts.total ? `${alerts.sent} of ${alerts.total} were given to the assistant, the most serious first. The others it never saw.` : `All ${alerts.total} were given to the assistant.`}
      </p>
      {warn ? (
        <div className="space-y-2 rounded-lg border border-look p-3" data-testid="beside-missed">
          {alerts.quiet && <p className="font-medium text-look">The assistant called this time quiet, or an alert harmless.{missing.length < alerts.highest.length ? " The highest that Athena counted:" : ""}</p>}
          {alerts.quiet && missing.length < alerts.highest.length && <Names alerts={alerts.highest} testId="beside-highest" />}
          {alerts.notMentioned.length > 0 && <p className="font-medium text-look">The assistant did not mention these{unnamed > 0 ? ` and ${unnamed} more of the same severity` : ""}:</p>}
          {missing.length > 0 && <Names alerts={missing} testId="beside-not-mentioned" />}
        </div>
      ) : (
        <div className="space-y-1.5">
          <p>The highest{alerts.more > 0 ? `, ${alerts.highest.length} of ${alerts.highest.length + alerts.more}` : ""}:</p>
          <Names alerts={alerts.highest} testId="beside-highest" />
        </div>
      )}
      <p className={cn(!answered && "text-look")}>{answered ? `Answered by ${alerts.model} at ${alerts.host}. Athena did not check this answer.` : "No answer stands to this question."}</p>
    </div>
  );
}
