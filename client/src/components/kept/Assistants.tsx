/**
 * What the assistants on employees' computers may open, run and send to (athena-engine
 * engine/assistant_reach.py), by the lists that were handed in: names of tools, folders and hosts, never a
 * value. What a list did not look at, or could not read, is said on its computer. Read only: nothing here
 * changes an assistant's settings or looks at a computer.
 */
import { useQuery } from "@tanstack/react-query";
import { Laptop } from "lucide-react";
import { whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { CARD, NOTE, Say, WARN, counted, lines } from "@/components/records/parts";
import { Moment, Section } from "@/components/authority/parts";
import { CannotTell, EngineRead } from "./parts";

function Names({ label, value, none }: { label: string; value: unknown; none: string }) {
  const all = lines(value);
  return <p className="text-[12px]"><span className="text-muted-foreground">{label}: </span><span className="text-foreground [overflow-wrap:anywhere]">{!Array.isArray(value) ? "not known" : all.length === 0 ? none : all.join(", ")}</span></p>;
}

function Computer({ one }: { one: Doc }) {
  const alone = list(one.without_asking).map(obj), unread = list(one.not_read).map(obj), skipped = lines(one.not_looked_at);
  return (
    <li className={CARD} data-testid="computer">
      <h3 className="text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={one.computer} absent="A computer that was not named" /></h3>
      <p className={NOTE}>List made <Moment iso={text(one.made_at)} />, handed in <Moment iso={text(one.handed_in_at)} /></p>
      <Names label="Assistants" value={one.assistants} none="none in what was read" />
      {alone.map((each, i) => <p key={i} className="text-[13px] font-medium text-amber-400" data-testid="without-asking">Does without asking, <Say value={each?.assistant} absent="an assistant that was not named" />: {lines(each?.what).join(", ")}</p>)}
      <Names label="May open" value={one.may_open} none="no folder in what was read" /><Names label="May run" value={one.may_run} none="nothing in what was read" /><Names label="May send to" value={one.may_send_to} none="nobody in what was read" />
      <Names label="Is handed, by name" value={one.is_handed} none="nothing in what was read" />
      {unread.map((each, i) => <p key={i} className={WARN} data-testid="not-read">Not read: <Say value={each?.file} />, {text(each?.because) ?? "why was not said"}</p>)}
      {skipped.length > 0 && <p className={WARN}>Not looked at: {skipped.join("; ")}</p>}
    </li>
  );
}

export function AssistantsView({ answer }: { answer: Doc }) {
  const all = list(answer.computers).map(obj), total = whole(answer.computers_handed_in), automatic = whole(answer.with_automatic_approval);
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold text-foreground" data-testid="computers-count">
        {all.length === 0 ? "Nobody has handed in a computer's list, so what its assistants may open is not known." : `On ${automatic ?? "a number not said"} of ${counted(all.length, "computer")} listed here, an assistant does something without asking.`}
      </p>
      {total !== null && total > all.length && <p className={WARN}>{all.length} of {total} computers are listed.</p>}
      <ul className="space-y-3">{all.map((one, i) => (one === null ? <li key={i} className={WARN}>A computer whose list could not be read.</li> : <Computer key={text(one.computer) ?? i} one={one} />))}</ul>
      <CannotTell value={answer.cannot_tell} />
    </div>
  );
}

export default function Assistants() {
  const query = useQuery<unknown>({ queryKey: ["/api/engine/assistant-reach"], retry: false });
  return <Section title="What assistants may open" icon={<Laptop className="h-4 w-4 text-primary" />} testId="assistants-section"><EngineRead query={query} what="what assistants may open">{(answer) => <AssistantsView answer={answer} />}</EngineRead></Section>;
}
