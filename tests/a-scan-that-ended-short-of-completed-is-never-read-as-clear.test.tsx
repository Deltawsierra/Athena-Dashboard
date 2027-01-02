// @vitest-environment jsdom
/**
 * A scan that ended short of completed -- aborted, failed or refused -- is
 * never read as "Clear".
 *
 * Both scan screens kept one set of finished states (completed, aborted,
 * failed, refused) and drew every one of them the same way once nothing
 * gradable was on record: the Risk band "Clear", the basis "The scan returned
 * no gradable findings.", a ShieldCheck, and "The scan finished and returned no
 * findings. That is a result, not an absence of one." A run the engine stopped
 * before it started, or that raised and stored `{error}` as its result, has no
 * results at all (server/engine.ts resultsOf(undefined) -> []), so that is
 * exactly what it drew: the opposite of what happened.
 *
 * Now `completed` alone keeps that rendering, unchanged. Aborted, failed and
 * refused draw "Not assessed" with no shield, say "The scan did not finish:
 * <engine reason>." in the engine's own words -- its `reason`, or the
 * `result.error` it stored, which `runState` now reads as `retestRun` already
 * did -- and that nothing here is a result. The Retest panel stays, with a
 * sentence saying what a retest of a scan that did not finish can and cannot
 * say.
 *
 * These drive each screen against the real routes, served over HTTP and signed
 * in, with an engine each test tells what to answer.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import http from "http";
import type { IncomingMessage, Server, ServerResponse } from "http";
import type { AddressInfo } from "net";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import AthenaScan from "@/pages/AthenaScan";
import PentestScan from "@/pages/PentestScan";
import { queryClient } from "@/lib/queryClient";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { hybridBackendStandIn, type HybridBackendStandIn } from "./helpers/hybrid-backend-stand-in";
import { TEST_ADMIN_PASSWORD } from "./test-admin";

let hybrid: HybridBackendStandIn | null = null;
const HIGH = { type: "reflected_xss", severity: "high", message: "Reflected input on /search", confidence: 0.65 };
/** The engine's own words, as jobs.py records them: a stop's `reason`, a raise's `result.error`. */
const STOP_REASON = "stopped by an operator: customer called";
const RAISED = "RuntimeError: the crawler lost its connection";
const REFUSAL = "the target is a loopback address";

const json = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

/** What the engine answers a start and a poll with; each test sets its own. */
let startBody: (runId: string) => Record<string, unknown>;
let pollAnswer: () => [number, Record<string, unknown>];
let engine: Server;
let server: Server;
let agent: Awaited<ReturnType<typeof signIn>>;
let base: string;
let session: string;
let clientId: string;
let runs = 0;

/**
 * The backend's one bounded read of a fresh run at launch (tests/helpers/
 * hybrid-backend-stand-in.ts, `wait_seconds`): the run is still going then,
 * whatever a case's poll body says, so the dashboard's own polls are what read
 * it -- as they were when the dashboard launched the run itself.
 */
const firstReads = new Set<string>();
const firstRead = (url: string) => { if (firstReads.has(url)) return false; firstReads.add(url); return true; };
const STILL_RUNNING = (url: string) => ({ run_id: url.slice(url.lastIndexOf("/") + 1), state: "running", done: false, result: null });

