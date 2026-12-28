// @vitest-environment jsdom
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { Route, Router, Switch } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import request from "supertest";

import { makeApp, TEST_ADMIN_PASSWORD } from "./helpers";
import { AROUND, BUILT, COMPANY, DAY, REPLICA_ENV, replicaStandIn, type ReplicaStandIn } from "./helpers/replica-stand-in";
import { TooltipProvider } from "@/components/ui/tooltip";
import { queryClient } from "@/lib/queryClient";
import Replicas from "@/pages/Replicas";

/** The company, the day, the papers and the yardsticks in the real page, through this console's own server, against a stand-in that answers as the service did. */

let service: ReplicaStandIn;
let server: http.Server;
let cookie = "";
const nodeFetch = globalThis.fetch;
const slow = { timeout: 10_000 };
beforeAll(async () => {
  service = await replicaStandIn();
  Object.assign(process.env, REPLICA_ENV, { ATHENA_REPLICA_URL: service.url });
  const app = await makeApp();
  const { storage } = await import("../server/storage-unified");
  await storage.createUser({ username: "member", password: TEST_ADMIN_PASSWORD, role: "user", isActive: true });
  server = http.createServer(app);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) =>
    // jsdom's own AbortSignal is none that Node's fetch takes.
    nodeFetch(new URL(url, at), { ...init, signal: undefined, headers: { ...(init.headers as Record<string, string>), cookie } }));
});
afterEach(() => { cleanup(); queryClient.clear(); });
afterAll(async () => {
  vi.unstubAllGlobals();
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  await service.close();
  for (const name of [...Object.keys(REPLICA_ENV), "ATHENA_REPLICA_URL"]) delete process.env[name];
});

async function open(path: string, username = "admin") {
  const login = await request(server).post("/api/auth/login").send({ username, password: TEST_ADMIN_PASSWORD });
  cookie = (login.headers["set-cookie"] as unknown as string[]).map((one) => one.split(";")[0]).join("; ");
  const { hook, history } = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={queryClient}><TooltipProvider><Router hook={hook}><Switch>
      <Route path="/replicas/companies/:company" component={Replicas} /><Route path="/replicas/:screen?" component={Replicas} />
    </Switch></Router></TooltipProvider></QueryClientProvider>,
  );
  return history;
}

it("a day says how far it is, its stop goes while the service hangs, and a blind copy shows no counts", async () => {
  await open(`/replicas/${BUILT}`);
  // The sentence of the proof pack stands before its first button.
  const buttons = await screen.findByTestId("save-proof-pack.md", {}, slow);
  expect(screen.getByTestId("read-first").compareDocumentPosition(buttons) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(await screen.findByTestId("button-begin-day", {}, slow));
  const runs = await screen.findByTestId("day-runs", {}, slow);
  expect(runs.textContent).toContain("the day runs");
  expect(runs.textContent).toContain("12 of 20 seconds");

  service.hold = true;
  await waitFor(() => expect(service.holding()).toBeGreaterThan(0), slow);
  fireEvent.click(screen.getByTestId(`button-stop-${DAY}`));
  await waitFor(() => expect(service.seen.some((one) => one.path === `/replicas/${DAY}/stop`)).toBe(true), slow);
  cleanup();
  queryClient.clear();

  Object.assign(service, { hold: false, dayOver: true });
  await open(`/replicas/${BUILT}`);
  expect((await screen.findByTestId("four-counts", {}, slow)).textContent).toContain("8 of 128");
  cleanup();
  queryClient.clear();
  service.blind = true;
  await open(`/replicas/${BUILT}`);
  expect((await screen.findByTestId("no-counts", {}, slow)).textContent).toContain("the referee holds the counts");
  expect(screen.queryByTestId("four-counts")).toBeNull();
}, 60_000);

it("the way through a company is on the referee's page alone, and in no address and no store", async () => {
  const way = AROUND.company_key.key.way[0].name as string;
  const history = await open("/replicas/companies");
  // Who is given no yardstick reads nothing of them.
  fireEvent.click(await screen.findByTestId("button-build-company", {}, slow));
  await waitFor(() => expect(history.at(-1)).toBe(`/replicas/companies/${COMPANY}`), slow);
  expect(screen.queryByTestId("tab-yardsticks")).toBeNull();
  expect(await screen.findByRole("list", { name: "Who may talk to whom" }, slow)).toBeTruthy();
  fireEvent.click(await screen.findByTestId("button-walk", {}, slow));
  await waitFor(() => expect(screen.getByTestId("walk-done").textContent).toContain("is with the referee"), slow);
  expect(document.body.textContent).not.toContain(way);
  fireEvent.click(screen.getByTestId("button-open-way"));
  fireEvent.change(screen.getByTestId("input-way-reason"), { target: { value: "to read the walk" } });
  fireEvent.click(screen.getByTestId("button-confirm-way"));
  expect((await screen.findByTestId("the-way", {}, slow)).textContent).toContain(way);
  expect(JSON.stringify([history, Object.entries(localStorage), Object.entries(sessionStorage), queryClient.getQueryCache().getAll().map((one) => one.state.data)])).not.toContain(way);
  cleanup();
  queryClient.clear();

  service.house = true;
  await open(`/replicas/companies/${COMPANY}`, "member");
  expect((await screen.findByTestId("walk-done", {}, slow)).textContent).toContain("is with the referee");
  expect(screen.queryByTestId("referees-side")).toBeNull();
  // The yardsticks a house key is given are for an administrator: a member reads nothing of them.
  await waitFor(() => expect(queryClient.getQueryData(["/api/replicas/yardsticks"])).toEqual({ results: null }), slow);
  expect(screen.queryByTestId("tab-yardsticks")).toBeNull();
  cleanup();
  queryClient.clear();
  await open(`/replicas/companies/${COMPANY}`);
  fireEvent.click(await screen.findByTestId("tab-yardsticks", {}, slow));
  expect((await screen.findByTestId("yardstick", {}, slow)).textContent).toMatch(/AgentDojo.*MIT.*do not show.*65 of 97/s);
}, 60_000);
