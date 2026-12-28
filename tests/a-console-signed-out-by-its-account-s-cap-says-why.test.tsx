// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import App from "@/App";
import { signedOutFrom } from "@shared/signed-out";

// The decorative layers want a GPU and a layout engine jsdom does not have; the app is what is under test.
vi.mock("@/components/three/AmbientField", () => ({ default: () => null }));
vi.mock("@/components/MagneticCursor", () => ({ default: () => null }));
vi.mock("@/components/CursorGlow", () => ({ default: () => null }));
vi.mock("@/components/SmoothScroll", () => ({ default: ({ children }: { children: unknown }) => children }));

/**
 * A console whose session the server ended, because its account signed in at one
 * place too many (tests/an-account-past-its-cap-loses-the-session-it-used-least-
 * recently-and-no-stop.test.ts), goes to the sign-in page and says why: whoever comes
 * back to it finds neither an unexplained sign-in page nor an empty screen.
 */

const AT = new Date().toISOString();
const WHY = "You were signed out here because your account signed in at more than 50 places, and this one had been used least recently. Sign in again to go on: that signs out the next one.";
const signedOut = { message: WHY, at: AT };
const USER = { id: "u1", username: "admin", role: "admin", email: null, isActive: true, mustChangePassword: false, createdAt: "2026-01-01T00:00:00Z" };

let ended: boolean;
function serve(check: () => unknown) {
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    // The hardest case: every answer is there at once, so a page that reads again before it is drawn again never
    // comes to its sign-in page. A slow device beside a quick server is such a case.
    const url = String(input);
    const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url === "/api/auth/check") return answer(200, check());
    if (url === "/api/auth/login" && init?.method === "POST") { ended = false; return answer(200, { user: USER }); }
    if (url === "/health") return answer(200, { status: "ok" });
    return ended ? answer(401, { message: WHY, signedOut }) : answer(404, { message: "not found" });
  }));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const said = () => screen.queryByTestId("text-signed-out")?.textContent ?? "";

describe("a console signed out by its account's cap", () => {
  it("open as it happens, goes to the sign-in page and says why and when; signed in again, says it no more", async () => {
    ended = true;
    serve(() => ({ authenticated: true, user: USER }));
    render(<App />);
    await waitFor(() => expect(said()).toBe(`${WHY} This was at ${new Date(AT).toLocaleTimeString()}.`));
    expect(screen.getByTestId("button-signin")).toBeTruthy();
    fireEvent.change(screen.getByTestId("input-username"), { target: { value: "admin" } });
    fireEvent.change(screen.getByTestId("input-password"), { target: { value: "whatever-it-is" } });
    await act(async () => { fireEvent.click(screen.getByTestId("button-signin")); });
    await waitFor(() => expect(screen.queryByTestId("button-signin")).toBeNull());
    expect(said()).toBe("");
  });

  it("opened after it happened, says so on the sign-in page it opens on", async () => {
    ended = true;
    serve(() => ({ authenticated: false, signedOut }));
    render(<App />);
    await waitFor(() => expect(said()).toContain(WHY));
  });

  it("one that was only never signed in, or an answer that says it badly, gives no reason", async () => {
    ended = false;
    serve(() => ({ authenticated: false, signedOut: { message: 5 } }));
    render(<App />);
    await waitFor(() => expect(screen.getByTestId("button-signin")).toBeTruthy());
    expect(said()).toBe("");
    for (const odd of [null, "x", {}, { signedOut: null }, { signedOut: "x" }, { signedOut: { message: "", at: AT } }, { signedOut: { message: WHY } }]) {
      expect(signedOutFrom(odd), JSON.stringify(odd)).toBeNull();
    }
  });
});
