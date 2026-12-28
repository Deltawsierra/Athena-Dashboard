/**
 * The Pause of a deployment, apart from everything else the Assurance page draws.
 *
 * SAFETY: a pause is a stop. The page draws a deployment's card only once five reads are in
 * hand, since a card without its findings would look complete; and a Pause that was only on
 * that card went with it when any one of them failed. So where the cards are not drawn, each
 * deployment this page has read is listed here with its Pause and nothing else; and where the
 * list itself is not in hand, or not whole, a deployment is paused by its id. Neither waits
 * for a read, nor for this person's sign-in to Athena-Backend: a pause goes as the console's
 * own stop credential (server/control-plane.ts).
 */
import { useState, type ReactNode } from "react";
import { Link } from "wouter";

import DeploymentPause from "@/components/DeploymentPause";
import GlassCard from "@/components/GlassCard";
import { Input } from "@/components/ui/input";
import { timeOf } from "@/components/OwedPauses";

/** A deployment's id as Athena-Backend issues one: a uuid. */
const DEPLOYMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface KnownDeployment { uuid: string; name: string; environment: string; decision: string | null; decisionLabel: string }

/** Each deployment the page has read, with its Pause. What else would be on its card is not said to be anything. */
export function PausesApart({ deployments, readAt, admin, onChanged, more }: {
  deployments: KnownDeployment[];
  /** When the list was read (ms). */
  readAt: number;
  admin: boolean;
  onChanged: (uuid: string) => void;
  /** What stands under a deployment beside its Pause. */
  more?: (uuid: string) => ReactNode;
}) {
  return (
    <GlassCard data-testid="pauses-apart">
      <p className="text-[13px] text-foreground">The deployments as read at {timeOf(new Date(readAt).toISOString())}, each with its Pause.</p>
      <ul className="mt-2 space-y-3">
        {deployments.map((one) => (
          <li key={one.uuid} className="rounded-lg border border-border/60 p-3">
            <p className="text-[13px]">
              <span className="font-semibold text-foreground">{one.name}</span>{" "}
              <span className="text-muted-foreground">
                {one.environment} · decision as read then: {one.decision === null ? "not assessed" : one.decisionLabel || one.decision}
              </span>
            </p>
            <DeploymentPause uuid={one.uuid} name={one.name} decision={one.decision} readAt={readAt} admin={admin} brief onChanged={() => onChanged(one.uuid)} />
            {more?.(one.uuid)}
          </li>
        ))}
      </ul>
    </GlassCard>
  );
}

/** Where the list of deployments is not in hand, or not whole: a deployment paused by its id, and what else stops things. */
export function PauseById({ admin, stopsOnly = false, onChanged }: {
  admin: boolean;
  /** For a session that holds its stops only: nothing that lifts one, and no link to a page it cannot open. */
  stopsOnly?: boolean;
  onChanged: (uuid: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const id = typed.trim().toLowerCase();
  return (
    <GlassCard data-testid="pause-by-id">
      <p className="text-[13px] font-semibold text-foreground">Pause a deployment by its id</p>
      <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
        This page does not have the whole list of deployments, so one may not be shown. A pause needs only its id, and asks nothing of this page&apos;s reads.
      </p>
      {admin ? (
        <>
          <label className="mt-2 block max-w-xl space-y-1 text-[12px]">
            <span className="text-muted-foreground">The deployment&apos;s id</span>
            <Input value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="00000000-0000-0000-0000-000000000000" className="athena-mono" data-testid="input-pause-by-id" />
          </label>
          {DEPLOYMENT_ID.test(id) ? <DeploymentPause key={id} uuid={id} name={id} decision={null} readAt={0} admin brief stopsOnly={stopsOnly} onChanged={() => onChanged(id)} />
            : id !== "" && <p className="mt-1 text-[12px] text-amber-400">That is not a deployment&apos;s id: it is 36 characters, letters a to f, digits and dashes.</p>}
          {!stopsOnly && <p className="mt-2 text-[12px] text-muted-foreground">
            The <Link href="/ai-control" className="font-medium text-primary underline-offset-2 hover:underline" data-testid="link-kill-switch">kill switch on the AI Control page</Link>{" "}
            stops every running scan and retest; the{" "}
            <Link href="/failsafe" className="font-medium text-primary underline-offset-2 hover:underline" data-testid="link-failsafe-console">Failsafe console</Link>{" "}
            pauses, stands down or terminates the engine.
          </p>}
        </>
      ) : <p className="mt-1 text-[12px] text-muted-foreground">An administrator can pause it, from its id or with the kill switch.</p>}
    </GlassCard>
  );
}
