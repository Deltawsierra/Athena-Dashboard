/**
 * On every signed-in screen: an emergency code was used, whose, when and from where,
 * until an administrator acknowledges it (server/emergency.ts). Read from this
 * server's memory, on no stop's path. A read that fails leaves what was last read.
 */
import { useEffect, useState } from "react";
import { Siren } from "lucide-react";

import { apiFetch } from "@/lib/queryClient";
import type { EmergencyNotice } from "@shared/emergency";

/** Tests shorten this. */
export const EMERGENCY_NOTICE_TIMING = { everyMs: 15_000 };

function noticesFrom(body: unknown): EmergencyNotice[] | null {
  if (!Array.isArray(body)) return null;
  return body.filter((one): one is EmergencyNotice =>
    one !== null && typeof one === "object" && typeof one.id === "string" && typeof one.holder === "string" && typeof one.at === "string");
}

/** A day and time as this browser writes them; the words when there is none to write. */
function whenOf(iso: string): string {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? "a time not given" : new Date(at).toLocaleString();
}

export default function EmergencyNotices({ admin }: { admin: boolean }) {
  const [notices, setNotices] = useState<EmergencyNotice[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let gone = false;
    const read = async () => {
      try {
        const answer = await fetch("/api/emergency-notices", { credentials: "include" });
        const now = answer.ok ? noticesFrom(await answer.json()) : null;
        if (!gone && now !== null) setNotices(now);
      } catch {
        // As last read: a use already said stays said.
      }
    };
    void read();
    const timer = setInterval(() => void read(), EMERGENCY_NOTICE_TIMING.everyMs);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [reads]);

  const acknowledge = async (id: string) => {
    setFailed(null);
    try {
      const answer = await apiFetch("POST", `/api/emergency-accounts/${id}/acknowledge`, {});
      const body = (await answer.json().catch(() => null)) as { message?: unknown } | null;
      if (!answer.ok) setFailed(typeof body?.message === "string" ? body.message : `This server answered HTTP ${answer.status}.`);
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : String(cause));
    }
    setReads((n) => n + 1);
  };

  if (notices.length === 0) return null;
  return (
    <section role="alert" aria-label="An emergency code was used" className="border-b border-destructive bg-destructive/10 px-6 py-2 text-[12px]" data-testid="emergency-notices">
      <ul className="space-y-1">
        {notices.map((one) => (
          <li key={one.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              <span className="font-semibold text-destructive">
                <Siren className="mr-1 inline h-3.5 w-3.5" />
                {one.drill ? "Emergency code used in a drill" : "Emergency code used"}:
              </span>{" "}
              {one.holder}, {whenOf(one.at)}{one.from !== null && `, from ${one.from}`}.{" "}
              {admin
                ? "What it sent is in the audit log. Make a new code for its holder and withdraw this one."
                : "Tell an administrator if you did not expect it."}
            </span>
            {admin && (
              <button
                type="button"
                className="font-medium text-gold underline-offset-2 hover:underline"
                onClick={() => void acknowledge(one.id)}
                data-testid={`button-acknowledge-${one.id}`}
              >
                Acknowledge
              </button>
            )}
          </li>
        ))}
      </ul>
      {failed !== null && <p className="text-sev-medium" data-testid="text-acknowledge-failed">Not acknowledged: {failed}</p>}
    </section>
  );
}
