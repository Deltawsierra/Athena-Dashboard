import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import GlassCard from "@/components/GlassCard";
import StoreNotice from "@/components/StoreNotice";
import athenaLogo from "@assets/generated_images/athena-mark.png";
import EmergencySignIn from "@/components/EmergencySignIn";
import { PROVIDER_START, signInSaid, useProviderLabel } from "@/lib/providerSignIn";
import { login, type SlowedSignIn } from "@/utils/auth";
import type { PublicUser } from "@shared/schema";
import type { SignedOut } from "@shared/signed-out";
import { timeOf } from "@/components/OwedPauses";

interface LoginProps {
  onAuthenticated: (user: PublicUser) => void;
  /** Why the server ended the session this browser had, when it did so itself. */
  signedOut?: SignedOut | null;
  /** An emergency code opened a session that sends stops and nothing else. */
  onEmergency?: (session: { holder: string }) => void;
}

export default function Login({ onAuthenticated, onEmergency, signedOut = null }: LoginProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(() => signInSaid(window.location.search) ?? "");
  const provider = useProviderLabel();
  const [loading, setLoading] = useState(false);
  // A sign-in the server slowed, which this page sends again when its turn comes; and the one on its way, to give it up.
  const [slowed, setSlowed] = useState<SlowedSignIn | null>(null);
  const onItsWay = useRef<AbortController | null>(null);
  useEffect(() => () => onItsWay.current?.abort(), []);
  /** What is typed has changed: the sign-in waiting to be sent again is not that one. */
  const giveUp = () => {
    onItsWay.current?.abort();
    onItsWay.current = null;
    setSlowed(null);
    setLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!username || !password) {
      setError("Please enter username and password.");
      return;
    }

    giveUp();
    setLoading(true);
    const mine = new AbortController();
    onItsWay.current = mine;
    try {
      const user = await login(username, password, { slowed: (wait) => { if (!mine.signal.aborted) setSlowed(wait); }, signal: mine.signal });
      if (!mine.signal.aborted) onAuthenticated(user);
    } catch (err) {
      if (mine.signal.aborted) return;
      setSlowed(null);
      setError(err instanceof Error ? err.message : "Sign in failed. Please try again.");
      setLoading(false);
    }
  };

  return (
    // The horizon grid, which is the brand art's floor. In CSS rather than a
    // canvas: this screen renders before anything is signed in, and a WebGL
    // context is a lot to ask of a machine for the two seconds somebody spends
    // typing a password.
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden athena-horizon">
      <GlassCard className="w-full max-w-md relative z-10">
        <div className="text-center mb-8">
          {/* The plinth: the lit disc the brand art stands its constellation
              on, which is a column base seen from above. */}
          <div className="flex justify-center mb-6 athena-plinth">
            <img
              src={athenaLogo}
              alt=""
              width={80}
              height={80}
              className="h-20 w-20"
            />
          </div>
          {/* A warm gold sweep -- lit gold through brass -- to match the
              Mythos primary. The violet middle stop this had pulled the
              title purple, which is nowhere in the brand. */}
          <h1
            className="mb-1 bg-clip-text pl-[0.18em] text-3xl font-semibold tracking-[0.18em] text-transparent"
            style={{
              backgroundImage:
                "linear-gradient(100deg, hsl(var(--gold)), " +
                "hsl(var(--primary)) 45%, hsl(var(--gold-dim)) 100%)",
              // Both spellings. Tailwind's bg-clip-text sets the prefixed one
              // and an inline backgroundImage on the same element does not
              // inherit it, so the heading rendered as transparent text over
              // nothing -- an invisible title on the first screen.
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
            }}
          >
            ATHENA
          </h1>
          <p className="mb-3 text-xs tracking-[0.08em] text-muted-foreground">Mythos AI Security</p>
          <div className="athena-meander w-32 mx-auto mb-3" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Cybersecurity Intelligence Platform</p>
        </div>

        <StoreNotice signedIn={false} className="mb-6 rounded-lg border px-3" />

        {signedOut !== null && (
          <p role="status" className="mb-6 p-3 rounded-lg border border-sev-medium/50 text-sm" data-testid="text-signed-out">
            {signedOut.message} This was at {timeOf(signedOut.at)}.
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-sm"
              data-testid="text-login-error"
            >
              {error}
            </div>
          )}

          {slowed !== null && (
            <p role="status" className="p-3 rounded-lg border border-sev-medium/50 text-sm" data-testid="text-sign-in-slowed">
              {slowed.message} This page sends it again by itself then.
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => { giveUp(); setUsername(e.target.value); }}
              placeholder="Enter your username"
              autoComplete="username"
              autoFocus
              required
              data-testid="input-username"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              value={password}
              onChange={(e) => { giveUp(); setPassword(e.target.value); }}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
              data-testid="input-password"
            />
          </div>

          <Button type="submit" className="w-full" disabled={loading} data-testid="button-signin">
            {slowed !== null ? "Waiting to sign in..." : loading ? "Signing in..." : "Sign In"}
          </Button>
        </form>
        {provider !== null && (
          <Button asChild variant="outline" className="mt-3 w-full" data-testid="button-provider-signin">
            <a href={PROVIDER_START}>Sign in through {provider}</a>
          </Button>
        )}
        {onEmergency && <EmergencySignIn onEmergency={onEmergency} />}
      </GlassCard>
    </div>
  );
}