beforeAll(async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  window.HTMLElement.prototype.hasPointerCapture ??= () => false;

  engine = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = req.url ?? "";
    if (url === "/health") return json(res, 200, { status: "ok" });
    if (url === "/api/scans/active") return json(res, 200, { active: [] });
    if (req.method === "POST" && url === "/api/scan") {
      runs += 1;
      return json(res, 200, startBody(`run-${runs}`));
    }
    if (req.method === "GET" && url.startsWith("/api/scans/run-")) {
      if (firstRead(url)) return json(res, 200, STILL_RUNNING(url));
      return json(res, ...pollAnswer());
    }
    return json(res, 404, { detail: "not here" });
  });
  await new Promise<void>((r) => engine.listen(0, "127.0.0.1", r));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  hybrid = await hybridBackendStandIn({ engine: { url: process.env.ATHENA_ENGINE_URL!, key: process.env.ATHENA_ENGINE_KEY } });
  process.env.ATHENA_FAILSAFE_URL = hybrid.url;
  vi.resetModules();
  const app = await makeApp();
  agent = await signIn(app);
  await signInToBackend(agent);
  server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: TEST_ADMIN_PASSWORD }),
  });
  expect(login.status).toBe(200);
  session = (login.headers.get("set-cookie") ?? "").split(";")[0];
  clientId = (await agent.post("/api/clients").send({ name: "Ended", company: "Ended", email: "e@e.test" })).body.id;
  await agent.post("/api/sites").send({ clientId, name: "Shop", url: "https://ended.example" });
});
afterAll(async () => {
  delete process.env.ATHENA_FAILSAFE_URL;
  await hybrid?.close();
  hybrid = null;
  delete process.env.ATHENA_ENGINE_URL;
  delete process.env.ATHENA_ENGINE_KEY;
  engine.closeAllConnections?.();
  server.closeAllConnections?.();
  await new Promise<void>((r) => engine.close(() => r()));
  await new Promise<void>((r) => server.close(() => r()));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  queryClient.clear();
});

/** Every request the screen sends goes to the real routes, as the signed-in admin. */
function realRoutes() {
  const outbound = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("/")) return outbound(url, init);
    return outbound(`${base}${url}`, {
      ...init,
      headers: { ...(init?.headers as Record<string, string> | undefined), Cookie: session },
    });
  });
}

/** A run the engine finishes inline with `results`. */
const finishesInline = (results: unknown) => {
  startBody = (runId) => ({ run_id: runId, state: "completed", result: { results } });
  pollAnswer = () => [404, { detail: "not asked" }];
};
/** A run the engine accepts, then answers the first poll with `answer`, as jobs.py `status` shapes it. */
const endsOnPoll = (answer: Record<string, unknown>) => {
  startBody = (runId) => ({ run_id: runId, state: "running" });
  pollAnswer = () => [200, answer];
};
/** Stopped before it started: no result at all, only the stop's reason (jobs.py submit_scan). */
const ABORTED_BEFORE_START = { state: "aborted", reason: STOP_REASON, done: true, result: null };
/** The work raised: FAILED, with the raise as the stored result's `error` (jobs.py submit_scan, runs.py result_of). */
const FAILED_ON_RAISE = { state: "failed", reason: null, done: true, result: { error: RAISED } };
/** Ended by the engine itself, because the site had trouble: the manifest says so, and its own sentence is the reason. */
const SITE_SAYS = "The site stopped answering during the scan and did not answer after 3 pauses, so the scan was ended.";
const endedForSite = (reason: string) => ({
  state: "aborted", reason, done: true,
  result: {
    results: [{ type: "scan_incomplete", internal: true, severity: "info", details: `${reason} The remaining scanners did not run.` }],
    coverage: { complete: false, checks: [{ check: "csrf", state: "performed" }], notes: [SITE_SAYS], site: { state: "ended", says: SITE_SAYS } },
  },
});
/** Refused at preflight, with the engine's reason. */
const REFUSED_AT_PREFLIGHT = { state: "refused", reason: REFUSAL, done: true, result: null };

