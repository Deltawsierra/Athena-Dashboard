/**
 * The connections into a deployment (athena-backend assurance/records/connections.py): the routes and the suppliers'
 * ways in that people listed, and which of them somebody looked at. It is no scan. A list that nobody calls whole
 * keeps the coverage incomplete, and one that was not looked at is never drawn as fine. Read only: a list and a look
 * are recorded at Athena-Backend. No Stop is on this page or waits for it.
 */
import { useQuery } from "@tanstack/react-query";
import { Cable } from "lucide-react";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { CARD, NOTE, Say, WARN, lines } from "@/components/records/parts";
import { Chip, Fact, Moment, NotInHand, Section, served } from "@/components/authority/parts";

const NAMES: Record<string, string> = { route: "Routes into it", supplier_way_in: "Suppliers' ways in" };

function Kind({ kind }: { kind: Doc }) {
  const name = text(kind.kind), all = list(kind.connections).map(obj), without = lines(kind.suppliers_without_a_way_in), looked = whole(kind.looked_at), count = whole(kind.listed);
  return (
    <li className={CARD} data-testid="connection-kind">
      <h3 className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-foreground">{name !== null && Object.hasOwn(NAMES, name) ? NAMES[name] : "A kind this console does not know"} <Chip tone={kind.reads === "listed" ? "info" : "warning"}>{kind.reads === "listed" ? "the list is whole, by a person's word" : "whether the list is whole is not known"}</Chip></h3>
      {text(kind.because) !== null && text(kind.because) !== "" && <p className={NOTE}>{sentence(text(kind.because)!)}</p>}
      <p className="text-[13px] text-foreground">{looked === null || count === null ? "How many were looked at is not known." : `${looked} of ${count} looked at.`}</p>
      <ul className="space-y-2">
        {all.map((one, i) => {
          const seen = one?.reads === "looked at";
          return (
            <li key={i} className="space-y-0.5 border-l-2 border-border pl-3" data-testid="connection" data-reads={text(one?.reads) ?? "not known"}>
              <p className="flex flex-wrap items-center gap-2 text-[13px] text-foreground"><span className="font-medium"><Say value={one?.name} absent="A connection that was not named" /></span><Chip tone={seen ? "info" : "warning"}>{text(one?.reads) ?? "not known"}</Chip></p>
              <Fact label="Leads to"><Say value={one?.leads_to} /></Fact>
              {text(one?.supplier) !== null && <Fact label="Supplier"><Say value={one?.supplier} /></Fact>}
              <p className={NOTE}>{sentence(text(one?.because) || "why was not said")}{seen && <> Looked at by <Say value={one?.looked_by} />, <Moment iso={text(one?.looked_at)} /></>}</p>
            </li>
          );
        })}
      </ul>
      {without.length > 0 && <p className={WARN}>Suppliers with no way in on record: {without.join(", ")}. Whether they have one is not known.</p>}
    </li>
  );
}

export function ConnectionsView({ answer }: { answer: unknown }) {
  const said = obj(answer), kinds = said?.kinds;
  if (!Array.isArray(kinds)) return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so which connections there are is not known here.</p>;
  const count = whole(said!.listed), not = whole(said!.not_looked_at);
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold text-foreground" data-testid="connections-says">
        {count === null || not === null ? "How many connections were looked at is not known." : count === 0 ? "Nobody has listed a connection. That does not say that there is none." : `${not} of ${count} listed connections ${not === 1 ? "was" : "were"} not looked at.`}
        {said!.keeps_it_incomplete === false ? " This list does not keep the coverage of the deployment incomplete." : " The coverage of this deployment stays incomplete."}
      </p>
      <ul className="space-y-3">{kinds.map((one, i) => { const kind = obj(one); return kind === null ? <li key={i} className={WARN}>A kind that could not be read.</li> : <Kind key={i} kind={kind} />; })}</ul>
      <p className={NOTE}>This is what people said of the connections into this deployment. It is no scan, and the recommendation is worked out without it. A list and a look are recorded at Athena-Backend.</p>
    </div>
  );
}

export default function ConnectionsScreen({ deployment }: { deployment: string }) {
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/connections`] }), source = served(query);
  return (
    <Section title="Connections into it" icon={<Cable className="h-4 w-4 text-primary" />} testId="connections-section">
      {notKeptYet(query.error) ? <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not keep the connections into a deployment yet. A newer version does.</p>
        : source.state !== "ready" ? <NotInHand source={source} what="the connections" /> : <ConnectionsView answer={source.data} />}
    </Section>
  );
}
