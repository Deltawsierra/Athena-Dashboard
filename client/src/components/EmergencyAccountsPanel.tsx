/**
 * Whose emergency codes there are, for an administrator: making one (its code is shown
 * once), seeing when each was last used and last tried in a drill, and withdrawing one
 * (server/emergency.ts).
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Siren } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/loaded";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { DRILL_EVERY_DAYS } from "@shared/emergency";

const KEY = "/api/emergency-accounts";

/** An account as the server answers it, its times as text. */
interface Row { id: string; holder: string; createdAt: string; lastUsedAt: string | null; lastDrillAt: string | null; revokedAt: string | null }

const dayOf = (iso: string | null): string | null => {
  const at = iso === null ? Number.NaN : Date.parse(iso);
  return Number.isNaN(at) ? null : new Date(at).toLocaleDateString();
};

/** Whether a drill is due: none yet, or the last one too long ago. */
export function drillDue(one: Pick<Row, "lastDrillAt">, now = Date.now()): boolean {
  const at = one.lastDrillAt === null ? Number.NaN : Date.parse(one.lastDrillAt);
  return Number.isNaN(at) || now - at > DRILL_EVERY_DAYS * 24 * 60 * 60 * 1000;
}

export default function EmergencyAccountsPanel() {
  const accounts = useQuery<Row[]>({ queryKey: [KEY] });
  const [holder, setHolder] = useState("");
  const [fresh, setFresh] = useState<{ holder: string; code: string } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const reread = () => void queryClient.invalidateQueries({ queryKey: [KEY] });

  const make = useMutation({
    mutationFn: async (name: string) =>
      (await apiRequest("POST", KEY, { holder: name })).json() as Promise<{ account: Row; code: string }>,
    onSuccess: (made) => { setFresh({ holder: made.account.holder, code: made.code }); setHolder(""); setSaid(null); reread(); },
    onError: (cause: Error) => setSaid(`No code was made: ${cause.message}`),
  });
  const withdraw = useMutation({
    mutationFn: async (id: string) =>
      (await apiRequest("DELETE", `${KEY}/${id}`)).json() as Promise<{ account: Row; left: number }>,
    onSuccess: (done) => {
      setSaid(`The code of ${done.account.holder} is withdrawn. ${done.left === 0 ? "No emergency code is left: make one." : `${done.left} left.`}`);
      reread();
    },
    onError: (cause: Error) => setSaid(`Not known to be withdrawn: ${cause.message}`),
  });

  const live = (Array.isArray(accounts.data) ? accounts.data : []).filter((one) => one.revokedAt === null);
  return (
    <div className="p-4" data-testid="emergency-accounts">
      <div className="mb-3 flex items-center gap-2">
        <Siren className="h-4 w-4 text-primary" />
        <p className="text-[13px] font-semibold text-foreground">Emergency codes</p>
        <span className="text-[11px] text-muted-foreground">for a day nobody can sign in</span>
      </div>
      <p className="mb-3 text-[12px] text-muted-foreground">
        A code sends stops, pauses and the kill switch, and nothing else. Keep at least two, held by two people who are
        not away together, on paper or somewhere that needs no sign-in. Try each in a drill every {DRILL_EVERY_DAYS} days.
      </p>
      {fresh && (
        <div className="mb-3 rounded-xl border border-input bg-surface-2/40 p-3" data-testid="fresh-emergency-code">
          <p className="mb-1 text-[12px] font-semibold text-foreground">The code of {fresh.holder}, shown this once</p>
          <code className="block break-all rounded-md border border-border/60 bg-surface-0/60 px-2 py-1.5 font-mono text-[12px]">{fresh.code}</code>
          <button type="button" className="mt-2 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => setFresh(null)}>
            It is written down. Hide it.
          </button>
        </div>
      )}
      <form
        className="mb-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => { e.preventDefault(); if (holder.trim()) make.mutate(holder.trim()); }}
      >
        <Input
          className="h-8 max-w-xs text-[12px]" value={holder} onChange={(e) => setHolder(e.target.value)}
          placeholder="Whose code: one person's name" aria-label="Whose code" data-testid="input-emergency-holder"
        />
        <Button type="submit" size="sm" disabled={make.isPending || !holder.trim()} data-testid="button-make-emergency-code">
          {make.isPending ? "Making..." : "Make a code"}
        </Button>
      </form>
      {said !== null && <p className="mb-2 text-[12px] text-foreground" role="status" data-testid="text-emergency-said">{said}</p>}
      {accounts.isError && (
        <p className="mb-2 text-[12px] text-sev-medium">The emergency codes could not be read: {errorMessage(accounts.error)}.</p>
      )}
      {accounts.isSuccess && live.length < 2 && (
        <p className="mb-2 text-[12px] text-sev-medium" data-testid="text-too-few-emergency-codes">
          {live.length === 0 ? "There is no emergency code." : "There is one emergency code."} If nobody can sign in, {live.length === 0
            ? "nothing can be stopped from this console."
            : "stopping anything from this console rests on one person."}
        </p>
      )}
      <ul className="space-y-2">
        {live.map((one) => (
          <li key={one.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/50 bg-surface-1/40 px-3 py-2 text-[12px]">
            <span className="font-medium text-foreground">{one.holder}</span>
            <span className="text-muted-foreground">Last used: {dayOf(one.lastUsedAt) ?? "never"}</span>
            <span className={drillDue(one) ? "text-sev-medium" : "text-muted-foreground"}>
              Last drill: {dayOf(one.lastDrillAt) ?? "never"}{drillDue(one) && ". A drill is due."}
            </span>
            <button
              type="button" className="ml-auto text-destructive underline-offset-2 hover:underline"
              onClick={() => withdraw.mutate(one.id)} data-testid={`button-withdraw-${one.id}`}
            >
              Withdraw
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
