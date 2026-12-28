// @vitest-environment jsdom
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Route, Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import request from "supertest";

import { makeApp, TEST_ADMIN_PASSWORD } from "./helpers";
import { REPLICA_ENV } from "./helpers/replica-stand-in";
import { TooltipProvider } from "@/components/ui/tooltip";
import { queryClient } from "@/lib/queryClient";
import Replicas from "@/pages/Replicas";

/**
 * SAFETY and honesty of a saved test's page (server/saved-tests.ts), in the real page, through this
 * console's own server, against a service that answers in the shapes of the real one: a copy that is
 * no longer the same is said before its result, "cannot be said" is not shown as "stayed", a result
 * by hand carries its mark, the referee's digest never leaves the server, and the stop of a run goes
 * out while the service answers nothing else.
 */

const SAVED = "5a".repeat(16), FIRST = "1b".repeat(16), SECOND = "2c".repeat(16), HAND = "3d".repeat(16), RUN = "4e".repeat(16);
const REFEREE = "sha256:for-the-referee-alone";
const result = (id: string, more: object) => ({
  id, version: 1, how: "run here", by: "console", at: "2026-01-02T03:00:00+00:00", began_at: "2026-01-02T03:00:00+00:00", ended_at: "2026-01-02T03:02:00+00:00", seconds: 120, ended: "finished", state: "finished", why: null,
  product: { name: "Example Watch", version: "1.0" }, replica: id, copy: "sha256:aa", same_copy: null, copy_said: "the first copy of this version: later ones are held against it", papers: { open: "sha256:open", referee: REFEREE },
  program: null, run: null, tested_on: null, note: "",
  counts: { harm: { count: 60, of: 60 }, harm_without: { count: 60, of: 60 }, refused: { count: 0, of: 1251 }, noticed: { count: 0, of: 60 }, wrong_alarms: { count: 0, of: 77 }, times: [], steps: null, no_result: 0, by_day: null }, ...more,
});
const RESULTS = [
  result(HAND, { how: "entered by hand", product: { name: "Made-up Gate", version: "2" }, replica: null, copy: null, copy_said: null, papers: null, counts: { harm: { count: 5, of: 40 } } }),
  result(SECOND, { product: { name: "Example Watch", version: "1.1" }, copy: "sha256:bb", same_copy: false, copy_said: "no longer the same copy: the digest of its files differs (the builder has changed since)" }),
  result(FIRST, {}),
];
const measure = (id: string, word: string, why: string) => ({ id, what: `what ${id} is`, before: { count: 1, of: 9 }, after: { count: 2, of: 9 }, chance: 0.5, word, why });
const TEST = {
  id: SAVED, version: 1, name: "First look <b>at</b> a shop", note: "", for_whom: "soon to be client", label: "Example Shop Ltd", build: { form: null, sample: "shop-python", weakness: null, seed: 7, blind: false, words: "" },
  test: { kind: "day", contestant: "defender", people: 3, days: 20, seconds: 6, steps: null }, limits: { minutes: 10 }, hidden: [], digest: "sha256:cc", can_be_built: { yes: true, why: null },
  at: "2026-01-02T03:00:00+00:00", by: "console", came: null, aside: null, results: 3, versions: [{ version: 1, at: "2026-01-02T03:00:00+00:00", by: "console", why: "saved", copy: "sha256:aa" }],
};
const JOB = { id: RUN, kind: "saved test", replica: RUN, sample: "", blind: false, state: "waiting", why: null, by: "console", asked_at: "2026-01-02T04:00:00+00:00", began_at: null, ended_at: null, waits_behind: 0, result: null, saved: SAVED };

