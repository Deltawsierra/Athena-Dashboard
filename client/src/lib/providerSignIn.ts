/**
 * Signing in through the operator's identity provider, as the pages see it: whether
 * there is one and what it is called (GET /api/auth/providers), and what a sign-in
 * that came back here says (`/?signin=<word>`, server/oidc.ts SignInReason).
 */
import { useEffect, useState } from "react";

export const PROVIDER_START = "/api/auth/oidc/start";

const SAID: Record<string, string> = {
  off: "Signing in through an identity provider is not set up here.",
  unreachable: "The identity provider did not answer. Sign in with a password, or try again shortly.",
  expired: "That sign-in was not finished in this browser in time. Begin it again.",
  cancelled: "The sign-in was ended at the identity provider.",
  not_accepted: "What the identity provider sent back was not accepted, so nobody was signed in. An administrator finds why in the audit log.",
  busy: "Too many people are signing in at once. Try again in a moment.",
  no_role: "Your identity provider knows you, and nobody here has given you an account yet. An administrator can, on the Teams page.",
  not_active: "Your account here is not active. Ask an administrator.",
  already_linked: "Nothing was linked: that sign-in, or this account, is linked to another already.",
  not_signed_in: "Nothing was linked: you were signed out here before it was finished.",
  linked: "Your sign-in is linked. You can sign in through your identity provider from now on.",
};

/** What a sign-in that came back says, or null. Only a word this page knows: nothing from the address is shown. */
export function signInSaid(search: string): string | null {
  return SAID[new URLSearchParams(search).get("signin") ?? ""] ?? null;
}

/** What the provider is called; null while there is none, or that is not known. */
export function useProviderLabel(): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    fetch("/api/auth/providers", { credentials: "include" })
      .then(async (answer) => {
        const body = answer.ok ? ((await answer.json()) as { oidc?: { label?: unknown } | null }) : null;
        if (!gone && typeof body?.oidc?.label === "string") setLabel(body.oidc.label);
      })
      .catch(() => undefined);
    return () => { gone = true; };
  }, []);
  return label;
}
