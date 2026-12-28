/**
 * Reports to print: what changed, the two forms for the authorities, the insurer's and the board's
 * page, each made by Athena-Backend as a page of its own. A page opens in a tab of its own, or is
 * saved as a file; the desktop app opens no window, so there it is saved. How many fields are still
 * open is counted by Athena-Backend and said before anybody opens one. Each is a draft for a person.
 */
import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { savePage } from "@/lib/appFile";
import { obj, text } from "@/lib/economics";
import { dayInWords, type At } from "@/lib/exposure";
import { BUTTON, FIELD, Labelled, NOTE, WARN, counted } from "@/components/records/parts";
import { Known, Panel, TEXT, rowsOf, useRead, type ReadOf } from "./parts";

function Report({ title, what, page, file, read, children }: { title: string; what: string; page: string; file: string; read: ReadOf | null; children?: ReactNode }) {
  const save = useMutation({ mutationFn: () => savePage(`${page}${page.includes("?") ? "&" : "?"}download=1`, file) });
  const open = read?.doc?.open_fields, ready = read === null || read.doc !== null;
  return (
    <li className="space-y-3 rounded-lg border border-border/60 p-4" data-testid={`report-${file}`}>
      <div><h3 className="text-[15px] font-semibold text-foreground">{title}</h3><p className="text-[13px] leading-relaxed text-muted-foreground">{what}</p></div>
      {children}
      {read !== null && (read.doc === null ? read.instead : <p className={TEXT} data-testid="open-fields">{typeof open !== "number" ? "How many fields are open is not known." : open === 0 ? "No field is open." : <><strong>{counted(open, "field is", "fields are")} open</strong>, to be filled in by you.</>} <span className="text-muted-foreground"><Known value={text(read.doc.standing)} /></span></p>)}
      {ready && (
        <div className="flex flex-wrap items-center gap-2">
          <a href={page} target="_blank" rel="noopener noreferrer" className={BUTTON} data-testid="open-page">Open to print<span className="sr-only">: {title}, in a new tab</span></a>
          <button type="button" className={BUTTON} disabled={save.isPending} onClick={() => save.mutate()} data-testid="save-page">{save.isPending ? "Saving…" : "Save as a file"}<span className="sr-only">: {title}</span></button>
        </div>
      )}
      {save.isError && <p role="alert" className={WARN} data-testid="save-failed">Nothing was saved. {save.error instanceof Error ? save.error.message : "No reason came back"}.</p>}
      {save.isSuccess && <p role="status" className={NOTE}>Saved.</p>}
    </li>
  );
}

export default function Reports({ at }: { at: At }) {
  const d = encodeURIComponent(at.deployment), s = encodeURIComponent(at.scenario ?? ""), root = `/api/assurance/deployments/${d}/economics`;
  const [year, setYear] = useState(""), [incident, setIncident] = useState("");
  const board = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/reports/board`], "the page for the board");
  const eu = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/reports/eu-ict-costs`, { year: year === "" ? undefined : year }], "the yearly costs for the EU", { enabled: board.over });
  const us = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/reports/us-materiality`, { incident: incident === "" ? undefined : incident }], "the worksheet for the US", { enabled: board.over && eu.over });
  const insurer = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/reports/insurer`], "the page for the insurer", { enabled: board.over && eu.over && us.over });
  const losses = useRead([`/api/assurance/deployments/${encodeURIComponent(at.deployment)}/economics/losses`], "the ledger of real losses", { enabled: insurer.over });
  const said = text(obj(eu.doc?.reference_year)?.from)?.slice(0, 4), now = new Date().getUTCFullYear(), entries = rowsOf(losses.doc?.entries).filter((one) => text(one.uuid) !== null && one.near_miss !== true && text(one.confirmed_by) !== null && text(one.corrected_by) === null);
  return (
    <Panel title="Reports to print" id="reports" says="Each is filled from what is recorded, and says which fields are still yours to fill in. They are drafts for a person to check, no legal advice and no filing.">
      <p className={NOTE}>In a browser a page opens in a tab of its own, and you print it from there. In the desktop app, save it as a file.</p>
      <ul className="space-y-4">
        <Report title="For the board" what="Where we stand, what changed, the largest risks, and the decision asked for." file="board" read={board} page={`${root}/reports/board/page`} />
        {at.scenario !== null && <Report title="What changed since last time" what="The two newest runs of the scenario chosen above, and what moved them. It has no field to fill in. Where there is no earlier run, the page says that instead." file="what-changed" read={null} page={`${root}/scenarios/${s}/changes/page`} />}
        <Report title="Yearly costs of major incidents, EU" what="The costs and losses of one year, in the fields of the guidelines under DORA." file="eu-ict-costs" read={eu} page={`${root}/reports/eu-ict-costs/page${year === "" ? "" : `?year=${encodeURIComponent(year)}`}`}>
          <div className="max-w-[12rem]"><Labelled label="The year"><select className={FIELD} value={year === "" ? said ?? "" : year} onChange={(event) => setYear(event.target.value)} data-testid="field-year">{said === undefined && <option value="">not known yet</option>}{Array.from({ length: 6 }, (_, back) => String(now - back)).map((one) => <option key={one} value={one}>{one}</option>)}</select></Labelled></div>
        </Report>
        <Report title="Is this incident material? US" what="A worksheet for Form 8-K, Item 1.05. Whether it is material is for the company to decide, and no page here says it." file="us-materiality" read={us} page={`${root}/reports/us-materiality/page${incident === "" ? "" : `?incident=${encodeURIComponent(incident)}`}`}>
          {entries.length > 0 && <div className="max-w-md"><Labelled label="The incident"><select className={FIELD} value={incident} onChange={(event) => setIncident(event.target.value)} data-testid="field-incident"><option value="">the newest one</option>{entries.map((one) => <option key={text(one.uuid)!} value={text(one.uuid)!}>{dayInWords(one.happened_on) ?? "day not known"}: {text(one.what) ?? "not described"}</option>)}</select></Labelled></div>}
        </Report>
        <Report title="For the insurer" what="What a broker asks at a renewal: the controls and since when, the losses, the modelled range, and the open questions." file="insurer" read={insurer} page={`${root}/reports/insurer/page`} />
      </ul>
    </Panel>
  );
}
