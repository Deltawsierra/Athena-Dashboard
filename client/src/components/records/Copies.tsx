/**
 * What each copy of a value holds (athena-backend assurance/records/copy_tables.py): which
 * copies hold more than their reader may see, and which were not read.
 *
 * Read from the newest table, as the backend reads it. A copy that was not read, or not judged
 * for a field, is said so by name and never counts as one that follows its rule. A newest table
 * that cannot be read is said, and the one before it does not stand in for it. Read only: a
 * table is recorded on Athena-Backend.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy as CopyIcon } from "lucide-react";
import { known, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { OnDemand } from "@/components/authority/history";
import { Chip, Digest, Fact, NotInHand, Section, When, served, type Tone } from "@/components/authority/parts";
import { CARD, NOTE, NOT_KNOWN, RecordPages, SERVED, Say, Unread, WARN, counted, lines } from "./parts";

export interface CopyRead { name: string; reader: string | null; read: boolean | null; more: string[]; unread: string[]; notJudged: string[] }

/** The copies of the newest table, or null where they could not be read. A row that is none is counted. */
export function copiesOf(coverage: Doc | null): { copies: CopyRead[]; unreadable: number } | null {
  if (coverage === null || coverage.reported !== true || !Array.isArray(coverage.copies) || obj(coverage.table)?.readable !== true) return null;
  const rows = coverage.copies.map(obj), held = rows.filter((row): row is Doc => row !== null && Array.isArray(row.holds_more_of));
  return {
    copies: held.map((row) => ({
      name: text(row.copy) ?? "a copy with no name", reader: text(row.reader), read: typeof row.read === "boolean" ? row.read : null,
      more: lines(row.holds_more_of), unread: lines(row.why_not_read), notJudged: lines(row.not_judged_for),
    })),
    unreadable: rows.length - held.length,
  };
}

function CopyRow({ copy }: { copy: CopyRead }) {
  return (
    <li className={CARD} data-testid="copy" data-more={copy.more.length} data-read={String(copy.read)}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{copy.name}</h4>
        {copy.more.length > 0 && <Chip tone="critical">holds more than its reader may see</Chip>}
        {copy.read !== true && <Chip tone="caution">{copy.read === false ? "not read whole" : "whether it was read is not known"}</Chip>}
        {copy.read === true && copy.more.length === 0 && (copy.notJudged.length === 0 ? <Chip tone="info">as its rules say</Chip> : <Chip tone="caution">not judged for every field</Chip>)}
      </div>
      <Fact label="Who reads it"><Say value={copy.reader} /></Fact>
      {copy.more.length > 0 && <Fact label="Holds more of"><span className="text-foreground [overflow-wrap:anywhere]">{copy.more.join(", ")}</span></Fact>}
      {copy.unread.length > 0 && <Fact label="Why it was not read"><span className="text-foreground [overflow-wrap:anywhere]">{copy.unread.join("; ")}</span></Fact>}
      {copy.notJudged.length > 0 && <Fact label="Not judged for"><span className="text-foreground [overflow-wrap:anywhere]">{copy.notJudged.join(", ")}</span></Fact>}
    </li>
  );
}

function Named({ label, value }: { label: string; value: unknown }) {
  const names = lines(value);
  return names.length === 0 ? null : <p className={WARN}>{label}: <span className="[overflow-wrap:anywhere]">{names.join(", ")}</span>.</p>;
}

function Coverage({ coverage }: { coverage: Doc | null }) {
  const read = copiesOf(coverage);
  if (coverage === null) return <Unread what="what each copy holds" />;
  if (coverage.reported === false) return null;
  if (read === null) return <p className={WARN} data-testid="coverage-unreadable">{text(coverage.summary) ?? "The newest table could not be read"} What each copy holds is not known.</p>;
  // What needs somebody first, then what was not read, then the rest.
  const order = (one: CopyRead) => (one.more.length > 0 ? 0 : one.read !== true ? 1 : one.notJudged.length > 0 ? 2 : 3);
  return (
    <div className="space-y-3" data-testid="coverage">
      <p className="text-[13px] text-foreground"><Say value={coverage.summary} absent="How much was read was not said." /></p>
      {coverage.complete !== true && <p className={WARN}>This does not cover every copy and field. What was not read or judged is not known.</p>}
      <ul className="grid items-start gap-3 lg:grid-cols-2">{[...read.copies].sort((a, b) => order(a) - order(b)).map((copy, index) => <CopyRow key={`${copy.name} ${index}`} copy={copy} />)}</ul>
      {read.unreadable > 0 && <p className={WARN}>{counted(read.unreadable, "copy", "copies")} could not be read from the answer.</p>}
      <Named label="Copies an earlier table named and this one does not" value={coverage.no_longer_listed} />
      <Named label="Files that belong to no copy on the list" value={coverage.files_of_no_copy} />
      <Named label="Fields not known for every copy" value={coverage.fields_not_known} />
      <Named label="Not looked for" value={coverage.not_looked_for} />
    </div>
  );
}

