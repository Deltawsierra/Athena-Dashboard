// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import Login from "@/pages/Login";

/**
 * After several wrong passwords for an account from one address its next answer takes
 * longer (server/sign-in-pace.ts). One whose turn is near is held by the server; one
 * further off is answered with when to send it again. The sign-in page says so and
 * sends it itself, so that whoever has the right password only waits.
 */

const USER = { id: "u1", username: "admin", role: "admin", email: null, isActive: true, mustChangePassword: false, createdAt: "2026-01-01T00:00:00Z" };
const SLOWED = { status: 429, body: { message: "The next answer takes longer: it can be tried again in 30 seconds.", tryAgainInSeconds: 30 } };
let sent: unknown[];
let answers: Array<{ status: number; body: unknown }>;
const onAuthenticated = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url) === "/health") return new Response('{"status":"ok"}', { status: 200 });
    sent.push(JSON.parse(String(init?.body)));
    const { status, body } = answers.shift()!;
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); onAuthenticated.mockReset(); });

const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function submit() {
  render(<Login onAuthenticated={onAuthenticated} />);
  type("input-username", "admin");
  type("input-password", "the-right-one");
  fireEvent.click(screen.getByTestId("button-signin"));
  await pass(0);
}
const said = () => screen.queryByTestId("text-sign-in-slowed")?.textContent ?? "";

describe("a sign-in that is slowed", () => {
  it("says so, is sent again when it may be, as often as it takes, and lets its person in", async () => {
    answers = [SLOWED, SLOWED, { status: 200, body: { user: USER } }];
    await submit();
    expect(said()).toBe(`${SLOWED.body.message} This page sends it again by itself then.`);
    expect(screen.queryByTestId("text-login-error")).toBeNull();
    await pass(29_000);
    expect(sent).toHaveLength(1);
    await pass(1_100);
    expect(sent).toHaveLength(2);
    await pass(30_100);
    expect(sent).toEqual([1, 2, 3].map(() => ({ username: "admin", password: "the-right-one" }))); // pragma: allowlist secret
    expect(onAuthenticated).toHaveBeenCalledWith(USER);
  });

  it("found wrong when its turn comes, says that", async () => {
    answers = [SLOWED, { status: 401, body: {} }];
    await submit();
    await pass(30_100);
    expect(screen.getByTestId("text-login-error").textContent).toBe("Incorrect user name or password.");
    expect(said()).toBe("");
  });

  it("is given up when something else is typed: the old password is not sent", async () => {
    answers = [SLOWED, { status: 200, body: { user: USER } }];
    await submit();
    type("input-password", "another");
    await pass(0);
    expect(said()).toBe("");
    await pass(60_000);
    expect(sent).toHaveLength(1);
    fireEvent.click(screen.getByTestId("button-signin"));
    await pass(0);
    expect(sent.at(-1)).toEqual({ username: "admin", password: "another" }); // pragma: allowlist secret
    expect(onAuthenticated).toHaveBeenCalledTimes(1);
  });

  it("an answer that names no time, or no sensible one, is only said", async () => {
    for (const tryAgainInSeconds of [undefined, 0, -5, 1e9, "30"]) {
      answers = [{ status: 429, body: { message: "Not now.", tryAgainInSeconds } }];
      await submit();
      expect(screen.getByTestId("text-login-error").textContent).toBe("Not now.");
      await pass(60_000);
      cleanup();
    }
    expect(sent).toHaveLength(5);
  });
});
