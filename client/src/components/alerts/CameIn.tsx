/**
 * The files that came in (athena-engine `/api/admissions`): who brought each, for which one use it was admitted and
 * until when, and what nobody looked at.
 *
 * "ADMITTED" ALONE IS NOT A YES: its end may have come, so whether a file may be used is read from each use, never
 * from its state. A file nobody admitted may not be used, and what was not looked at is said before what was.
 *
 * WITHDRAWING an admission is for administrators and operators. It is no stop and does not look like one: it ends no
 * run that goes on. A file is handed in and admitted at the engine, not here. Every text here may be somebody else's,
 * and is drawn as text.
 */
import { useContext, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileInput } from "lucide-react";
import { FILE_USES } from "@shared/engine-lists";
import { changesClients } from "@shared/roles";
import { AccountRole } from "@/hooks/use-changes-clients";
import { known, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, FIELD, Labelled, NOTE, WARN, counted, lines } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { Chip, Fact, Moment, Section, type Tone } from "@/components/authority/parts";
import { EngineRead, WhatBecame, useEngineWrite } from "@/components/kept/parts";
import { Points } from "@/components/asked/Question";
import { State, type StateKind } from "@/components/look/marks";
import DataTable, { type Column } from "@/components/table/DataTable";
import { SamplePanelLabel } from "@/sample";

const KINDS: Record<string, string> = { model: "a model", signatures: "signatures", dataset: "a dataset", evidence_pack: "an evidence pack", package: "a package", log: "a log" };
const STATES: Record<string, [string, Tone]> = { received: ["not looked at yet", "warning"], quarantined: ["set apart", "warning"], admitted: ["admitted", "neutral"], refused: ["refused", "neutral"], withdrawn: ["withdrawn", "neutral"] };
const USES = { read: "be read", analyzed: "be analyzed", run: "be run" } as const;
type Use = (typeof FILE_USES)[number];
const mayNow = (file: Doc | null): Use[] => FILE_USES.filter((use) => obj(obj(file?.uses)?.[use])?.may === true);
/** Who brought it. A key is known to the engine by its hash alone, which names nobody. */
const who = (by: unknown): string => { const said = text(by); return said === null ? "not known" : /^sha256:[0-9a-f]{8,}$/.test(said) ? `somebody with the key ${said.slice(7, 15)}…` : said; };

function UseLine({ use, of }: { use: Use; of: Doc | null }) {
  const admitted = text(of?.admitted_by) !== null, may = of?.may === true;
  if (!may && !admitted) return null;
  return (
    <Fact label={`May ${USES[use]}`}>
      {may ? "yes" : of?.may === false ? "no" : "not known"}{may ? ", " : ". Was allowed "}
      {text(of?.until) !== null ? <>until <Moment iso={text(of?.until)} /></> : admitted && of?.until === null ? "with no end set" : "until a time that is not known"}. By {who(of?.admitted_by)}: {text(of?.why) ?? "why was not said"}
      {!may && text(of?.why_not) !== null && <span className="block text-amber-400">{text(of?.why_not)}</span>}
    </Fact>
  );
}

function Withdraw({ file, write }: { file: Doc; write: ReturnType<typeof useEngineWrite> }) {
  const uses = mayNow(file), digest = text(file.digest), [use, setUse] = useState<string>(""), [why, setWhy] = useState(""), [problem, setProblem] = useState<string | null>(null);
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (why.trim() === "") return setProblem("Say why, in one line.");
    setProblem(null);
    write.send("/api/engine/admissions/withdraw", { digest, why: why.trim(), ...(use === "" ? {} : { use }) });
  };
  return (
    <form className="space-y-2" onSubmit={send} data-testid="withdraw-form">
      <p className={NOTE}>From then on it may not be used. This is not a stop: what runs now goes on.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Labelled label="Which use"><select className={FIELD} value={use} onChange={(event) => setUse(event.target.value)}><option value="">every use</option>{uses.map((one) => <option key={one} value={one}>to {USES[one]}</option>)}</select></Labelled>
        <Labelled label="Why, in one line"><input className={FIELD} maxLength={300} value={why} onChange={(event) => { setWhy(event.target.value); setProblem(null); }} data-testid="withdraw-why" /></Labelled>
      </div>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.pending}>{write.pending ? "Sending…" : "Withdraw the admission"}</button>
    </form>
  );
}

interface FileRow { key: string; file: Doc; name: string; kind: StateKind; said: string; is: string; by: string; from: string; notLooked: number; until: string | null; untilSays: string; may: boolean; waits: boolean }
const keyOfFile = (row: FileRow) => row.key;
/** The sign of each state of a file. "Admitted" is fine only while its end has not come. */
const SIGNS: Record<string, StateKind> = { received: "look", quarantined: "look", admitted: "ok", refused: "bad", withdrawn: "held" };

