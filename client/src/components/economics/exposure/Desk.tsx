/**
 * The reading desk, for administrators: which sources outside may be read, why each is not, the
 * review of a licence, the switch, and the rounds. It belongs to the installation and not to one
 * deployment. A source's words were written outside: they are shown as text, and an address is
 * text too. Nothing here starts a round, and switching a source off stops nothing that runs.
 */
import { useState, type FormEvent } from "react";
import { list, obj, text, type Doc } from "@/lib/economics";
import { rate } from "@/lib/exposure";
import { whole } from "@/lib/assuranceRecords";
import { Chip, When } from "@/components/authority/parts";
import { OnDemand } from "@/components/authority/history";
import { WhatBecame } from "@/components/authority/recordWrite";
import { BUTTON, CARD, FIELD, Labelled, NOTE, WARN, counted, useAdmin, useForms, type FormWrite, type Forms } from "@/components/records/parts";
import { Known, Notes, Panel, Table, TEXT, useRead } from "./parts";

const AT = "/api/assurance/economics/reading/";
const LANES: Record<string, string> = { straight_in: "goes straight in, as a source of figures", proposal: "comes in as a proposal that waits", read_only: "to read only" };
const LICENCES: Record<string, string> = { reviewed_allowed: "allowed", reviewed_forbidden: "forbidden", needs_permission: "needs the publisher's permission", not_reviewed: "not reviewed" };
const rowsOf = (value: unknown): Doc[] => list(value).map((one) => obj(one) ?? {});

function ReviewForm({ write }: { write: FormWrite }) {
  const [form, setForm] = useState({ state: "", words: "", words_at: "", extract_limit: "", reason: "" }), [problem, setProblem] = useState<string | null>(null);
  const put = (part: Partial<typeof form>) => { setForm({ ...form, ...part }); setProblem(null); };
  const input = (name: "words" | "words_at" | "extract_limit" | "reason", label: string, most: number) => <Labelled label={label}><input className={FIELD} value={form[name]} maxLength={most} disabled={write.pending} autoComplete="off" onChange={(event) => put({ [name]: event.target.value })} data-testid={`field-${name}`} /></Labelled>;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (form.state === "" || form.words.trim() === "" || form.reason.trim() === "") return setProblem("Say what you found, the words you rely on, and why.");
    if (!/^[0-9]{1,3}$/.test(form.extract_limit) || Number(form.extract_limit) > 500) return setProblem("Say how many characters of a text may be kept, from 0 to 500.");
    write.send({ state: form.state, words: form.words.trim(), extract_limit: Number(form.extract_limit), reason: form.reason.trim(), ...(form.words_at.trim() === "" ? {} : { words_at: form.words_at.trim() }) });
  };
  return (
    <form className="space-y-2" onSubmit={submit} data-testid="review-form">
      <div className="grid gap-2 md:grid-cols-2">
        <Labelled label="What the publisher's terms say">
          <select className={FIELD} value={form.state} disabled={write.pending} onChange={(event) => put({ state: event.target.value })} data-testid="field-state">
            <option value="">Choose one</option>{Object.entries(LICENCES).filter(([key]) => key !== "not_reviewed").map(([key, words]) => <option key={key} value={key}>{words}</option>)}
          </select>
        </Labelled>
        {input("words", "The words you rely on", 4000)}{input("words_at", "Where they stand", 500)}{input("extract_limit", "Characters of a text that may be kept (0 to 500)", 3)}{input("reason", "Why you decide so", 1000)}
      </div>
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy} data-testid="button-review">{write.pending ? "Sending…" : "Record this review"}</button>
      <WhatBecame said={write.said} testId="form-said" />
    </form>
  );
}

function SwitchForm({ on, write }: { on: boolean; write: FormWrite }) {
  const [reason, setReason] = useState("");
  return (
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); if (reason.trim() !== "") write.send({ on: !on, reason: reason.trim() }); }} data-testid="switch-form">
      <Labelled label={`Why it is switched ${on ? "off" : "on"}`}><input className={FIELD} value={reason} maxLength={1000} required disabled={write.pending} autoComplete="off" onChange={(event) => setReason(event.target.value)} data-testid="field-switch-reason" /></Labelled>
      <button type="submit" className={BUTTON} disabled={write.busy} data-testid="button-switch">{write.pending ? "Sending…" : on ? "Switch this source off" : "Switch this source on"}</button>
      <WhatBecame said={write.said} testId="form-said" />
    </form>
  );
}

