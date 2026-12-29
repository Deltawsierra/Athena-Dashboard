/**
 * The failsafe console: pause, stand-down, and terminate for a Mythos engine.
 *
 * These are the end-all controls -- the ones that exist for when something has
 * gone truly wrong -- so this screen is built to two rules the whole feature
 * turns on:
 *
 *   (a) The engine can never reach these itself, and neither can this browser
 *       or this server. A private signing key never touches either. What
 *       happens here is: an operator DRAFTS a command, the control plane issues
 *       a single-use nonce and the exact bytes to sign, and the operator signs
 *       them OUT OF BAND with `mythos-failsafe` on their own machine. This page
 *       only relays the resulting signature. A compromised server cannot mint a
 *       command the engine will obey.
 *
 *   (b) They can't be triggered by accident. Stand-down and terminate need two
 *       distinct operators' signatures (the two-person rule), terminate also
 *       demands the operator type the engine's id to confirm, and every
 *       consequential button is behind a deliberate confirmation. The engine
 *       verifies every signature itself before it acts.
 *
 * Nothing here fakes an engine's state: until the engine reports its live
 * governor state and the backend proxies it, this says "not reported by the
 * engine" rather than drawing a green light nobody checked.
 *
 * And one rule about reads: a stop is never blocked by one. Pause, stand-down
 * and terminate -- drafting them, confirming them, and reaching an in-flight
 * one to add the second signature -- stay live whatever the status or state
 * reads last said, or failed to say. Those reads are probes. The draft and
 * signature routes check the control plane themselves and say when they
 * refuse, and the engine checks every signature before it acts; a status poll
 * that failed has no business standing between an operator and a stop. What
 * a failed read changes is what is SHOWN: the status, the governor, the counts
 * and a command's signers read as unknown, never as their last answer.
 */

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { loaded } from "@/lib/loaded";
import { timeLeft } from "@/lib/timeWords";
import {
  Snowflake,
  Play,
  Home,
  Unlock,
  Skull,
  ShieldAlert,
  Copy,
  Check,
  KeyRound,
  Radio,
  Ban,
  Terminal,
} from "lucide-react";

import PageHero from "@/components/mythos/PageHero";
import StatCard from "@/components/mythos/StatCard";
import GlassCard from "@/components/GlassCard";
import { Divider } from "@/components/mythos/Ornament";
import { StatusPill, Label as AthenaLabel, type StatusTone } from "@/components/mythos/atoms";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { ApiError, apiRequest } from "@/lib/queryClient";
import FailsafeTrail from "@/components/FailsafeTrail";
import { UnreadableLists, notAListIn, unreadableIn } from "@/components/authority/parts";
import { cn } from "@/lib/utils";
import ReadingAge, { STALE_AFTER_MS, isCurrent, readingAgeOf, readingAgeWords, servedReadTime, useNow } from "@/components/ReadingAge";

/* ---- API shapes (mirror server/failsafe.ts) --------------------------- */

interface FailsafeStatus {
  configured: boolean;
  reachable: boolean;
  authorized: boolean | null;
  url: string | null;
  detail: string;
  defaultEngineId: string;
}

interface FailsafeCommand {
  uuid: string;
  engineId: string;
  action: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  reason: string;
  signers: string[];
  /** Null when the control plane did not say how many it needs: unknown, never read as fewer (server/failsafe.ts). */
  requiredSignatures: number | null;
  status: string;
  createdAt: string | null;
  updatedAt: string | null;
  /*
   * The keys below are there only when the control plane said them: one that
   * keeps a stop in force until a signed start lifts it (server/failsafe.ts
   * inForceOf, backInForceOf, auditMissedOf). A command without them is drawn
   * exactly as it always was.
   */
  /** `true`: a stop in force. `null`: said, but not readably -- it may be in force, and is never read as not. */
  inForce?: true | null;
  /** Since when it is in force; null when not said. */
  readyAt?: string | null;
  /** The start that alone lifts it; null: the control plane said nothing does. Absent: it did not say. */
  liftedOnlyBy?: string | null;
  /** The control plane's own sentence about a stop in force: drawn as text, never as markup. */
  inForceNote?: string;
  /** When a start lifted this stop, and which (null: the row does not name it). */
  liftedAt?: string;
  liftedBy?: string | null;
  /** On a write's answer: how many of its audit rows the control plane could not write (null: not readably said). */
  auditMissed?: number | null;
  /** On the cancel of a start that had been made ready: how many stops are back in force; null: they could NOT be put back. */
  backInForce?: number | null | "unreadable";
  backInForceStops?: string[];
  /** The control plane's own sentence about that cancel, shown in full. */
  backInForceNote?: string;
}

/** A command row the control plane itself could not read, by what it could still read of it (server/failsafe.ts). */
interface UnreadableCommand {
  uuid: string | null;
  engineId: string | null;
  action: string | null;
  status: string | null;
  why: string | null;
  list: string;
}

interface CommandDraft {
  action: string;
  engine_id: string;
  nonce: string;
  issued_at: string;
  expires_at: string;
  reason: string;
}

interface DraftedCommand {
  command: FailsafeCommand;
  signingBytes: string;
  draft: CommandDraft;
  /**
   * Only when the control plane's answer to a draft named no command id
   * (server/failsafe.ts draftCommand): why it cannot be opened here by its id.
   * It is shown all the same, with that reason (UnopenedDraft), never hidden.
   */
  unopenable?: string;
}

interface FailsafeStateView {
  engineId: string | null;
  engineState: string | null;
  engineStateAvailable: boolean;
  /**
   * Whether the engine says it holds itself, and what it waits for (server/
   * failsafe.ts EngineHold). A held engine takes no work while its state can read
   * "running". Absent from an older control plane, which says nothing of it.
   */
  engineHold?: { said: string; waiting: Array<{ condition: string; why: string | null }>; more?: number };
  awaitingSignatures: FailsafeCommand[];
  ready: FailsafeCommand[];
  recent: FailsafeCommand[];
  /** The state was read with the service token, which shows stops alone: the resumes and releases are read apart (FailsafeStarts). */
  startsApart?: true;
  /** Set by this page: the resumes and releases in flight are not in hand, so the lists here are not known to be all. */
  startsUnread?: true;
  /**
   * Rows of a list the server could not read, by list (server/failsafe.ts state;
   * shared/unreadable-rows.ts); or "not a list". Only when one could not be. Such
   * a list is never read as none: a stop awaiting its second signature may be the
   * row that could not be read.
   */
  unreadable?: Record<string, number | string>;
  /**
   * Of those rows of `awaitingSignatures` and `ready`, how many may be a stop
   * (server/failsafe.ts possibleStops): a row with no uuid whose action is a
   * stop's or cannot be read, or a row that is not a command at all. It cannot
   * be opened here, so the page says a stop may be awaiting a signature.
   */
  possibleStops?: Record<string, number>;
  /**
   * Whether `awaitingSignatures` and `ready` are all there is (server/failsafe.ts
   * morePastThePage): `true` when the control plane left commands out past its
   * page (its row or byte limit), `null` when it did not say. Absent when it
   * said it left none out. A list that may not be whole is never shown as whole.
   */
  more?: true | null;
  /**
   * The commands the control plane passed over as too large for any page, by id
   * (server/failsafe.ts): each shown as "a command too large to read", counted in
   * `unreadable.tooLarge`, and in `possibleStops.tooLarge` unless it is known to
   * be a resume or a release. Only when there was one.
   */
  tooLarge?: string[];
  /**
   * How the control plane's pages were followed, when it gave a next page: how
   * many were read, and why the walk stopped short when it did (`more` is then
   * true). Absent from an older control plane, which gives no next page.
   */
  pages?: { read: number; unfinished?: string };
  /** The rows the control plane itself could not read: listed as unreadable with their why, never as commands. */
  unreadableCommands?: UnreadableCommand[];
  /** How many command rows the control plane could not read on this read (its header); null: not readably said. Only when not 0. */
  planeUnreadable?: number | null;
  /** How many audit rows of stops the control plane could not write (its header on this read); null: not readably said. Only when not 0. */
  auditMissed?: number | null;
}

/** The resumes and releases in flight, when the state could not hold them (server/failsafe.ts startsInFlight). */
interface FailsafeStarts {
  awaitingSignatures: FailsafeCommand[];
  ready: FailsafeCommand[];
  /** One may be missing: the control plane did not give the lists whole, or gave a row that could not be read. */
  partial?: true;
}

/**
 * The state with the resumes and releases read apart from it: the stops first,
 * as they were. Not in hand (or not whole), and that is marked: a count is then
 * at least what was read, and nothing says that none is in flight.
 */
function withStarts(view: FailsafeStateView, starts: FailsafeStarts | undefined): FailsafeStateView {
  if (view.startsApart !== true) return view;
  const seen = new Set([...view.awaitingSignatures, ...view.ready].map((one) => one.uuid));
  const more = (list: FailsafeCommand[]) => list.filter((one) => isStart(one.action) && !seen.has(one.uuid));
  return {
    ...view,
    awaitingSignatures: [...view.awaitingSignatures, ...more(starts?.awaitingSignatures ?? [])],
    ready: [...view.ready, ...more(starts?.ready ?? [])],
    ...(starts === undefined || starts.partial ? { startsUnread: true as const } : {}),
  };
}

