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
import { BUILT, REPLICA_ENV, replicaStandIn, type ReplicaStandIn } from "./helpers/replica-stand-in";
import { TooltipProvider } from "@/components/ui/tooltip";
import { queryClient } from "@/lib/queryClient";
import Replicas from "@/pages/Replicas";
import { TRANSFER_SENTENCES } from "@shared/replicas";

/** From the question form to the finished page, in the real page, through this console's own server, against a stand-in of the service. */

let service: ReplicaStandIn;
let server: http.Server;
const nodeFetch = globalThis.fetch;
beforeAll(async () => {
  service = await replicaStandIn();
  Object.assign(process.env, REPLICA_ENV, { ATHENA_REPLICA_URL: service.url });
  const app = await makeApp();
  const login = await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
  const cookie = (login.headers["set-cookie"] as unknown as string[]).map((one) => one.split(";")[0]).join("; ");
  server = http.createServer(app);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) =>
    // jsdom's own AbortSignal is none that Node's fetch takes.
    nodeFetch(new URL(url, at), { ...init, signal: undefined, headers: { ...(init.headers as Record<string, string>), cookie } }));
});
afterAll(async () => {
  cleanup();
  vi.unstubAllGlobals();
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  await service.close();
  for (const name of [...Object.keys(REPLICA_ENV), "ATHENA_REPLICA_URL"]) delete process.env[name];
});

it("a form is filled, scrambled and built, and its page shows the likeness when it is sealed", async () => {
  const { hook, history } = memoryLocation({ path: "/replicas/new", record: true });
  render(
    <QueryClientProvider client={queryClient}><TooltipProvider><Router hook={hook}><Route path="/replicas/:screen?" component={Replicas} /></Router></TooltipProvider></QueryClientProvider>,
  );
  const slow = { timeout: 10_000 };
  fireEvent.click(await screen.findByTestId("way-form", {}, slow));
  const type = await screen.findByTestId("question-software_type", {}, slow);
  fireEvent.click(within(type).getByLabelText("Bank portal"));
  fireEvent.click(within(type).getByRole("button", { name: /^Lock the answer/ }));

  // A follow-up is not there until its question is answered so that it applies.
  fireEvent.click(screen.getByTestId("screen-connections"));
  expect(screen.queryByTestId("question-database_size")).toBeNull();
  fireEvent.click(within(screen.getByTestId("question-database")).getByLabelText("Yes"));
  expect(screen.getByTestId("question-database_size")).toBeTruthy();

  fireEvent.click(screen.getByTestId("screen-place"));
  fireEvent.click(within(screen.getByTestId("question-exposure")).getByLabelText("Internal only"));
  await waitFor(() => expect(screen.getByTestId("goes-together").textContent).toContain("is not internal only"), slow);
  fireEvent.click(screen.getByTestId("button-scramble"));
  expect((await screen.findByTestId("draw-number", {}, slow)).textContent).toBe("R1S-7-4F2K9Q-0M3XTB-C");
  expect(screen.getByTestId("what-changed").textContent).toContain("Anybody");

  fireEvent.click(screen.getByTestId("screen-build"));
  fireEvent.change(screen.getByTestId("select-sample"), { target: { value: "shop-python" } });
  fireEvent.change(screen.getByTestId("select-weakness"), { target: { value: "w1" } });
  fireEvent.click(screen.getByTestId("button-build"));
  await waitFor(() => expect(history.at(-1)).toBe(`/replicas/${BUILT}`), slow);
  expect(service.seen.find((one) => one.method === "POST" && one.path === "/replicas")!.body).toEqual({
    sample: "shop-python", weakness: "w1", blind: false,
    form: { schema: "minotaur.replica-profile/1", locked: ["software_type"], special_instructions: "", answers: { software_type: "bank_portal", database: true, exposure: "internet" } },
  });

  // While it is built: words, and a Stop. Then the finished page.
  expect(await screen.findByTestId("build-progress", {}, slow)).toBeTruthy();
  expect(screen.getByTestId(`button-stop-${BUILT}`)).toBeTruthy();
  const likeness = await screen.findByTestId("likeness", {}, slow);
  expect(screen.queryByTestId(`button-stop-${BUILT}`), "a build that is over has nothing to stop").toBeNull();
  expect(screen.getByTestId("button-stop-all-replicas")).toBeTruthy();
  expect(within(likeness).getByTestId("part-packages").textContent).toContain("unknownwhy packages is unknown");
  for (const one of TRANSFER_SENTENCES) expect(screen.getByTestId("what-a-result-means").textContent).toContain(one);
  expect(screen.getByTestId("accounts").textContent).toContain("brass lantern on the hill");
  expect(screen.getByTestId("answer-key").textContent).toContain("It has not been opened.");
});