/** The entries that could be read, as the table holds them; what could not is counted above it. */
function rowsOf(files: Array<Doc | null>): FileRow[] {
  return files.flatMap((file, i): FileRow[] => {
    if (file === null) return [];
    const from = obj(file.handed_in), may = mayNow(file), stands = text(file.state), state = known(STATES, stands), size = whole(file.size_bytes), ended = stands === "admitted" && may.length === 0;
    // Of several uses, the first end to come.
    const ends = may.map((use) => text(obj(obj(file.uses)?.[use])?.until)).filter((one): one is string => one !== null).sort();
    return [{
      key: text(file.digest) ?? `no-digest-${i}`, file, name: text(file.name) ?? "A file without a name",
      kind: ended ? "look" : stands !== null && Object.hasOwn(SIGNS, stands) ? SIGNS[stands] : "unk", said: ended ? "admitted once, not usable now" : state?.[0] ?? "state not known",
      is: `${known(KINDS, text(file.kind)) ?? "of a kind that is not known"}${size !== null ? `, ${size.toLocaleString("en-US")} bytes` : ""}`,
      by: who(from?.by), from: text(from?.from) ?? "not known", notLooked: lines(file.not_looked_at).length,
      until: ends[0] ?? null, untilSays: may.length > 0 ? "with no end set" : ended ? "not usable now" : stands === "refused" ? "it was refused" : stands === "withdrawn" ? "taken back" : "nobody admitted it",
      may: may.length > 0, waits: stands === "received" || stands === "quarantined",
    }];
  });
}
const FIND = { label: "Find a file", text: (row: FileRow) => `${row.name} ${row.is} ${row.by} ${row.from} ${row.said} ${row.key}` };
const SHOWS = [
  { key: "waits", label: "Waits for a decision", fits: (row: FileRow) => row.waits },
  { key: "may", label: "May be used now", fits: (row: FileRow) => row.may },
  { key: "not", label: "Not usable", fits: (row: FileRow) => !row.may && !row.waits },
];
const COLUMNS: Array<Column<FileRow>> = [
  { id: "file", head: "File", value: (row) => row.name, cell: (row) => <span data-testid="file"><b className="font-medium [overflow-wrap:anywhere]">{row.name}</b><small>{row.is}</small></span> },
  { id: "state", head: "State", value: (row) => row.said, cell: (row) => <State kind={row.kind}>{row.said}</State> },
  { id: "by", head: "Brought by", value: (row) => row.by, cell: (row) => <span className="[overflow-wrap:anywhere]">{row.by}</span>, less: true },
  { id: "from", head: "From", value: (row) => row.from, cell: (row) => <span className="[overflow-wrap:anywhere]">{row.from}</span>, less: true },
  { id: "open", head: "Not looked at", value: (row) => row.notLooked, cell: (row) => (row.notLooked > 0 ? row.notLooked : <span className="text-muted-foreground">names none</span>), number: true, less: true },
  { id: "until", head: "May be used until", value: (row) => row.until ?? row.untilSays, cell: (row) => (row.until !== null ? <Moment iso={row.until} /> : <span className="text-muted-foreground">{row.untilSays}</span>), less: true },
];

/** All that is on record of one file: what stands beside the table. */
function OneFile({ file, write }: { file: Doc; write?: ReturnType<typeof useEngineWrite> }) {
  const from = obj(file.handed_in), last = obj(file.last), may = mayNow(file), size = whole(file.size_bytes), digest = text(file.digest), name = text(file.name), ended = file.state === "admitted" && may.length === 0;
  return (
    <div className="space-y-2" data-testid="one-file" data-state={text(file.state) ?? "not known"}>
      {file.trust === "attacker" && <Chip tone="critical">came from an attacker</Chip>}
      <Fact label="Brought by">{who(from?.by)}, {text(from?.at) === null ? "when is not known" : <>on <Moment iso={text(from?.at)} /></>}{text(from?.from) !== null && <>, from {text(from?.from)}</>}</Fact>
      <Fact label="It is">{known(KINDS, text(file.kind)) ?? "of a kind that is not known"}{size !== null && `, ${size.toLocaleString("en-US")} bytes`}{text(file.looks_like) !== null ? `, and it looks like ${text(file.looks_like)}` : ""}{text(file.file_name) !== null && text(file.file_name) !== name ? `. It came as ${text(file.file_name)}` : ""}</Fact>
      {may.length === 0 && !ended && <Fact label="May be used">no: {file.state === "withdrawn" ? "its admission was taken back" : file.state === "refused" ? "it was refused" : "nobody admitted it"}</Fact>}
      {FILE_USES.map((use) => <UseLine key={use} use={use} of={obj(obj(file.uses)?.[use])} />)}
      {text(last?.why) !== null && file.state !== "admitted" && <Fact label="Last">{text(last?.why)}, by {who(last?.by)}</Fact>}
      <div className="grid gap-3 "><Points title="Nobody looked at" items={lines(file.not_looked_at)} testId="nobody-looked-at" none="The record names nothing. That does not say that all was looked at." /><Points title="Looked at" items={lines(file.looked_at)} none="Nothing is on record." /></div>
      {digest !== null && <p className="break-all font-mono text-[12px] text-muted-foreground">{digest}</p>}
      {write !== undefined && digest !== null && may.length > 0 && <OnDemand label="the form that withdraws it" testId="withdraw">{() => <Withdraw file={file} write={write} />}</OnDemand>}
    </div>
  );
}

