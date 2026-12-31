/**
 * Two of the questions the start page answers first (components/StartAnswers.tsx): is anything stopped,
 * and what waits for a person on the records that are not a release decision. What each decision is and
 * asks for is the watch's (lib/watch.ts). Worked out from reads the page has in hand, and from nothing else.
 *
 * WHAT IT NEVER SAYS. That nothing is stopped: this console knows its own kill switch, the deployments
 * Athena-Backend lists as paused, and the stops of Achilles and Minotaur that were sent from here, and
 * each is said by itself. A read that is still open or that failed is said as that, never as "no" and never as zero.
 */
import { timeOf } from "@/components/OwedPauses";
import type { Loaded } from "@/lib/loaded";
import type { FindingsSummary } from "@shared/findings-summary";
import { productStopsIn, saidOfStop } from "@shared/product-stops";

export interface AnswerLine {
  text: string;
  /** Somebody has to know it before the rest. */
  alarm?: boolean;
  /** The page of this console the line is about. */
  href?: string;
}
/** What is stopped, and what waits on the other records. The decisions themselves are the watch's (lib/watch.ts). */
export interface StartModel { stopped: AnswerLine[]; waiting: AnswerLine[] }

export interface StartDeployment { uuid: string; name?: string; environment?: string; decision: string | null; decisionLabel?: string }

/** The most deployments named on the start page. */
const NAMED = 5;
const named = (one: StartDeployment) => one.name || `deployment ${one.uuid}`;

function ofKillSwitch(source: Loaded<unknown>): AnswerLine {
  if (source.state === "loading") return { text: "Kill switch: reading whether it is engaged…" };
  if (source.state === "error") return { text: `Kill switch: whether it is engaged could not be read (${source.message}).`, alarm: true };
  const engaged = (source.data as { killSwitchEnabled?: unknown } | null)?.killSwitchEnabled;
  if (engaged === true) return { text: "Kill switch: engaged. Athena starts no scan and no retest until an administrator releases it.", alarm: true };
  return engaged === false ? { text: "Kill switch: not engaged." } : { text: "Kill switch: this server's answer does not say whether it is engaged.", alarm: true };
}

function ofPauses(source: Loaded<StartDeployment[]>, unread: boolean): AnswerLine {
  if (source.state === "loading") return { text: "Deployments: reading which are paused…" };
  if (source.state === "error") return { text: `Deployments: which are paused could not be read (${source.message}).` };
  const paused = source.data.filter((one) => one.decision === "paused");
  const rest = unread ? " Some deployments could not be read, and are not counted." : "";
  if (paused.length === 0) return { text: `Deployments: none of the ${source.data.length} listed is paused.${rest}` };
  const names = paused.slice(0, NAMED).map(named).join(", ");
  return { text: `Deployments: ${paused.length} of ${source.data.length} paused: ${names}${paused.length > NAMED ? ` and ${paused.length - NAMED} more` : ""}.${rest}`, alarm: true };
}

function ofOthers(source: Loaded<unknown>): AnswerLine[] {
  if (source.state === "loading") return [{ text: "Achilles and Minotaur: reading what was stopped from here…" }];
  const said = source.state === "ready" ? productStopsIn(source.data) : null;
  if (said === null) return [{ text: `Achilles and Minotaur: what was stopped from here could not be read${source.state === "error" ? ` (${source.message})` : ""}.` }];
  const pressed = [
    ...(said.minotaur.last === null ? [] : [{ name: "Minotaur", one: said.minotaur }]),
    ...said.achilles.customers.filter((one) => one.last !== null).map((one) => ({ name: `Achilles, ${one.customer}`, one })),
  ];
  if (pressed.length === 0) return [{ text: "Achilles and Minotaur: no stop was sent from here since this console started. What their own consoles stopped is not known here." }];
  return pressed.map(({ name, one }) => ({ text: `${name}: ${saidOfStop(one, timeOf)}`, alarm: true }));
}

function ofFindings(source: Loaded<FindingsSummary>, caveat: (summary: FindingsSummary) => string): AnswerLine {
  if (source.state === "loading") return { text: "Findings: counting the open ones…" };
  if (source.state === "error") return { text: `Findings: the open ones could not be counted (${source.message}).`, href: "/findings" };
  const { total, critical, high } = source.data.open;
  if (total === 0) return { text: `Findings: none is open on this console's record. Accepted risks, and findings that a retest did not report again, are not counted as open.${caveat(source.data)}`, href: "/findings" };
  return { text: `Findings: ${total} open, ${critical} critical and ${high} high.${caveat(source.data)}`, alarm: critical + high > 0, href: "/findings" };
}

/**
 * Whether it is known that no stop is in force: the kill switch, a pause, a stop sent to another product, a scan's stop
 * that no answer took yet. False also where one of them is not known. For the greeting alone (shared/athena-words.ts).
 */
export function nothingStopped({ killSwitch, stopList, deployments }: Record<"killSwitch" | "stopList", Loaded<unknown>> & { deployments: Loaded<StartDeployment[]> }): boolean {
  if (killSwitch.state !== "ready" || stopList.state !== "ready" || deployments.state !== "ready") return false;
  const sent = productStopsIn(stopList.data);
  return (killSwitch.data as { killSwitchEnabled?: unknown } | null)?.killSwitchEnabled === false
    && deployments.data.every((one) => one.decision !== "paused")
    && sent !== null && sent.minotaur.last === null && sent.achilles.customers.every((one) => one.last === null)
    && (sent.scans?.runs ?? []).every((one) => one.last.state === "taken");
}

export function startAnswers({ killSwitch, stopList, deployments, someUnread, summary, caveat }: {
  killSwitch: Loaded<unknown>;
  stopList: Loaded<unknown>;
  deployments: Loaded<StartDeployment[]>;
  /** Whether rows of the deployments' list could not be read. */
  someUnread: boolean;
  summary: Loaded<FindingsSummary>;
  /** What an all-clear on findings has to say beside itself (pages/Overview.tsx). */
  caveat: (summary: FindingsSummary) => string;
}): StartModel {
  return {
    stopped: [ofKillSwitch(killSwitch), ofPauses(deployments, someUnread), ...ofOthers(stopList)],
    waiting: [
      ofFindings(summary, caveat),
      { text: "Promised fixes, retests and second signatures are listed for one deployment at a time, under Open tasks. They are not counted here.", href: "/authority/records" },
    ],
  };
}
