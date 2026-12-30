import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import StoreNotice from "@/components/StoreNotice";
import { OfTheHouse, Owl, arcPath, keyPath } from "@/components/look/marks";
import gate from "@assets/look/athena-gate.avif";
import gateWebp from "@assets/look/athena-gate.webp";
import gatePhone from "@assets/look/athena-gate-phone.avif";
import gatePhoneWebp from "@assets/look/athena-gate-phone.webp";
import EmergencySignIn from "@/components/EmergencySignIn";
import { PROVIDER_START, samlStart, signInSaid, useProviders, useUnlinked } from "@/lib/providerSignIn";
import { login, type SlowedSignIn } from "@/utils/auth";
import type { PublicUser } from "@shared/schema";
import type { SignedOut } from "@shared/signed-out";
import { SLOGAN } from "@shared/slogan";
import { timeOf } from "@/components/OwedPauses";

/** The rim of her shield, which is the edge of the picture: a tenth of the window's height is 100 of these units. */
const RIM = [882, 912].map((r) => arcPath(120, 500, r, 40, 140)).join("");
const BAND = arcPath(120, 500, 897, 40, 140);
const RIM_KEY = keyPath(120, 500, 888, 906, 40, 140, 58);
/** Gold dust: where each mote is, how large, how late it rises and how far it drifts. It rises twice and rests. */
const MOTES = Array.from({ length: 26 }, (_, n) => ({
  left: `${5 + ((n * 37) % 90)}%`, top: `${30 + ((n * 23) % 65)}%`, size: `${(2 + ((n * 7) % 20) / 10).toFixed(1)}px`,
  late: `${((n * 13) % 70) / 10}s`, aside: `${((n * 19) % 53) - 26}px`,
}));

/** What stands beside the form: decoration alone, hidden from a screen reader, and the form waits for none of it. */
function Gate() {
  return (
    <>
      <div className="gate-picture" aria-hidden="true">
        <picture>
          <source media="(max-width: 899px)" srcSet={gatePhone} type="image/avif" />
          <source media="(max-width: 899px)" srcSet={gatePhoneWebp} type="image/webp" />
          <source srcSet={gate} type="image/avif" />
          <img src={gateWebp} alt="" decoding="async" />
        </picture>
        <div className="motes">
          {MOTES.map((one, n) => <i key={n} style={{ left: one.left, top: one.top, width: one.size, height: one.size, "--late": one.late, "--aside": one.aside } as CSSProperties} />)}
        </div>
      </div>
      <svg className="gate-line" viewBox="0 0 1040 1000" aria-hidden="true">
        <path className="band" d={BAND} />
        <path strokeWidth="1.5" d={RIM} />
        <path strokeWidth="1.7" d={RIM_KEY} />
      </svg>
    </>
  );
}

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
  const { oidc, saml } = useProviders();
  const unlinked = useUnlinked();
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
      setError("Please enter user name and password.");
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
    <div className="gate">
      <Gate />
      <main className="gate-side">
        <div className="gate-in">
          <div className="brand"><Owl size={44} /><b>ATHENA</b></div>
          <h1 className="gate-lead">{SLOGAN[0]} <em>{SLOGAN[1]}</em></h1>
          <p className="myth">She looked at the whole city, not at one door.</p>

        <StoreNotice signedIn={false} className="rounded-lg border px-3" />

        {signedOut !== null && (
          <p role="status" className="rounded-lg border border-look/60 p-3 text-sm" data-testid="text-signed-out">
            {signedOut.message} This was at {timeOf(signedOut.at)}.
          </p>
        )}

        <form onSubmit={handleSubmit} className="grid gap-3.5">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-bad/10 border border-bad/30 text-destructive text-sm"
              data-testid="text-login-error"
            >
              {error}{unlinked !== null && " They need the two values below."}
            </div>
          )}

          {slowed !== null && (
            <p role="status" className="rounded-lg border border-look/60 p-3 text-sm" data-testid="text-sign-in-slowed">
              {slowed.message} This page sends it again by itself then.
            </p>
          )}

          <div className="grid gap-1.5">
            <Label htmlFor="username">User name</Label>
            <Input
              id="username"
              name="username"
              type="text"
              value={username}
              onChange={(e) => { giveUp(); setUsername(e.target.value); }}
              autoComplete="username"
              autoFocus
              required
              data-testid="input-username"
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              value={password}
              onChange={(e) => { giveUp(); setPassword(e.target.value); }}
              autoComplete="current-password"
              required
              data-testid="input-password"
            />
          </div>

          <Button type="submit" className="w-full" disabled={loading} data-testid="button-signin">
            {slowed !== null ? "Waiting to sign in..." : loading ? "Signing in..." : "Sign in"}
          </Button>
        </form>
        {oidc !== null && (
          <Button asChild variant="outline" className="gate-field w-full" data-testid="button-provider-signin">
            <a href={PROVIDER_START}>Sign in through {oidc}</a>
          </Button>
        )}
        {saml !== null && !saml.needsHttps && (
          <Button asChild variant="outline" className="gate-field w-full" data-testid="button-saml-signin">
            <a href={samlStart(window.location)}>Sign in through {saml.label}</a>
          </Button>
        )}
        {saml?.needsHttps && (
          <p className="text-[13px] text-muted-foreground" data-testid="text-saml-needs-https">
            Signing in through {saml.label} is off, because this console is not served over https.
          </p>
        )}
        {onEmergency && <EmergencySignIn onEmergency={onEmergency} />}
        {unlinked === null
          ? <p className="text-[13px] text-muted-foreground">No account yet? The person who runs this console can add you.</p>
          : (
            // Below the way to the stops, which stays where it is.
            <div className="rounded-lg border border-input p-3 text-[13px]" data-testid="text-unlinked">
              <p>For the administrator, exactly as written here:</p>
              <dl className="mt-2 grid gap-1.5">
                <div><dt className="text-muted-foreground">Provider</dt><dd className="select-all break-all font-mono">{unlinked.issuer}</dd></div>
                <div><dt className="text-muted-foreground">Its name for you</dt><dd className="select-all break-all font-mono">{unlinked.subject}</dd></div>
              </dl>
            </div>
          )}
        </div>
        <OfTheHouse className="pb-6 text-muted-foreground" />
      </main>
    </div>
  );
}
