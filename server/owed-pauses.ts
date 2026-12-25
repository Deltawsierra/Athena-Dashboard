/**
 * A deployment's pause that Athena-Backend could not save yet, sent again until
 * an answer says it is in force.
 *
 * The backend waits two seconds at most for a deployment's row. Where another
 * transaction holds it, it saves nothing and answers 503 with `Retry-After`:
 * `code: "pause_owed"`, `paused: false`, `owed: true` (athena-backend
 * assurance/views.py `_pause_owed`), and says to send the pause again. That is
 * not left to the person who pressed it. This sends it, at once and then at the
 * interval the backend gave, for as long as this process lives, and says where it
 * stands to every page of the console (GET /api/assurance/owed-pauses,
 * client/src/components/OwedPauses.tsx).
 *
 * Owed until one of four things:
 *   - an answer says the deployment is paused: the pause was saved;
 *   - an answer says something else is in force, though the pause was taken: said
 *     as that, never as paused;
 *   - the backend refuses it (no such deployment, not this credential's to pause):
 *     sending it again would be refused again;
 *   - a person lifts the pause.
 * An answer that did not come, or that says none of these, ends nothing: a pause
 * sent twice is one pause.
 *
 * SAFETY: a pause sent again waits behind nothing. Each goes on a connection of
 * its own, as every stop does (server/control-plane.ts sendStop), each deployment
 * has its own keeper, and one not answered within `answerMs` holds back no other
 * and not the next send of its own. Nothing here is awaited by a request: the
 * press is answered as soon as the backend has answered it, and a press made
 * while one is owed is sent at once like any other.
 *
 * In memory: a console that stops, stops sending. The press is in the activity
 * log either way.
 */

/** The backend's answer to a pause it did not save. */
export interface PauseOwed {
  ok: false;
  owed: true;
  status: 503;
  detail: string;
  /** The decision in force meanwhile, as the backend said it. */
  decision: string | null;
  /** How long it asked to wait before the pause is sent again; null when it named no time. */
  retryAfterMs: number | null;
}

/** What one send of the pause came to (server/assurance.ts recomputeDecision). It rejects when no answer came. */
export type PauseAnswer =
  | { ok: true; decision: string | null; decisionLabel: string }
  | { ok: false; status: number; detail: string }
  | PauseOwed;

export interface OwedPauseView {
  deploymentUuid: string;
  /** `owed`: not paused, being sent. Each other is an end, by the answer that made it one. */
  state: "owed" | "paused" | "not_in_force" | "refused" | "lifted";
  /** When it was first pressed, and how often since. */
  firstPressedAt: string;
  presses: number;
  /** How often it was sent, the first press's own send included. */
  timesSent: number;
  lastSentAt: string;
  /** What the last answer said, or why none came. */
  lastAnswer: string | null;
  /** The decision the last answer named, when it named one. */
  decision: string | null;
  endedAt: string | null;
}

export interface Presser {
  userId: string | null;
  ipAddress: string | null;
}

/** Tests shorten these. */
export const owedPauseTiming = {
  /** When the backend names no interval; and the least and the most one is taken for. */
  retryMs: 1_000, leastMs: 100, mostMs: 30_000,
  /** How long an answer is waited for before the pause is sent again beside it. */
  answerMs: 5_000,
  /** How long an end is still shown. */
  shownMs: 10 * 60_000,
};

interface Hooks {
  /** Send the pause: as a stop, with the stop's own credential. */
  send(deploymentUuid: string): Promise<PauseAnswer>;
  /** It ended, by an answer: recorded once, for the first press. Never awaited. */
  ended(view: OwedPauseView, who: Presser): void;
}

interface Kept {
  view: OwedPauseView;
  who: Presser;
  retryMs: number;
}

export class OwedPauses {
  private readonly kept = new Map<string, Kept>();

  constructor(private readonly hooks: Hooks) {}