/** Pick the client, type the target and start the scan, as a person does; wait for the scan's `state`. */
async function startAScan(state: string) {
  await waitFor(() => expect(screen.getByTestId("text-engine-connected")).toBeTruthy());
  await waitFor(() => expect(document.querySelector(`select option[value="${clientId}"]`)).toBeTruthy());
  fireEvent.change(document.querySelectorAll("select")[0], { target: { value: clientId } });
  fireEvent.change(screen.getByTestId("input-target"), { target: { value: "https://ended.example/" } });
  fireEvent.click(screen.getByTestId("checkbox-consent"));
  await waitFor(() => expect((screen.getByTestId("button-start-scan") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByTestId("button-start-scan"));
  await waitFor(() => expect(screen.getByTestId("text-state").textContent).toContain(state), { timeout: 6_000 });
}

const text = () => document.body.textContent ?? "";
const shieldCheck = () => document.querySelector("svg.lucide-shield-check");
const notFinishedText = () => screen.getByTestId("text-not-completed").textContent;
const NOT_ASSESSED_BASIS = "The scan did not finish, so no result and no band is derived from it.";
const NOTHING_HERE = "Nothing here is a result.";
const FINISHED_AND_RETURNED_NONE = "The scan finished and returned no findings. That says no more than the checks that ran could see: which ran, and which did not, is listed below.";
const RETEST_AFTER_ENDED =
  "This scan did not finish. A retest here looks again only at a finding it returned before it ended, " +
  "and says nothing about checks that did not run.";

/** Neither word of a result over a scan that returned none: no "Clear", no shield, no "finished and returned no findings". */
function expectNoVerdict() {
  expect(text()).not.toMatch(/Clear/);
  expect(text()).not.toMatch(/returned no (gradable )?findings/);
  expect(text()).not.toContain(FINISHED_AND_RETURNED_NONE);
  expect(shieldCheck()).toBeNull();
}

describe("Athena: a scan that ended short of completed, with nothing gradable on record", () => {
  it("stopped before it started (aborted, no result): Not assessed, the stop's reason, and never Clear", async () => {
    endsOnPoll(ABORTED_BEFORE_START);
    realRoutes();
    render(<QueryClientProvider client={queryClient}><AthenaScan /></QueryClientProvider>);
    await startAScan("aborted");
    await waitFor(() => expect(screen.getByTestId("text-not-completed")).toBeTruthy());
    expect(screen.getByTestId("text-risk-band").textContent).toBe("Not assessed");
    // Muted, as "Not read" and "Not rated" are: not Clear's colour.
    expect(screen.getByTestId("text-risk-band").className).toMatch(/\btext-muted-foreground\b/);
    expect(screen.getByTestId("text-risk-basis").textContent).toBe(NOT_ASSESSED_BASIS);
    expect(notFinishedText()).toBe(`The scan did not finish: ${STOP_REASON}. ${NOTHING_HERE}`);
    expect(screen.queryByTestId("text-engine-error")).toBeNull();
    // The counts are a reading of what came back (nothing), and are still drawn as such.
    expect(screen.getByTestId("text-total").textContent).toBe("0");
    expectNoVerdict();
  });

  it("failed (the work raised): Not assessed, the engine's error in the sentence, and never Clear", async () => {
    endsOnPoll(FAILED_ON_RAISE);
    realRoutes();
    render(<QueryClientProvider client={queryClient}><AthenaScan /></QueryClientProvider>);
    await startAScan("failed");
    await waitFor(() => expect(screen.getByTestId("text-not-completed")).toBeTruthy());
    expect(screen.getByTestId("text-risk-band").textContent).toBe("Not assessed");
    expect(screen.getByTestId("text-risk-basis").textContent).toBe(NOT_ASSESSED_BASIS);
    expect(notFinishedText()).toBe(`The scan did not finish: ${RAISED}. ${NOTHING_HERE}`);
    expect(screen.queryByTestId("text-engine-error")).toBeNull();
    expectNoVerdict();
  });

  it("failed with both a reason and a stored error: the reason in the sentence, the error on its own line", async () => {
    endsOnPoll({ state: "failed", reason: "the worker was recycled", done: true, result: { error: RAISED } });
    realRoutes();
    render(<QueryClientProvider client={queryClient}><AthenaScan /></QueryClientProvider>);
    await startAScan("failed");
    await waitFor(() => expect(screen.getByTestId("text-not-completed")).toBeTruthy());
    expect(notFinishedText()).toBe(
      `The scan did not finish: the worker was recycled. ${NOTHING_HERE}Engine error: ${RAISED}`,
    );
    expect(screen.getByTestId("text-engine-error").textContent).toBe(`Engine error: ${RAISED}`);
    expectNoVerdict();
  });

  it("refused at preflight: Not assessed, the engine's reason, and never Clear", async () => {
    endsOnPoll(REFUSED_AT_PREFLIGHT);
    realRoutes();
    render(<QueryClientProvider client={queryClient}><AthenaScan /></QueryClientProvider>);
    await startAScan("refused");
    await waitFor(() => expect(screen.getByTestId("text-not-completed")).toBeTruthy());
    expect(screen.getByTestId("text-risk-band").textContent).toBe("Not assessed");
    expect(screen.getByTestId("text-risk-basis").textContent).toBe(NOT_ASSESSED_BASIS);
    expect(notFinishedText()).toBe(`The scan did not finish: ${REFUSAL}. ${NOTHING_HERE}`);
    expectNoVerdict();
  });

  it("stopped with no reason sent: says how it ended in the page's words", async () => {
    endsOnPoll({ state: "aborted", reason: null, done: true, result: null });
    realRoutes();
    render(<QueryClientProvider client={queryClient}><AthenaScan /></QueryClientProvider>);
    await startAScan("aborted");
    await waitFor(() => expect(screen.getByTestId("text-not-completed")).toBeTruthy());
    expect(notFinishedText()).toBe(`The scan did not finish: it was stopped before it finished. ${NOTHING_HERE}`);
    expectNoVerdict();
  });

  it("stopped after it found a high: the band is derived from the high, and the list is said to be what came back before the stop", async () => {
    endsOnPoll({ state: "aborted", reason: STOP_REASON, done: true, result: { results: [HIGH] } });
    realRoutes();
    render(<QueryClientProvider client={queryClient}><AthenaScan /></QueryClientProvider>);
    await startAScan("aborted");
    await waitFor(() => expect(screen.getByTestId("text-count-high").textContent).toBe("1"));
    expect(screen.getByTestId("text-risk-band").textContent).toBe("Elevated");
    expect(screen.getByTestId("text-risk-basis").textContent).toBe("Derived from the worst severity found — not a score.");
    expect(notFinishedText()).toBe(
      `The scan did not finish: ${STOP_REASON}. The findings listed came back before it ended; nothing here is a complete result.`,
    );
    expect(screen.getByTestId("list-findings")).toBeTruthy();
    expect(text()).not.toMatch(/Not assessed|Clear/);
  });

  it("completed with nothing gradable: none reported, no shield, and that the engine did not say what the scan came to", async () => {
    finishesInline([]);
    realRoutes();
    render(<QueryClientProvider client={queryClient}><AthenaScan /></QueryClientProvider>);
    await startAScan("completed");
    await waitFor(() => expect(screen.getByTestId("text-risk-band").textContent).toBe("None reported"));
    expect(screen.getByTestId("text-risk-basis").textContent).toBe("The scan returned no gradable findings.");
    expect(screen.getByTestId("text-total").textContent).toBe("0");
    expect(text()).toContain(FINISHED_AND_RETURNED_NONE);
    expect(shieldCheck()).toBeNull();
    expect(screen.getByTestId("scan-came-to").textContent).toContain("not said by the engine then");
    expect(screen.queryByTestId("text-not-completed")).toBeNull();
    expect(text()).not.toMatch(/Not assessed|did not finish/);
  });
});

describe("a scan Athena ended by itself because the site had trouble", () => {
  it.each([["Athena", AthenaScan], ["Penetration testing", PentestScan]])("%s: says whose end it was, and never that somebody stopped it", async (_name, Page) => {
    endsOnPoll(endedForSite(SITE_SAYS));
    realRoutes();
    render(<QueryClientProvider client={queryClient}><Page /></QueryClientProvider>);
    await startAScan("ended by Athena");
    await waitFor(() => expect(notFinishedText()).toBe(`Ended by Athena because your site had trouble. ${SITE_SAYS} ${NOTHING_HERE}`));
    expect(screen.getByTestId("scan-coverage-site").textContent).toContain(SITE_SAYS);
    expect(screen.queryByTestId("list-coverage-notes")).toBeNull();
    expectNoVerdict();
  });

  it("a stop that came while the site had trouble stays that stop", async () => {
    endsOnPoll(endedForSite(STOP_REASON));
    realRoutes();
    render(<QueryClientProvider client={queryClient}><PentestScan /></QueryClientProvider>);
    await startAScan("aborted");
    await waitFor(() => expect(notFinishedText()).toContain(`The scan did not finish: ${STOP_REASON}.`));
    expect(text()).not.toContain("Ended by Athena");
  });
});

describe("Penetration testing: a scan that ended short of completed, with nothing gradable on record", () => {
  it("stopped before it started: says so with the stop's reason, and never that it finished and returned no findings", async () => {
    endsOnPoll(ABORTED_BEFORE_START);
    realRoutes();
    render(<QueryClientProvider client={queryClient}><PentestScan /></QueryClientProvider>);
    await startAScan("aborted");
    await waitFor(() => expect(screen.getByTestId("text-not-completed")).toBeTruthy());
    expect(notFinishedText()).toBe(`The scan did not finish: ${STOP_REASON}. ${NOTHING_HERE}`);
    expect(text()).not.toContain(FINISHED_AND_RETURNED_NONE);
    expect(text()).not.toMatch(/returned no (gradable )?findings/);
    expect(shieldCheck()).toBeNull();
    // The Retest panel stays, and says what a retest of a scan that did not finish can say.
    expect(screen.getByTestId("text-retest-after-ended").textContent).toBe(RETEST_AFTER_ENDED);
  });

  it("failed: says so with the engine's error", async () => {
    endsOnPoll(FAILED_ON_RAISE);
    realRoutes();
    render(<QueryClientProvider client={queryClient}><PentestScan /></QueryClientProvider>);
    await startAScan("failed");
    await waitFor(() => expect(screen.getByTestId("text-not-completed")).toBeTruthy());
    expect(notFinishedText()).toBe(`The scan did not finish: ${RAISED}. ${NOTHING_HERE}`);
    expect(text()).not.toContain(FINISHED_AND_RETURNED_NONE);
    expect(shieldCheck()).toBeNull();
  });

  it("completed with nothing gradable: no shield, that the engine did not say what the scan came to, and no retest caveat", async () => {
    finishesInline([]);
    realRoutes();
    render(<QueryClientProvider client={queryClient}><PentestScan /></QueryClientProvider>);
    await startAScan("completed");
    await waitFor(() => expect(text()).toContain(FINISHED_AND_RETURNED_NONE));
    expect(shieldCheck()).toBeNull();
    expect(screen.getByTestId("scan-came-to").textContent).toContain("not said by the engine then");
    expect(screen.queryByTestId("text-not-completed")).toBeNull();
    expect(screen.queryByTestId("text-retest-after-ended")).toBeNull();
    expect(text()).not.toMatch(/did not finish/);
  });
});

describe("GET /api/scans/:testId: the engine's reason and error reach the answer", () => {
  async function startViaRoute(): Promise<string> {
    const started = await agent.post("/api/scans").send({ consent: true, clientId, target: "https://ended.example/" });
    expect(started.status).toBe(201);
    return started.body.test.id as string;
  }

  it("a failed run answers its result.error and done, as retestRun reads them", async () => {
    endsOnPoll(FAILED_ON_RAISE);
    const id = await startViaRoute();
    const read = await agent.get(`/api/scans/${id}`);
    expect(read.status).toBe(200);
    expect(read.body.state).toBe("failed");
    expect(read.body.engine.error).toBe(RAISED);
    expect(read.body.engine.done).toBe(true);
    expect(read.body.engine.findings).toEqual([]);
  });

  it("an aborted run answers the stop's reason as its detail, and no error", async () => {
    endsOnPoll(ABORTED_BEFORE_START);
    const id = await startViaRoute();
    const read = await agent.get(`/api/scans/${id}`);
    expect(read.body.state).toBe("aborted");
    expect(read.body.engine.detail).toBe(STOP_REASON);
    expect(read.body.engine.error).toBeNull();
  });

  it("a completed run carries no error", async () => {
    endsOnPoll({ state: "completed", reason: null, done: true, result: { results: [HIGH] } });
    const id = await startViaRoute();
    const read = await agent.get(`/api/scans/${id}`);
    expect(read.body.state).toBe("completed");
    expect(read.body.engine.error).toBeNull();
    expect(read.body.engine.findings).toEqual([HIGH]);
  });
});
