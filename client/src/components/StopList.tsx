/**
 * Everything there is to stop, each with its Stop: the scans and retests that may be
 * running, and the deployments there are to pause (GET /api/stop-list, answered from
 * the server's memory: server/stop-list.ts). The same answer says how the stops of the two
 * other products stand, and is handed on to where they are shown (components/ProductStops.tsx).
 *
 * SAFETY: it needs no sign-in to Athena-Backend and no read of the store, so it is
 * drawn when the pages those feed are not. A read that fails takes nothing away: what
 * was last read keeps its Stops, and is said to be as last read. No Stop is ever
 * disabled, and none waits for a read.
 */
import { useEffect, useState } from "react";
import { Square } from "lucide-react";

import { GatewayOff } from "@/components/authority/GatewayMode";
import { readBackendStop } from "@/components/BackendStops";
import DeploymentPause from "@/components/DeploymentPause";
import GlassCard from "@/components/GlassCard";
import { timeOf } from "@/components/OwedPauses";
import { PauseById } from "@/components/PausesApart";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { noteProductStops } from "@/lib/productStops";
import { apiFetch } from "@/lib/queryClient";
import { readStopAnswer, stopToast } from "@/lib/stopAnswer";
import type { StopList as Whole } from "@shared/stop-list";

type List = Omit<Whole, "products">;

/** Tests shorten this. */
export const STOP_LIST_TIMING = { everyMs: 5_000 };
/** With more deployments than this, one is looked for by name. */
const LOOK_FOR_ABOVE = 8;

function listFrom(body: unknown): List | null {
  const one = body !== null && typeof body === "object" ? (body as Partial<List>) : null;
  if (one === null || !Array.isArray(one.retests) || !(one.scans === null || Array.isArray(one.scans))) return null;
  return { scans: one.scans, retests: one.retests, deployments: Array.isArray(one.deployments) ? one.deployments : null };
}

const readAbort = (body: unknown, what: string): string => {
  const { title, description } = stopToast(readStopAnswer(body, what));
  return `${title}: ${description}`;
};

