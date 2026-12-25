/**
 * The AI kill switch as one press, where the AI Control page is not open to the person: the
 * server sends a stop to every running scan and retest. Only the switch is sent, and nothing
 * is read first. It says engaged only when the server's answer says so.
 */
import { useState } from "react";

import GlassCard from "@/components/GlassCard";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/queryClient";

/** What the server said a press of the switch came to: engaged or not, and its sentence. */
interface Pressed {
  engaged: boolean;
  said: string;
}

export default function KillSwitchPress({ about }: { about: string }) {
  const [pressed, setPressed] = useState<Pressed | null>(null);
  const [sending, setSending] = useState(false);

  const engage = async () => {
    setSending(true);
    try {
      const response = await apiFetch("PATCH", "/api/ai-control", { killSwitchEnabled: true });
      const body = (await response.json().catch(() => null)) as
        { killSwitchEnabled?: unknown; engaged?: unknown; message?: unknown; error?: unknown; stops?: { sent?: unknown; accepted?: unknown } } | null;
      const engaged = body?.engaged === true || (response.ok && body?.killSwitchEnabled === true);
      const stops = body?.stops && typeof body.stops.sent === "number" && typeof body.stops.accepted === "number"
        ? ` Scan stops sent: ${body.stops.sent}; accepted by the engine: ${body.stops.accepted}.`
        : "";
      const message = typeof body?.message === "string" ? ` ${body.message}` : "";
      const reason = [body?.message, body?.error].find((one): one is string => typeof one === "string" && one !== "");
      const why = reason === undefined ? "" : ` This server says: ${reason.replace(/\.$/, "")}.`;
      setPressed(engaged
        ? { engaged: true, said: `The kill switch is engaged.${stops}${message}` }
        : response.status === 401 || response.status === 403
          // The server knows who this browser is signed in as, and refused: said as that, never as sent.
          ? {
            engaged: false,
            said: `Refused: the kill switch was not engaged, and no stop was sent.${why} ${response.status === 401
              ? "Nobody is signed in on this browser: sign in as an administrator, then press it again."
              : "It takes this press from an administrator only."}`,
          }
          : { engaged: false, said: `The kill switch was not engaged (status ${response.status}).${why} Press it again.` });
    } catch (err) {
      setPressed({
        engaged: false,
        said: `No answer arrived, so whether the kill switch is engaged is not known: ${
          err instanceof Error ? err.message : String(err)}. Press it again.`,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <GlassCard>
      <h2 className="text-lg font-semibold mb-2">AI kill switch</h2>
      <p className="text-sm text-muted-foreground mb-4">
        Stops every running scan and retest. {about}
      </p>
      {/* Never disabled while a press is out: pressing it twice sends the stops twice, which is harmless. */}
      <Button variant="destructive" className="w-full" onClick={() => void engage()} data-testid="button-change-password-kill-switch">
        {sending ? "Engaging..." : "Engage kill switch"}
      </Button>
      {pressed && (
        <p
          role="status"
          className={pressed.engaged ? "text-sm mt-3" : "text-sm mt-3 text-destructive"}
          data-testid="text-change-password-kill-switch"
        >
          {pressed.said}
        </p>
      )}
    </GlassCard>
  );
}
