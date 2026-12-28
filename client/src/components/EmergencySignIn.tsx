/**
 * The emergency code's one field, under the ordinary sign-in: for a day nobody can
 * sign in the ordinary way (server/emergency.ts). It opens a session that sends stops
 * and nothing else, and says so before the code is sent.
 */
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { emergencySignIn } from "@/utils/auth";

export default function EmergencySignIn({ onEmergency }: { onEmergency: (session: { holder: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [drill, setDrill] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      onEmergency(await emergencySignIn(code.trim(), drill));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <div className="mt-6 border-t border-border/60 pt-4 text-sm">
      <button
        type="button"
        className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        aria-expanded={open}
        onClick={() => setOpen((now) => !now)}
        data-testid="button-emergency-open"
      >
        Cannot sign in, and something has to be stopped?
      </button>
      {open && (
        <form onSubmit={submit} className="mt-3 space-y-3">
          <p className="text-muted-foreground">
            An emergency code sends stops, pauses and the kill switch, and nothing else. Every administrator is told that
            it was used, by whom and when.
          </p>
          {error && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive" data-testid="text-emergency-error">
              {error}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="emergency-code">Emergency code</Label>
            <Input
              id="emergency-code"
              type="password"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
              required
              data-testid="input-emergency-code"
            />
          </div>
          <label className="flex items-center gap-2 text-muted-foreground">
            <input type="checkbox" checked={drill} onChange={(e) => setDrill(e.target.checked)} data-testid="input-emergency-drill" />
            This is a drill. The buttons on the next page still send real stops.
          </label>
          {/* Never disabled: a press is never refused because an earlier one has not been answered. */}
          <Button type="submit" variant="destructive" className="w-full" data-testid="button-emergency-signin">
            Use the emergency code
          </Button>
        </form>
      )}
    </div>
  );
}
