/**
 * Signing in through the operator's identity provider, as the pages see it: whether
 * there is one, by OpenID Connect or by SAML, and what it is called (GET
 * /api/auth/providers), and what a sign-in that came back here says (`/?signin=<word>`,
 * server/oidc.ts SignInReason). No page waits for any of it.
 */
import { useEffect, useState } from "react";

export const PROVIDER_START = "/api/auth/oidc/start";
/** The same by SAML (server/saml.ts). */
export const SAML_START = "/api/auth/saml/start";

/** Where a SAML sign-in begins, to end on the page somebody is at now. The server judges that page again, twice. */
export function samlStart({ pathname, search }: Pick<Location, "pathname" | "search">): string {
  const back = pathname === "/" || pathname === "/login" || new URLSearchParams(search).has("signin") ? "" : pathname + search;
  return back === "" ? SAML_START : `${SAML_START}?next=${encodeURIComponent(back)}`;
}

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
  backend_away: "Athena-Backend, which checks this sign-in, did not answer. Sign in with a password, or try again shortly.",
  no_https: "Signing in through this identity provider is off, because this console is not served over https.",
  not_finished: "This console could not finish that sign-in, so nobody was signed in. Try again shortly, or sign in with a password.",
  linked: "Your sign-in is linked. You can sign in through your identity provider from now on.",
};

/** What a sign-in that came back says, or null. Only a word this page knows: nothing from the address is shown. */
export function signInSaid(search: string): string | null {
  return SAID[new URLSearchParams(search).get("signin") ?? ""] ?? null;
}

export interface Providers {
  /** What the OpenID Connect provider is called; null while there is none, or that is not known. */
  oidc: string | null;
  /** The SAML one; `needsHttps`: it is set up, and off because this console is not served over https. */
  saml: { label: string; needsHttps: boolean } | null;
}

/** The providers people may sign in through: none, until the server has said. */
export function useProviders(): Providers {
  const [providers, setProviders] = useState<Providers>({ oidc: null, saml: null });
  useEffect(() => {
    let gone = false;
    fetch("/api/auth/providers", { credentials: "include" })
      .then(async (answer) => {
        const body = answer.ok ? ((await answer.json()) as { oidc?: { label?: unknown } | null; saml?: { label?: unknown; needsHttps?: unknown } | null }) : null;
        if (gone || body === null) return;
        const { oidc, saml } = body;
        setProviders({
          oidc: typeof oidc?.label === "string" ? oidc.label : null,
          saml: typeof saml?.label === "string" ? { label: saml.label, needsHttps: saml.needsHttps === true } : null,
        });
      })
      .catch(() => undefined);
    return () => { gone = true; };
  }, []);
  return providers;
}

/** What the provider is called that an account here can be linked at; null while there is none, or that is not known. */
export function useProviderLabel(): string | null {
  const { oidc, saml } = useProviders();
  return oidc ?? (saml !== null && !saml.needsHttps ? saml.label : null);
}

/** Who this browser came back from a SAML provider as, where nobody here has linked them: what an administrator needs, as the provider writes it. */
export function useUnlinked(): { issuer: string; subject: string } | null {
  const [person, setPerson] = useState<{ issuer: string; subject: string } | null>(null);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("signin") !== "no_role") return;
    let gone = false;
    fetch("/api/auth/saml/who", { credentials: "include" })
      .then(async (answer) => {
        const said = answer.ok ? ((await answer.json()) as { person?: { issuer?: unknown; subject?: unknown } | null }).person : null;
        if (!gone && typeof said?.issuer === "string" && typeof said.subject === "string") setPerson({ issuer: said.issuer, subject: said.subject });
      })
      .catch(() => undefined);
    return () => { gone = true; };
  }, []);
  return person;
}