  /** A press the backend answered as owed: sent again from here on. A press while one is owed joins it. */
  owe(deploymentUuid: string, pressedAt: Date, who: Presser, answer: PauseOwed): OwedPauseView {
    const already = this.kept.get(deploymentUuid);
    if (already?.view.state === "owed") {
      already.view.presses += 1;
      this.sent(already, pressedAt);
      this.said(already, answer);
      return { ...already.view };
    }
    const at = pressedAt.toISOString();
    const one: Kept = {
      who, retryMs: owedPauseTiming.retryMs,
      view: {
        deploymentUuid, state: "owed", firstPressedAt: at, presses: 1, timesSent: 1, lastSentAt: at, lastAnswer: null, decision: null, endedAt: null,
      },
    };
    this.kept.set(deploymentUuid, one);
    this.said(one, answer);
    void this.keep(one);
    return { ...one.view };
  }

  /** A press the backend answered itself while the pause was owed: when it says paused, it is owed no longer. */
  answered(deploymentUuid: string, pressedAt: Date, answer: PauseAnswer): void {
    const one = this.kept.get(deploymentUuid);
    if (one?.view.state !== "owed" || !answer.ok) return;
    one.view.presses += 1;
    this.sent(one, pressedAt);
    this.said(one, answer);
  }

  /** The backend took a lift: what was owed is not sent again, and what was said to be in force is not said any more. */
  lifted(deploymentUuid: string): void {
    const one = this.kept.get(deploymentUuid);
    if (one?.view.state === "owed") this.end(one, "lifted");
    else this.kept.delete(deploymentUuid);
  }

  /** Every pause owed now, and each that ended a short while ago. From memory. */
  list(now = Date.now()): OwedPauseView[] {
    for (const [uuid, one] of Array.from(this.kept)) {
      if (one.view.endedAt !== null && now - Date.parse(one.view.endedAt) > owedPauseTiming.shownMs) this.kept.delete(uuid);
    }
    return Array.from(this.kept.values(), (one) => ({ ...one.view }));
  }

  /** Send it now, and again at the interval given, while it is owed. */
  private async keep(one: Kept): Promise<void> {
    while (one.view.state === "owed") {
      this.sent(one, new Date());
      const answer = this.hooks.send(one.view.deploymentUuid).then(
        (said) => this.said(one, said),
        (cause) => { if (one.view.state === "owed") one.view.lastAnswer = cause instanceof Error ? cause.message : String(cause); },
      );
      // An answer later than this still counts when it comes; the next send does not wait for it.
      await Promise.race([answer, later(owedPauseTiming.answerMs)]);
      if (one.view.state === "owed") await later(one.retryMs);
    }
  }

  private sent(one: Kept, at: Date): void {
    one.view.timesSent += 1;
    one.view.lastSentAt = at.toISOString();
  }

  /** Read an answer. One that says paused is believed whenever it comes; no other changes an end. */
  private said(one: Kept, answer: PauseAnswer): void {
    const { view } = one;
    if (view.state !== "owed" && !(answer.ok && answer.decision === "paused" && view.state !== "paused")) return;
    if (answer.ok) {
      view.decision = answer.decision;
      view.lastAnswer = answer.decisionLabel || answer.decision;
      this.end(one, answer.decision === "paused" ? "paused" : "not_in_force");
    } else if ("owed" in answer) {
      view.decision = answer.decision;
      view.lastAnswer = answer.detail;
      one.retryMs = Math.min(owedPauseTiming.mostMs, Math.max(owedPauseTiming.leastMs, answer.retryAfterMs ?? owedPauseTiming.retryMs));
    } else {
      view.lastAnswer = answer.detail;
      this.end(one, "refused");
    }
  }

  private end(one: Kept, state: Exclude<OwedPauseView["state"], "owed">): void {
    one.view.state = state;
    one.view.endedAt = new Date().toISOString();
    this.hooks.ended({ ...one.view }, one.who);
  }
}

/** A wait that keeps no process alive on its own. */
function later(ms: number): Promise<void> {
  return new Promise((done) => { setTimeout(done, ms).unref?.(); });
}