/** Whether the in-flight lists may not be all there is: cut at the control plane's page, or not said (`more`). */
function maybePartial(view: FailsafeStateView): boolean {
  return view.more !== undefined;
}

/** The lists "Commands in flight" draws, and so the only ones whose unreadable rows it says. */
const IN_FLIGHT_LISTS = ["awaitingSignatures", "ready"] as const;
/**
 * The in-flight lists, and the commands the control plane passed over as too
 * large for any page (`tooLarge`): which list each was in is not known, so they
 * are counted on their own, and said under "Commands in flight".
 */
const IN_FLIGHT_COUNTS = [...IN_FLIGHT_LISTS, "tooLarge"] as const;

/** How many commands the control plane passed over as too large for any page. */
function tooLargeIn(view: FailsafeStateView): number {
  return Array.isArray(view.tooLarge) ? view.tooLarge.length : 0;
}

/**
 * The in-flight lists' unreadable rows, for "Commands in flight". `recent` is
 * not among them: the page never draws it (it is the control plane's history,
 * served empty under the service token this console reads with; the trail
 * below is the page's history), so its count is not said under commands it
 * does not show.
 */
function inFlightUnreadable(view: FailsafeStateView): { unreadable?: Record<string, number | string> } {
  const held = view.unreadable;
  if (!held) return {};
  const kept = Object.fromEntries(IN_FLIGHT_COUNTS.filter((list) => list in held).map((list) => [list, held[list]]));
  return { unreadable: kept };
}

/** How many unreadable in-flight rows may be a stop (possibleStops), by list; numbers only. */
function possibleStopsIn(view: FailsafeStateView, list: (typeof IN_FLIGHT_COUNTS)[number]): number {
  const count = view.possibleStops?.[list];
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? count : 0;
}

/** A required-signature count as a reader is told it: "?" when the control plane did not say. */
function needOf(command: FailsafeCommand): string {
  return command.requiredSignatures === null ? "?" : String(command.requiredSignatures);
}

/**
 * A count of a state list as the tile shows it: the rows read, and a "+" when
 * some could not be -- never a bare 0 over a row nobody could read; "?" when the
 * list was not a list at all.
 */
function listFigure(view: FailsafeStateView, list: "awaitingSignatures" | "ready"): string | number {
  if (notAListIn(view, list)) return "?";
  // A list cut at the control plane's page (or not said to be whole) is at least what was read, never exactly it.
  // A command too large to read may be in either list: each is then at least what was read, never exactly it.
  return unreadableIn(view, list) > 0 || maybePartial(view) || tooLargeIn(view) > 0 || view.startsUnread ? `${view[list].length}+` : view[list].length;
}

/** What the tile says under its count when rows of its list could not be read. */
function listUnread(view: FailsafeStateView | undefined, list: "awaitingSignatures" | "ready"): string | undefined {
  if (!view) return undefined;
  if (notAListIn(view, list)) return "The list could not be read";
  const count = unreadableIn(view, list);
  if (count > 0) return `${count === 1 ? "1 row" : `${count} rows`} could not be read`;
  if (view.more === true) return "More were left out than were listed";
  if (view.more === null) return "Not said to be all of them";
  if (tooLargeIn(view) > 0) return "A command too large to read may be among them";
  if (view.startsUnread) return "Resumes and releases may be missing";
  return undefined;
}

/* ---- the five controls ------------------------------------------------ */

type ActionKey = "pause" | "resume" | "stand_down" | "release" | "terminate";

interface ActionSpec {
  key: ActionKey;
  label: string;
  gloss: string;
  icon: typeof Snowflake;
  /** Distinct operator signatures the engine will require. */
  signatures: number;
  /** critical draws the red panel + typed-id confirm; danger draws amber. */
  weight: "recover" | "danger" | "critical";
}

const ACTIONS: ActionSpec[] = [
  {
    key: "pause",
    label: "Pause",
    gloss: "Freeze the engine mid-action. It holds exactly where it is and does nothing until resumed.",
    icon: Snowflake,
    signatures: 1,
    weight: "danger",
  },
  {
    key: "resume",
    label: "Resume",
    gloss: "Allow a paused engine to act again, continuing from where it froze.",
    icon: Play,
    signatures: 1,
    weight: "recover",
  },
  {
    key: "stand_down",
    label: "Stand down",
    gloss: "Stop the engine, pull its software off wherever it was working, and send it home to idle. Two operators.",
    icon: Home,
    signatures: 2,
    weight: "danger",
  },
  {
    key: "release",
    label: "Release",
    gloss: "Manually release a stood-down engine from idle so it can be tasked again. Two operators.",
    icon: Unlock,
    signatures: 2,
    weight: "recover",
  },
  {
    key: "terminate",
    label: "Terminate",
    gloss: "End the engine at once and for good. Its data and evidence are kept where they are. Two operators, and you must type the engine id.",
    icon: Skull,
    signatures: 2,
    weight: "critical",
  },
];

const ACTION_BY_KEY: Record<string, ActionSpec> = Object.fromEntries(
  ACTIONS.map((a) => [a.key, a]),
);

/**
 * Whether an action stops the engine: pause, stand-down, terminate. These are
 * never gated on a read (see the header). Resume and release put an engine
 * back to work, and stay gated on the control plane having said it is ready.
 */
function isStop(action: string): boolean {
  const spec = ACTION_BY_KEY[action];
  return spec !== undefined && spec.weight !== "recover";
}

/** Whether an action puts an engine back to work: resume, release. */
function isStart(action: string): boolean {
  return ACTION_BY_KEY[action]?.weight === "recover";
}

/* ---- a stop in force, in the control plane's own words ----------------- */
//
// Everything here is read from what the control plane said and drawn as text:
// React escapes every string, and none is ever set as markup. None of it is a
// control, and none of it is read by one: a stop is drafted and signed exactly
// as it was, whatever any of this says or fails to say.

/** A time as it is shown: the control plane's own, and this machine's reading of it beside it when it is one. */
function whenSaid(iso: string | null | undefined): string {
  if (!iso) return "not said by the control plane";
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : `${iso} (${at.toLocaleString()})`;
}

/** What alone lifts a stop in force: the control plane's `lifted_only_by`. Null is "nothing"; not said is said. */
function liftedOnlyBy(command: FailsafeCommand): string {
  if (command.liftedOnlyBy === undefined) return "not said by the control plane";
  return command.liftedOnlyBy === null ? "nothing" : `a ${actionLabel(command.liftedOnlyBy).toLowerCase()} drafted and signed after it`;
}

/** What ends a stop in force, where a cancel would have been offered. */
function whatEndsIt(command: FailsafeCommand): string {
  if (command.liftedOnlyBy === undefined) return "The control plane did not say what ends it.";
  return command.liftedOnlyBy === null
    ? "Nothing ends it."
    : `Only a ${actionLabel(command.liftedOnlyBy).toLowerCase()} drafted and signed after it ends it.`;
}

/**
 * The pill of a command: "In force" for a stop in force; "Lifted" for a stop a
 * start lifted, which the control plane no longer answers to its engine even
 * while it is still listed as ready; its status otherwise, as it always was.
 */
function pillLabel(command: FailsafeCommand): string {
  if (command.inForce === true) return "In force";
  if (command.inForce === null) return "May be in force";
  return command.liftedAt !== undefined ? "Lifted" : commandStatusLabel(command.status);
}

/** The pill's colour: as it always was, unless the control plane said the command is in force or lifted. */
function pillTone(command: FailsafeCommand): StatusTone {
  if (command.inForce !== undefined) return "review";
  return command.liftedAt !== undefined ? "neutral" : commandTone(command.status);
}

/**
 * A stop in force says so, first and plainly: since when, what alone lifts it,
 * and the control plane's own note. A stop a start lifted says which start,
 * and when. Nothing for any other command.
 */
function InForce({ command, testid }: { command: FailsafeCommand; testid: string }) {
  if (command.inForce === undefined) {
    if (command.liftedAt === undefined) return null;
    return (
      <div className="basis-full text-sm" data-testid={testid} data-lifted="true">
        <span className="font-medium">Lifted: no longer in force.</span>{" "}
        <span data-testid="text-lifted-by">
          Lifted by{" "}
          {command.liftedBy ? <>the start <span className="athena-mono">{command.liftedBy}</span></> : "a start this row does not name"}{" "}
          at {whenSaid(command.liftedAt)}.
        </span>
      </div>
    );
  }
  return (
    <div className="basis-full space-y-1 rounded-lg border border-sev-high/40 bg-sev-high/5 p-3 text-sm" data-testid={testid} data-in-force={String(command.inForce)}>
      <div className="font-semibold text-sev-high" data-testid="text-in-force">
        {command.inForce === true ? "In force" : "May be in force"}
      </div>
      {command.inForce === null && (
        <p>The control plane said whether this command is in force, but not readably: it is not read as not in force.</p>
      )}
      <p data-testid="text-in-force-since">Since: {whenSaid(command.readyAt)}</p>
      <p data-testid="text-lifted-only-by">Lifted only by: {liftedOnlyBy(command)}</p>
      {command.inForceNote && <p className="text-muted-foreground" data-testid="text-in-force-note">{command.inForceNote}</p>}
    </div>
  );
}