const READS: Record<string, Tone> = {
  "as the rule says": "info", "holds more than the rule gives": "critical", "held back": "neutral", "not read": "caution", "not planted": "caution", "no rule given": "caution",
};
const SETTLED = new Set(["as the rule says", "held back"]);

/** One table, whole: for each field, each copy that holds more or could not be judged, with where it was seen. */
function Table({ deployment, uuid }: { deployment: string; uuid: string }) {
  const source = served(useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/copy-tables/${encodeURIComponent(uuid)}`] }));
  if (source.state !== "ready") return <NotInHand source={source} what="this table" />;
  const answer = obj(source.data), table = obj(answer?.table);
  if (answer === null || text(answer.uuid) !== uuid || table === null || !Array.isArray(table.fields)) return <Unread what="what this table says" />;
  return (
    <ul className="space-y-2" data-testid="copy-table-whole">
      {table.fields.map(obj).map((field, index) => {
        const cells = list(field?.copies).map(obj), told = cells.filter((cell) => !SETTLED.has(text(cell?.reads) ?? ""));
        return (
          <li key={index} className="space-y-0.5 text-[12px]">
            <p><Say value={field?.field} absent="a field that could not be read" />: <Say value={field?.reads} absent={NOT_KNOWN} /></p>
            <ul className="space-y-0.5 pl-3 text-muted-foreground">
              {told.map((cell, at) => (
                <li key={at} className="flex flex-wrap items-baseline gap-x-2">
                  <Chip tone={known(READS, text(cell?.reads)) ?? "critical"}>{text(cell?.reads) ?? NOT_KNOWN}</Chip>
                  <span className="[overflow-wrap:anywhere]">
                    {text(cell?.copy) ?? "a copy with no name"}, read by {text(cell?.reader) ?? "somebody not named"}
                    {text(cell?.how) !== null && `: ${cell?.how}`}{text(cell?.file) !== null && `, in ${cell?.file}${whole(cell?.line) === null ? "" : ` line ${cell?.line}`}`}{text(cell?.why) !== null && `: ${cell?.why}`}
                  </span>
                </li>
              ))}
              {cells.length > told.length && <li>{counted(cells.length - told.length, "copy", "copies")} as the rule says, or with less than it gives</li>}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

function TableHead({ deployment, row, open, setOpen }: { deployment: string; row: Doc; open: string | null; setOpen: (uuid: string | null) => void }) {
  const uuid = text(row.uuid), counts = obj(row.counts), readable = row.readable === true;
  return (
    <li className={CARD} data-testid="copy-table">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[13px] font-semibold text-foreground">Build <Say value={row.build} absent={NOT_KNOWN} /></h4>
        {readable ? row.basis === "reported" && <Chip tone="caution">reported</Chip> : <Chip tone="critical">cannot be read</Chip>}
      </div>
      <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-2">
        <Fact label="Copies collected on"><When iso={text(row.collected_on)} /></Fact>
        <Fact label="Recorded"><When iso={text(row.recorded_at)} /> by <Say value={row.recorded_by} /></Fact>
        {readable && <Fact label="Copies read"><span className="text-foreground">{whole(counts?.copies_read) ?? NOT_KNOWN} of {whole(counts?.copies_listed) ?? NOT_KNOWN}</span></Fact>}
        {readable && <Fact label="Copies with more than a rule gives"><span className="text-foreground">{whole(counts?.copies_that_broke_a_rule) ?? NOT_KNOWN}</span></Fact>}
      </div>
      <p className={readable ? NOTE : WARN}>What it rests on: {text(row.rests_on) ?? "not said"}.</p>
      <Fact label="This table"><Digest value={text(row.content_digest)} /></Fact>
      {readable && uuid !== null && (
        <OnDemand label="it field by field" testId="copy-table-open" open={open === uuid} onToggle={(now) => setOpen(now ? uuid : null)}>
          {() => <Table deployment={deployment} uuid={uuid} />}
        </OnDemand>
      )}
    </li>
  );
}

export default function Copies({ deployment }: { deployment: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Section title="What is in each copy" icon={<CopyIcon className="h-4 w-4 text-primary" />} testId="copies-section">
      <p className={NOTE}>Made-up values were planted, and a tool looked for them in every copy that was collected. Each copy is held against what its reader may see. The newest table is read first; every table follows.</p>
      <RecordPages deployment={deployment} named={SERVED.copies} none="No table of copies is recorded for this deployment, so what each copy holds is not known.">
        {(page) => (
          <>
            {page.offset === 0 && page.rows.length > 0 && <Coverage coverage={obj(page.doc.coverage)} />}
            {page.rows.length > 0 && page.offset === 0 && <h3 className="pt-2 text-[13px] font-semibold text-foreground">Every table, the last recorded first</h3>}
            <ul className="space-y-3">{page.rows.map((row, index) => <TableHead key={text(row.uuid) ?? index} deployment={deployment} row={row} open={open} setOpen={setOpen} />)}</ul>
          </>
        )}
      </RecordPages>
    </Section>
  );
}
