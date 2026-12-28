/**
 * The two lists with fixed words Athena-Backend keeps for a deployment (athena-backend
 * assurance/records/fixed_lists.py): the checklist, and what is followed through after a fraud.
 *
 * THE WORDS ARE ATHENA-BACKEND'S. A list is made from the words it has in force and no others.
 * Where none are set it refuses to make one, and this says that: no draft of the words is drawn
 * here, since a draft would read as if it were in force. Where they are set, their version is
 * named and each item drawn as served.
 *
 * An item is answered yes or no by a person, with what the answer rests on; one nobody answered
 * is not checked, which is neither. Nothing is counted here: the counts are Athena-Backend's.
 *
 * READ, NEVER WRITTEN. No list is made, answered or changed from here, and nothing here is on a
 * stop's way.
 */
import { useQuery } from "@tanstack/react-query";
import { ClipboardList } from "lucide-react";
import { known, recordPage, type RecordPage } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { HistoryPageFrame, HistoryPages, answeredFor, type PageSlot } from "./history";
import { Chip, Digest, Fact, Section, When, served, unreadableIn, type Tone } from "./parts";

const NOTE = "text-[12px] leading-relaxed text-muted-foreground";
const WARN = "text-[12px] leading-relaxed text-amber-400";
const LISTS = [
  { purpose: "checklist", title: "The checklist" },
  { purpose: "fraud_follow_through", title: "After a fraud: what is followed through" },
] as const;
const ANSWERS: Record<string, { chip: string; tone: Tone }> = { yes: { chip: "yes", tone: "info" }, no: { chip: "no", tone: "critical" }, not_checked: { chip: "not checked", tone: "caution" } };

/** The words a list of this kind is made from now, or that none are set. */
function Words({ template }: { template: Doc | null }) {
  const version = text(template?.version), items = Array.isArray(template?.items) ? template.items.map(obj) : null;
  if (version === null || items === null) {
    return (
      <p className={NOTE} data-testid="list-words-not-set">
        {template === null ? "Which words are in force was not served, so it is not known here." : `No words are in force: ${text(template.reads) ?? "Athena-Backend did not say why"}.`}
      </p>
    );
  }
  return (
    <div className="space-y-1" data-testid="list-words" data-version={version}>
      <div className="flex flex-wrap items-center gap-2"><Chip tone="info">words in force: version {version}</Chip></div>
      <ol className="list-decimal space-y-0.5 pl-5 text-[12px] text-foreground">{items.map((item, index) => <li key={text(item?.id) ?? index}>{text(item?.text) ?? "an item that could not be read"}</li>)}</ol>
    </div>
  );
}

function ListCard({ row }: { row: Doc }) {
  const reading = obj(row.reading), readable = reading?.readable === true && Array.isArray(reading.items);
  return (
    <li className="space-y-2 rounded-lg border border-border/60 bg-surface-1/30 p-3" data-testid="fixed-list" data-key={text(row.key) ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{text(row.key) ?? "a list with no name served"}</h4>
        <Chip tone="neutral">words of version {text(row.template_version) ?? "not said"}</Chip>
        {row.in_force !== true && <Chip tone="neutral">a later version was made</Chip>}
      </div>
      <p className={readable ? NOTE : WARN} data-testid="fixed-list-reads">{text(reading?.reads) ?? "How it stands was not said"}.</p>
      <Fact label="Made"><When iso={text(row.fixed_at)} /> by {text(row.fixed_by) ?? "somebody not named"}</Fact>
      {text(row.finding) !== null && <Fact label="About the finding"><Digest value={text(row.finding)} /></Fact>}
      {Object.entries(obj(row.terms) ?? {}).map(([name, value]) => <Fact key={name} label={name.replace(/_/g, " ")}>{typeof value === "string" || typeof value === "number" ? String(value) : "could not be read"}</Fact>)}
      {readable && (
        <ol className="space-y-2">
          {list(reading.items).map(obj).map((item, index) => {
            const answer = text(item?.answer), word = known(ANSWERS, answer), rests = list(item?.evidence).map(obj);
            return (
              <li key={text(item?.id) ?? index} className="space-y-1 border-t border-border/40 pt-2 text-[12px]" data-testid="fixed-list-item" data-answer={answer ?? ""}>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone={word?.tone ?? "critical"}>{word?.chip ?? `not recognised here: ${answer ?? "no answer served"}`}</Chip>
                  <span className="text-foreground">{text(item?.text) ?? "an item that could not be read"}</span>
                </div>
                {text(item?.because) !== null && <p className={NOTE}>Because {text(item?.because)}.</p>}
                {text(item?.answered_at) !== null && <p className={NOTE}>Answered <When iso={text(item?.answered_at)} /> by {text(item?.answered_by) ?? "somebody not named"}{rests.length > 0 && <>, on {rests.map((one, at) => <span key={at}>{at > 0 ? ", " : ""}{text(one?.kind)?.replace(/_/g, " ") ?? "a kind not said"} <Digest value={text(one?.ref)} /></span>)}</>}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </li>
  );
}

function ListsPage({ deployment, purpose, slot }: { deployment: string; purpose: "checklist" | "fraud_follow_through"; slot: PageSlot }) {
  const source = served(useQuery<unknown>({
    queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/fixed-lists`, slot.offset === 0 ? { purpose } : { purpose, offset: slot.offset }],
  }));
  const page = source.state === "ready" ? recordPage(source.data, "fixed_lists", "fixed_list_count") : null;
  if (source.state === "ready" && (page === null || !answeredFor(page.deployment, deployment))) {
    return <p className="text-[13px] text-amber-400" data-testid="records-unreadable">The answer could not be read as this deployment&apos;s lists, so what is recorded is not known here.</p>;
  }
  return (
    <HistoryPageFrame<RecordPage>
      source={source.state === "ready" ? { state: "ready", data: page! } : source}
      deployment={deployment} slot={slot} what="this deployment's fixed lists" list="fixed_lists" count={(one) => one.count} rows={(one) => one.rows.length}
    >
      {(one) => (
        <div className="space-y-3">
          {slot.offset === 0 && <Words template={obj(obj(one.doc.templates)?.[purpose])} />}
          {one.rows.length === 0 && unreadableIn(one, "fixed_lists") === 0 ? (
            <p className="text-[13px] text-muted-foreground" data-testid="fixed-lists-none">
              {one.count === 0 ? "No list of this kind is made for this deployment." : one.count === null ? "Athena-Backend listed none and did not say how many it has, so whether any is made is not known."
                : `Athena-Backend counts ${one.count} and listed none of them here: what they say is not known.`}
            </p>
          ) : <ul className="space-y-3">{one.rows.map((row, index) => <ListCard key={text(row.uuid) ?? index} row={row} />)}</ul>}
        </div>
      )}
    </HistoryPageFrame>
  );
}

export default function FixedListsScreen({ deployment }: { deployment: string }) {
  return (
    <>
      {LISTS.map(({ purpose, title }) => (
        <Section key={purpose} title={title} icon={<ClipboardList className="h-4 w-4 text-primary" />} testId={`fixed-lists-${purpose}`}>
          <HistoryPages key={deployment} page={(slot) => <ListsPage deployment={deployment} purpose={purpose} slot={slot} />} />
        </Section>
      ))}
    </>
  );
}
