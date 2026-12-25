/**
 * The AI kill switch as one press, where the AI Control page is not open to the person: the
 * server sends a stop to every running scan and retest. It says engaged only when the server's
 * answer says so (shared/kill-switch-said.ts).
 */
import { useState } from "react";
import type { Pressed } from "@shared/kill-switch-said";

import GlassCard from "@/components/GlassCard";
import { Button } from "@/components/ui/button";
import { pressKillSwitch } from "@/lib/killSwitchPress";

export default function KillSwitchPress({ about }: { about: string }) {
  const [pressed, setPressed] = useState<Pressed | null>(null);
  const [sending, setSending] = useState(false);

  const engage = async () => {
    setSending(true);
    setPressed(await pressKillSwitch());
    setSending(false);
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