/** One Stop and what became of it. Pressed again, it is sent again. */
export function StopOne({ path, what, testId, label = "Stop", read = readAbort }: {
  path: string; what: string; testId: string; label?: string;
  /** What its answer says, in words. */
  read?: (body: unknown, what: string) => string;
}) {
  const [said, setSaid] = useState<string | null>(null);
  const [presses, setPresses] = useState(0);
  const press = () => {
    // The stop first; what is said of it after.
    const answered = apiFetch("POST", path, undefined);
    setPresses((n) => n + 1);
    setSaid(`Sent at ${timeOf(new Date().toISOString())}: no answer yet.`);
    answered.then(async (response) => {
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (response.ok) {
        return setSaid(read(body, what));
      }
      const why = [body?.error, body?.message].find((one): one is string => typeof one === "string" && one !== "");
      setSaid(`Not stopped: ${why ?? `this server answered HTTP ${response.status}`}`);
    }).catch((cause: unknown) => {
      setSaid(`No answer came (${cause instanceof Error ? cause.message : String(cause)}): whether it is stopped is not known. Press again to send it again.`);
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="destructive" onClick={press} data-testid={testId}>
        <Square className="mr-1.5 h-4 w-4" />
        {presses === 0 ? label : `${label} again`}
      </Button>
      {said !== null && <p role="status" className="text-[12px] text-foreground" data-testid={`${testId}-said`}>{said}</p>}
    </div>
  );
}

export default function StopList({ admin, stopsOnly = false }: {
  admin: boolean;
  /** For a session that holds its stops only: nothing here lifts one. */
  stopsOnly?: boolean;
}) {
  const [list, setList] = useState<List | null>(null);
  const [readAt, setReadAt] = useState(0);
  const [unread, setUnread] = useState<string | null>(null);
  const [look, setLook] = useState("");
  const [reads, setReads] = useState(0);

  useEffect(() => {
    let gone = false;
    const read = async () => {
      let why: string | null = null;
      try {
        const answer = await fetch("/api/stop-list", { credentials: "include" });
        const body: unknown = answer.ok ? await answer.json() : null;
        noteProductStops(body);
        const now = listFrom(body);
        if (gone) return;
        if (now !== null) {
          setList(now);
          setReadAt(Date.now());
        } else {
          why = `this server answered HTTP ${answer.status}`;
        }
      } catch (cause) {
        why = cause instanceof Error ? cause.message : String(cause);
      }
      if (!gone) setUnread(why);
    };
    void read();
    const timer = setInterval(() => void read(), STOP_LIST_TIMING.everyMs);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [reads]);
  const again = () => setReads((n) => n + 1);

  const wanted = look.trim().toLowerCase();
  const deployments = (list?.deployments ?? []).filter((one) =>
    wanted === "" || one.name.toLowerCase().includes(wanted) || one.environment.toLowerCase().includes(wanted) || one.uuid.startsWith(wanted));

  return (
    <div className="space-y-4" data-testid="stop-list">
      <GlassCard>
        <h2 className="text-lg font-semibold">Scans that may be running</h2>
        {unread !== null && (
          <p className="mt-1 text-[12px] text-sev-medium" data-testid="text-stop-list-unread">
            {list === null ? "What may be running could not be read" : `This is as read at ${timeOf(new Date(readAt).toISOString())}`}: {unread}.
            {list === null ? " The kill switch reaches every running scan and retest without this list." : " Each Stop is sent all the same."}
          </p>
        )}
        {list !== null && list.scans === null && (
          <p className="mt-1 text-[12px] text-sev-medium" data-testid="text-scans-not-known">
            This server has not read its recorded scans since it started, so which are running is not known. The kill switch
            asks the engine itself, and reaches every run it lists.
          </p>
        )}
        {list !== null && list.scans !== null && list.scans.length + list.retests.length === 0 && (
          <p className="mt-1 text-[12px] text-muted-foreground" data-testid="text-nothing-running">
            None is recorded here as running. A scan started elsewhere may not be listed: the kill switch asks the engine itself.
          </p>
        )}
        <ul className="mt-2 space-y-2">
          {(list?.scans ?? []).map((one) => (
            <li key={one.testId} className="space-y-2 rounded-lg border border-border/60 p-3 text-[13px]" data-testid={`stop-list-scan-${one.testId}`}>
              <p className="break-all font-medium text-foreground">{one.target ?? (one.runId === null ? "A scan with no target listed" : `run ${one.runId}`)}</p>
              <p className="text-[12px] text-muted-foreground">
                {one.runId === null ? "no run id from the engine, so no direct Stop can name it" : `engine run ${one.runId}`} · its record says {one.status}{one.startedAt !== null && ` · started ${new Date(one.startedAt).toLocaleString(undefined, { timeZoneName: "short" })}`}
              </p>
              {one.runId !== null && (
                <StopOne path={`/api/scans/${encodeURIComponent(one.testId)}/abort`} what={`run ${one.runId}`} testId={`button-stop-scan-${one.testId}`}
                  label={one.atBackend ? "Stop directly at the engine" : "Stop"} />
              )}
              {/* A second way to stop it, by itself: neither waits for the other. */}
              {one.atBackend && (
                <StopOne path={`/api/scans/${encodeURIComponent(one.testId)}/backend-stop`} what="Athena-Backend" testId={`button-backend-stop-${one.testId}`}
                  label="Stop at Athena-Backend" read={readBackendStop} />
              )}
            </li>
          ))}
          {(list?.retests ?? []).map((one) => (
            <li key={one.runId} className="space-y-2 rounded-lg border border-border/60 p-3 text-[13px]" data-testid={`stop-list-retest-${one.runId}`}>
              <p className="break-all font-medium text-foreground">A retest, engine run {one.runId}</p>
              <StopOne path={`/api/retests/${encodeURIComponent(one.runId)}/abort`} what={`retest run ${one.runId}`} testId={`button-stop-retest-${one.runId}`} />
            </li>
          ))}
        </ul>
      </GlassCard>

      {admin && (
        <GlassCard>
          <h2 className="text-lg font-semibold">Deployments to pause</h2>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Each deployment this console has read from Athena-Backend in the last 90 days. One nobody has read here is paused by its id, below.
          </p>
          {(list?.deployments?.length ?? 0) > LOOK_FOR_ABOVE && (
            <Input className="mt-2 max-w-md" value={look} onChange={(e) => setLook(e.target.value)} placeholder="Look for a name" aria-label="Look for a deployment" data-testid="input-look-for-deployment" />
          )}
          <ul className="mt-2 space-y-2">
            {deployments.map((one) => (
              <li key={one.uuid} className="rounded-lg border border-border/60 p-3 text-[13px]" data-testid={`stop-list-deployment-${one.uuid}`}>
                <p>
                  <span className="font-semibold text-foreground">{one.name || one.uuid}</span>{" "}
                  <span className="text-[12px] text-muted-foreground">{one.environment} · last read {new Date(one.seenAt).toLocaleString(undefined, { timeZoneName: "short" })}</span>
                </p>
                <DeploymentPause uuid={one.uuid} name={one.name || one.uuid} decision={null} readAt={0} admin brief stopsOnly={stopsOnly} onChanged={again} />
              </li>
            ))}
          </ul>
        </GlassCard>
      )}
      {admin && <PauseById admin stopsOnly={stopsOnly} onChanged={again} />}
      {admin && (
        <GlassCard>
          <h2 className="mb-2 text-lg font-semibold">The gateway&apos;s blocking</h2>
          <GatewayOff />
        </GlassCard>
      )}
    </div>
  );
}
