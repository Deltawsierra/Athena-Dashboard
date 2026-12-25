// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import DeploymentPause from "@/components/DeploymentPause";
import Assurance from "@/pages/Assurance";
import { queryClient } from "@/lib/queryClient";
import { OWED_TIMING, _resetOwedPausesForTests } from "@/lib/owedPauses";

/**
 * A deployment is paused from its own card on the Assurance page, beside the
 * decision a pause sets. One press sends it, with no question first; pressed
 * again, it is sent again, whatever became of the last. What the page says of it
 * is one fact at a time: sent and not answered; held by the backend, once an
 * answer or the record says so; owed, while the server sends it again. It never
 * reads "paused" of a press alone.
 *
 * Lifting is a control of its own: asked for with a reason, and confirmed.
 */

const DEP = "11111111-2222-4333-8444-555555555555";
const FIRST = "2026-12-25T10:20:03.000Z";
const RECOMPUTE = `/api/assurance/deployments/${DEP}/recompute`;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

interface Sent { body: Record<string, unknown>; answer: (with_: Response) => void; cut: () => void }
let sent: Sent[] = [];
let owed: unknown[] = [];
let bodies: Record<string, unknown> = {};

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  Object.assign(OWED_TIMING, { owedMs: 30, otherwiseMs: 60, deadlineMs: 2_000 });
  sent = [];
  owed = [];
  bodies = {};
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    if (path === RECOMPUTE) {
      return new Promise<Response>((resolve, reject) => {
        sent.push({ body: JSON.parse(String(init?.body)), answer: resolve, cut: () => reject(new TypeError("Failed to fetch")) });
      });
    }
    if (path === "/api/assurance/owed-pauses") return Promise.resolve(json(200, { readAt: FIRST, pauses: owed }));
    return Promise.resolve(Object.hasOwn(bodies, path) ? json(200, bodies[path]) : json(404, { message: "not served" }));
  }));
});
afterEach(() => { cleanup(); _resetOwedPausesForTests(); queryClient.clear(); vi.unstubAllGlobals(); });

const read = vi.fn();
const control = (over: Partial<Parameters<typeof DeploymentPause>[0]> = {}) => (
  <DeploymentPause uuid={DEP} name="Edge gateway" decision="ready" readAt={Date.now()} admin onChanged={read} {...over} />
);
const show = (over: Partial<Parameters<typeof DeploymentPause>[0]> = {}) => { read.mockClear(); return render(control(over)); };
const button = () => screen.getByTestId("button-pause-deployment") as HTMLButtonElement;
const says = () => screen.getByTestId("deployment-pause").textContent ?? "";
const fact = (name: string) => screen.queryByTestId(`pause-${name}`);
const OWED = { deploymentUuid: DEP, state: "owed", firstPressedAt: FIRST, presses: 1, timesSent: 3, lastSentAt: FIRST, lastAnswer: "Not paused. Send it again.", decision: "ready", endedAt: null };
const owedAnswer = () => json(503, { error: "Not paused yet, sending again.", reason: "pause_owed", paused: false, owed: true, deploymentUuid: DEP, firstPressedAt: FIRST, timesSent: 2 });

describe("pausing", () => {
  it("one press sends it, with no question; and it is said to be sent, not paused", async () => {
    show();
    expect(button().textContent).toContain("Pause this deployment");
    fireEvent.click(button());
    expect(sent.map((one) => one.body)).toEqual([{ paused: true }]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fact("sent")!.textContent).toMatch(/^Sent at .+: the backend has not answered yet\.$/);
    expect(fact("held")).toBeNull();
    expect(fact("owed")).toBeNull();
  });

  it("a second press sends it again, at once, while the first is unanswered; and either's answer counts", async () => {
    show();
    fireEvent.click(button());
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(sent).toHaveLength(2);
    expect(fact("sent")!.textContent).toContain("Sent 2 times");
    sent[1].answer(json(200, { decision: "paused", decisionLabel: "Deployment paused" }));
    await waitFor(() => expect(fact("held")!.textContent).toContain("Held by the backend: Deployment paused"));
    expect(read).toHaveBeenCalled();
    // The first one's failure, later, takes nothing back.
    sent[0].cut();
    await new Promise((r) => setTimeout(r, 20));
    expect(fact("held")).not.toBeNull();
    expect(fact("failed")).toBeNull();
    expect(button().disabled, "it can still be sent").toBe(false);
  });

  it("owed is its own fact: not paused yet, sending again, how often and since when; until an answer says it is held", async () => {
    show();
    fireEvent.click(button());
    owed = [OWED];
    sent[0].answer(owedAnswer());
    await waitFor(() => expect(fact("owed")!.textContent).toContain("Owed: not paused yet, sending again. Sent 3 times since"));
    expect(fact("sent")).toBeNull();
    expect(fact("held")).toBeNull();
    expect(says()).not.toMatch(/Held by the backend/);

    owed = [{ ...OWED, state: "paused", decision: "paused", timesSent: 5, endedAt: new Date().toISOString() }];
    await waitFor(() => expect(fact("held")!.textContent).toContain("Held by the backend"));
    expect(fact("owed")).toBeNull();
    expect(read, "the decision is read again").toHaveBeenCalled();
  });

  it.each([
    ["a refusal", () => sent[0].answer(json(404, { error: "No Deployment matches the given query." })), /Not paused: No Deployment matches the given query\./],
    ["an answer that puts another decision in force", () => sent[0].answer(json(200, { decision: "ready", decisionLabel: "Ready" })), /Not paused: the backend answered, and the decision in force is Ready\./],
    ["no answer", () => sent[0].cut(), /No answer came \(Failed to fetch\): whether it is paused is not known\. Press again to send it again\./],
  ])("%s is said as it is", async (_what, end, words) => {
    show();
    fireEvent.click(button());
    end();
    await waitFor(() => expect(fact("failed")!.textContent).toMatch(words));
    expect(fact("held")).toBeNull();
    fireEvent.click(button());
    expect(sent).toHaveLength(2);
    expect(fact("failed")).toBeNull();
  });

  it("a deployment the record says is paused is held, without a press; one it no longer says so is not, whatever was answered before", async () => {
    const view = show({ decision: "paused" });
    expect(fact("held")!.textContent).toContain("Held by the backend");
    view.rerender(control({ decision: "ready", readAt: Date.now() }));
    expect(fact("held")).toBeNull();

    fireEvent.click(button());
    sent[0].answer(json(200, { decision: "paused", decisionLabel: "Deployment paused" }));
    await waitFor(() => expect(fact("held")).not.toBeNull());
    // Lifted elsewhere since: the record as read after that answer has the last word.
    view.rerender(control({ decision: "ready", readAt: Date.now() + 1_000 }));
    expect(fact("held")).toBeNull();
  });

  it("says what a pause covers and what it does not, in the backend's words", () => {
    show();
    const covers = screen.getByTestId("text-pause-covers").textContent ?? "";
    expect(covers).toContain("the deployment is not deploying regardless of findings or claims");
    expect(covers).toMatch(/does not stop a scan that is running/);
    expect(covers).toMatch(/does not .*stand .*engine down/);
  });
});