/** How many stops are back in force after a start was canceled. Null -- they could not be put back -- is never "none". */
function backInForceSaid(command: FailsafeCommand): string {
  const back = command.backInForce;
  if (back === null) return "The stops it had lifted could not be put back in force.";
  if (back === undefined || back === "unreadable") return "How many stops are back in force could not be read from the control plane's answer.";
  return `${back} ${back === 1 ? "stop is" : "stops are"} back in force.`;
}

/** What a write's toast adds when the control plane could not write audit rows of it: the command itself stands. */
function auditMissedSaid(command: { auditMissed?: number | null }): string {
  if (command.auditMissed === undefined) return "";
  return command.auditMissed === null
    ? " Audit rows of it are missing on the control plane (it did not say readably how many): the command itself stands."
    : ` ${command.auditMissed === 1 ? "1 audit row" : `${command.auditMissed} audit rows`} of it could not be written on the control plane: the command itself stands.`;
}

/** The control plane's own sentence on a refusal, when the server passed it on (server/routes.ts `controlPlaneSaid`). */
function controlPlaneSaid(error: unknown): { status: number; said: string } | null {
  if (!(error instanceof ApiError) || typeof error.body?.controlPlaneSaid !== "string") return null;
  const status = typeof error.body.controlPlaneStatus === "number" ? error.body.controlPlaneStatus : error.status;
  return { status, said: error.body.controlPlaneSaid };
}

/** How soon a failed status read is retried: seconds, not the next 30s poll. */
const STATUS_RETRY_MS = 3_000;

/**
 * The query keys this page reads, as the app's default query function turns
 * them into URLs (lib/queryClient.ts): a string after the path becomes a path
 * segment, an object becomes the query string.
 *
 * The engine state was keyed ["/api/failsafe/state", engineId], which the
 * default query function sent as GET /api/failsafe/state/athena-1 -- a path
 * the server does not serve (404). The server reads the engine from
 * ?engineId=, so in every build with an engine named the governor, the counts
 * and the in-flight list -- the only way a second operator reaches a
 * stand-down or a terminate to co-sign it -- never read. The prefix
 * ["/api/failsafe/state"] still matches both for invalidation.
 */
export const failsafeStateKey = (engineId: string) => ["/api/failsafe/state", { engineId }] as const;
/** GET /api/failsafe/starts: the resumes and releases in flight, when the state holds the stops alone. */
export const failsafeStartsKey = (engineId: string) => ["/api/failsafe/starts", { engineId }] as const;
/** GET /api/failsafe/commands/:uuid -- a path segment, as the server serves it. */
export const failsafeCommandKey = (uuid: string) => ["/api/failsafe/commands", uuid] as const;

function actionLabel(key: string): string {
  return ACTION_BY_KEY[key]?.label ?? key;
}

/* ---- status colour language ------------------------------------------- */

function commandTone(status: string): StatusTone {
  switch (status) {
    case "ready":
      return "approved";
    case "consumed":
      return "complete";
    case "awaiting_signatures":
      return "progress";
    default:
      return "neutral"; // expired, canceled
  }
}

function commandStatusLabel(status: string): string {
  switch (status) {
    case "awaiting_signatures":
      return "Awaiting signatures";
    case "ready":
      return "Ready for the engine";
    case "consumed":
      return "Consumed";
    case "expired":
      return "Expired";
    case "canceled":
      return "Canceled";
    default:
      return status;
  }
}

/** Whether the engine holds itself, as the read said it. Anything but a plain "held" or "not held" is not said. */
function holdOf(view: FailsafeStateView): "held" | "not_held" | "not_said" {
  const said = view.engineHold?.said;
  return said === "held" || said === "not_held" ? said : "not_said";
}

const HOLD_NOT_SAID = "The engine does not say whether it is holding.";

function engineStateTone(state: string | null): StatusTone {
  switch (state) {
    case "running":
      return "passed";
    case "paused":
      return "progress";
    case "stood_down":
      return "review";
    default:
      return "neutral"; // terminated, or unknown
  }
}

/* ---- small helpers ---------------------------------------------------- */

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="gap-2"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard denied (e.g. no https); the block is selectable anyway */
        }
      }}
      data-testid={`button-copy-${label}`}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : `Copy ${label}`}
    </Button>
  );
}

/* ---- the co-sign console for one command ------------------------------ */
//
// Reused for a command the operator just drafted AND for one picked out of the
// in-flight list (so a SECOND operator, in their own session, can add the
// second signature). It fetches the authoritative draft + signing bytes from
// the control plane, so the bytes shown are exactly what the CLI reproduces.

