// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import App from "@/App";
import ProviderPeoplePanel from "@/components/ProviderPeoplePanel";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { signInSaid } from "@/lib/providerSignIn";
import { _resetOwedPausesForTests } from "@/lib/owedPauses";
import LinkSignIn from "@/pages/LinkSignIn";

/** The page side of signing in through an identity provider (server/oidc.ts, server/auth.ts whyStopsOnly). */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const user = { id: "u-1", username: "ann", role: "admin", email: null, isActive: true, mustChangePassword: false, createdAt: new Date().toISOString() };
let sent: string[];
let answers: Record<string, () => Response>;

beforeEach(() => {
  sent = [];
  answers = {
    "GET /health": () => json({ status: "ok" }),
    "GET /api/auth/providers": () => json({ oidc: { label: "Example Works" } }),
    "GET /api/stop-list": () => json({ scans: [{ testId: "t-1", runId: "run-1", target: "https://t.example/", status: "running", startedAt: null }], retests: [], deployments: [] }),
    "PATCH /api/ai-control": () => json({ killSwitchEnabled: true }),
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    sent.push(init?.body ? `${key} ${init.body}` : key);
    return (answers[key] ?? (() => json({ message: "not answered in this test" }, 503)))();
  }));
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  window.history.replaceState(null, "", "/");
});
afterEach(() => { cleanup(); _resetOwedPausesForTests(); queryClient.clear(); vi.unstubAllGlobals(); });

describe("signing in through an identity provider, on the page", () => {
  it("is offered beside the password by the provider's name, and says why the last one did not go through", async () => {
    window.history.replaceState(null, "", "/?signin=no_role");
    answers["GET /api/auth/check"] = () => json({ authenticated: false });
    render(<App />);
    const button = await screen.findByTestId("button-provider-signin");
    expect(button.textContent).toBe("Sign in through Example Works");
    expect(button.getAttribute("href") ?? button.querySelector("a")?.getAttribute("href")).toBe("/api/auth/oidc/start");
    expect(screen.getByTestId("text-login-error").textContent).toContain("nobody here has given you an account yet");
    expect(screen.getByTestId("input-password")).toBeTruthy();
    // Only a word this page knows is said, and nothing out of the address.
    expect(signInSaid("?signin=%3Cb%3Ehello%3C/b%3E")).toBeNull();
  });

  it.each([["old", "over eight hours ago"], ["refused", "no longer vouches"], ["silent", "has not answered for an hour"]])("a session that is %s says why, and has every stop and a way to sign in again", async (why, words) => {
    answers["GET /api/auth/check"] = () => json({ authenticated: true, user, stopsOnly: why });
    render(<App />);
    expect((await screen.findByTestId("text-why-stops-only")).textContent).toContain(words);
    expect(await screen.findByTestId("button-stop-scan-t-1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /kill switch/i }));
    await screen.findByText(/The kill switch is engaged/);
    expect(sent).toContain('PATCH /api/ai-control {"killSwitchEnabled":true}');
    expect(screen.getByTestId("button-sign-in-again").getAttribute("href")).toBe("/api/auth/oidc/start");
  });

  it("turns to that page, never to the sign-in, when a request is refused for it", async () => {
    let why: string | undefined;
    answers["GET /api/auth/check"] = () => json({ authenticated: true, user, ...(why ? { stopsOnly: why } : {}) });
    answers["GET /api/clients"] = () => json({ code: "sign_in_again", message: "Sign in again for this." }, 403);
    render(<App />);
    await screen.findByTestId("button-account");
    why = "refused";
    await apiRequest("GET", "/api/clients").catch(() => undefined);
    await screen.findByTestId("stops-only-page");
    expect(screen.queryByTestId("input-password")).toBeNull();
  });

  it("an account is linked with its password, and the browser goes where the server says", async () => {
    answers["GET /api/auth/oidc/mine"] = () => json({ label: "Example Works", linked: null });
    answers["POST /api/auth/oidc/link"] = () => json({ message: "Nothing was linked: the password is incorrect." }, 400);
    const go = vi.fn();
    render(<QueryClientProvider client={queryClient}><LinkSignIn go={go} /></QueryClientProvider>);
    fireEvent.change(await screen.findByTestId("input-link-password"), { target: { value: "a-password" } });
    fireEvent.click(screen.getByTestId("button-link-sign-in"));
    expect((await screen.findByTestId("text-link-error")).textContent).toContain("the password is incorrect");
    answers["POST /api/auth/oidc/link"] = () => json({ url: "https://idp.example/authorize" });
    fireEvent.click(screen.getByTestId("button-link-sign-in"));
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://idp.example/authorize"));
  });

  it("an administrator gives somebody waiting an account by name, and nothing is drawn where there is no provider", async () => {
    const waiting = { id: "p-1", issuer: "https://idp.example", subject: "s-1", name: "Ann Example", email: "ann@people.test", username: null as string | null, lastSeenAt: new Date().toISOString(), timesSeen: 1 };
    let people = [waiting];
    answers["GET /api/provider-identities"] = () => json({ label: "Example Works", people });
    answers["POST /api/provider-identities/p-1/accept"] = () => { people = [{ ...waiting, username: "ann" }]; return json({}, 201); };
    answers["DELETE /api/provider-identities/p-1"] = () => { people = []; return json({ success: true }); };
    const shown = render(<QueryClientProvider client={queryClient}><ProviderPeoplePanel /></QueryClientProvider>);
    expect((await screen.findByTestId("waiting-p-1")).textContent).toContain("Ann Example");
    fireEvent.change(screen.getByTestId("input-accept-p-1"), { target: { value: "ann" } });
    fireEvent.click(screen.getByTestId("button-accept-p-1"));
    expect((await screen.findByTestId("linked-p-1")).textContent).toContain("account ann");
    expect(sent).toContain('POST /api/provider-identities/p-1/accept {"username":"ann","role":"user"}');
    fireEvent.click(screen.getByTestId("button-unlink-p-1"));
    await waitFor(() => expect(screen.queryByTestId("linked-p-1")).toBeNull());
    shown.unmount();
    queryClient.clear();
    answers["GET /api/provider-identities"] = () => json({ label: null, people: [] });
    render(<QueryClientProvider client={queryClient}><ProviderPeoplePanel /></QueryClientProvider>);
    await waitFor(() => expect(sent.filter((one) => one === "GET /api/provider-identities").length).toBeGreaterThan(2));
    expect(screen.queryByTestId("provider-people")).toBeNull();
  });
});
