/**
 * The notices that something found exposes a person (athena-engine engine/exposed_person.py): where
 * somebody lives, where they go, their health, or a threat against them. The open ones first.
 *
 * A NOTICE SHOWS ITS KIND AND ITS PLACE AND NEVER WHAT WAS FOUND. Only the fields named here are drawn:
 * whatever else an answer might hold is not, and the page says so of itself. The owner opens the place to see it.
 * A notice is taken up by the signed-in person, in their name. Nothing here sends a message.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { UserRoundX } from "lucide-react";
import { known, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { BUTTON, CARD, FIELD, Labelled, NOTE, Say, WARN, counted, useAdmin } from "@/components/records/parts";
import { OnDemand } from "@/components/authority/history";
import { Chip, Moment, Section } from "@/components/authority/parts";
import { EngineRead, WhatBecame, useEngineWrite } from "./parts";

const KINDS: Record<string, string> = { home_address: "Where somebody lives", movements: "Where somebody goes", health: "Somebody's health", threat: "A threat against somebody" };
const NOBODY = "nobody was named";

function Notice({ notice, write }: { notice: Doc; write: ReturnType<typeof useEngineWrite> }) {
  const id = whole(notice.notice), kind = text(notice.kind), times = whole(notice.times);
  return (
    <li className={CARD} data-testid="notice" data-open={String(notice.open)}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[14px] font-semibold text-foreground">{known(KINDS, kind) ?? "A kind this console does not know"}</h3>
        <Chip tone={notice.open === false ? "neutral" : "critical"}>{notice.open === true ? "open" : notice.open === false ? "taken up" : "whether it is open is not known"}</Chip>
      </div>
      <p className="text-[13px] text-foreground [overflow-wrap:anywhere]">Found in: <span className="font-medium"><Say value={notice.where} absent="a place that was not named" /></span></p>
      <p className={NOTE}>Raised <Moment iso={text(notice.raised_at)} />{times !== null && times > 1 && `, seen ${times} times`}. Seen by <Say value={notice.seen_by} absent="something that was not named" />.{text(notice.person) !== null && <> Your own reference to the person: <Say value={notice.person} />.</>}</p>
      {notice.open === false && <p className={NOTE}>Taken up by <Say value={notice.taken_up_by} />, <Moment iso={text(notice.taken_up_at)} /></p>}
      {notice.open === true && id !== null && <button type="button" className={BUTTON} disabled={write.pending} data-testid="button-take-up" onClick={() => write.send(`/api/engine/exposed-persons/${id}/taken-up`, {})}>Take it up in my name</button>}
    </li>
  );
}

function OwnerForm({ write }: { write: ReturnType<typeof useEngineWrite> }) {
  const [owner, setOwner] = useState("");
  return (
    <form className="space-y-2" data-testid="protection-owner" onSubmit={(event) => { event.preventDefault(); if (owner.trim() !== "") write.send("/api/engine/exposed-persons/owner", { owner: owner.trim() }); }}>
      <Labelled label="Who owns the protection of people: a name"><input className={FIELD} value={owner} maxLength={100} disabled={write.pending} autoComplete="off" onChange={(event) => setOwner(event.target.value)} data-testid="protection-owner-name" /></Labelled>
      <button type="submit" className={BUTTON} disabled={write.pending || owner.trim() === ""}>Name this person</button>
    </form>
  );
}

export function PeopleView({ answer, admin }: { answer: Doc; admin: boolean }) {
  const write = useEngineWrite("exposed-persons", "The engine recorded it. The list is read again from it."), notices = list(answer.notices).map(obj), open = whole(answer.open), owner = text(answer.owner);
  const listed = notices.filter((one) => one?.open === true).length;
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold text-foreground" data-testid="notices-count">{open === null ? "How many notices are open is not known." : open === 0 ? "No notice is open." : `${counted(open, "notice")} ${open === 1 ? "is" : "are"} open.`}</p>
      <p className={owner === null || owner === NOBODY ? "text-[13px] font-medium text-amber-400" : "text-[13px] text-foreground"} data-testid="notices-owner">{owner === null ? "Who the notices are for is not known." : owner === NOBODY ? "Nobody is named to own the protection of people, so these notices are for nobody yet." : `They are for ${owner}.`}</p>
      {admin && <OnDemand label="the form to name who they are for" testId="owner-form">{() => <OwnerForm write={write} />}</OnDemand>}
      <WhatBecame became={write.became} />
      {open !== null && open > listed && <p className={WARN}>{listed} of the {open} open ones are listed.</p>}
      <ul className="space-y-3">{notices.map((one, i) => (one === null ? <li key={i} className={WARN}>A notice that could not be read.</li> : <Notice key={whole(one.notice) ?? i} notice={one} write={write} />))}</ul>
      <p className={NOTE}>A notice says what kind of thing was found and where, never the thing itself: open the place to see it. This console sends no message to anybody.</p>
    </div>
  );
}

export default function People() {
  const admin = useAdmin(), query = useQuery<unknown>({ queryKey: ["/api/engine/exposed-persons"], retry: false });
  return <Section title="Notices that something exposes a person" icon={<UserRoundX className="h-4 w-4 text-primary" />} testId="people-section"><EngineRead query={query} what="whether something found exposes a person">{(answer) => <PeopleView answer={answer} admin={admin} />}</EngineRead></Section>;
}
