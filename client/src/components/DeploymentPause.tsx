/**
 * A deployment's pause, on its own card of the Assurance page, beside the
 * decision a pause sets (POST /api/assurance/deployments/:uuid/recompute with
 * `paused: true`; the backend takes it from an administrator, and so does this).
 *
 * SAFETY: pausing is a stop. One press sends it and nothing is asked first; the
 * button is never disabled, so a press is never refused because another is
 * unanswered or because this page believes the deployment is paused already.
 *
 * What is said of it, each its own fact and none taken for another:
 *   - sent: a press went, and the backend has not answered it;
 *   - held by the backend: an answer said the deployment is paused, or its record
 *     does. The record as read after an answer has the last word;
 *   - owed: the backend could not save it yet, and this server sends it again
 *     (lib/owedPauses.ts);
 *   - not paused, or not known to be: what the answer said, or that none came.
 *
 * Lifting puts a deployment back to work, so it is a control of its own, asked for
 * with a reason and confirmed.
 */
import { useEffect, useRef, useState } from "react";
import { PauseCircle, PlayCircle } from "lucide-react";

import { sentLine, standingOf, timeOf } from "@/components/OwedPauses";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { readOwedPauses, useOwedPauses } from "@/lib/owedPauses";
import { apiFetch } from "@/lib/queryClient";

type Answer =
  | { kind: "held"; label: string; at: number }
  /** Not saved: the server's own list says how it stands from here. */
  | { kind: "owed" }
  | { kind: "not_paused"; why: string };

interface Presses {
  /** The last press; an answer to an earlier one counts only when it says held. */
  last: number;
  /** When the last one went, and how many went since the first unanswered one. */
  at: number;
  unanswered: number;
  answer: Answer | null;
}

/** The answer's JSON object, whatever its status; {} when it has none. */
async function objectOf(response: Response): Promise<Record<string, unknown>> {
  const body: unknown = await response.json().catch(() => null);
  return body !== null && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}
const wordsOf = (body: Record<string, unknown>, status: number): string => {
  const said = [body.error, body.message].find((one): one is string => typeof one === "string" && one !== "");
  return (said ?? `this server answered HTTP ${status}`).replace(/\.$/, "");
};

async function sendPause(uuid: string): Promise<Answer> {
  let response: Response;
  try {
    response = await apiFetch("POST", `/api/assurance/deployments/${uuid}/recompute`, { paused: true });
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    return { kind: "not_paused", why: `No answer came (${why}): whether it is paused is not known. Press again to send it again.` };
  }
  const body = await objectOf(response);
  if (response.ok) {
    const label = typeof body.decisionLabel === "string" && body.decisionLabel !== "" ? body.decisionLabel : String(body.decision ?? "not given");
    if (body.decision === "paused") return { kind: "held", label, at: Date.now() };
    return { kind: "not_paused", why: `Not paused: the backend answered, and the decision in force is ${label}.` };
  }
  if (body.reason === "pause_owed") return { kind: "owed" };
  return { kind: "not_paused", why: `Not paused: ${wordsOf(body, response.status)}. Press again to send it again.` };
}

/** What a pause covers, on the button itself, where the whole of it is not beside it. */
const BRIEFLY = "Sets its decision to Deployment paused, until it is lifted. It stops no running scan and does not pause the engine.";

export interface DeploymentPauseProps {
  uuid: string;
  name: string;
  /** The decision its record holds, and when the page read it (ms). */
  decision: string | null;
  readAt: number;
  admin: boolean;
  /** Drawn beside other things: what a pause covers is on the button, not under it. */
  brief?: boolean;
  /** For a session that holds its stops only: no control that lifts one. */
  stopsOnly?: boolean;
  /** Something may have moved the decision: read it again. */
  onChanged: () => void;
}

