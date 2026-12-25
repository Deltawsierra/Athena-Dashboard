// @vitest-environment jsdom
/**
 * A Stop's press, the engine's answer to it, and what the scan last reported
 * are three things, and every Stop that lists a scan keeps them apart (item 57).
 *
 * Before: each screen read only `alreadyFinished` from the abort route's
 * answer and said everything else as "The engine accepted the stop". A stop
 * whose answer the server could not read (`answerUnread`) and one the engine
 * answered by not knowing the run were both said as accepted, and nothing on
 * the row said what the scan's record last said, or when it was read.
 *
 * Now (lib/stopAnswer.ts, components/StopReport.tsx):
 *   - every field the abort routes serve is read, and an answer that cannot be
 *     read is said as one that may not have stopped anything;
 *   - on the row, after a press: the press and when it was sent; the engine's
 *     answer and when this page received it (with the engine's own time where
 *     it states one, and said when it does not), or that it has not answered yet; and the
 *     scan's status as last read, with the time of that read -- and "before the
 *     press" when the read is older than the press;
 *   - a press alone never reads as stopped.
 *
 * Display only: the press is recorded after the stop has been started, and the
 * stop request is in flight before any of this is drawn (asserted below).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import RunningScans from "@/components/RunningScans";
import { readStopAnswer, stopToast } from "@/lib/stopAnswer";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("a stop's answer is read by every field the abort routes serve", () => {
  it("says accepted only for an answer the engine took and that was read", () => {
    expect(readStopAnswer({ stopped: true, runId: "r1" }, "run r1")).toMatchObject({
      engine: "accepted", title: "Stop sent", sentence: "The engine accepted the stop for run r1.", mayStillBeRunning: false,
    });
  });

  it("never says accepted for a stop whose answer was not read", () => {
    const read = readStopAnswer({ stopped: true, runId: "r1", answerUnread: true, detail: "the rest did not arrive" }, "run r1");
    expect(read.engine).toBe("answer-unread");
    expect(read.sentence).not.toMatch(/accepted/);
    expect(read.sentence).toMatch(/is not known/);
    expect(read.mayStillBeRunning).toBe(true);
    expect(stopToast(read).variant).toBe("destructive");
  });

  it("says a run the engine does not know as that, and one an unread answer named as possibly still running", () => {
    expect(readStopAnswer({ stopped: false, unknownRun: true, runId: "r1" }, "run r1")).toMatchObject({
      engine: "unknown-run", title: "Not known to the engine", mayStillBeRunning: false,
    });
    expect(readStopAnswer({ stopped: false, unknownRun: true, namedOnly: true, runId: "r1" }, "run r1")).toMatchObject({
      engine: "named-only", title: "May still be running", mayStillBeRunning: true,
    });
    expect(readStopAnswer({ stopped: false, alreadyFinished: true, runId: "r1" }, "run r1")).toMatchObject({
      engine: "already-finished", title: "Already finished", mayStillBeRunning: false,
    });
  });

  it("reads an answer it cannot read as one that may not have stopped anything", () => {
    for (const body of [null, "ok", 7, [], {}, { stopped: "yes" }, { stopped: false }]) {
      const read = readStopAnswer(body, "run r1");
      expect(read.engine, JSON.stringify(body)).toBe("unreadable");
      expect(read.mayStillBeRunning, JSON.stringify(body)).toBe(true);
      expect(read.sentence, JSON.stringify(body)).not.toMatch(/accepted/);
    }
  });
});

const at = new Date(Date.now() - 600_000).toISOString();
const RUNNING = {
  id: "t-run", clientId: "c1", siteId: "s1", testType: "vulnerability-scan", severity: null, startedAt: at, completedAt: null,
  vulnerabilitiesFound: 0, criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0, executedBy: null, isSample: false,
  status: "running", summary: "s", findings: { runId: "run-7", target: "https://acme.example/", results: [] },
};

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
    queryFn: async () => { throw new Error("unseeded"); } } } });
  client.setQueryData(["/api/tests"], [RUNNING]);
  client.setQueryData(["/api/clients"], [{ id: "c1", name: "Acme" }]);
  client.setQueryData(["/api/engine/runs"], { configured: true, runs: [
    { runId: "rt-1", stopId: "rt-1", target: "https://acme.example/", state: "running", kind: "retest" },
  ] });
  render(<QueryClientProvider client={client}><RunningScans exclude={null} /></QueryClientProvider>);
  return client;
}

/** The abort route, answered when the test says. */
function heldAbort() {
  const asked: string[] = [];
  let answer!: (body: unknown) => void;
  const answered = new Promise<unknown>((resolve) => { answer = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${url}`);
    const body = await answered;
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  return { asked, answer };
}

describe("on the row, the press, the engine's answer and the last report are kept apart", () => {
  it("a scan's Stop: the press is not stopped, an unread answer is not accepted, and the report says when it was read", async () => {
    const { asked, answer } = heldAbort();
    mount();
    expect(screen.queryByTestId("stop-report-scan-t-run")).toBeNull();
    fireEvent.click(screen.getByTestId("button-stop-scan-t-run"));
    // The stop is in flight before anything waits on the report.
    await waitFor(() => expect(asked).toEqual(["POST /api/scans/t-run/abort"]));

    const report = screen.getByTestId("stop-report-scan-t-run");
    expect(screen.getByTestId("stop-report-scan-t-run-press").textContent).toMatch(/^sent from this page at /);
    expect(screen.getByTestId("stop-report-scan-t-run-engine").getAttribute("data-engine")).toBe("pending");
    expect(screen.getByTestId("stop-report-scan-t-run-engine").textContent).toMatch(/^not answered yet: whether it took the stop is not known/);
    expect(screen.getByTestId("stop-report-scan-t-run-reported").textContent).toMatch(/^its record says running · read at .+, before the press$/);
    expect(report.textContent).not.toMatch(/\bstopped\b/i);

    await act(async () => { answer({ stopped: true, runId: "run-7", answerUnread: true, detail: "the rest of its answer did not arrive" }); });
    await waitFor(() => expect(screen.getByTestId("stop-report-scan-t-run-engine").getAttribute("data-engine")).toBe("answer-unread"));
    const engine = screen.getByTestId("stop-report-scan-t-run-engine").textContent ?? "";
    expect(engine).not.toMatch(/accepted/);
    expect(engine).toMatch(/is not known/);
    expect(engine).toMatch(/answer received here at .+ · The engine's answer states no time of its own\.$/);
  });

  it("a retest's Stop: an accepted stop is said as accepted, beside what the engine's list last said of the run", async () => {
    const { asked, answer } = heldAbort();
    mount();
    fireEvent.click(screen.getByTestId("button-stop-retest-run-rt-1"));
    await waitFor(() => expect(asked).toEqual(["POST /api/retests/rt-1/abort"]));
    expect(screen.getByTestId("stop-report-retest-rt-1-reported").textContent).toMatch(/^the engine lists it as running · read at /);
    await act(async () => { answer({ stopped: true, runId: "rt-1" }); });
    await waitFor(() => expect(screen.getByTestId("stop-report-retest-rt-1-engine").getAttribute("data-engine")).toBe("accepted"));
    expect(screen.getByTestId("stop-report-retest-rt-1-engine").textContent).toMatch(/^The engine accepted the stop for retest run rt-1\./);
    // The engine took it; the run's own state is still what the list last said, never redrawn as stopped from the answer.
    expect(screen.getByTestId("stop-report-retest-rt-1-reported").textContent).toMatch(/^the engine lists it as running/);
  });

  it("a refused stop is said as not taken, with the server's words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "the engine did not accept the stop; the scan may still be running" }),
      { status: 502, headers: { "Content-Type": "application/json" } })));
    mount();
    fireEvent.click(screen.getByTestId("button-stop-scan-t-run"));
    await waitFor(() => expect(screen.getByTestId("stop-report-scan-t-run-engine").getAttribute("data-engine")).toBe("refused"));
    expect(screen.getByTestId("stop-report-scan-t-run-engine").textContent).toMatch(/^the stop was not taken: .*may still be running/);
  });
});
