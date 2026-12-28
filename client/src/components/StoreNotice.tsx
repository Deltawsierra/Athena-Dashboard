/**
 * What every page, and the sign-in page, says while this server can keep nothing:
 * its database cannot be written, or not even read (server/store-health.ts).
 *
 * It is read from `/health`, which needs no session and no database, so it is
 * there on the sign-in page and while every other read fails. It says that Stops
 * still go, because they do, and nothing here hides or holds one.
 */
import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";

import { STOPS_WITHOUT_THIS_CONSOLE, storeHealthFrom, type StoreHealth } from "@shared/store-health";
import { timeOf } from "@/components/OwedPauses";
import { cn } from "@/lib/utils";

/** Tests shorten these. */
export const STORE_NOTICE_TIMING = { everyMs: 15_000, deadlineMs: 5_000 };

type Reading = { health: StoreHealth | null; unread: boolean };

async function readHealth(): Promise<StoreHealth | null | "unreadable"> {
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), STORE_NOTICE_TIMING.deadlineMs);
  try {
    const answer = await fetch("/health", { credentials: "include", signal: late.signal });
    return answer.ok ? storeHealthFrom(await answer.json()) : "unreadable";
  } catch {
    return "unreadable";
  } finally {
    clearTimeout(timer);
  }
}

export default function StoreNotice({ signedIn, className }: { signedIn: boolean; className?: string }) {
  const [{ health, unread }, setReading] = useState<Reading>({ health: null, unread: false });
  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      const now = await readHealth();
      if (gone) return;
      // An answer that says nothing of it leaves what was last read, said as that.
      setReading((last) => (now === "unreadable" ? { ...last, unread: true } : { health: now, unread: false }));
      timer = setTimeout(() => void read(), STORE_NOTICE_TIMING.everyMs);
    };
    void read();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, []);
  if (health === null) return null;
  return (
    <section
      role="alert"
      aria-label="This server cannot save"
      className={cn("border-b border-destructive bg-destructive/10 px-6 py-2 text-[12px] text-foreground", className)}
      data-testid="store-notice"
      data-reads={health.reads}
    >
      <p>
        <span className="font-semibold text-destructive">
          <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
          {health.reads ? "Nothing you change is being saved" : "This server cannot read its records"}:
        </span>{" "}
        {health.why}, since {timeOf(health.since)}.{" "}
        {health.reads
          ? `Every Stop, every pause and the kill switch are still sent. ${signedIn ? "This session" : "A session"} ends with this server; a kill switch ` +
            "engaged now, and a pause still owed, are in its memory only until they can be stored, which it does by itself."
          : signedIn
            ? "Every Stop, every pause and the kill switch are still sent from this page. Keep it open and stay signed in: nobody can sign in with a password until it can."
            : `Nobody can sign in with a password until it can; an emergency code is still taken if this server read it before. ${STOPS_WITHOUT_THIS_CONSOLE}`}
      </p>
      {unread && <p className="text-sev-medium" data-testid="text-store-notice-unread">This is as last read: this server does not answer now.</p>}
    </section>
  );
}
