// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { BACKEND_STOP_TIMING, backendSaidOnRow } from "@/components/BackendStops";
import RunningScans from "@/components/RunningScans";
import { queryClient } from "@/lib/queryClient";

/**
 * Among the running scans, one whose stop belongs to Athena-Backend had a panel in
 * place of any Stop. It has both now, beside the panel: the backend's own, and the
 * direct one. Neither waits for the other or is ever disabled; the row says which was
 * pressed and what each answered; and what the backend still owes stays owed, whatever
 * the engine said to the direct one.
 */

const T0 = "2026-12-25T10:00:00.000Z";
const T1 = "2026-12-25T10:05:00.000Z";
const row = (mirror?: unknown, over: Record<string, unknown> = {}) => ({
  id: "t-b", clientId: null, siteId: null, testType: "penetration-test", severity: null, startedAt: T0, completedAt: null, vulnerabilitiesFound: 0,
  criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, executedBy: null, isSample: false, status: "running", summary: "s",
  findings: { runId: "run-b", target: "https://acme.example/", results: [], backendScanId: "s1", backendEngagementId: 9, stop: "backend", ...(mirror ? { backendMirror: mirror } : {}) }, ...over,
});
const owed = (at: string) => ({ at, mirrored: true, via: "stop credential", detail: "", stop: { state: "owed", detail: "the engine did not answer it" } });

let tests: unknown[];
let sent: string[];
/** What each stop is answered with; one that is missing is never answered. */
let answers: Partial<Record<"abort" | "backend-stop", { status: number; body: unknown }>>;
beforeEach(() => {
  Object.assign(BACKEND_STOP_TIMING, { everyMs: 30, forMs: 5_000 });
  tests = [row()];
  sent = [];
  answers = {};
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (init?.method === "POST") {
      const which = String(url).split("/").at(-1) as "abort" | "backend-stop";
      sent.push(String(url));
      const answer = answers[which];
      return answer ? json(answer.status, answer.body) : new Promise<Response>(() => undefined);
    }
    if (String(url) === "/api/tests") return json(200, tests);
    if (String(url) === "/api/engine/runs") return json(200, { configured: true, runs: [] });
    return json(200, []);
  }));
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });

const open = async () => {
  render(<QueryClientProvider client={queryClient}><RunningScans exclude={null} /></QueryClientProvider>);
  await screen.findByTestId("running-scan-t-b");
};
const direct = () => screen.getByTestId("button-stop-scan-t-b") as HTMLButtonElement;
const atBackend = () => screen.getByTestId("button-backend-stop-t-b") as HTMLButtonElement;
const backendSays = () => screen.queryByTestId("text-backend-stop-t-b");
const engineSays = () => screen.queryByTestId("stop-report-scan-t-b-engine");

describe("a running scan whose stop belongs to the backend", () => {
  it("has the panel, the backend's Stop and the direct one; and one that is this dashboard's own has its Stop alone", async () => {
    tests = [row(), row(undefined, { id: "t-own", findings: { runId: "run-o", target: "https://own.example/", results: [] } })];
    await open();
    expect(screen.getByTestId("panel-no-stop-t-b").textContent).toMatch(/A direct Stop may not reach this scan.*neither waits for the other/);
    expect(atBackend().textContent).toBe("Stop at Athena-Backend");
    expect(direct().textContent).toBe("Stop directly at the engine");
    expect(backendSays(), "nothing was asked").toBeNull();
    expect(screen.getByTestId("button-stop-scan-t-own").textContent).toBe("Stop");
    expect(screen.queryByTestId("button-backend-stop-t-own")).toBeNull();
  });

  it("each goes while the other is not answered, and is never disabled; pressed again, it goes again", async () => {
    await open();
    fireEvent.click(direct());
    fireEvent.click(atBackend());
    fireEvent.click(atBackend());
    await waitFor(() => expect(sent).toEqual(["/api/scans/t-b/abort", "/api/scans/t-b/backend-stop", "/api/scans/t-b/backend-stop"]));
    expect([direct().disabled, atBackend().disabled]).toEqual([false, false]);
    expect(engineSays()!.getAttribute("data-engine")).toBe("pending");
    expect(backendSays()!.getAttribute("data-state")).toBe("pending");
    expect(backendSays()!.textContent).toMatch(/^Athena-Backend's Stop\. Pressed here at .*: not answered yet, so whether it stops the run is not known\.$/);
  });

  it("the backend's: says it was pressed here, and carried out, owed or refused as the backend said", async () => {
    await open();
    for (const [answer, state, words] of [
      [{ status: 200, body: { asked: true, state: "delivered", detail: "the engine answered 200", readAt: T1 } }, "delivered", /it carried out its stop: the engine answered 200/],
      [{ status: 200, body: { asked: true, state: "owed", detail: "not delivered", readAt: T1 } }, "owed", /still owes it, so the run may still be going: not delivered/],
      [{ status: 200, body: { asked: true, state: null, detail: null, readAt: T1 } }, "unknown", /did not say what came of its stop/],
      [{ status: 502, body: { error: "Athena-Backend did not take the stop: Not yours." } }, "refused", /did not take the stop: Not yours\./],
    ] as const) {
      answers["backend-stop"] = answer;
      fireEvent.click(atBackend());
      await waitFor(() => expect(backendSays()!.getAttribute("data-state")).toBe(state));
      expect(backendSays()!.textContent).toMatch(words);
      expect(backendSays()!.textContent).toMatch(/Pressed here at/);
    }
    expect(engineSays(), "the engine was asked nothing").toBeNull();
  });

  it("the direct one: says what the engine answered, and apart from it what the backend did, once the row has it", async () => {
    tests = [row(owed(T0))];
    answers.abort = { status: 200, body: { stopped: true, runId: "run-b", readAt: T1 } };
    await open();
    expect(backendSays()!.textContent).toMatch(/^Athena-Backend's Stop\. Last asked before this page: it took the stop and still owes it/);
    fireEvent.click(direct());
    await waitFor(() => expect(engineSays()!.getAttribute("data-engine")).toBe("accepted"));
    // The answer from before the press is not one to it.
    expect(backendSays()!.getAttribute("data-state")).toBe("pending");
    expect(backendSays()!.textContent).toMatch(/Asked by this server as the direct Stop was pressed at .*: not answered yet/);
    tests = [row(owed(T1))];
    await waitFor(() => expect(backendSays()!.getAttribute("data-state")).toBe("owed"));
    expect(backendSays()!.textContent, "taken by the engine, and still owed there").toMatch(/still owes it, so the run may still be going/);
    expect(engineSays()!.getAttribute("data-engine")).toBe("accepted");
    expect(atBackend().disabled).toBe(false);
  });

  it("what the row kept is read strictly: only \"delivered\" is a stop carried out", () => {
    const stateOf = (mirror: unknown) => backendSaidOnRow({ backendMirror: mirror })?.state ?? null;
    expect(stateOf({ mirrored: true, stop: { state: "delivered" } })).toBe("delivered");
    expect(stateOf({ mirrored: true, stop: { state: "owed" } })).toBe("owed");
    for (const odd of [{ mirrored: true }, { mirrored: true, stop: null }, { mirrored: true, stop: "delivered" }, { mirrored: true, stop: { state: "done" } }]) expect(stateOf(odd)).toBe("unknown");
    for (const odd of [{}, { mirrored: "yes", stop: { state: "delivered" } }, { mirrored: false, stop: { state: "delivered" } }]) expect(stateOf(odd)).toBe("refused");
    for (const none of [undefined, null, "x", []]) expect(stateOf(none)).toBeNull();
  });
});
