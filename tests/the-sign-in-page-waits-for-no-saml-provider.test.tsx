// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import App from "@/App";
import { queryClient } from "@/lib/queryClient";
import { samlStart } from "@/lib/providerSignIn";
import LinkSignIn from "@/pages/LinkSignIn";

/** The page side of signing in through a SAML provider (server/saml.ts). */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let sent: string[];
let answers: Record<string, () => Response | Promise<Response>>;

beforeEach(() => {
  sent = [];
  answers = {
    "GET /health": () => json({ status: "ok" }),
    "GET /api/auth/check": () => json({ authenticated: false }),
    "GET /api/auth/providers": () => json({ oidc: null, saml: { label: "Example Works" } }),
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    sent.push(key);
    return (answers[key] ?? (() => json({ message: "not answered in this test" }, 503)))();
  }));
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  window.history.replaceState(null, "", "/");
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });

describe("a SAML provider on the sign-in page", () => {
  it("has the password and the emergency stop there while the list of providers never answers", async () => {
    answers["GET /api/auth/providers"] = () => new Promise<Response>(() => undefined);
    render(<App />);
    expect(await screen.findByTestId("input-password")).toBeTruthy();
    fireEvent.click(screen.getByTestId("button-emergency-open"));
    expect(screen.getByTestId("input-emergency-code")).toBeTruthy();
    expect(screen.queryByTestId("button-saml-signin")).toBeNull();
  });

  it("is one quiet button below the password, which asks to come back to the page somebody was at", async () => {
    window.history.replaceState(null, "", "/findings?severity=high");
    render(<App />);
    const button = await screen.findByTestId("button-saml-signin");
    expect([button.textContent, button.getAttribute("href")]).toEqual(["Sign in through Example Works", "/api/auth/saml/start?next=%2Ffindings%3Fseverity%3Dhigh"]);
    expect(screen.getByTestId("button-signin").compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(samlStart({ pathname: "/", search: "?signin=expired" })).toBe("/api/auth/saml/start");
  });

  it("shows somebody nobody has linked the two values an administrator needs, and none out of the address", async () => {
    window.history.replaceState(null, "", "/?signin=no_role&subject=somebody-else");
    answers["GET /api/auth/saml/who"] = () => json({ person: { issuer: "https://idp.test/", subject: "Uz2Pqz1X7pxe" } });
    render(<App />);
    const shown = (await screen.findByTestId("text-unlinked")).textContent;
    expect(shown).toContain("https://idp.test/");
    expect(shown).toContain("Uz2Pqz1X7pxe");
    expect(document.body.textContent).not.toContain("somebody-else");
    expect(screen.getByTestId("button-emergency-open").compareDocumentPosition(screen.getByTestId("text-unlinked")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("text-login-error").textContent).toContain("An administrator can");
  });

  it("says that it is off where the console is not served over https, and offers no button", async () => {
    answers["GET /api/auth/providers"] = () => json({ oidc: null, saml: { label: "Example Works", needsHttps: true } });
    render(<App />);
    expect((await screen.findByTestId("text-saml-needs-https")).textContent).toContain("not served over https");
    expect(screen.queryByTestId("button-saml-signin")).toBeNull();
  });

  it("signs in again there from a session that holds its stops alone, and links an account there", async () => {
    answers["GET /api/auth/check"] = () => json({ authenticated: true, stopsOnly: "old", through: "saml", user: { id: "u-1", username: "ann", role: "user", email: null, isActive: true, mustChangePassword: false, createdAt: new Date().toISOString() } });
    render(<App />);
    expect((await screen.findByTestId("button-sign-in-again")).getAttribute("href")).toBe("/api/auth/saml/start");
    cleanup();
    answers["GET /api/auth/oidc/mine"] = () => json({ label: null, saml: "Example Works", linked: null });
    answers["POST /api/auth/saml/link"] = () => json({ url: "https://idp.test/sso?SAMLRequest=1" });
    const go = vi.fn();
    render(<QueryClientProvider client={queryClient}><LinkSignIn go={go} /></QueryClientProvider>);
    fireEvent.change(await screen.findByTestId("input-link-password"), { target: { value: "a-password" } });
    fireEvent.click(screen.getByTestId("button-link-saml"));
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://idp.test/sso?SAMLRequest=1"));
    expect(sent).not.toContain("POST /api/auth/oidc/link");
  });
});