export function CameInView({ answer, write }: { answer: Doc; write?: ReturnType<typeof useEngineWrite> }) {
  const files = list(answer.files).map(obj), waiting = files.filter((one) => one?.state === "received" || one?.state === "quarantined").length, usable = files.filter((one) => mayNow(one).length > 0).length;
  const unread = whole(answer.lines_not_read), inUse = list(answer.in_use).map(obj);
  return (
    <div className="space-y-4">
      <p className="text-[16px] font-medium leading-snug text-foreground" data-testid="came-in-verdict">{files.length === 0 ? "No file is on record. That does not say that none came in." : `${counted(files.length, "file")} on record: ${usable} may be used now, ${waiting} ${waiting === 1 ? "waits" : "wait"} for a decision.`}</p>
      {unread !== 0 && <p className={WARN} data-testid="lines-not-read">{unread === null ? "Whether every line of this record was read is not known." : `${counted(unread, "line")} of this record could not be read, so a decision may be missing here.`}</p>}
      {files.some((file) => file === null) && <p className={WARN}>{counted(files.filter((file) => file === null).length, "file")} on record could not be read, and {files.filter((file) => file === null).length === 1 ? "is" : "are"} not in this table.</p>}
      {files.length > 0 && (
        <DataTable id="files" caption="Files that came in" columns={COLUMNS} rows={rowsOf(files)} keyOf={keyOfFile} find={FIND} shows={SHOWS} sort={{ by: "file" }}
          beside={(row) => ({ title: row.name, state: <State kind={row.kind}>{row.said}</State>, body: <OneFile file={row.file} write={write} /> })} />
      )}
      <section className="space-y-1"><h3 className="text-[13px] font-semibold text-foreground">What is in use now</h3>
        {!Array.isArray(answer.in_use) ? <p className={WARN}>Not known.</p> : inUse.length === 0 ? <p className={NOTE}>The engine names nothing.</p> : (
          <ul className="space-y-1 text-[13px] text-foreground [overflow-wrap:anywhere]">{inUse.map((one, i) => <li key={i}><span className="font-medium">{text(one?.name) ?? "Something without a name"}</span>: {one?.in_use === true ? "in use" : one?.in_use === false ? `not in use${text(one.why_not) === null ? "" : `, ${text(one.why_not)}`}` : "whether it is in use is not known"}, {text(one?.basis) ?? "on a basis that was not said"}</li>)}</ul>
        )}</section>
      <p className={NOTE}>A file is handed in and admitted at the engine, not on this page.</p>
    </div>
  );
}

const TITLE = "Files that came in", icon = <FileInput className="h-4 w-4 text-primary" />;
export const CameInSample = ({ answer }: { answer: unknown }) => <Section title={TITLE} icon={icon} testId="came-in-section"><SamplePanelLabel /><CameInView answer={obj(answer) ?? {}} /></Section>;

function Files() {
  const query = useQuery<unknown>({ queryKey: ["/api/engine/admissions"], retry: false }), write = useEngineWrite("admissions", "Withdrawn. It may not be used from now on.");
  return <><WhatBecame became={write.became} /><EngineRead query={query} what="which files came in">{(answer) => <CameInView answer={answer} write={write} />}</EngineRead></>;
}
export default function CameIn() {
  // A role that is not known hides nothing: the server decides.
  const role = useContext(AccountRole), refused = role !== null && !changesClients(role);
  return <Section title={TITLE} icon={icon} testId="came-in-section">{refused ? <p className="text-[13px] text-muted-foreground">Only administrators and operators read this list.</p> : <Files />}</Section>;
}
