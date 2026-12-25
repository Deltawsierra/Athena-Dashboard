// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * SAFETY: the screen shown when a page crashes while it is drawn (components/ErrorBoundary.tsx)
 * keeps the kill switch, and a way to the Failsafe console. It is drawn with no read and with
 * no part of the page that crashed: here the console's own button and card are what crash,
 * wherever anything draws one.
 */

const crash = () => { throw new Error("a part of the page could not be drawn"); };
vi.mock("@/components/ui/button", () => ({ Button: crash, buttonVariants: () => "" }));
vi.mock("@/components/GlassCard", () => ({ default: crash }));

let sent: Array<{ line: string; body: unknown }> = [];
let answer: () => Promise<Response>;
const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
beforeEach(() => {
  sent = [];
  // As the switch's route answers (server/routes.ts PATCH /api/ai-control): each stop it sent, and what the engine said of it.
  answer = () => json(200, {
    killSwitchEnabled: true, stops: { listed: true, scans: [
      { testId: "t1", runId: "r1", target: "https://one.example", stopped: true, detail: "aborting" },
      { testId: "t2", runId: "r2", target: "https://two.example", stopped: false, detail: "the engine did not answer" },
    ] }, engineRuns: { listed: true, runs: [] },
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    sent.push({ line: `${init?.method ?? "GET"} ${url}`, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    return answer();
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function crashed(failsafe?: () => JSX.Element) {
  const { default: ErrorBoundary } = await import("@/components/ErrorBoundary");
  const Page = () => crash();
  render(<ErrorBoundary failsafe={failsafe}><Page /></ErrorBoundary>);
}

describe("a page that crashed while it was drawn", () => {
  it("offers the kill switch, reads nothing first, and says what came of the press", async () => {
    await crashed();
    expect(screen.getByText("Something went wrong")).toBeTruthy();
    expect(sent, "nothing is read").toEqual([]);
    fireEvent.click(screen.getByTestId("button-crash-kill-switch"));
    await waitFor(() => expect(screen.getByTestId("text-crash-kill-switch").textContent).toBe(
      "The kill switch is engaged; 2 running scans were sent a stop; the engine accepted 1; 1 could not be stopped (https://two.example: the engine did not answer). " +
      "They may still be running: stop them from the scan screens, or pause the engine from the Failsafe console. The engine listed no other live run."));
    expect(screen.getByTestId("text-crash-kill-switch").getAttribute("data-took")).toBe("false");
    expect(sent).toEqual([{ line: "PATCH /api/ai-control", body: { killSwitchEnabled: true } }]);
  });

  it("a press that hangs is sent again by the next one, and one the server refuses is said as refused", async () => {
    answer = () => new Promise(() => undefined);
    await crashed();
    const press = screen.getByTestId("button-crash-kill-switch") as HTMLButtonElement;
    fireEvent.click(press);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(press.disabled).toBe(false);
    answer = () => json(403, { message: "Admin role required" });
    fireEvent.click(press);
    await waitFor(() => expect(screen.getByTestId("text-crash-kill-switch").textContent).toBe(
      "Refused: the kill switch was not engaged, and no stop was sent. This server says: Admin role required. It takes this press from an administrator only."));
    expect(sent).toHaveLength(2);
  });

  it("opens the Failsafe console here when asked; one that crashes too is said, and the rest of the screen stays", async () => {
    await crashed(() => <p>the failsafe console</p>);
    expect(screen.queryByText("the failsafe console")).toBeNull();
    fireEvent.click(screen.getByTestId("button-crash-failsafe"));
    expect(screen.getByText("the failsafe console")).toBeTruthy();
    cleanup();
    await crashed(() => crash());
    fireEvent.click(screen.getByTestId("button-crash-failsafe"));
    expect(screen.getByTestId("text-crash-failsafe").textContent).toContain("could not be drawn here either");
    expect(screen.getByTestId("button-crash-kill-switch")).toBeTruthy();
    // The way that needs none of the console's files.
    expect(screen.getByTestId("link-stop-page").getAttribute("href")).toBe("/stop");
  });
});