describe("lifting", () => {
  const lift = () => screen.queryByTestId("button-lift-pause") as HTMLButtonElement | null;

  it("is offered only of a pause that is held or owed, apart from the pause, and sends nothing until a reason is given and confirmed", async () => {
    const view = show();
    expect(lift()).toBeNull();
    view.rerender(control({ decision: "paused" }));
    expect(button(), "the pause can still be sent").toBeTruthy();
    fireEvent.click(lift()!);
    const dialog = await screen.findByRole("alertdialog");
    expect(sent).toHaveLength(0);
    const confirm = within(dialog).getByTestId("button-confirm-lift") as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByTestId("input-lift-reason"), { target: { value: "   " } });
    expect(confirm.disabled, "blank is no reason").toBe(true);
    fireEvent.change(within(dialog).getByTestId("input-lift-reason"), { target: { value: "The fix is in." } });
    fireEvent.click(confirm);
    expect(sent.map((one) => one.body)).toEqual([{ paused: false, reason: "The fix is in." }]);
    sent[0].answer(json(200, { decision: "ready", decisionLabel: "Ready" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(read).toHaveBeenCalled();
  });

  it("refused, says why, and the pause stands", async () => {
    show({ decision: "paused" });
    fireEvent.click(lift()!);
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(within(dialog).getByTestId("input-lift-reason"), { target: { value: "The fix is in." } });
    fireEvent.click(within(dialog).getByTestId("button-confirm-lift"));
    sent[0].answer(json(403, { error: "Changing the assurance record requires an admin role." }));
    await waitFor(() => expect(within(dialog).getByTestId("text-lift-refused").textContent).toContain("Changing the assurance record requires an admin role."));
    expect(fact("held")).not.toBeNull();
  });
});

describe("who may", () => {
  it("an administrator; anyone else sees how it stands, and who can", () => {
    show({ admin: false, decision: "paused" });
    expect(screen.queryByTestId("button-pause-deployment")).toBeNull();
    expect(screen.queryByTestId("button-lift-pause")).toBeNull();
    expect(fact("held")).not.toBeNull();
    expect(says()).toContain("An administrator can pause it, or lift a pause.");
  });
});

describe("where", () => {
  it("on the deployment's own card of the Assurance page, beside its decision", async () => {
    bodies = {
      "/api/assurance/status": { configured: true, reachable: true, authorized: true, url: "http://backend", detail: "" },
      "/api/assurance/deployments": [{ uuid: DEP, name: "Edge gateway", environment: "production", decision: "ready", decisionLabel: "Ready", engagementId: null, findingCount: 0 }],
      "/api/assurance/findings": [], "/api/assurance/unknowns": [], "/api/assurance/assets": [], "/api/assurance/providers": [], "/api/users/assignable": [],
    };
    const { hook } = memoryLocation({ path: `/assurance?deployment=${DEP}` });
    const page = (admin: boolean) => <QueryClientProvider client={queryClient}><Router hook={hook}><Assurance admin={admin} /></Router></QueryClientProvider>;
    const view = render(page(true));
    await waitFor(() => expect(button()).toBeTruthy(), { timeout: 10_000 });
    expect(says()).toContain("Pause this deployment");
    fireEvent.click(button());
    expect(sent.map((one) => one.body)).toEqual([{ paused: true }]);
    view.unmount();
    render(page(false));
    await waitFor(() => expect(says()).toContain("An administrator can pause it"), { timeout: 10_000 });
    expect(screen.queryByTestId("button-pause-deployment")).toBeNull();
  });
});
