/**
 * The page of a session opened through the identity provider that holds only its stops
 * now (server/auth.ts whyStopsOnly): why, a way to sign in again, and every stop. The
 * stops need nothing of the provider, so they are here while it is away.
 */
import GlassCard from "@/components/GlassCard";
import ProductStops from "@/components/ProductStops";
import StopList from "@/components/StopList";
import StoreNotice from "@/components/StoreNotice";
import { Button } from "@/components/ui/button";
import { PROVIDER_START, SAML_START } from "@/lib/providerSignIn";
import { FailsafeConsole } from "@/pages/Failsafe";

export type WhyStopsOnly = "old" | "refused" | "silent";

const WHY: Record<WhyStopsOnly, string> = {
  old: "You signed in through your identity provider over eight hours ago.",
  refused: "Your identity provider no longer vouches for this session.",
  silent: "Your identity provider has not answered for an hour, so whether it still vouches for you is not known.",
};

export default function StopsOnly({ why, through, username, admin, onLogout }: {
  why: WhyStopsOnly; through?: "saml"; username: string; admin: boolean; onLogout: () => void;
}) {
  return (
    <div className="min-h-screen p-4" data-testid="stops-only-page">
      <div className="mx-auto w-full max-w-6xl space-y-4">
        <StoreNotice signedIn className="rounded-lg border px-3" />
        <GlassCard>
          <h1 className="page-title">Sign in again to go on</h1>
          <p className="mt-1 text-sm text-muted-foreground" data-testid="text-why-stops-only">
            {WHY[why]} This session, of <strong>{username}</strong>, can still stop things, and nothing else.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button asChild data-testid="button-sign-in-again"><a href={through === "saml" ? SAML_START : PROVIDER_START}>Sign in again</a></Button>
            <Button variant="outline" onClick={onLogout}>Sign out</Button>
          </div>
        </GlassCard>
        <ProductStops admin={admin} about="It works now, before you sign in again." />
        <StopList admin={admin} stopsOnly />
        {admin && (
          <GlassCard>
            <h2 className="mb-2 text-lg font-semibold">Failsafe console</h2>
            <FailsafeConsole showActivity={false} />
          </GlassCard>
        )}
      </div>
    </div>
  );
}