export default function DeploymentPause({ uuid, name, decision, readAt, admin, brief = false, stopsOnly = false, onChanged }: DeploymentPauseProps) {
  const [presses, setPresses] = useState<Presses | null>(null);
  const count = useRef(0);
  const { pauses } = useOwedPauses();
  const listed = pauses.find((one) => one.deploymentUuid === uuid);
  const owed = listed?.state === "owed" ? listed : undefined;

  // The server's own sending came to an end: the record may have moved.
  const state = listed?.state;
  const before = useRef(state);
  const changed = useRef(onChanged);
  changed.current = onChanged;
  useEffect(() => {
    if (before.current === "owed" && state !== "owed") changed.current();
    before.current = state;
  }, [state]);

  const press = () => {
    const mine = (count.current += 1);
    setPresses((was) => ({ last: mine, at: Date.now(), unanswered: was !== null && was.answer === null ? was.unanswered + 1 : 1, answer: null }));
    void sendPause(uuid).then((answer) => {
      setPresses((now) => {
        if (now === null || (now.last !== mine && answer.kind !== "held") || now.answer?.kind === "held") return now;
        return { ...now, answer };
      });
      void readOwedPauses();
      if (answer.kind !== "owed") changed.current();
    });
  };

  const answer = presses?.answer ?? null;
  const endedAt = listed?.state === "paused" && listed.endedAt !== null ? Date.parse(listed.endedAt) : Number.NaN;
  // An answer that said paused stands until the record is read after it, and then the record does.
  const answeredHeld = answer?.kind === "held" && answer.at >= readAt ? answer.label : endedAt >= readAt ? "Deployment paused" : null;
  const held = decision === "paused" ? "Deployment paused" : answeredHeld;
  const failed = answer?.kind === "not_paused" ? answer.why
    : presses?.answer === null || held !== null ? null
      : listed !== undefined && (listed.state === "refused" || listed.state === "not_in_force") ? `${standingOf(listed).title}. The last answer: ${listed.lastAnswer ?? "none"}` : null;

  return (
    <section className={brief ? "mt-2 space-y-1.5 text-[12px]" : "mt-3 space-y-1.5 border-t border-border/40 pt-3 text-[12px]"} aria-label={`Pause of ${name}`} data-testid="deployment-pause">
      <div className="flex flex-wrap items-center gap-2">
        {admin && (
          <Button type="button" size="sm" variant="destructive" onClick={press} title={brief ? BRIEFLY : undefined} data-testid="button-pause-deployment">
            <PauseCircle className="mr-1.5 h-4 w-4" />
            Pause this deployment
          </Button>
        )}
        {admin && !stopsOnly && (held !== null || owed !== undefined) && (
          <Lift uuid={uuid} name={name} onLifted={() => { setPresses(null); void readOwedPauses(); onChanged(); }} />
        )}
        <div role="status" className="space-y-0.5">
          {presses !== null && presses.answer === null && (
            <p className="text-amber-400" data-testid="pause-sent">
              {presses.unanswered === 1 ? "Sent" : `Sent ${presses.unanswered} times, last`} at {timeOf(new Date(presses.at).toISOString())}: the backend has not answered yet.
            </p>
          )}
          {held !== null && <p className="font-semibold text-foreground" data-testid="pause-held">Held by the backend: {held}.</p>}
          {owed !== undefined && (
            <p className="font-semibold text-sev-high" data-testid="pause-owed">Owed: not paused yet, sending again. {sentLine(owed)}</p>
          )}
          {failed !== null && <p className="font-semibold text-sev-high" data-testid="pause-failed">{failed}</p>}
        </div>
      </div>
      {brief && !admin && <p className="text-muted-foreground">An administrator can pause it, or lift a pause.</p>}
      {!brief && <p className="max-w-3xl leading-relaxed text-muted-foreground" data-testid="text-pause-covers">
        A pause sets this deployment&apos;s decision to &ldquo;Deployment paused&rdquo;: in the backend&apos;s words, &ldquo;the deployment is not
        deploying regardless of findings or claims&rdquo;. A recompute or a new scan keeps it; only a lift ends it. Where its dispatch policy
        says so, its findings are sent to its connectors, as on any decision that blocks. It does not stop a scan that is running (that is the
        scan&apos;s own Stop), and it does not pause the engine or stand the engine down (that is Failsafe).
        {!admin && " An administrator can pause it, or lift a pause."}
      </p>}
    </section>
  );
}

function Lift({ uuid, name, onLifted }: { uuid: string; name: string; onLifted: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const confirm = async () => {
    setSending(true);
    setRefused(null);
    try {
      const response = await apiFetch("POST", `/api/assurance/deployments/${uuid}/recompute`, { paused: false, reason: reason.trim() });
      if (!response.ok) {
        setRefused(`Not lifted: ${wordsOf(await objectOf(response), response.status)}.`);
        return;
      }
      setOpen(false);
      onLifted();
    } catch (cause) {
      setRefused(`No answer came (${cause instanceof Error ? cause.message : String(cause)}): whether it was lifted is not known.`);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button
        type="button" size="sm" variant="outline" data-testid="button-lift-pause"
        onClick={() => { setReason(""); setRefused(null); setOpen(true); }}
      >
        <PlayCircle className="mr-1.5 h-4 w-4" />
        Lift the pause…
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Lift the pause of {name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Lifting puts the deployment back to work: its decision is computed from its findings and claims again. A pause still being sent is
              sent no more.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="block space-y-1.5 text-[12px]">
            <span className="text-muted-foreground">Why it is lifted (kept in this console&apos;s activity log)</span>
            <Textarea value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} data-testid="input-lift-reason" />
          </label>
          {refused !== null && <p className="text-[12px] text-sev-high" data-testid="text-lift-refused">{refused}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it paused</AlertDialogCancel>
            {/* A plain button: the dialog stays open until the backend has answered. */}
            <Button type="button" disabled={reason.trim() === "" || sending} onClick={() => void confirm()} data-testid="button-confirm-lift">
              {sending ? "Lifting…" : "Lift the pause"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
