/**
 * Whether a confirmation leads back to whoever asked (athena-engine engine/value_source.py): for each
 * request, where the payee, the call-back number or the consent came from, and where the way it was
 * confirmed by leads. The requests that lead back come first.
 *
 * The names are the customer's own. The engine takes no number, holds no payment and stops none, and
 * "stands apart" does not say that the account is right. Read only.
 */
import { useQuery } from "@tanstack/react-query";
import { PhoneCall } from "lucide-react";
import { known, sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { CARD, NOTE, Say, WARN } from "@/components/records/parts";
import { Chip, Moment, Section, type Tone } from "@/components/authority/parts";
import { CannotTell, EngineRead } from "./parts";

const LEADS_BACK = "leads back to whoever asked", APART = "stands apart from the request", UNKNOWN = "not known", NONE = "no confirmation on record";
const TONE: Record<string, Tone> = { [LEADS_BACK]: "critical", [APART]: "neutral", [UNKNOWN]: "caution", [NONE]: "caution" };
const ORDER = [LEADS_BACK, UNKNOWN, NONE, APART];
/** Those that lead back first, then what is not known, and last what stands apart; one with a word this console does not know counts as not known. */
const place = (one: Doc) => { const at = ORDER.indexOf(text(one.reads) ?? UNKNOWN); return at === -1 ? 1 : at; };

function Reads({ value }: { value: unknown }) {
  const word = text(value), tone = known(TONE, word);
  return <Chip tone={tone ?? "caution"} testId="confirmation-reads">{word === null ? UNKNOWN : tone === null ? `not recognized here: ${word}` : word}</Chip>;
}
const words = (value: unknown, absent: string) => text(value)?.replace(/_/g, " ") ?? absent;

function Request({ request }: { request: Doc }) {
  const values = list(request.values).map(obj), confirmed = list(request.confirmations).map(obj);
  return (
    <li className={CARD} data-testid="confirmation-request" data-reads={text(request.reads) ?? ""}>
      <div className="flex flex-wrap items-center gap-2"><h3 className="text-[14px] font-semibold text-foreground [overflow-wrap:anywhere]"><Say value={request.request} absent="A request that was not named" /></h3><Reads value={request.reads} /></div>
      <ul className="space-y-2">
        {confirmed.map((one, i) => (
          <li key={i} className="space-y-0.5 border-t border-border/40 pt-2" data-testid="confirmation">
            <p className="text-[13px] text-foreground [overflow-wrap:anywhere]">Confirmed by {words(one?.how, "a way that was not said")} through <span className="font-medium"><Say value={one?.through} absent="a way that was not named" /></span>, <Moment iso={text(one?.at)} />. The answer was {words(one?.said, "not recorded")}.</p>
            <p className="text-[13px] text-foreground [overflow-wrap:anywhere]"><span className={one?.reads === LEADS_BACK ? "font-semibold text-sev-high" : "font-medium"}>{sentence(words(one?.reads, UNKNOWN))}</span> {text(one?.because) ?? "Why was not said."}</p>
          </li>
        ))}
      </ul>
      {confirmed.length === 0 && <p className={NOTE}>Nobody recorded that this request was confirmed.</p>}
      {request.more_confirmations === true && <p className={WARN}>Older confirmations of this request were not compared, so it is not known where they lead.</p>}
      {values.length > 0 && (
        <div className={NOTE}>On record for this request:
          <ul className="list-disc pl-5">{values.map((one, i) => <li key={i} className="[overflow-wrap:anywhere]">{words(one?.what, "a value that was not named")} <Say value={one?.value} absent="without a name" />, from {words(one?.from, "a source that was not said")}{text(one?.asked_by) !== null && <>, asked for by <Say value={one?.asked_by} /></>} (record <Say value={one?.record} absent="not named" />)</li>)}</ul>
        </div>
      )}
    </li>
  );
}

export function ConfirmationsView({ answer }: { answer: Doc }) {
  const all = list(answer.requests).map(obj), read = all.filter((one): one is Doc => one !== null), back = whole(answer.lead_back);
  const sorted = [...read].sort((a, b) => place(a) - place(b));
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold text-foreground" data-testid="confirmations-count">
        {all.length === 0 ? "No request is on record here." : `${back ?? "A number not said"} of ${all.length} ${all.length === 1 ? "request" : "requests"} ${back === 1 ? "has" : "have"} a confirmation that leads back to whoever asked.`}
      </p>
      {answer.more === true && <p className={WARN}>Only the newest {all.length} requests are listed. Older ones are on record, and may lead back too.</p>}
      {read.length < all.length && <p className={WARN}>{all.length - read.length} of {all.length} could not be read.</p>}
      <ul className="space-y-3">{sorted.map((one, i) => <Request key={text(one.request) ?? i} request={one} />)}</ul>
      <CannotTell value={answer.cannot_tell} />
    </div>
  );
}

export default function Confirmations() {
  const query = useQuery<unknown>({ queryKey: ["/api/engine/value-sources"], retry: false });
  return (
    <Section title="Confirmations, and where they lead" icon={<PhoneCall className="h-4 w-4 text-primary" />} testId="confirmations-section">
      <p className={NOTE}>A call that confirms a new account is worth something only if the number did not come from whoever asked for the change. The names here are your own. This page holds no payment.</p>
      <EngineRead query={query} what="where confirmations lead">{(answer) => <ConfirmationsView answer={answer} />}</EngineRead>
    </Section>
  );
}
