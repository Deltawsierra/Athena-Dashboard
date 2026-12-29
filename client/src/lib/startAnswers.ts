/**
 * The three questions the start page answers first (components/StartAnswers.tsx): is anything stopped,
 * what waits for a person, may this go live. Worked out from reads the page has in hand, and from
 * nothing else.
 *
 * WHAT IT NEVER SAYS. That nothing is stopped: this console knows its own kill switch, the deployments
 * Athena-Backend lists as paused, and the stops of Achilles and Minotaur that were sent from here, and
 * each is said by itself. That something may go live: the decision is Athena-Backend's, in its own
 * words. A read that is still open or that failed is said as that, never as "no" and never as zero.
 */
import { decisionLabel } from "@/components/authority/parts";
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
export interface StartModel { stopped: AnswerLine[]; waiting: AnswerLine[]; live: AnswerLine[] }

export interface StartDeployment { uuid: string; name?: string; environment?: string; decision: string | null; decisionLabel?: string }

/** The most deployments named on the start page. */
const NAMED = 5;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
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
  if (total === 0) return { text: `Findings: none is open on this console's record. Accepted risks and verified fixes are not counted as open.${caveat(source.data)}`, href: "/findings" };
  return { text: `Findings: ${total} open, ${critical} critical and ${high} high.${caveat(source.data)}`, alarm: critical + high > 0, href: "/findings" };
}

/** The decisions that ask somebody for something before they can become another. */
const ASKS: ReadonlyArray<[string, string]> = [
  ["needs_remediation", "for a repair"], ["needs_more_evidence", "for more evidence"], ["audit_incomplete", "for the rest of the assessment"],
];
function ofDecisions(source: Loaded<StartDeployment[]>): AnswerLine[] {
  // Its failure is said under the third question, in full.
  if (source.state !== "ready") return [];
  const asked = ASKS.map(([state, what]) => ({ what, n: source.data.filter((one) => one.decision === state).length })).filter(({ n }) => n > 0);
  if (asked.length === 0) return [];
  return [{ text: `Release decisions that wait: ${asked.map(({ what, n }) => `${n} ${what}`).join(", ")}.`, href: "/authority/release" }];
}

function ofLive(source: Loaded<StartDeployment[]>, unread: boolean): AnswerLine[] {
  if (source.state === "loading") return [{ text: "Reading the release decisions…" }];
  if (source.state === "error") return [{ text: `The release decisions could not be read: ${source.message}`, href: "/authority/release" }];
  if (source.data.length === 0) return [{ text: unread ? "No deployment could be read, so no decision is shown." : "Athena-Backend lists no deployment for you, so there is no decision to show." }];
  const lines = source.data.slice(0, NAMED).map((one): AnswerLine => ({
    text: `${named(one)}${one.environment ? `, ${one.environment}` : ""}: ${one.decision === null ? "Not assessed, so there is no decision" : decisionLabel(one.decision, one.decisionLabel)}`,
    href: `/authority/release?deployment=${encodeURIComponent(one.uuid)}`,
  }));
  if (source.data.length > NAMED) lines.push({ text: `${count(source.data.length - NAMED, "more deployment")}: choose one on its release decision`, href: "/authority/release" });
  if (unread) lines.push({ text: "Some deployments could not be read, and are not listed." });
  return lines;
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
      ...ofDecisions(deployments),
      { text: "Promised fixes, retests and second signatures are listed for one deployment at a time, under Open tasks. They are not counted here.", href: "/authority/records" },
    ],
    live: ofLive(deployments, someUnread),
  };
}
