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

/** A person's words become a replica by the yes to the plan on the screen, in the real page, through this console's own server, against a stand-in that answers as the service did. */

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

it("what was not understood is shown, a wish shows what it changes, and only the plan on the screen is said yes to", async () => {
  const { hook, history } = memoryLocation({ path: "/replicas/new", record: true });
  render(
    <QueryClientProvider client={queryClient}><TooltipProvider><Router hook={hook}><Route path="/replicas/:screen?" component={Replicas} /></Router></TooltipProvider></QueryClientProvider>,
  );
  const slow = { timeout: 10_000 };
  const yeses = () => service.seen.filter((one) => one.path === "/replicas/prompt/build").map((one) => (one.body as { yes: string }).yes);
  const digest = () => screen.getByTestId("plan-digest").textContent;
  const button = () => screen.getByTestId("button-build-plan") as HTMLButtonElement;

  fireEvent.click(await screen.findByTestId("example-0", {}, slow));
  fireEvent.click(screen.getByTestId("button-read"));
  // Each answer with its words; what was left over, and what changes nothing, beside it.
  expect((await screen.findByTestId("row-team_level", {}, slow)).textContent).toContain("juniors");
  expect(screen.getByTestId("not-understood").textContent).toContain("bicycle");
  await waitFor(() => expect(screen.getByTestId("only-noted").textContent).toContain("Retail: only noted"), slow);
  await waitFor(() => expect(screen.getByTestId("ai-line").textContent).toBe("The words are read by fixed rules. No AI takes part."), slow);
  expect(screen.getByTestId("plan-weakness").textContent).toContain("A person sees another person's record");

  // A wish in the same box: before and after, and another plan.
  const first = digest();
  fireEvent.change(screen.getByTestId("input-prompt"), { target: { value: "the same, but in JavaScript" } });
  fireEvent.click(screen.getByTestId("button-read"));
  await waitFor(() => expect(screen.getByTestId("wish-changes").textContent).toMatch(/Python.*JavaScript/), slow);
  expect(screen.getByTestId("not-understood").textContent, "what the first words left over is not forgotten").toContain("bicycle");
  await waitFor(() => { expect(digest()).not.toBe(first); expect(button().disabled).toBe(false); }, slow);

  // The programs change after the plan was shown: the yes to the old one builds nothing, and the new one waits for its own.
  const read = digest();
  service.version = 2;
  fireEvent.click(button());
  expect((await screen.findByTestId("plan-changed", {}, slow)).textContent).toContain("needs a new yes");
  const now = digest();
  expect(now).not.toBe(read);
  expect(yeses()).toEqual([read]);
  expect(history.at(-1)).toBe("/replicas/new");
  fireEvent.click(button());
  await waitFor(() => expect(history.at(-1)).toBe(`/replicas/${BUILT}`), slow);
  expect(yeses(), "each yes is the digest that was on the screen").toEqual([read, now]);

  // While it is built its Stop is there; then it can be taken away, by a question that names it.
  expect(await screen.findByTestId(`button-stop-${BUILT}`, {}, slow)).toBeTruthy();
  fireEvent.click(await screen.findByTestId("button-take-away", {}, slow));
  expect(within(await screen.findByRole("alertdialog")).getByText(/Take away shop-python, 01234567/)).toBeTruthy();
  fireEvent.click(screen.getByTestId("button-confirm-take-away"));
  await waitFor(() => expect(service.seen.some((one) => one.method === "DELETE" && one.path === `/replicas/${BUILT}`)).toBe(true), slow);
}, 60_000);