function CommandConsole({
  uuid,
  onClose,
}: {
  uuid: string;
  onClose: () => void;
}) {
  const { toast } = useToast();
  // The client the page is mounted on: the one this console's command is read
  // through, so an invalidation here reaches the query that reads it. The
  // module's app client is that client only when the page is mounted on it.
  const client = useQueryClient();
  const [keyId, setKeyId] = useState("");
  const [signature, setSignature] = useState("");
  // What the control plane said of the last cancel or signature here, kept on the dialog until it is closed:
  // a start canceled after it was made ready, a cancel it refused, a start it held back. Words only.
  const [canceled, setCanceled] = useState<FailsafeCommand | null>(null);
  const [refused, setRefused] = useState<{ status: number; said: string } | null>(null);
  const [held, setHeld] = useState<{ status: number; said: string } | null>(null);

  const commandQ = useQuery<DraftedCommand>({
    queryKey: failsafeCommandKey(uuid),
    // Poll while the command is still collecting signatures, so a second
    // operator's paste-back shows up here and a fill-up to `ready` is visible;
    // and while the read is failing, so it is read again without anyone asking.
    refetchInterval: (query) => {
      if (query.state.status === "error") return 3_000;
      const status = (query.state.data as DraftedCommand | undefined)?.command.status;
      return status === "awaiting_signatures" ? 3_000 : false;
    },
    // A command just drafted is seeded with the draft route's own answer (see
    // the page's draft.onSuccess). It is still read from the control plane on
    // opening, so what is shown is the authoritative command.
    refetchOnMount: "always",
  });
  // A poll that failed after one that succeeded leaves the last answer in the
  // cache. Its status and signer count are then a reading nobody has taken
  // since, so the error wins over it (see lib/loaded.ts).
  const command$ = loaded(commandQ);
  const data = command$.state === "ready" ? command$.data : undefined;
  // ...but a failed re-read must not take a STOP out of reach. The draft and
  // its signing bytes were fixed when the command was issued, so the last ones
  // read are still the ones to sign; the signature route checks the command
  // itself and refuses one that has expired, been canceled or filled up.
  const stale = command$.state === "error" ? commandQ.data : undefined;
  const relayStale =
    stale !== undefined && isStop(stale.command.action) && stale.command.status === "awaiting_signatures";

  const submit = useMutation({
    mutationFn: async () => {
      // The operator pastes the whole {"key_id","sig"} the CLI printed, or fills
      // the two fields. Accept either.
      let payload: { keyId: string; sig: string };
      const trimmed = signature.trim();
      if (trimmed.startsWith("{")) {
        const parsed = JSON.parse(trimmed) as { key_id?: string; sig?: string };
        if (!parsed.key_id || !parsed.sig) throw new Error("that JSON has no key_id/sig");
        payload = { keyId: parsed.key_id, sig: parsed.sig };
      } else {
        if (!keyId.trim() || !trimmed) throw new Error("paste the signer's key id and signature");
        payload = { keyId: keyId.trim(), sig: trimmed };
      }
      const response = await apiRequest("POST", `/api/failsafe/commands/${uuid}/signatures`, payload);
      return (await response.json()) as FailsafeCommand;
    },
    onSuccess: (command) => {
      setSignature("");
      setKeyId("");
      setHeld(null);
      client.invalidateQueries({ queryKey: failsafeCommandKey(uuid) });
      client.invalidateQueries({ queryKey: ["/api/failsafe/state"] });
      client.invalidateQueries({ queryKey: ["/api/failsafe/starts"] });
      client.invalidateQueries({ queryKey: ["/api/failsafe/audit"] });
      toast(
        command.status === "ready"
          ? { title: "Command ready", description: `The engine will verify and apply it on its next poll.${auditMissedSaid(command)}` }
          : {
            title: "Signature accepted",
            description: (command.requiredSignatures === null
              ? `${command.signers.length} signed; how many it needs is not known (the control plane did not say).`
              : `${command.signers.length} of ${command.requiredSignatures} signatures.`) + auditMissedSaid(command),
          },
      );
    },
    onError: (error: Error) => {
      toast({ title: "The signature was not accepted", description: error.message, variant: "destructive" });
      // A start the control plane held back (503): its own sentence stays on the dialog, with what to do. It is
      // not sent again from here: this mutation never retries, and nothing below submits for the operator.
      const said = controlPlaneSaid(error);
      const action = commandQ.data?.command.action ?? "";
      setHeld(said !== null && said.status === 503 && isStart(action) ? said : null);
    },
  });

  const cancel = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", `/api/failsafe/commands/${uuid}/cancel`, {});
      // The canceled command, as the control plane answered it; null when the answer was not one.
      return (await response.json().catch(() => null)) as FailsafeCommand | null;
    },
    onSuccess: (answer) => {
      client.invalidateQueries({ queryKey: ["/api/failsafe/state"] });
      client.invalidateQueries({ queryKey: ["/api/failsafe/starts"] });
      client.invalidateQueries({ queryKey: ["/api/failsafe/audit"] });
      toast({ title: "Command canceled" });
      setRefused(null);
      // A start that had been made ready: what became of the stops it had lifted stays on the dialog, in full,
      // until the operator closes it. Anything else closes as it always did.
      if (answer && typeof answer === "object" && (answer.backInForce !== undefined || answer.backInForceNote !== undefined)) {
        setCanceled(answer);
        return;
      }
      onClose();
    },
    onError: (error: Error) => {
      // The control plane's own refusal (409: a cancel never ends a stop in force) is said as it said it, in the
      // toast and on the dialog, where it stays; and the command is read again, so what it is now -- in force,
      // or lifted -- is what is shown. From a control plane that does not say one, the toast is as it always was.
      const said = controlPlaneSaid(error);
      toast({ title: "Could not cancel", description: said?.said ?? error.message, variant: "destructive" });
      setRefused(said);
      if (said !== null) client.invalidateQueries({ queryKey: failsafeCommandKey(uuid) });
    },
  });

  const notices = (canceled || refused || held) ? (
    <div className="space-y-3">
      {canceled && (
        <GlassCard ruling bodyClassName="space-y-1.5" data-testid="notice-start-canceled">
          <div className="font-medium">{actionLabel(canceled.action)} canceled</div>
          <p className="text-sm" data-testid="text-back-in-force" data-back={String(canceled.backInForce)}>
            {backInForceSaid(canceled)}
          </p>
          {(canceled.backInForceStops ?? []).length > 0 && (
            <p className="athena-mono break-all text-xs text-muted-foreground" data-testid="text-back-in-force-stops">
              {(canceled.backInForceStops ?? []).join(", ")}
            </p>
          )}
          {canceled.backInForceNote && (
            <p className="text-sm text-foreground/90" data-testid="text-back-in-force-note">{canceled.backInForceNote}</p>
          )}
        </GlassCard>
      )}
      {refused && (
        <GlassCard ruling bodyClassName="space-y-1.5" data-testid="notice-cancel-refused">
          <div className="font-medium">The control plane refused this cancel ({refused.status}). Nothing was canceled. It said:</div>
          <p className="text-sm text-foreground/90" data-testid="text-cancel-refused">{refused.said}</p>
        </GlassCard>
      )}
      {held && (
        <GlassCard ruling bodyClassName="space-y-1.5" data-testid="notice-start-held">
          <div className="font-medium">The control plane did not make this command ready ({held.status}). It said:</div>
          <p className="text-sm text-foreground/90" data-testid="text-start-held">{held.said}</p>
          <p className="text-sm text-muted-foreground" data-testid="text-start-sign-again">
            This console has not sent the signature again, and will not. To go on, sign it again and submit it.
          </p>
        </GlassCard>
      )}
    </div>
  ) : null;

  const unread = command$.state === "error" ? (
    <div className="space-y-4 py-2 text-center text-sm text-muted-foreground" data-testid="text-command-unread">
      <p>
        Could not read this command from the control plane: {command$.message}. Its status and signatures are
        not shown, because the last ones read may no longer be current.
        {relayStale &&
          " It is a stop, so signing and relaying stay available: the signature route checks the command itself" +
            " and says if it can no longer be signed."}
      </p>
      <div className="flex justify-center gap-3">
        <Button type="button" variant="outline" onClick={() => void commandQ.refetch()} data-testid="button-reread-command">
          Read it again
        </Button>
        {!relayStale && (
          <Button type="button" variant="outline" onClick={onClose} data-testid="button-close-console">
            Close
          </Button>
        )}
      </div>
    </div>
  ) : null;

  // Withdrawing a resume or a release keeps the engine stopped: one last read as a start still open keeps its Cancel,
  // and the control plane, which knows the command, decides.
  const cancelStale = stale !== undefined && isStart(stale.command.action) && ["awaiting_signatures", "ready"].includes(stale.command.status);
  if (command$.state === "error" && !relayStale) {
    return (
      <div className="space-y-4">
        {notices}
        {unread}
        {cancelStale && (
          <div className="text-center" data-testid="cancel-as-last-read">
            <p className="text-sm text-muted-foreground">Last read as a start that is not in force yet ({actionLabel(stale.command.action).toLowerCase()}). It can still be canceled.</p>
            <Button type="button" variant="outline" className="mt-2 gap-2" onClick={() => cancel.mutate()} data-testid="button-cancel-command">
              <Ban className="h-4 w-4" /> Cancel command
            </Button>
          </div>
        )}
      </div>
    );
  }
  const shown = data ?? (relayStale ? stale : undefined);
  if (!shown) {
    return notices ? (
      <div className="space-y-4">
        {notices}
        <div className="py-10 text-center text-sm text-muted-foreground">Loading the command…</div>
      </div>
    ) : (
      <div className="py-10 text-center text-sm text-muted-foreground">Loading the command…</div>
    );
  }

  const { command, draft, signingBytes } = shown;
  const spec = ACTION_BY_KEY[command.action];
  const signed = command.signers.length;
  const need = command.requiredSignatures;
  const open = command.status === "awaiting_signatures";
  const draftJson = JSON.stringify(draft, null, 2);
  const cli = `mythos-failsafe sign --key YOUR_KEY.key --key-id YOUR_KEY_ID --draft draft.json`;

  // Not for a stop in force (said first) nor one a start lifted: the engine is no longer answered it.
  const fullySigned = Boolean(data) && command.status === "ready" && command.inForce === undefined && command.liftedAt === undefined;

  // Three parts, so the dialog is never taller than the window (ui/dialog.tsx bounds it): what the command is
  // and how many have signed stays in view above, the buttons stay in view below, and only the steps between
  // them scroll. The dialog used to grow with its steps and was centred, so on a window about 800 px high its
  // title and the signature count were off-screen above, where no scroll reached them.
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5" data-testid="command-console">
      <div className="shrink-0 space-y-5" data-testid="command-console-head">
      {notices}
      {unread}
      {data && (
      <>
      {/* A stop in force says so first; a stop a start lifted says which, and when. */}
      <InForce command={command} testid={`in-force-${command.uuid}`} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {spec && (
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-border/60 bg-surface-1/60">
              <spec.icon className="h-5 w-5 text-gold" />
            </span>
          )}
          <div>
            <div className="font-serif text-xl">{actionLabel(command.action)}</div>
            <div className="athena-mono text-xs text-muted-foreground">
              {command.engineId} · {command.inForce === undefined ? timeLeft(command.expiresAt) : "in force whatever its window"}
            </div>
          </div>
        </div>
        <StatusPill tone={pillTone(command)}>{pillLabel(command)}</StatusPill>
      </div>

      {/* signer progress: an unknown count is said, never drawn as the signatures already given */}
      <div className="flex items-center gap-3" data-testid="text-signer-progress">
        <div className="flex gap-1.5">
          {Array.from({ length: need ?? signed }).map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-2.5 w-8 rounded-full",
                i < signed ? "bg-emerald-500/80" : "bg-surface-2 border border-border/60",
              )}
            />
          ))}
        </div>
        <span className="text-sm text-muted-foreground">
          {need === null
            ? `${signed} signed; how many operator signatures it needs is not known (the control plane did not say)`
            : `${signed} of ${need} operator ${need === 1 ? "signature" : "signatures"}`}
          {command.signers.length > 0 && (
            <span className="athena-mono ml-2 text-xs text-gold">({command.signers.join(", ")})</span>
          )}
        </span>
      </div>

      </>
      )}
      {!data && (
        <div className="font-serif text-xl" data-testid="text-command-stale-action">
          {actionLabel(command.action)}{" "}
          <span className="athena-mono text-xs text-muted-foreground">· {command.engineId}</span>
        </div>
      )}
      </div>

      {/* The one part that scrolls. With steps to sign it keeps a least height, so on a window too short for all
          three parts the dialog itself scrolls (ui/dialog.tsx) and nothing is out of reach. */}
      {(fullySigned || open) && (
      <div className={cn("flex-1 space-y-5 overflow-y-auto pr-1", open && "min-h-[8rem]")} data-testid="command-console-steps">
      {fullySigned && (
        <GlassCard ruling bodyClassName="flex items-start gap-3">
          <Radio className="mt-0.5 h-5 w-5 shrink-0 text-gold" />
          <p className="text-sm text-foreground/90">
            Fully signed. The engine will verify the signatures itself and apply this on its next poll.
            Nothing on this server can make it act sooner.
          </p>
        </GlassCard>
      )}

      {open && (
        <>
          <Divider className="my-1" />
          <div className="space-y-4">
            <div>
              <AthenaLabel>Step 1 — sign these exact bytes on your own machine</AthenaLabel>
              <p className="mt-1 text-sm text-muted-foreground">
                Your private key never enters this browser or the server. Save the draft below to{" "}
                <span className="athena-mono">draft.json</span> and sign it with the operator CLI.
              </p>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="athena-label">Draft to sign</span>
                <CopyButton text={draftJson} label="draft" />
              </div>
              <pre className="athena-mono max-h-56 overflow-auto rounded-lg border border-border/60 bg-surface-0/70 p-3 text-xs leading-relaxed">
                {draftJson}
              </pre>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="athena-label flex items-center gap-1.5">
                  <Terminal className="h-3.5 w-3.5" /> Command
                </span>
                <CopyButton text={cli} label="command" />
              </div>
              <pre className="athena-mono overflow-auto rounded-lg border border-border/60 bg-surface-0/70 p-3 text-xs">
                {cli}
              </pre>
              <p className="mt-1 text-xs text-muted-foreground">
                Signing bytes (for cross-checking):{" "}
                <span className="athena-mono break-all text-gold">{signingBytes}</span>
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <AthenaLabel>Step 2 — paste back what the CLI printed</AthenaLabel>
                <p className="mt-1 text-sm text-muted-foreground">
                  Paste the whole <span className="athena-mono">{`{"key_id": …, "sig": …}`}</span> object, or fill the
                  fields.{" "}
                  {need === null
                    ? "How many signatures it needs is not known: a second, different operator may need to repeat steps 1–2 with their own key."
                    : need > 1 && "A second, different operator must repeat steps 1–2 with their own key."}
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
                <div className="space-y-1.5">
                  <Label htmlFor="fs-key-id" className="text-xs">Key id (optional if pasting JSON)</Label>
                  <Input
                    id="fs-key-id"
                    value={keyId}
                    onChange={(e) => setKeyId(e.target.value)}
                    placeholder="alice"
                    className="athena-mono"
                    data-testid="input-signature-keyid"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fs-sig" className="text-xs">Signature</Label>
                  <Textarea
                    id="fs-sig"
                    value={signature}
                    onChange={(e) => setSignature(e.target.value)}
                    placeholder={`{"key_id": "alice", "sig": "…"}`}
                    className="athena-mono h-20"
                    data-testid="input-signature"
                  />
                </div>
              </div>
            </div>
          </div>
        </>
      )}
      </div>
      )}

      {/* Cancel, Close and Submit signature: in view whatever the window's height, never below a scroll. */}
      <div className="shrink-0 space-y-5" data-testid="command-console-actions">
      <Divider className="my-1" />
      <div className="flex flex-wrap justify-between gap-3">
        {data && command.inForce === true ? (
          // A cancel of a stop in force can only be refused: in its place, what ends it.
          <p className="max-w-sm text-sm text-muted-foreground" data-testid="text-no-cancel-in-force">
            A cancel never ends a stop in force, so none is offered here. {whatEndsIt(command)}
          </p>
        ) : open && data ? (
          <Button
            type="button"
            variant="ghost"
            className="gap-2 text-muted-foreground"
            onClick={() => cancel.mutate()}
            // Withdrawing a start is a stop: a request that hangs must not hold back the next press.
            disabled={cancel.isPending && !isStart(command.action)}
            data-testid="button-cancel-command"
          >
            <Ban className="h-4 w-4" /> Cancel command
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-3">
          <Button type="button" variant="outline" onClick={onClose} data-testid="button-close-console">
            Close
          </Button>
          {open && (
            <Button
              type="button"
              className="gap-2"
              onClick={() => submit.mutate()}
              // A stop's is never disabled: a request that hangs must not hold back the signature it waits for.
              disabled={submit.isPending && !isStop(command.action)}
              data-testid="button-submit-signature"
            >
              <KeyRound className="h-4 w-4" />
              {submit.isPending ? "Submitting…" : "Submit signature"}
            </Button>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}

/* ---- a command drafted with no id to open it by ------------------------ */
//
// The control plane drafted it, but its answer named no uuid (server/failsafe.ts
// draftCommand `unopenable`). It used to open an empty dialog: the draft to
// sign, its signing bytes and every way to act on it were hidden. Now it is
// shown with the reason it cannot be opened by its id, the draft to sign (the
// fields its signers sign are all here), and how to act on it: it is found by
// its nonce among the commands in flight -- the same command, with its id --
// and opened from there; until then, on the failsafe control plane.

/** The command in flight that a draft with no id is, found by its other identifiers: nonce, action and engine. */
function foundByNonce(drafted: DraftedCommand, inFlight: FailsafeCommand[]): FailsafeCommand | undefined {
  const nonce = drafted.draft.nonce || drafted.command.nonce;
  if (!nonce) return undefined;
  const action = drafted.draft.action || drafted.command.action;
  const engine = drafted.draft.engine_id || drafted.command.engineId;
  return inFlight.find((cmd) => cmd.uuid !== "" && cmd.nonce === nonce && cmd.action === action && cmd.engineId === engine);
}

function UnopenedDraft({
  drafted,
  inFlight,
  onOpen,
  onClose,
}: {
  drafted: DraftedCommand;
  inFlight: FailsafeCommand[];
  onOpen: (uuid: string) => void;
  onClose: () => void;
}) {
  const found = foundByNonce(drafted, inFlight);
  const nonce = drafted.draft.nonce || drafted.command.nonce;
  const action = drafted.draft.action || drafted.command.action;
  const engine = drafted.draft.engine_id || drafted.command.engineId;
  const draftJson = JSON.stringify(drafted.draft, null, 2);
  const why = drafted.unopenable ?? "the control plane's answer to the draft named no command id (uuid)";
  return (
    <div className="space-y-4" data-testid="unopened-draft">
      <div>
        <div className="font-serif text-xl">
          {actionLabel(action)}{" "}
          <span className="athena-mono text-xs text-muted-foreground">· {engine || "engine not named"}</span>
        </div>
        <p className="mt-1 text-sm text-amber-400" data-testid="text-unopened-why">
          Drafted, but it cannot be opened here by its id: {why}.
        </p>
      </div>
      {found ? (
        <GlassCard bodyClassName="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm" data-testid="text-unopened-found">
            Found among the commands in flight by its nonce <span className="athena-mono">{nonce}</span>: open it there
            to sign it, relay its signatures, or withdraw it.
          </p>
          <Button type="button" className="gap-2" onClick={() => onOpen(found.uuid)} data-testid="button-open-drafted">
            <KeyRound className="h-4 w-4" /> Open it
          </Button>
        </GlassCard>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="text-unopened-how">
          {nonce ? (
            <>
              How to act on it: sign the draft below now. This console looks for it by its nonce{" "}
              <span className="athena-mono">{nonce}</span> on every read of the commands in flight, and offers to open
              it here when it is listed; until then, find it on the failsafe control plane by that nonce to relay its
              signature or withdraw it.
            </>
          ) : (
            <>
              How to act on it: its answer named no nonce either, so it cannot be found here. Find it on the failsafe
              control plane (the newest {actionLabel(action).toLowerCase()} drafted for {engine || "this engine"}) to
              sign it, relay its signatures, or withdraw it.
            </>
          )}
        </p>
      )}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="athena-label">Draft to sign</span>
          <CopyButton text={draftJson} label="draft" />
        </div>
        <pre className="athena-mono max-h-56 overflow-auto rounded-lg border border-border/60 bg-surface-0/70 p-3 text-xs leading-relaxed" data-testid="text-unopened-draft-json">
          {draftJson}
        </pre>
        {drafted.signingBytes && (
          <p className="mt-1 text-xs text-muted-foreground">
            Signing bytes (for cross-checking):{" "}
            <span className="athena-mono break-all text-gold">{drafted.signingBytes}</span>
          </p>
        )}
      </div>
      <div className="flex justify-end">
        <Button type="button" variant="outline" onClick={onClose} data-testid="button-close-unopened">
          Close
        </Button>
      </div>
    </div>
  );
}

/* ---- the page --------------------------------------------------------- */

interface FailsafeProps {
  /**
   * False on the change-password screen: an account that must change its
   * password may send every stop from this console, and is refused the activity
   * history (not a stop), so it is not read there.
   */
  showActivity?: boolean;
}

/** The failsafe console page, as the app's route mounts it. */
/** What a held engine waits for, each condition with the engine's own reason. */
function HoldReasons({ hold }: { hold: NonNullable<FailsafeStateView["engineHold"]> }) {
  const waiting = Array.isArray(hold.waiting) ? hold.waiting : [];
  return (
    <div className="mt-1.5 text-xs text-muted-foreground" data-testid="governor-hold">
      <p>The engine holds itself and takes no work, whatever its state reads.</p>
      {waiting.length === 0 ? <p>It gave no reason.</p> : (
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {waiting.map(({ condition, why }, index) => <li key={index}>{condition}: {why ?? "no reason that could be read"}</li>)}
          {hold.more !== undefined && <li>{hold.more} more, not shown</li>}
        </ul>
      )}
    </div>
  );
}

/**
 * The engine governor's cell: not read; not current (a read past its bound,
 * with what it was last read as and its age); held, first and with the engine's
 * reasons, whatever its state reads; the state, with its age in the tooltip; or
 * not reported. Where the engine does not say whether it is holding, that is
 * said beside the state, and no state is drawn as a good one. It owns the clock (useNow), so the second-by-second
 * re-render is this cell's alone, not the whole console's. Display only:
 * nothing is gated on the clock.
 */
function GovernorCell({ state, unread, readAt }: { state: FailsafeStateView | undefined; unread: string; readAt: number }) {
  const now = useNow();
  const age = readingAgeOf(readAt, now, STALE_AFTER_MS.failsafeState);
  return (
    <>
      {!state ? (
        <div>
          <StatusPill tone="neutral">Not read</StatusPill>
          <p className="mt-1.5 text-xs text-muted-foreground">{unread}</p>
        </div>
      ) : !isCurrent(age) ? (
        // A read that hangs keeps its last answer: past its bound it is not the governor now.
        <div>
          <StatusPill tone="neutral">Not current</StatusPill>
          <p className="mt-1.5 text-xs text-muted-foreground" data-testid="text-governor-last">
            last read as {holdOf(state) === "held" ? "held, its state " : ""}
            {state.engineStateAvailable ? (state.engineState ?? "unknown") : "not reported"};{" "}
            <ReadingAge readAt={readAt} staleAfterMs={STALE_AFTER_MS.failsafeState} now={now} testId="text-governor-read-age" />
          </p>
        </div>
      ) : holdOf(state) === "held" ? (
        <div title={readingAgeWords(readAt, age, STALE_AFTER_MS.failsafeState)} data-testid="text-governor-read-age" data-reading="current">
          <StatusPill tone="review">Held</StatusPill>
          <HoldReasons hold={state.engineHold!} />
          <p className="mt-1 text-xs text-muted-foreground">
            {state.engineStateAvailable ? `Its state reads ${state.engineState ?? "unknown"}.` : "Its state is not reported."}
          </p>
        </div>
      ) : state.engineStateAvailable ? (
        // Current: its age rides in the tooltip and accessible description; past its bound it is said above.
        <span
          className="inline-flex"
          title={readingAgeWords(readAt, age, STALE_AFTER_MS.failsafeState)}
          data-testid="text-governor-read-age"
          data-reading="current"
        >
          <span>
            <StatusPill tone={holdOf(state) === "not_held" ? engineStateTone(state.engineState) : "neutral"}>{state.engineState ?? "unknown"}</StatusPill>
            {holdOf(state) === "not_said" && <span className="mt-1.5 block text-xs text-muted-foreground" data-testid="governor-hold-not-said">{HOLD_NOT_SAID}</span>}
          </span>
        </span>
      ) : (
        <div>
          <StatusPill tone="neutral">Not reported</StatusPill>
          <p className="mt-1.5 text-xs text-muted-foreground">
            The engine does not yet publish its live governor state.
          </p>
          {holdOf(state) === "not_said" && <p className="mt-1 text-xs text-muted-foreground" data-testid="governor-hold-not-said">{HOLD_NOT_SAID}</p>}
        </div>
      )}
    </>
  );
}

export default function Failsafe() {
  return <FailsafeConsole />;
}

/** The console itself, as the page and the change-password screen mount it. */
export function FailsafeConsole({ showActivity = true }: FailsafeProps) {
  const { toast } = useToast();
  // The client the page is mounted on and reads through: what it seeds and
  // invalidates reaches the queries it draws.
  const pageClient = useQueryClient();
  const [engineId, setEngineId] = useState("");
  const [engineIdTouched, setEngineIdTouched] = useState(false);

  // The action the operator is about to draft (confirmation stage).
  const [pending, setPending] = useState<ActionSpec | null>(null);
  const [reason, setReason] = useState("");
  const [typedId, setTypedId] = useState("");

  // The command whose console is open.
  const [openUuid, setOpenUuid] = useState<string | null>(null);
  // A command drafted with no id to open it by: shown, never hidden (UnopenedDraft).
  const [unopened, setUnopened] = useState<DraftedCommand | null>(null);

  // Every source on this console is polled, and React Query keeps the last
  // answer after a poll fails. Read raw, that answer went on rendering as the
  // current one: the governor said "running" and the counts held while every
  // read of the engine state was failing. So each is SHOWN through loaded(),
  // where an error wins over data it has since failed to refresh, and nothing
  // is shown from a status or state that is not in hand.
  //
  // What an operator can DO is another matter. For a while a failed status
  // poll also took the controls away: one network blip disabled pause,
  // stand-down and terminate, killed an armed confirmation, and hid the
  // stand-down a second operator had to sign -- for up to 30 seconds after
  // the control plane was back. A stop is never gated on a read now (see the
  // header); a failed status is re-read within seconds; and only resume and
  // release wait on a status read that answered, now, that the control plane
  // is ready.
  const statusQ = useQuery<FailsafeStatus>({
    queryKey: ["/api/failsafe/status"],
    refetchInterval: (query) => (query.state.status === "error" ? STATUS_RETRY_MS : 30_000),
  });
  const status$ = loaded(statusQ);
  const status = status$.state === "ready" ? status$.data : undefined;
  const statusFailed = status$.state === "error";
  const statusError = status$.state === "error" ? status$.message : "";
  /** The last status that answered, even if a later read failed: for the engine id only, never for showing. */
  const lastStatus = statusQ.data;

  // Default the engine id from the deployment, once, until the operator types.
  // From the last status that answered: an input's value is not a reading, and
  // losing it on a failed poll would take the stop's target away.
  const effectiveEngineId = engineIdTouched ? engineId : engineId || lastStatus?.defaultEngineId || "";
  const engineNamed = effectiveEngineId.trim().length > 0;

  /**
   * Whether the status in hand NOW says the control plane is usable: what the
   * page shows, and what resume and release wait on. They waited on the last
   * status that ever answered, so while every status read was failing -- the
   * page saying "Could not read the failsafe status" -- an engine could still
   * be put back to work from here. Putting one back to work waits for a
   * current read; a stop never does.
   */
  const canOperate = status?.configured === true && status?.authorized === true;
  /** Whether an action may be drafted and confirmed. A stop, whenever an engine is named. */
  const operable = (action: string) => engineNamed && (isStop(action) || canOperate);
  const stateReadable = canOperate && engineNamed;

  // Read unless a status that answered said there is nothing to read. A status
  // that failed, or has not answered, does not stop the state being read: the
  // in-flight commands it lists are how a second operator reaches a stop.
  const stateQ = useQuery<FailsafeStateView>({
    queryKey: failsafeStateKey(effectiveEngineId),
    enabled: engineNamed && (status === undefined || canOperate),
    refetchInterval: 5_000,
  });
  const state$ = loaded(stateQ);
  // Shown only while the status and the state are both in hand: a state read
  // under a status nobody can read now is not shown as current.
  //
  // A state read with the service token holds the stops alone. The resumes and
  // releases, which a second operator signs too, are then a read of their own
  // (GET /api/failsafe/starts): slow or failing, it holds back no stop here.
  const startsApart = stateQ.data?.startsApart === true;
  const startsQ = useQuery<FailsafeStarts>({
    queryKey: failsafeStartsKey(effectiveEngineId),
    enabled: engineNamed && startsApart,
    refetchInterval: 5_000,
  });
  const starts$ = loaded(startsQ);
  const starts = starts$.state === "ready" ? starts$.data : undefined;
  const state = useMemo(
    () => (stateReadable && state$.state === "ready" ? withStarts(state$.data, starts) : undefined),
    [stateReadable, state$.state, stateQ.data, starts],
  );
  const stateFailed = stateReadable && state$.state === "error";
  // The commands the last state read listed as in flight, kept reachable while
  // that read is not shown as current. Each one's console reads it afresh.
  const lastRead = !state && stateQ.data ? withStarts(stateQ.data, startsQ.data) : undefined;
  const lastInFlight = lastRead ? [...lastRead.awaitingSignatures, ...lastRead.ready] : [];

  // The command counts and the governor state come from the engine's state
  // read. Until it has answered -- the control plane not ready, no engine
  // named, still loading, or failed -- they are unknown, not zero.
  const stateCount = (read: (view: FailsafeStateView) => number | string) =>
    state ? read(state) : stateFailed || !canOperate || !engineNamed ? "—" : "…";
  /** Whether rows of the in-flight lists could not be read: then there is never "none in flight". */
  const inFlightUnread = state !== undefined && (unreadableIn(state, "awaitingSignatures") > 0 || unreadableIn(state, "ready") > 0 ||
    unreadableIn(state, "tooLarge") > 0 || tooLargeIn(state) > 0);
  /** Whether the in-flight lists may not be all there is (the control plane cut them, or did not say): never "none in flight". */
  const inFlightPartial = state !== undefined && maybePartial(state);
  const stateUnread = stateFailed
    ? `Could not read the engine state: ${state$.state === "error" ? state$.message : ""}`
    : statusFailed
      ? "Not read: the failsafe status could not be read."
      : !canOperate
        ? "Not read: the failsafe control plane is not ready."
        : !engineNamed
          ? "Not read: name a target engine."
          : "Reading the engine state…";

  const draft = useMutation({
    mutationFn: async (spec: ActionSpec) => {
      const response = await apiRequest("POST", "/api/failsafe/commands", {
        action: spec.key,
        engineId: effectiveEngineId,
        reason: reason.trim(),
      });
      return (await response.json()) as DraftedCommand;
    },
    onSuccess: (drafted) => {
      setPending(null);
      setReason("");
      setTypedId("");
      pageClient.invalidateQueries({ queryKey: ["/api/failsafe/state"] });
      pageClient.invalidateQueries({ queryKey: ["/api/failsafe/starts"] });
      pageClient.invalidateQueries({ queryKey: ["/api/failsafe/audit"] });
      // The draft route answered with the whole command -- the draft to sign
      // and its signing bytes -- and the console used to throw that away and
      // read it again. When that first read failed there was nothing to sign
      // and no Submit: a stop just drafted could not be relayed from here.
      // Seeded, a failed first read leaves the drafted stop signable (the
      // console's stale-stop path); the read still decides what is shown.
      if (!drafted.command.uuid) {
        // Drafted with no id: opening it by "" showed an empty dialog, the draft hidden. Shown, and why.
        setUnopened(drafted);
        toast({ title: "Command drafted", description: "It cannot be opened here by its id: see why, and how to act on it." });
        return;
      }
      pageClient.setQueryData(failsafeCommandKey(drafted.command.uuid), drafted);
      setOpenUuid(drafted.command.uuid);
      toast({ title: "Command drafted", description: `Sign it out of band, then paste the signature back.${auditMissedSaid(drafted.command)}` });
    },
    onError: (error: Error) => {
      toast({ title: "Could not draft the command", description: error.message, variant: "destructive" });
    },
  });

  const inFlight = useMemo(() => {
    if (!state) return [] as FailsafeCommand[];
    // awaiting first (they need action), then ready (waiting on the engine).
    return [...state.awaitingSignatures, ...state.ready];
  }, [state]);

  const terminateArmed =
    pending?.key === "terminate" ? typedId.trim() === effectiveEngineId.trim() && effectiveEngineId.length > 0 : true;

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-6 md:px-8">
      <PageHero
        title="Failsafe"
        subtitle="Pause, stand down, or terminate a Mythos engine — guarded actions, signed out of band, verified by the engine itself."
        background="storm"
        verbs={["Pause", "Stand down", "Terminate", "Verify"]}
        signoff={{ gold: ["Human", "Authority"], muted: "Over the machine" }}
      />
      <Divider variant="laurel" className="mt-5" />

      {/* configuration / reachability banner */}
      {!canOperate && (
        <GlassCard className="mt-5" bodyClassName="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-sev-high" />
          <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
            <div className="font-medium">
              {statusFailed
                ? "The failsafe status could not be read"
                : status
                  ? "The failsafe control plane is not ready"
                  : "Checking the failsafe control plane"}
            </div>
            <p className="text-sm text-muted-foreground" data-testid="text-failsafe-status">
              {statusFailed
                ? `Could not read the failsafe status: ${statusError}. Reading it again in a few seconds.`
                : status?.detail ?? "Checking the control plane…"}
            </p>
            <p className="text-sm text-muted-foreground" data-testid="text-stops-stay-live">
              Pause, stand-down and terminate stay available whatever this says: drafting or signing one asks the
              control plane itself, which says if it refuses, and the engine verifies every signature before it acts.
            </p>
          </div>
        </GlassCard>
      )}

      {/* live state header */}
      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <GlassCard bodyClassName="space-y-2">
          <span className="athena-label">Engine governor</span>
          {/* Its own component, which owns the clock: only this cell re-renders every second. */}
          <GovernorCell state={state} unread={stateUnread} readAt={servedReadTime(stateQ.data, stateQ.dataUpdatedAt)} />
        </GlassCard>
        <StatCard
          label="Awaiting signatures"
          value={stateCount((view) => listFigure(view, "awaitingSignatures"))}
          sublabel={listUnread(state, "awaitingSignatures")}
          icon={KeyRound}
          layout="tile"
        />
        <StatCard
          label="Ready for engine"
          value={stateCount((view) => listFigure(view, "ready"))}
          sublabel={listUnread(state, "ready")}
          icon={Radio}
          layout="tile"
        />
        <GlassCard bodyClassName="space-y-2">
          <span className="athena-label">Target engine</span>
          <Input
            value={effectiveEngineId}
            onChange={(e) => {
              setEngineId(e.target.value);
              setEngineIdTouched(true);
            }}
            placeholder="athena-1"
            className="athena-mono"
            data-testid="input-engine-id"
          />
        </GlassCard>
      </div>

      {/* the controls */}
      <div className="mt-6">
        <AthenaLabel>Controls</AthenaLabel>
        <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {ACTIONS.map((spec) => (
            <GlassCard
              key={spec.key}
              className={cn(
                spec.weight === "critical" && "border-sev-critical/40",
              )}
              bodyClassName="flex h-full flex-col gap-3"
            >
              <div className="flex items-center gap-3">
                <span
                  className={cn(
                    "flex h-11 w-11 items-center justify-center rounded-full border",
                    spec.weight === "critical"
                      ? "border-sev-critical/50 bg-sev-critical/10 text-sev-critical"
                      : spec.weight === "danger"
                        ? "border-sev-high/40 bg-sev-high/10 text-sev-high"
                        : "border-border/60 bg-surface-1/60 text-muted-foreground",
                  )}
                >
                  <spec.icon className="h-5 w-5" />
                </span>
                <div>
                  <div className="font-serif text-lg leading-tight">{spec.label}</div>
                  <div className="text-xs text-muted-foreground">
                    {spec.signatures === 1 ? "One operator" : "Two operators"}
                  </div>
                </div>
              </div>
              <p className="flex-1 text-sm text-muted-foreground">{spec.gloss}</p>
              <Button
                type="button"
                variant={spec.weight === "recover" ? "outline" : "default"}
                className={cn(
                  "w-full gap-2",
                  spec.weight === "critical" && "bg-sev-critical text-background hover:bg-sev-critical hover:brightness-110",
                )}
                disabled={!operable(spec.key)}
                onClick={() => {
                  setReason("");
                  setTypedId("");
                  setPending(spec);
                }}
                data-testid={`button-draft-${spec.key}`}
              >
                <spec.icon className="h-4 w-4" />
                Draft {spec.label.toLowerCase()}
              </Button>
            </GlassCard>
          ))}
        </div>
        {/* A link and nothing more: this page reads nothing of Achilles, and no control here waits for it. */}
        <p className="mt-3 text-[12px] text-muted-foreground">
          A pause, stand-down or terminate cancels every approval granted before it.{" "}
          <Link href="/authority/reapprovals" className="text-primary underline-offset-2 hover:underline" data-testid="link-reapprovals">
            Achilles&apos; own console lists them
          </Link>
          , for their approvers to sign again.
        </p>
      </div>

      {/* in-flight commands */}
      <div className="mt-8">
        <AthenaLabel>Commands in flight</AthenaLabel>
        <div className="mt-3 space-y-3">
          {/* "None in flight" only about a state read that answered. */}
          {!state ? (
            <GlassCard bodyClassName="py-8 text-center text-sm text-muted-foreground" data-testid="text-inflight-unread">
              {stateUnread}
              {lastInFlight.length > 0 &&
                " The commands the last state read listed are below, so a stop still waiting for a second" +
                  " signature stays within reach; each one's current status is read when it is opened."}
            </GlassCard>
          ) : inFlight.length === 0 && !inFlightUnread && !inFlightPartial && state.planeUnreadable === undefined && (
            <GlassCard bodyClassName="py-8 text-center text-sm text-muted-foreground">
              {state.startsUnread
                ? "No pause, stand-down or terminate is awaiting signatures or waiting on the engine."
                : "No commands awaiting signatures or waiting on the engine."}
            </GlassCard>
          )}
          {/* The resumes and releases are a read of their own under the service token: not in hand, it is said. */}
          {state?.startsUnread && (
            <p className={cn("text-[12px]", starts$.state === "loading" ? "text-muted-foreground" : "text-amber-400")} data-testid="text-starts-unread">
              {starts$.state === "error"
                ? `The resumes and releases in flight could not be read: ${starts$.message}. No stop waits for that read.`
                : starts$.state === "loading"
                  ? "Reading the resumes and releases in flight…"
                  : "The control plane did not give the resumes and releases in flight whole: one may be missing here."}
            </p>
          )}
          {/* A list the control plane cut at its page, or did not say is whole: said, never shown as whole. */}
          {state && state.more !== undefined && (
            <p className="text-[12px] text-amber-400" data-testid="text-inflight-more" data-more={String(state.more)}>
              {state.more === true
                ? "More commands are in flight than the control plane listed: it left some out past its page (its row or" +
                  " byte limit), so this list is not all of them. A stop awaiting a signature may be among those left out:" +
                  " find it on the failsafe control plane to sign it."
                : "The control plane did not say whether this list is all the commands in flight, so it may not be. A stop" +
                  " awaiting a signature may be missing from it: check the failsafe control plane."}
            </p>
          )}
          {/* Its pages were followed, but not to the end: how far, and why, so the cut above is never a mystery. */}
          {state && state.pages?.unfinished !== undefined && (
            <p className="text-[12px] text-amber-400" data-testid="text-inflight-pages" data-read={state.pages.read}>
              Read {state.pages.read === 1 ? "1 page" : `${state.pages.read} pages`} of the control plane's list, then stopped
              before its last: {state.pages.unfinished}.
            </p>
          )}
          {/* A command the control plane passed over as too large for any page: said by its id, never dropped. */}
          {state && (state.tooLarge ?? []).map((id, index) => (
            <p key={`${id}-${index}`} className="text-[12px] text-amber-400" data-testid="too-large-command" data-id={id}>
              A command too large to read: <span className="athena-mono">{id || "(the control plane gave no id)"}</span>. Open it
              on the failsafe control plane.
            </p>
          ))}
          {/* Rows of the state the server could not read: said, never read as none. */}
          {state && <UnreadableLists from={inFlightUnreadable(state)} />}
          {/* An unreadable row that may be a stop cannot be opened here: said, so its signature is sought where it can be given. */}
          {state && IN_FLIGHT_COUNTS.filter((list) => possibleStopsIn(state, list) > 0).map((list) => (
            <p key={list} className="text-[12px] text-amber-400" data-testid="possible-stops" data-list={list} data-count={possibleStopsIn(state, list)}>
              {possibleStopsIn(state, list) === 1 ? "1 of them" : `${possibleStopsIn(state, list)} of them`}{" "}
              ({list === "ready" ? "ready" : list === "tooLarge" ? "too large to read" : "awaiting signatures"})
              {" "}may be a stop: it cannot be opened here, so find it on the failsafe control plane to sign it.
            </p>
          ))}
          {/* The control plane could not read rows on this read: a banner on the read that said so. */}
          {state && state.planeUnreadable !== undefined && (
            // The count rides on the wrapper: GlassCard forwards only its data-testid.
            <div data-testid="banner-plane-unreadable" data-count={String(state.planeUnreadable)}>
            <GlassCard className="border-sev-high/40" bodyClassName="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-sev-high" />
              <p className="text-sm">
                {state.planeUnreadable === null
                  ? "The control plane said it could not read command rows on this read, but not readably how many."
                  : `The control plane could not read ${state.planeUnreadable === 1 ? "1 command row" : `${state.planeUnreadable} command rows`} on this read.`}{" "}
                A row it cannot read is not served to its engine, and may be a stop. Each one it named is listed below as
                unreadable. A new stop can be drafted above whatever this says.
              </p>
            </GlassCard>
            </div>
          )}
          {/* Audit rows of stops the control plane could not write: said; the stops themselves stand. */}
          {state && state.auditMissed !== undefined && (
            <div data-testid="banner-audit-missed" data-count={String(state.auditMissed)}>
            <GlassCard className="border-sev-high/40" bodyClassName="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-sev-high" />
              <p className="text-sm">
                {state.auditMissed === null
                  ? "Audit rows of failsafe stops are missing on the control plane: it said so, but not readably how many."
                  : `${state.auditMissed === 1 ? "1 audit row" : `${state.auditMissed} audit rows`} of failsafe stops ${state.auditMissed === 1 ? "is" : "are"} missing on the control plane: it could not write ${state.auditMissed === 1 ? "it" : "them"}.`}{" "}
                The stops themselves stand. The count is the control plane's since its process last started; its error log
                names each missing row.
              </p>
            </GlassCard>
            </div>
          )}
          {/* A row the control plane itself could not read: listed as unreadable with its why, never as a command. */}
          {state && (state.unreadableCommands ?? []).filter((row) => row.list !== "recent").map((row, index) => (
            <div key={`${row.uuid ?? "no-id"}-${index}`} data-testid="unreadable-command" data-uuid={row.uuid ?? ""} data-list={row.list}>
            <GlassCard className="border-amber-400/40" bodyClassName="space-y-1">
              <div className="font-medium text-amber-400">
                Unreadable command: {row.action ? actionLabel(row.action) : "action not readable"}{" "}
                <span className="athena-mono text-xs text-muted-foreground">· {row.engineId ?? "engine not readable"}</span>
              </div>
              <div className="athena-mono text-xs text-muted-foreground">
                id {row.uuid ?? "not readable"} · {row.status ? `stored status ${row.status}` : "status not readable"} ·
                listed under {row.list === "ready" ? "ready" : "awaiting signatures"}
              </div>
              <p className="text-sm" data-testid="text-unreadable-why">{row.why ?? "The control plane gave no reason."}</p>
              <p className="text-xs text-muted-foreground">
                It cannot be opened or signed here.
                {!(row.action !== null && isStart(row.action)) && " It may be a stop: a new stop can be drafted above whatever this says."}
              </p>
            </GlassCard>
            </div>
          ))}
          {inFlight.map((cmd) => (
            <GlassCard key={cmd.uuid} bodyClassName="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-surface-1/60">
                  {(() => {
                    const Icon = ACTION_BY_KEY[cmd.action]?.icon ?? ShieldAlert;
                    return <Icon className="h-4 w-4 text-gold" />;
                  })()}
                </span>
                <div>
                  <div className="font-medium">
                    {cmd.inForce !== undefined && (
                      <span className="mr-2 font-semibold text-sev-high" data-testid={`text-row-in-force-${cmd.uuid}`}>
                        {cmd.inForce === true ? "In force" : "May be in force"}
                      </span>
                    )}
                    {actionLabel(cmd.action)}{" "}
                    <span className="athena-mono text-xs text-muted-foreground">· {cmd.engineId}</span>
                  </div>
                  <div className="athena-mono text-xs text-muted-foreground">
                    {cmd.signers.length}/{needOf(cmd)} signed · {cmd.inForce === undefined ? timeLeft(cmd.expiresAt) : "in force whatever its window"}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <StatusPill tone={pillTone(cmd)}>{pillLabel(cmd)}</StatusPill>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setOpenUuid(cmd.uuid)}
                  data-testid={`button-open-${cmd.uuid}`}
                >
                  {cmd.status === "awaiting_signatures" ? "Sign / relay" : "View"}
                </Button>
              </div>
              <InForce command={cmd} testid={`row-in-force-${cmd.uuid}`} />
            </GlassCard>
          ))}
          {lastInFlight.map((cmd) => (
            <GlassCard
              key={cmd.uuid}
              bodyClassName="flex flex-wrap items-center justify-between gap-3"
              data-testid={`inflight-last-read-${cmd.uuid}`}
            >
              <div>
                <div className="font-medium">
                  {actionLabel(cmd.action)}{" "}
                  <span className="athena-mono text-xs text-muted-foreground">· {cmd.engineId}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  Last read as {pillLabel(cmd).toLowerCase()}. Not a current reading.
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOpenUuid(cmd.uuid)}
                data-testid={`button-open-${cmd.uuid}`}
              >
                {cmd.status === "awaiting_signatures" ? "Sign / relay" : "View"}
              </Button>
            </GlassCard>
          ))}
        </div>
      </div>

      <FailsafeTrail canOperate={canOperate} showActivity={showActivity} />

      {/* ---- draft confirmation ---- */}
      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent
          className={cn(pending?.weight === "critical" && "border-sev-critical/50")}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              {pending && <pending.icon className="h-5 w-5" />}
              {pending ? `Draft: ${pending.label}` : ""}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 pt-1">
                <p>{pending?.gloss}</p>
                <p className="text-sm">
                  Target engine: <span className="athena-mono text-foreground">{effectiveEngineId || "—"}</span>.{" "}
                  {pending && pending.signatures > 1 && (
                    <span>This needs {pending.signatures} distinct operator signatures.</span>
                  )}
                </p>
                {pending?.weight === "critical" && (
                  <div className="rounded-lg border border-sev-critical/40 bg-sev-critical/5 p-3 text-sm text-foreground/90">
                    Terminate <strong>cannot be undone</strong>: it ends this engine for good, and no resume or
                    release brings it back. It deletes nothing: the engine's data and evidence stay on its machine.
                    Wiping them is a separate step, done there once a custodian elsewhere holds a sealed copy, and it needs
                    two operators' signatures of its own. Type the engine id to confirm.
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="fs-reason" className="text-xs">Reason (recorded in the audit trail)</Label>
              <Textarea
                id="fs-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Why this engine must be stopped"
                className="h-20"
                data-testid="input-reason"
              />
            </div>
            {pending?.weight === "critical" && (
              <div className="space-y-1.5">
                <Label htmlFor="fs-typed-id" className="text-xs">
                  Type the engine id (<span className="athena-mono">{effectiveEngineId}</span>) to confirm
                </Label>
                <Input
                  id="fs-typed-id"
                  value={typedId}
                  onChange={(e) => setTypedId(e.target.value)}
                  placeholder={effectiveEngineId}
                  className="athena-mono"
                  data-testid="input-typed-id"
                />
              </div>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-draft">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={cn(pending?.weight === "critical" && "bg-sev-critical text-background hover:bg-sev-critical hover:brightness-110")}
              disabled={!pending || !operable(pending.key) || !terminateArmed || (draft.isPending && !isStop(pending.key))}
              onClick={(e) => {
                // Keep the dialog logic ours; only fire when armed. A stop is
                // not held back by a status read: the draft route decides.
                if (!pending || !terminateArmed || !operable(pending.key)) {
                  e.preventDefault();
                  return;
                }
                draft.mutate(pending);
              }}
              data-testid="button-confirm-draft"
            >
              {draft.isPending ? "Drafting…" : `Draft ${pending?.label.toLowerCase() ?? ""}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ---- command console ---- */}
      <Dialog open={openUuid !== null} onOpenChange={(open) => !open && setOpenUuid(null)}>
        {/* A column, so the console's steps are the part that scrolls and the title stays in view (CommandConsole). */}
        <DialogContent className="flex max-w-2xl flex-col" data-testid="dialog-failsafe-command">
          <DialogHeader className="shrink-0">
            <DialogTitle>Failsafe command</DialogTitle>
            <DialogDescription>
              Sign out of band and relay the signatures. The engine verifies every command itself.
            </DialogDescription>
          </DialogHeader>
          {openUuid && <CommandConsole uuid={openUuid} onClose={() => setOpenUuid(null)} />}
        </DialogContent>
      </Dialog>

      {/* ---- a command drafted with no id ---- */}
      <Dialog open={unopened !== null} onOpenChange={(open) => !open && setUnopened(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Failsafe command drafted</DialogTitle>
            <DialogDescription>
              The control plane drafted it, but named no id to open it by here.
            </DialogDescription>
          </DialogHeader>
          {unopened && (
            <UnopenedDraft
              drafted={unopened}
              inFlight={[...inFlight, ...lastInFlight]}
              onOpen={(uuid) => {
                setUnopened(null);
                setOpenUuid(uuid);
              }}
              onClose={() => setUnopened(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
