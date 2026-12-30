/**
 * The form in which an administrator records the next version of a system's agreement. Its fixed words come from the
 * backend, with its notice that they are a draft, ABOVE the button. The text both sides signed stays with them: only
 * its digest is sent, and a file chosen here is read in this browser and goes nowhere.
 *
 * Nothing is filled in for the person. To end an agreement early, the next version is recorded with its end. The
 * backend decides, and its refusal is said in its words. It is no stop, and none waits for it.
 */
import { useState, type FormEvent } from "react";
import { hexOf } from "@shared/economics-receipt";
import { BUTTON, FIELD, Labelled, NOTE, WARN } from "@/components/records/parts";
import { Digest } from "@/components/authority/parts";
import { WhatBecame, useRecordWrite } from "@/components/authority/recordWrite";
import { obj, text, type Doc } from "@/lib/economics";

const CONTRACTS = ["A", "B", "crossover"] as const;
/** What a person picked, read as UTC, in the one spelling the backend takes. */
const instant = (picked: string) => `${picked}:00.000000Z`;
const EMPTY = { contract: "", from: "", until: "", name: "", role: "", measured: "", digest: "", why: "" };

export default function AgreementForm({ deployment, form, newest, count, noPermission }: { deployment: string; form: Doc; newest: Doc | undefined; count: number | null; noPermission: string | null }) {
  const [said, setSaid] = useState(EMPTY), [problem, setProblem] = useState<string | null>(null);
  const set = (field: keyof typeof EMPTY) => (event: { target: { value: string } }) => { const { value } = event.target; setSaid((now) => ({ ...now, [field]: value })); setProblem(null); };
  const names = obj(form.names), lines = obj(form.lines), head = text(newest?.digest), wording = text(form.wording);
  const write = useRecordWrite<Doc>({
    what: "this agreement", recorded: "Recorded. It holds from the later of its beginning and now.", refused: {}, changed: ["supersedes_not_head", "raced"],
    feeds: `/api/assurance/deployments/${encodeURIComponent(deployment)}/`, onRecorded: () => setSaid(EMPTY),
    send: (body) => [`/api/assurance/deployments/${encodeURIComponent(deployment)}/agreement`, body],
  });
  const read = async (file: File | undefined) => {
    if (file === undefined) return;
    try {
      const digest = `sha256:${hexOf(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))}`;
      setSaid((now) => ({ ...now, digest }));
      setProblem(null);
    } catch { setProblem("This browser could not read the file. Paste its SHA-256 instead."); }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const measured = said.measured.split("\n").map((one) => one.trim()).filter(Boolean);
    if (said.contract === "") return setProblem("Choose one of the three agreements.");
    if (measured.length === 0 || measured.length > 20) return setProblem("Say in 1 to 20 lines what is measured.");
    if (!/^sha256:[0-9a-f]{64}$/.test(said.digest.trim())) return setProblem("The digest is sha256: and 64 of 0-9 and a-f. Choose the signed text, or paste its digest.");
    if (count !== 0 && head === null) return setProblem("The newest version could not be read, so it is not known what this one replaces. Read the page again.");
    write.send({
      contract: said.contract, from: instant(said.from), until: said.until === "" ? null : instant(said.until), agreed: { name: said.name.trim(), role: said.role.trim() },
      measured, text_digest: said.digest.trim(), ...(head === null ? {} : { supersedes: head, why: said.why.trim() }),
    });
  };
  return (
    <form className="space-y-3" onSubmit={submit} data-testid="agreement-form">
      <fieldset className="space-y-2">
        <legend className="text-[12px] text-muted-foreground">Which agreement</legend>
        {CONTRACTS.map((one) => (
          <label key={one} className="flex gap-2 rounded-lg border border-border/60 p-3 text-[13px]">
            <input type="radio" name="contract" value={one} checked={said.contract === one} onChange={set("contract")} className="mt-1" />
            <span className="min-w-0 [overflow-wrap:anywhere]"><strong className="text-foreground">{text(names?.[one]) ?? one}</strong><span className="block text-muted-foreground">{text(lines?.[one]) ?? "Its words were not served."}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-3 md:grid-cols-2">
        <Labelled label="Agreed to begin (UTC)"><input type="datetime-local" required className={FIELD} value={said.from} onChange={set("from")} /></Labelled>
        <Labelled label="Until (UTC). Empty: no end was agreed"><input type="datetime-local" className={FIELD} value={said.until} onChange={set("until")} /></Labelled>
        <Labelled label="Who agreed for the customer"><input required maxLength={200} className={FIELD} value={said.name} onChange={set("name")} /></Labelled>
        <Labelled label="Their role"><input required maxLength={200} className={FIELD} value={said.role} onChange={set("role")} /></Labelled>
      </div>
      <Labelled label="What is measured, one to a line"><textarea required className={`${FIELD} h-24`} value={said.measured} onChange={set("measured")} /></Labelled>
      <div className="grid gap-3 md:grid-cols-2">
        <Labelled label="Digest of the text both sides signed"><input required spellCheck={false} placeholder="sha256:" className={`${FIELD} font-mono`} value={said.digest} onChange={set("digest")} /></Labelled>
        <Labelled label="Or choose that text: it is read here and not sent"><input type="file" className="block w-full text-[12px]" onChange={(event) => void read(event.target.files?.[0])} /></Labelled>
      </div>
      {head !== null && (
        <>
          <p className={NOTE}>It replaces the newest version, <Digest value={head} />. To end that one early, record it again with its end.</p>
          <Labelled label="Why it replaces that one"><input required maxLength={1000} className={FIELD} value={said.why} onChange={set("why")} /></Labelled>
        </>
      )}
      {problem !== null && <p role="alert" className={WARN}>{problem}</p>}
      <p className="rounded-md border-2 border-dashed border-amber-400 p-3 text-[13px] font-semibold text-amber-400" data-testid="draft-notice">{wording ?? "Whether a lawyer has read these words was not said."}</p>
      {noPermission !== null && <p className={NOTE}>{noPermission}</p>}
      <button type="submit" className={BUTTON} disabled={write.busy}>{write.pending ? "Recording…" : "Record this agreement"}</button>
      <WhatBecame said={write.said} testId="agreement-became" />
    </form>
  );
}
