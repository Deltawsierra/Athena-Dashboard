// @vitest-environment jsdom
/**
 * A dialog is never taller than the window, and the failsafe command console
 * keeps what the command is, how many operators have signed and its buttons
 * in view while only its steps scroll.
 *
 * The dialogs are centred on the window (ui/dialog.tsx, ui/alert-dialog.tsx)
 * and had no height bound, so one taller than the window had its top and its
 * bottom off-screen, where no scroll reached them. The failsafe command
 * console (pages/Failsafe.tsx) grows with its signing steps: on a window
 * about 800 px high its title and "1 of 2 operator signatures" were cut off
 * above the window.
 *
 * jsdom lays nothing out, so this holds the structure the layout stands on:
 * the height bound and the scroll on the dialog itself, and, in the console,
 * which part scrolls and that the count and the buttons are outside it.
 *
 * SAFETY: the buttons that relay a stop's signature are in the part that
 * does not scroll, so no stop is below a scroll on a short window.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import Failsafe from "@/pages/Failsafe";
import { getQueryFn } from "@/lib/queryClient";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const classesOf = (element: Element) => (element.getAttribute("class") ?? "").split(/\s+/);
/** A height bound stated against the window's own height, whatever the margin kept. */
const boundToWindow = (element: Element) => classesOf(element).some((one) => /^max-h-\[.*100d?vh.*\]$/.test(one) || one === "max-h-screen" || one === "max-h-dvh");
const scrolls = (element: Element) => classesOf(element).some((one) => one === "overflow-y-auto" || one === "overflow-y-scroll" || one === "overflow-auto");

describe("a dialog is never taller than the window", () => {
  it("the dialog is bound to the window's height and scrolls inside itself", () => {
    render(
      <Dialog open>
        <DialogContent data-testid="plain-dialog">
          <DialogTitle>A title</DialogTitle>
          <DialogDescription>A description</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByTestId("plain-dialog");
    expect(boundToWindow(dialog), dialog.className).toBe(true);
    expect(scrolls(dialog), dialog.className).toBe(true);
  });

  it("so is the confirm dialog, where a stop is confirmed", () => {
    render(
      <AlertDialog open>
        <AlertDialogContent data-testid="confirm-dialog">
          <AlertDialogTitle>A title</AlertDialogTitle>
          <AlertDialogDescription>A description</AlertDialogDescription>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const dialog = screen.getByTestId("confirm-dialog");
    expect(boundToWindow(dialog), dialog.className).toBe(true);
    expect(scrolls(dialog), dialog.className).toBe(true);
  });

  it("a caller's own classes still keep the bound", () => {
    render(
      <Dialog open>
        <DialogContent className="flex max-w-2xl flex-col" data-testid="wide-dialog">
          <DialogTitle>A title</DialogTitle>
          <DialogDescription>A description</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByTestId("wide-dialog");
    expect(boundToWindow(dialog)).toBe(true);
    expect(scrolls(dialog)).toBe(true);
    expect(classesOf(dialog)).toContain("flex-col");
    expect(classesOf(dialog)).not.toContain("grid");
  });
});

const STATUS = { configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" };
const command = (uuid: string, action: string, requiredSignatures: number | null, status = "awaiting_signatures") => ({
  uuid, action, engineId: "athena-1", status, nonce: "n", reason: "r",
  issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  signers: ["alice"], requiredSignatures, createdAt: null, updatedAt: null,
});
const draftOf = (one: ReturnType<typeof command>) => ({
  command: one, signingBytes: "00",
  draft: { action: one.action, engine_id: one.engineId, nonce: one.nonce, issued_at: one.issuedAt, expires_at: one.expiresAt, reason: one.reason },
});
const base = { engineId: "athena-1", engineState: "running", engineStateAvailable: true, ready: [], recent: [] };

/** The page against a stubbed server, as the console's own tests mount it. */
function mount(served: { state: unknown; commands?: Record<string, unknown> }) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (u.startsWith("/api/failsafe/status")) return ok(STATUS);
    if (u.startsWith("/api/failsafe/state")) return ok(served.state);
    if (u.startsWith("/api/failsafe/audit")) return ok([]);
    const one = /^\/api\/failsafe\/commands\/([^/?]+)/.exec(u);
    if (one && served.commands?.[one[1]]) return ok(served.commands[one[1]]);
    return new Response(JSON.stringify({ message: "Not found" }), { status: 404 });
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: getQueryFn({ on401: "throw" }) } } });
  render(<QueryClientProvider client={client}><Failsafe /></QueryClientProvider>);
}

