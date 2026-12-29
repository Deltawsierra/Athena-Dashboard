/**
 * Linking one's own provider sign-in to the account one already has here: from a
 * signed-in session, with that account's password (server/routes.ts). Never done by a
 * matching email address.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import GlassCard from "@/components/GlassCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/loaded";
import { apiFetch } from "@/lib/queryClient";
import { signInSaid } from "@/lib/providerSignIn";

export default function LinkSignIn({ go = (url: string) => window.location.assign(url) }: { go?: (url: string) => void }) {
  const mine = useQuery<{ label: string | null; saml?: string; linked: { name: string | null; linkedAt: string | null; how?: "saml" } | null }>({ queryKey: ["/api/auth/oidc/mine"] });
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const link = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // The button that was pressed says which provider; Enter presses the first.
    const pressed = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    const saml = pressed === "saml" || (pressed !== "oidc" && mine.data?.label == null);
    setError(null);
    setSending(true);
    try {
      const answer = saml ? await apiFetch("POST", "/api/auth/saml/link", { password }) : await apiFetch("POST", "/api/auth/oidc/link", { password });
      const body = (await answer.json().catch(() => null)) as { url?: unknown; message?: unknown } | null;
      if (answer.ok && typeof body?.url === "string") return go(body.url);
      setError(typeof body?.message === "string" ? body.message : `This server answered HTTP ${answer.status}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  const said = signInSaid(window.location.search);
  const labels = [mine.data?.label, mine.data?.saml].filter((one): one is string => typeof one === "string");
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-6">
      <GlassCard>
        <h1 className="page-title">Sign in through your identity provider</h1>
        {said !== null && <p className="mt-2 text-sm text-foreground" role="status">{said}</p>}
        {mine.isError && <p className="mt-2 text-sm text-sev-medium">Whether your sign-in is linked could not be read: {errorMessage(mine.error)}.</p>}
        {mine.data?.linked && (
          <p className="mt-2 text-sm text-muted-foreground" data-testid="text-linked">
            Your account is linked to {mine.data.linked.name ?? "a person with no name given"} at {(mine.data.linked.how === "saml" ? mine.data.saml : mine.data.label) ?? "your identity provider"}. An administrator can end that on the Teams page.
          </p>
        )}
        {mine.data && !mine.data.linked && labels.length > 0 && (
          <form onSubmit={link} className="mt-3 space-y-3">
            <p className="text-sm text-muted-foreground">
              Give your password here once. You are then sent to {labels.join(" or ")} to sign in, and from then on that sign-in opens this account.
            </p>
            {error !== null && <p role="alert" className="text-sm text-destructive" data-testid="text-link-error">{error}</p>}
            <div className="space-y-2">
              <Label htmlFor="link-password">Your password on this console</Label>
              <Input id="link-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required data-testid="input-link-password" />
            </div>
            <div className="flex flex-wrap gap-3">
              {mine.data.label !== null && <Button type="submit" value="oidc" disabled={sending} data-testid="button-link-sign-in">{sending ? "Asking..." : `Go to ${mine.data.label}`}</Button>}
              {mine.data.saml !== undefined && <Button type="submit" value="saml" disabled={sending} data-testid="button-link-saml">{sending ? "Asking..." : `Go to ${mine.data.saml}`}</Button>}
            </div>
          </form>
        )}
        {mine.data && !mine.data.linked && labels.length === 0 && (
          <p className="mt-2 text-sm text-muted-foreground">Signing in through an identity provider is not set up here.</p>
        )}
      </GlassCard>
    </div>
  );
}
