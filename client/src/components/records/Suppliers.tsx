/**
 * The supplier sheets (athena-backend assurance/records/suppliers.py): what each supplier holds
 * of the customer's data, as an administrator recorded it, and which questions nobody answered.
 *
 * Every version is by itself; one that a newer version replaces is folded away and says so. A
 * sheet that cannot be read has no counts, which is not the same as a supplier that holds
 * nothing. Read only: a sheet is recorded on Athena-Backend.
 */
import { useState } from "react";
import { Building2 } from "lucide-react";
import { known, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { OnDemand } from "@/components/authority/history";
import { Chip, Fact, Section, When } from "@/components/authority/parts";
import { CARD, NOTE, NOT_KNOWN, RecordPages, SERVED, Say, WARN, counted, lines } from "./parts";

/** What is asked of every copy (suppliers.py QUESTIONS). */
const QUESTIONS: Record<string, string> = {
  purpose: "what the copy is for", receiver: "who at the supplier receives it", kept: "how long it is kept", key_holder: "who has its key",
  export: "an export of your own that shows the fields", trials: "whether the work still runs with fewer fields",
};
const KEY_HOLDERS: Record<string, string> = {
  customer: "you do", supplier: "the supplier does", both: "you and the supplier both do", none: "nobody: the copy is not encrypted",
};
const RAN: Record<string, string> = { yes: "ran", no: "did not run", not_checked: "was not tried" };

function Copy({ copy }: { copy: Doc | null }) {
  if (copy === null) return <li className={WARN}>A copy that could not be read.</li>;
  const fields = lines(copy.fields), made = obj(copy.export), rows = whole(made?.rows), open = lines(copy.open), holder = text(copy.key_holder), without = obj(copy.ran_without);
  return (
    <li className="space-y-1 border-t border-border/40 pt-2" data-testid="supplier-copy">
      <h4 className="text-[13px] font-medium text-foreground"><Say value={copy.what} absent="a copy with no name" /></h4>
      <div className="grid gap-x-4 gap-y-0.5 md:grid-cols-2">
        <Fact label="For"><Say value={copy.purpose} /></Fact>
        <Fact label="Received by"><Say value={copy.receiver} /></Fact>
        <Fact label="Kept"><Say value={copy.kept} /></Fact>
        <Fact label="Who has the key"><Say value={holder === null ? null : known(KEY_HOLDERS, holder) ?? `not recognised here: ${holder}`} /></Fact>
      </div>
      <Fact label={`Fields (${fields.length})`}><span className="text-foreground [overflow-wrap:anywhere]">{fields.join(", ")}</span></Fact>
      <Fact label="Read from">{made === null ? <Say value={null} absent="no export of yours" /> : <><Say value={made.name} />{rows !== null && `, ${counted(rows, "row")}`}, on <When iso={text(made.read_on)} /></>}</Fact>
      {list(copy.trials).map(obj).map((trial, index) => (
        <Fact key={index} label="Tried">
          <Say value={trial?.work} absent="work that was not named" /> {known(RAN, text(trial?.ran)) ?? NOT_KNOWN} without {lines(trial?.without).join(", ")}
          {text(trial?.on) !== null && <>, on <When iso={text(trial?.on)} /></>}
        </Fact>
      ))}
      {without !== null && <Fact label="The work still ran without"><span className="text-foreground">{lines(without.without).join(", ")}</span></Fact>}
      {open.length > 0 && <p className={WARN} data-testid="supplier-open">Still open: {open.map((one) => known(QUESTIONS, one) ?? one).join("; ")}.</p>}
    </li>
  );
}

function Sheet({ row }: { row: Doc }) {
  const [shown, setShown] = useState(row.in_force === true);
  const reading = obj(row.reading), readable = reading?.readable === true && Array.isArray(reading.copies), open = whole(reading?.open_count), copies = whole(reading?.copy_count), fields = whole(reading?.field_count);
  return (
    <li className={CARD} data-testid="supplier-sheet" data-in-force={row.in_force === true}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold text-foreground"><Say value={row.supplier} absent="a supplier with no name" /></h3>
        <span className={NOTE}>version {whole(row.version) ?? NOT_KNOWN}</span>
        {!readable ? <Chip tone="critical">cannot be read</Chip> : open === null ? <Chip tone="caution">what is open is not known</Chip>
          : open > 0 ? <Chip tone="caution">{counted(open, "question")} open</Chip> : <Chip tone="neutral">every question answered</Chip>}
        {row.in_force !== true && <Chip tone="neutral">a newer version replaces it</Chip>}
      </div>
      <Fact label="Recorded"><When iso={text(row.recorded_at)} /> by <Say value={row.recorded_by} /></Fact>
      {!readable ? <p className={WARN}>This version cannot be read: {text(reading?.because) ?? "why was not said"}. What the supplier has is not known from it.</p> : (
        <>
          <p className={NOTE}>{copies === null || fields === null ? "How many copies and fields it names was not said." : copies === 0 ? "No copy is recorded in this version." : `${counted(copies, "copy", "copies")} with ${counted(fields, "field")} between them.`}</p>
          {list(reading.copies).length > 0 && (
            <OnDemand label="its copies" testId="supplier-copies" open={shown} onToggle={setShown}>
              {() => <ul className="space-y-2">{list(reading.copies).map((one, index) => <Copy key={index} copy={obj(one)} />)}</ul>}
            </OnDemand>
          )}
        </>
      )}
    </li>
  );
}

export default function Suppliers({ deployment }: { deployment: string }) {
  return (
    <Section title="Suppliers" icon={<Building2 className="h-4 w-4 text-primary" />} testId="suppliers-section">
      <p className={NOTE}>What each supplier has of your customers&apos; data, as your administrator recorded it, and what is still open. Nobody looked into the supplier&apos;s systems for it.</p>
      <RecordPages deployment={deployment} named={SERVED.suppliers} none="No supplier's sheet is recorded for this deployment, so what suppliers have of your data is not known here.">
        {(page) => <ul className="space-y-3">{page.rows.map((row, index) => <Sheet key={text(row.uuid) ?? index} row={row} />)}</ul>}
      </RecordPages>
    </Section>
  );
}
