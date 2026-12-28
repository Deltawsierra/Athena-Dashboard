// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import Failsafe from "@/pages/Failsafe";
import { queryClient as app } from "@/lib/queryClient";

/**
 * With a service token set the state holds the stops alone (`startsApart`), and
 * the resumes and releases come from a read of their own. While that read is
 * unanswered the stop to sign is on the page and nothing says that none else is
 * in flight; once it answers, the release a second operator signs is there too.
 * And the terminate's confirmation says what a terminate does today.
 */
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const command = (uuid: string, action: string) => ({
  uuid, action, engineId: "athena-1", status: "awaiting_signatures", nonce: "n", reason: "r", issuedAt: new Date().toISOString(),
  signers: ["one"], requiredSignatures: 2, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), createdAt: null, updatedAt: null,
});
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

it("shows the stop at once, and the release when its own read answers", async () => {
  let answerStarts: (response: Response) => void = () => undefined;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("/api/failsafe/status")) return json({ configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" });
    if (url.startsWith("/api/failsafe/state")) return json({
      engineId: "athena-1", engineState: "paused", engineStateAvailable: true, startsApart: true,
      awaitingSignatures: [command("stop-1", "stand_down")], ready: [], recent: [],
    });
    if (url === "/api/failsafe/starts?engineId=athena-1") return new Promise<Response>((resolve) => { answerStarts = resolve; });
    return json([]);
  }));
  const client = new QueryClient({ defaultOptions: { queries: { ...app.getDefaultOptions().queries, retry: false } } });
  render(<QueryClientProvider client={client}><Failsafe /></QueryClientProvider>);

  expect(await screen.findByTestId("button-open-stop-1")).toBeTruthy();
  expect(await screen.findByTestId("text-starts-unread")).toBeTruthy();
  expect(screen.getAllByText("Resumes and releases may be missing").length).toBeGreaterThan(0);
  expect(screen.queryByTestId("button-open-release-1")).toBeNull();

  await act(async () => { answerStarts(json({ awaitingSignatures: [command("release-1", "release")], ready: [] })); });
  expect(await screen.findByTestId("button-open-release-1")).toBeTruthy();
  await waitFor(() => expect(screen.queryByTestId("text-starts-unread")).toBeNull());

  fireEvent.click(screen.getByTestId("button-draft-terminate"));
  const said = (await screen.findByRole("alertdialog")).textContent ?? "";
  expect(said).toMatch(/deletes nothing.*data and evidence stay.*separate step.*two\s+operators/s);
  expect(said).not.toMatch(/destroy/i);
});