function Source({ row, forms }: { row: Doc; forms: Forms }) {
  const key = text(row.key), why = rowsOf(row.not_read_because), review = obj(row.licence_review), at = `${AT}sources/${encodeURIComponent(key ?? "")}`;
  return (
    <li className={CARD} data-testid="source" data-read={row.read === true ? "true" : "false"}>
      <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground"><Known value={text(row.name)} />{row.read === true ? <Chip tone="positive">may be read</Chip> : <Chip tone="neutral">not read</Chip>}</p>
      <p className={NOTE}>From <Known value={text(row.publisher)} />, <span className="break-all">{text(row.address) ?? "address not known"}</span>; <Known value={LANES[text(row.lane) ?? ""] ?? null} />.</p>
      <p className="text-[13px] text-foreground">Licence: {LICENCES[text(row.licence) ?? ""] ?? "not known"}{review !== null && <>, reviewed on <When iso={text(review.at)?.slice(0, 10) ?? null} />, relying on “<Known value={text(review.words)} />”</>}. Switch: {row.switched_on === true ? "on" : row.switched_on === false ? "off" : "not known"}.</p>
      {why.length > 0 && <div data-testid="source-why"><p className="text-[12px] font-medium text-foreground">Why it is not read</p><Notes of={why.map((one) => text(one.meaning) ?? "a reason that could not be read")} /></div>}
      {key !== null && (
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <OnDemand label="the form for a licence review" testId="review" open={forms.open === `review ${key}`} onToggle={forms.toggle(`review ${key}`)}>{() => <ReviewForm write={forms.form(`review ${key}`, `${at}/licence-reviews`)} />}</OnDemand>
          {typeof row.switched_on === "boolean" && <OnDemand label="the switch" testId="switch" open={forms.open === `switch ${key}`} onToggle={forms.toggle(`switch ${key}`)}>{() => <SwitchForm on={row.switched_on === true} write={forms.form(`switch ${key}`, `${at}/switch`)} />}</OnDemand>}
        </div>
      )}
    </li>
  );
}

function Rounds({ doc }: { doc: Doc }) {
  const rounds = rowsOf(doc.rounds);
  if (rounds.length === 0) return <p className={TEXT} data-testid="no-rounds">There has been no round yet. Nothing was read from outside.</p>;
  return (
    <>
      {rounds.map((round, index) => (
        <Table key={text(round.uuid) ?? index} testId="round" caption={`Round ${whole(round.number) ?? "not known"}, begun ${(text(round.begun_at) ?? "at a time that is not known").slice(0, 16).replace("T", " at ")} UTC, ${text(round.state) ?? "state not known"}`} columns={["Source", "What became of it", "New", "Changed", "Seen again", "Not kept"]}
          rows={rowsOf(round.sources).map((one, at) => ({ key: String(at), cells: [<Known key="s" value={text(one.source)} />, <>{text(one.outcome) ?? "not known"}{text(one.meaning) !== null && <span className="block text-[12px] text-muted-foreground">{text(one.meaning)}</span>}</>, ...["new", "changed", "seen_again", "left_out"].map((name) => rate(one[name]) ?? "not known")] }))} />
      ))}
    </>
  );
}

export default function Desk() {
  const admin = useAdmin(), sources = useRead([`${AT}sources`], "the sources of the reading desk", { enabled: admin }), rounds = useRead([`${AT}rounds`], "the rounds of the reading desk", { enabled: admin && sources.over });
  const forms = useForms({ what: "this", recorded: "Athena-Backend recorded it. The sources are read again from it.", feeds: AT, refused: {} });
  const rows = rowsOf(sources.doc?.sources), read = rows.filter((one) => one.read === true).length, live = sources.doc?.live_reading;
  if (!admin) return <Panel title="Reading desk" id="desk"><p className={TEXT}>The reading desk is for administrators of this console.</p></Panel>;
  return (
    <>
      <Panel title="Reading desk" id="desk" says="Nothing is read from outside until all three conditions are met: somebody reviewed the source's licence and it allows reading, an administrator switched that source on, and live reading is on for the whole installation.">
        {sources.doc === null ? sources.instead : (
          <>
            <p className={TEXT} data-testid="desk-now">Now: live reading is {live === true ? "on" : live === false ? "off" : "not known"} for this installation, and {read} of {counted(rows.length, "source")} may be read. Live reading is set on Athena-Backend and not here.</p>
            {forms.became}
            <ul className="space-y-3">{rows.map((one, index) => <Source key={text(one.key) ?? index} row={one} forms={forms} />)}</ul>
          </>
        )}
      </Panel>
      <Panel title="Rounds of reading" id="rounds" says="A round asks each source that may be read once. Nothing starts a round by itself, and this console cannot start one.">
        {rounds.doc === null ? rounds.instead : <Rounds doc={rounds.doc} />}
      </Panel>
    </>
  );
}
