// @vitest-environment jsdom
/**
 * The page of one client (client/src/pages/ClientPage.tsx). Before a site is taken out it names the
 * host, the runs that end and the entry of the scope that still covers it; after, each run as
 * "Stopped", "Asked, not confirmed yet" or "Not known", with its own Stop. What was not read is not
 * known, and the press goes all the same.
 */
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { AccountRole } from "@/hooks/use-changes-clients";
import ClientPage from "@/pages/ClientPage";
import { queryClient } from "@/lib/queryClient";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });

const run = (kind: string, runId: string, target: string) => ({ kind, testId: `t-${runId}`, runId, target, startedAt: null });
const PAY = run("scan", "r1", "https://pay.example/"), AGAIN = run("retest", "r2", "https://pay.example/login"), SHOP = run("scan", "r3", "https://shop.example/");
const [START, END] = [new Date(Date.now() - 86_400_000).toISOString(), new Date(Date.now() + 86_400_000).toISOString()];
const site = (id: string, host: string) => ({ id, name: host, url: `https://${host}`, environment: "production", host });

function page(scope: string[] | null, answer: { status?: number; body: unknown }, role: string | null = null) {
  const sent: Array<[string, unknown]> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const line = `${init?.method ?? "GET"} ${url}`;
    sent.push([line, init?.body ? JSON.parse(String(init.body)) : null]);
    const say = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (line === "GET /api/clients/c1/sites-and-runs") {
      return say({
        client: { id: "c1", name: "Web shop", company: "Harbor Goods", email: "it@harbor.example", phone: null, notes: null, backendEngagementId: 7, testingWindowStart: START, testingWindowEnd: END },
        sites: [site("s1", "shop.example"), site("s2", "pay.example")], runs: [PAY, AGAIN, SHOP], starting: 0,
      });
    }
    if (line === "GET /api/clients/c1/backend-engagement") {
      return scope === null ? say({ error: "Athena-Backend could not be reached" }, 503)
        : say({ backendEngagementId: 7, engagement: { id: 7, name: "x", status: "running", scopeHosts: scope, testingWindowStart: START, testingWindowEnd: END } });
    }
    return say(answer.body, answer.status);
  }));
  render(<QueryClientProvider client={queryClient}><AccountRole.Provider value={role}><ClientPage id="c1" /></AccountRole.Provider></QueryClientProvider>);
  return sent;
}
const ask = async (id: string) => {
  fireEvent.click(await screen.findByTestId(`button-take-out-${id}`));
  return screen.findByTestId(`button-take-out-${id}-question`);
};
const TAKEN = { success: true, taken: true, detail: "", hosts: ["pay.example"], scopeLeft: ["shop.example"], elsewhere: [], backendSaid: null, backendNamed: false, recordedHere: true };

it("names the host and the runs that end, then says of each what is known and keeps its Stop", async () => {
  const sent = page(["shop.example", "pay.example"], { body: { ...TAKEN, runs: [{ ...PAY, state: "asked", detail: "x" }, { ...AGAIN, state: "not_known", detail: "x" }] } });
  await screen.findByText(/pay\.example is in the scope/);
  expect(sent.map(([line]) => line)).toHaveLength(2);
  const question = await ask("s2");
  expect(question.textContent).toContain("No other entry of the scope covers it.");
  expect(within(question).getByTestId("runs-that-end").textContent).toBe("These 2 runs end. Each is sent its Stop:Scan of https://pay.example/Retest of https://pay.example/login");
  fireEvent.click(screen.getByTestId("button-take-out-s2-confirm"));
  const after = await screen.findByTestId("run-after-r1");
  expect(sent.find(([line]) => line.startsWith("POST"))).toEqual(["POST /api/clients/c1/backend-engagement/withdraw-hosts",
    { hosts: ["pay.example"], siteIds: ["s2"], scope: ["shop.example", "pay.example"], backendEngagementId: 7 }]);
  expect(after.textContent).toContain("Asked, not confirmed yet");
  expect(screen.getByTestId("run-after-r2").textContent).toContain("Not known");
  for (const id of ["r1", "r2"]) expect(within(screen.getByTestId(`run-after-${id}`)).getByTestId(`button-stop-${id}`)).toBeTruthy();
  // An answer that said nothing of Athena-Backend's scans is not one that named none.
  expect(screen.getByTestId("text-backend-did-not-say").textContent).toContain("not known here");
  expect(screen.getByTestId("authority-outcome").textContent).not.toMatch(/\bStopped\b/);
});

it("says that a wider entry keeps the host authorized, and that then nothing ends", async () => {
  page(["shop.example", "pay.example", "*.example", "example.org"], { body: {} });
  await screen.findByText(/pay\.example is in the scope/);
  expect((await ask("s2")).textContent).not.toContain("stays authorized");
  cleanup();
  queryClient.clear();
  page(["pay.example", "www.pay.example"], { body: {} });
  await screen.findByText(/shop\.example is not in the scope/);
  fireEvent.click(await screen.findByTestId("button-take-out-entry-www.pay.example"));
  const question = await screen.findByTestId("button-take-out-entry-www.pay.example-question");
  expect(question.textContent).toContain("www.pay.example stays authorized. The entry pay.example covers it too");
  expect(within(question).getByTestId("runs-that-end").textContent).toContain("No scan or retest");
});

it("goes when the scope could not be read, and a refusal is said with what became of each run", async () => {
  const sent = page(null, { status: 502, body: { ...TAKEN, taken: false, error: "pay.example was not taken out.", runs: [{ ...PAY, state: "stopped", detail: "x" }] } });
  await screen.findAllByText(/Not known: Athena-Backend could not be reached/);
  expect((await ask("s2")).textContent).toContain("still covers this host is not known");
  fireEvent.click(screen.getByTestId("button-take-out-s2-confirm"));
  expect((await screen.findByTestId("run-after-r1")).textContent).toContain("Stopped");
  expect(screen.getByTestId("authority-outcome").textContent).toMatch(/not done.*was not taken out/);
  expect(sent.find(([line]) => line.startsWith("POST"))![1]).toMatchObject({ scope: null, siteIds: ["s2"] });
});

it("a member reads who adds sites and sets the window, and still takes a site out and closes the window", async () => {
  page(["shop.example", "pay.example"], { body: TAKEN }, "user");
  await screen.findByText(/pay\.example is in the scope/);
  expect(screen.queryByTestId("form-add-site")).toBeNull();
  expect(screen.getAllByTestId("text-role-changes-no-clients")).toHaveLength(2);
  expect(screen.getByTestId("button-close-window").hasAttribute("disabled")).toBe(false);
  expect(screen.getAllByRole("button", { name: "Take out" }).length).toBeGreaterThan(0);
});
