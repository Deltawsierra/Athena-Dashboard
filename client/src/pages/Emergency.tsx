/**
 * The one page of an emergency session (server/emergency.ts): the stops, and
 * nothing else. It has no menu and reads nothing but what a stop is sent from, so
 * nothing on it waits on anything that may be down.
 */
import GlassCard from "@/components/GlassCard";
import KillSwitchPress from "@/components/KillSwitchPress";
import StopList from "@/components/StopList";
import StoreNotice from "@/components/StoreNotice";
import { Button } from "@/components/ui/button";
import { FailsafeConsole } from "@/pages/Failsafe";

export default function Emergency({ holder, onLogout }: { holder: string; onLogout: () => void }) {
  return (
    <div className="min-h-screen p-4 athena-horizon" data-testid="emergency-page">
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <StoreNotice signedIn className="rounded-lg border px-3" />
        <GlassCard>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold">Emergency session</h1>
              <p className="mt-1 text-sm text-muted-foreground" data-testid="text-emergency-holder">
                Signed in with the emergency code of <strong>{holder}</strong>. It sends stops and nothing else: it cannot
                lift one, start anything, or open another page. Every administrator is told that it was used.
              </p>
            </div>
            <Button variant="outline" onClick={onLogout} data-testid="button-emergency-logout">Sign out</Button>
          </div>
        </GlassCard>
        <KillSwitchPress about="One press sends a stop to every running scan and retest. Only an administrator signed in as themselves can release it." />
        <StopList admin stopsOnly />
        <GlassCard>
          <h2 className="mb-2 text-lg font-semibold">Failsafe console</h2>
          <p className="mb-4 text-sm text-muted-foreground">
            Draft or sign a pause, stand-down or terminate, or withdraw a resume or release. Each still needs its
            operator signatures, made with the operator's own key.
          </p>
          <FailsafeConsole showActivity={false} />
        </GlassCard>
      </div>
    </div>
  );
}