async function openConsole(one: ReturnType<typeof command>, state: Record<string, unknown>) {
  mount({ state: { ...base, ...state }, commands: { [one.uuid]: draftOf(one) } });
  await waitFor(() => expect(screen.queryByTestId(`button-open-${one.uuid}`)).not.toBeNull());
  fireEvent.click(screen.getByTestId(`button-open-${one.uuid}`));
  await waitFor(() => expect(screen.queryByTestId("text-signer-progress")).not.toBeNull());
}

describe("the failsafe command console on a short window", () => {
  it("a stand-down awaiting its second signature: the title, the count and the buttons are outside the part that scrolls", async () => {
    const standDown = command("sd-two", "stand_down", 2);
    await openConsole(standDown, { awaitingSignatures: [standDown] });

    const dialog = screen.getByTestId("dialog-failsafe-command");
    expect(boundToWindow(dialog), dialog.className).toBe(true);
    // A column: the parts share the dialog's bounded height, rather than each taking its own.
    expect(classesOf(dialog)).toContain("flex");
    expect(classesOf(dialog)).toContain("flex-col");

    const steps = screen.getByTestId("command-console-steps");
    expect(scrolls(steps), steps.className).toBe(true);
    // It can give up height to the parts that stay in view, down to a least height of its own.
    expect(classesOf(steps)).toContain("flex-1");
    expect(classesOf(steps).some((one) => one.startsWith("min-h-["))).toBe(true);
    // The steps are what scrolls.
    expect(steps.textContent).toMatch(/Step 1 — sign these exact bytes/);
    expect(steps.contains(screen.getByTestId("input-signature"))).toBe(true);

    // What stays in view above: the dialog's title, the command and the signature count.
    const title = screen.getByText("Failsafe command");
    const progress = screen.getByTestId("text-signer-progress");
    expect(progress.textContent).toMatch(/1 of 2 operator signatures/);
    for (const [name, element] of [["title", title], ["count", progress]] as const) {
      expect(dialog.contains(element), name).toBe(true);
      expect(steps.contains(element), `${name} is inside the part that scrolls`).toBe(false);
    }
    const head = screen.getByTestId("command-console-head");
    expect(head.contains(progress)).toBe(true);
    expect(classesOf(head)).toContain("shrink-0");
    expect(scrolls(head)).toBe(false);

    // What stays in view below: the signature is relayed, and the console closed, without a scroll.
    const actions = screen.getByTestId("command-console-actions");
    expect(classesOf(actions)).toContain("shrink-0");
    expect(scrolls(actions)).toBe(false);
    for (const id of ["button-submit-signature", "button-close-console", "button-cancel-command"]) {
      const button = screen.getByTestId(id);
      expect(actions.contains(button), id).toBe(true);
      expect(steps.contains(button), `${id} is inside the part that scrolls`).toBe(false);
    }
  });

  it("a fully signed command has no steps to scroll past, and still shows its count and Close", async () => {
    const ready = command("sd-ready", "stand_down", 1, "ready");
    await openConsole(ready, { awaitingSignatures: [], ready: [ready] });
    const steps = screen.getByTestId("command-console-steps");
    expect(steps.textContent).toMatch(/Fully signed/);
    expect(steps.textContent).not.toMatch(/Step 1/);
    expect(steps.contains(screen.getByTestId("text-signer-progress"))).toBe(false);
    expect(screen.getByTestId("command-console-actions").contains(screen.getByTestId("button-close-console"))).toBe(true);
    expect(screen.queryByTestId("button-submit-signature")).toBeNull();
  });
});
