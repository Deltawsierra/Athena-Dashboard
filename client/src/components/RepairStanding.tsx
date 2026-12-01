/**
 * A finding's repair, shown as what it is (athena-backend #248; client/src/lib/repair.ts).
 *
 * The finding's own state is the backend's, drawn as served, never recomputed here;
 * each property recorded for it is its own row (a finding with two properties shows
 * two); "verified within scope" appears only where the backend says so, with what it
 * rests on beside it; a compensating control is labelled as that and never drawn as a
 * fix; `inconclusive` is a word, never a mark; `not applicable` shows its reason; a
 * state this console does not know is drawn as not known, with the word. Where the
 * finding's older displays (its status, the closure gate's verdict) and the repair
 * state disagree, the disagreement is drawn with both sides.
 *
 * Every text the backend serves (a property's name, a reason, who recorded it) is
 * drawn as text.
 */
import type { FindingRepair, RepairProperty } from "@shared/repair-and-standing";
import Disagreement from "@/components/Disagreement";
import {
  VERIFIED_MAPPED_RESTS_ON, VERIFIED_RESTS_ON, attackRetestWords, backendSaysVerified, isCompensating, knownRepairState,
  legitimateControlWords, olderDisplaysDisagree, propertyDisagreement, repairBasisWords, repairKindWords,
  repairRetestWords, repairSelfDisagreement, repairStateWords, type OlderDisplays,
} from "@/lib/repair";
import { cn } from "@/lib/utils";

/** The tone of a state: only a verified one the backend says is verified reads in the positive tone. */
function stateTone(state: string | null, verified: boolean): string {
  if (verified) return "border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-300";
  if (state === "incomplete" || state === "invalidated") return "border-amber-500/30 bg-amber-500/[0.08] text-amber-300";
  return "border-border/60 bg-surface-1/50 text-muted-foreground";
}

function PropertyRow({ p, testId }: { p: RepairProperty; testId: string }) {
  const disagreement = propertyDisagreement(p);
  // A compensating control is never drawn as a fix, whatever state it carries.
  const verified = p.state === "verified_within_scope" && disagreement === null && !isCompensating(p);
  return (
    <li className="rounded-md border border-border/40 p-1.5" data-testid={testId} data-state={p.state ?? ""} data-known={knownRepairState(p.state) ? "yes" : "no"}>
      <p className="text-[11px]">
        <span className="font-medium text-foreground" data-testid={`${testId}-name`}>{p.property || "(property not named)"}</span>
        <span className="text-muted-foreground">{" · "}{repairKindWords(p)}</span>
      </p>
      <p className="mt-0.5">
        <span className={cn("inline-flex rounded-md border px-1.5 py-0.5 text-[11px]", stateTone(p.state, verified))} data-testid={`${testId}-state`}>
          {p.state === "verified_within_scope" && !verified ? "Not shown as verified: its record says otherwise" : repairStateWords(p.state)}
        </span>
      </p>
      {verified && (
        <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid={`${testId}-rests-on`}>It rests on: {VERIFIED_RESTS_ON}.</p>
      )}
      {p.state === "not_applicable" && (
        <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid={`${testId}-reason`}>
          Why: {p.reason ?? "no reason served"}
        </p>
      )}
      {p.state !== "not_applicable" && (
        <p className="mt-0.5 text-[11px] text-muted-foreground" data-testid={`${testId}-record`}>
          The attack's retest: {attackRetestWords(p.attackRetest)}. The legitimate-work control: {legitimateControlWords(p.legitimateControl)}.
        </p>
      )}
      <p className="mt-0.5 text-[10px] text-muted-foreground" data-testid={`${testId}-recorded`}>
        Recorded by {p.recordedBy ?? "(not served)"}{p.recordedAt ? ` at ${p.recordedAt}` : ""}
      </p>
      {disagreement && (
        <Disagreement title="This property's state and its record disagree" sides={disagreement} className="mt-1" testId={`${testId}-disagree`} />
      )}
    </li>
  );
}

/**
 * The repair of one finding. `repair` undefined: the backend served none (an older
 * backend), and nothing is drawn; null: it served one this console cannot read.
 */
export default function RepairStanding({ repair, old, testId = "repair-standing" }: {
  repair: FindingRepair | null | undefined;
  old: OlderDisplays;
  testId?: string;
}) {
  if (repair === undefined) return null;
  if (repair === null) {
    return (
      <p className="mt-1.5 text-[11px] text-muted-foreground" data-testid={testId} data-state="unreadable">
        Repair: served, and not readable here; its state is not known.
      </p>
    );
  }
  const selfDisagreement = repairSelfDisagreement(repair);
  const verified = backendSaysVerified(repair);
  const olderDisagreement = olderDisplaysDisagree(old, repair);
  const unread = repair.unreadable?.properties;
  return (
    <div className="mt-1.5 space-y-1" data-testid={testId} data-state={repair.state ?? ""} data-known={knownRepairState(repair.state) ? "yes" : "no"}>
      <p className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground/80">Repair</span>
        <span className={cn("inline-flex rounded-md border px-2 py-0.5 font-medium", stateTone(repair.state, verified))} data-testid={`${testId}-state`}>
          {repair.state === "verified_within_scope" && !verified ? "Not shown as verified: the backend's verified flag does not say so" : repairStateWords(repair.state)}
        </span>
      </p>
      {verified && (
        <p className="text-[11px] text-muted-foreground" data-testid={`${testId}-rests-on`}>
          It rests on: {repair.basis === "mapped" ? VERIFIED_MAPPED_RESTS_ON : `${VERIFIED_RESTS_ON}, on every property below`}.
        </p>
      )}
      <p className="text-[10px] text-muted-foreground" data-testid={`${testId}-basis`}>The state is the backend's, {repairBasisWords(repair.basis)}.</p>
      {selfDisagreement && (
        <Disagreement title="The repair's state and its verified flag disagree" sides={selfDisagreement} testId={`${testId}-self-disagree`} />
      )}
      {olderDisagreement && (
        <Disagreement title="This finding's records disagree about its repair" sides={olderDisagreement} testId={`${testId}-disagree`} />
      )}
      {repair.properties.length > 0 && (
        <ul className="space-y-1" data-testid={`${testId}-properties`}>
          {repair.properties.map((p, index) => (
            <PropertyRow key={`${p.ref ?? ""}-${index}`} p={p} testId={`${testId}-property-${index}`} />
          ))}
        </ul>
      )}
      {unread !== undefined && (
        <p className="text-[11px] text-amber-300/90" data-testid={`${testId}-unreadable`}>
          {unread === "not a list" ? "Its properties were served as something that is not a list: how many there are is not known." : `${unread} of its property records could not be read.`}
        </p>
      )}
      {repair.retest && (
        <p className="text-[11px] text-muted-foreground" data-testid={`${testId}-retest`}>{repairRetestWords(repair.retest)}</p>
      )}
    </div>
  );
}