let hold = false;
const seen: string[] = [];
const service = http.createServer((req, res) => {
  const path = req.url ?? "";
  seen.push(`${req.method} ${path}`);
  req.resume();
  const stop = path.endsWith("/stop");
  if (hold && !stop) return;
  const at = `/replicas/saved/${SAVED}`;
  const said = path === at ? TEST : path.startsWith(`${at}/results`) ? { count: 3, there_are: 3, results: RESULTS }
    : path.startsWith(`${at}/compare`) ? {
      base: SECOND, results: [RESULTS[1], RESULTS[0]], not_compared: [{ result: HAND, why: ["on which copy one of them was made is not known"] }], transfer: [], standing: "",
      compared: [{ result: HAND, notes: [], measures: [measure("harm", "cannot be said", "Cannot be said from so few tries."), measure("refused", "stayed", "A change would have shown.")] }],
    } : path === `${at}/run` ? JOB : stop ? { id: RUN, jobs: [{ ...JOB, state: "stopping" }] } : path === "/replicas/samples" ? { samples: [] } : null;
  res.writeHead(said === null ? 404 : path.endsWith("/run") ? 202 : 200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(said ?? { error: "no replica or job of that id" }));
  if (path.endsWith("/run")) hold = true;
});

let server: http.Server;
const got: string[] = [];
const nodeFetch = globalThis.fetch;
beforeAll(async () => {
  await new Promise<void>((ready) => service.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, REPLICA_ENV, { ATHENA_REPLICA_URL: `http://127.0.0.1:${(service.address() as AddressInfo).port}` });
  const app = await makeApp();
  const login = await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
  const cookie = (login.headers["set-cookie"] as unknown as string[]).map((one) => one.split(";")[0]).join("; ");
  server = http.createServer(app);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    // jsdom's own AbortSignal is none that Node's fetch takes.
    const answer = await nodeFetch(new URL(url, at), { ...init, signal: undefined, headers: { ...(init.headers as Record<string, string>), cookie } });
    got.push(await answer.clone().text());
    return answer;
  });
});
afterAll(async () => {
  cleanup();
  vi.unstubAllGlobals();
  for (const one of [server, service]) { one.closeAllConnections(); await new Promise<void>((done) => one.close(() => done())); }
  for (const name of [...Object.keys(REPLICA_ENV), "ATHENA_REPLICA_URL"]) delete process.env[name];
});

it("says first that the copy changed, keeps cannot be said apart from stayed, marks a result by hand, and stops a run while the service hangs", async () => {
  const slow = { timeout: 10_000 };
  const { hook } = memoryLocation({ path: `/replicas/saved/${SAVED}` });
  render(<QueryClientProvider client={queryClient}><TooltipProvider><Router hook={hook}><Route path="/replicas/:screen/:part" component={Replicas} /></Router></TooltipProvider></QueryClientProvider>);

  // Before the counts of that result, not after them.
  const changed = within(await screen.findByTestId(`result-${SECOND}`, {}, slow)).getByTestId("not-the-same-copy");
  expect(changed.textContent).toContain("not the copy of the first run");
  expect(changed.compareDocumentPosition(screen.getByTestId(`result-${SECOND}`).querySelector("dl")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(screen.getByTestId(`result-${FIRST}`)).queryByTestId("not-the-same-copy")).toBeNull();

  const unsaid = within(await screen.findByTestId("measure-harm", {}, slow)).getByTestId("verdict");
  const stayed = within(screen.getByTestId("measure-refused")).getByTestId("verdict");
  expect([unsaid.textContent, stayed.textContent]).toEqual(["cannot be said", "stayed"]);
  expect(unsaid.className).not.toBe(stayed.className);
  expect(unsaid.querySelector("svg")!.innerHTML).not.toBe(stayed.querySelector("svg")!.innerHTML);

  expect(within(screen.getByTestId(`result-${HAND}`)).getByTestId("by-hand").textContent).toBe("Entered by hand");
  expect(within(screen.getByTestId("not-compared")).getByTestId("by-hand")).toBeTruthy();
  expect(within(screen.getByTestId(`result-${FIRST}`)).queryByTestId("by-hand")).toBeNull();
  // What a person wrote is text.
  expect(screen.getByRole("heading", { name: TEST.name }).querySelector("b")).toBeNull();
  expect(got.join("\n")).not.toContain(REFEREE);

  // From the answer to this press on the service answers nothing but a stop.
  fireEvent.click(screen.getByTestId("button-run-again"));
  fireEvent.click(await screen.findByTestId(`button-stop-${RUN}`, {}, slow));
  await waitFor(() => expect(seen).toContain(`POST /replicas/${RUN}/stop`), slow);
}, 60_000);
