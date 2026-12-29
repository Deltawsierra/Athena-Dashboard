/**
 * The words of the line under the bar (components/HeldLine.tsx): what stands stopped, since when, by whom, and where
 * it is read. Worked out from what this console has read, and from nothing else.
 *
 * It has no word for "nothing is stopped". Where something could not be read it says that, once; where all was read
 * and nothing stands stopped there is no line. A time it does not have is not said, and whose press it was only where
 * an account is on record.
 */
import type { Stopped } from "@shared/stopped";

export interface Held { key: string; what: string; more: string; href: string; go: string }

const when = (iso: string | null): string | null => {
  const at = new Date(iso ?? Number.NaN);
  return Number.isNaN(at.getTime()) ? null
    : at.toLocaleString("en-US", { ...(Date.now() - at.getTime() < 20 * 3_600_000 ? {} : { month: "short", day: "numeric" }), hour: "numeric", minute: "2-digit", timeZoneName: "short" });
};

/** An answer of `/api/stopped`; null when it is not one. */
export function readStopped(body: unknown): Stopped | null {
  const one = body as Partial<Stopped> | null, state = (one?.killSwitch as { state?: unknown } | undefined)?.state;
  return typeof one === "object" && one !== null && (state === "engaged" || state === "not_engaged" || state === "not_read") ? { ...one, achilles: Array.isArray(one.achilles) ? one.achilles : [] } as Stopped : null;
}

/** The most deployments named in the line. */
const NAMED = 3;
export function heldNow({ stopped, deployments, pausedSince }: {
  stopped: Stopped | null;
  deployments: ReadonlyArray<{ uuid?: string; name?: string; decision?: string | null }> | null;
  /** Since when a deployment is paused, where a page has read it. */
  pausedSince: (uuid: string) => string | null;
}): Held[] {
  const held: Held[] = [], kill = stopped?.killSwitch;
  if (kill?.state === "engaged") {
    const at = when(kill.at), by = kill.by === null ? "" : `by ${kill.by}`, lifted = "until an administrator lifts it.";
    held.push({
      key: "kill-switch", what: "The kill switch is engaged", href: "/ai-control", go: "Read or lift it",
      // After a restart this server knows only when these settings were last written, which may have been another one of them.
      more: [...(at === null ? ["since a time that is not known"] : [kill.atIs === "pressed" ? `since ${at}` : `in the settings last changed at ${at}`]), ...(by === "" ? [] : [by]), lifted].join(", "),
    });
  }
  const paused = (deployments ?? []).filter((one) => one?.decision === "paused" && typeof one.uuid === "string") as Array<{ uuid: string; name?: string }>;
  const nameOf = (one: { uuid: string; name?: string }) => one.name || `deployment ${one.uuid}`;
  if (paused.length === 1) {
    const at = when(pausedSince(paused[0].uuid));
    held.push({ key: `paused-${paused[0].uuid}`, what: `${nameOf(paused[0])} is paused`, more: `${at === null ? "" : `since ${at}, `}until a person ends it.`, href: `/assurance?deployment=${encodeURIComponent(paused[0].uuid)}`, go: "Read the pause" });
  } else if (paused.length > 1) {
    held.push({
      key: "paused", what: `${paused.length} deployments are paused`, href: "/assurance", go: "Read the pauses",
      more: `${paused.slice(0, NAMED).map(nameOf).join(", ")}${paused.length > NAMED ? ` and ${paused.length - NAMED} more` : ""}, each until a person ends it.`,
    });
  }
  for (const one of stopped?.achilles ?? []) {
    const name = one.customer === null ? "Achilles" : `Achilles for ${one.customer}`, at = when(one.state === "taken" ? one.since : one.pressedAt);
    held.push({
      key: `achilles-${one.customer ?? ""}`, href: "/stops", go: "Read the stop",
      // What Achilles' own console lifted since is not known here.
      ...(one.state === "taken" ? { what: `${name} was stopped from here`, more: `${at === null ? "at a time its answer did not name" : `in force since ${at}`}. Whether it was lifted there is not known here.` }
        : { what: `A stop was sent to ${name}`, more: `${at === null ? "" : `at ${at}, `}and is not known to be in force.` }),
    });
  }
  return held;
}

/** What could not be read, as the one sentence that says so; null when all was. `stopped`: null when its answer could not be read. */
export function notRead({ stopped, deploymentsFailed }: { stopped: Stopped | null; deploymentsFailed: boolean }): string | null {
  const parts = [
    ...(stopped === null || stopped.killSwitch.state === "not_read" ? ["whether the kill switch is engaged"] : []),
    ...(stopped === null ? ["which stops were sent to Achilles from here"] : []),
    ...(deploymentsFailed ? ["which deployments are paused"] : []),
  ];
  return parts.length === 0 ? null : `Not known: ${parts.join(", and ")}. It could not be read.`;
}
