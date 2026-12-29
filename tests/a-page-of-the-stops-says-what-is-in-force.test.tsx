// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { KILL_SWITCH_READ } from "@/components/KillSwitchStands";
import { _resetProductStopsForTests } from "@/lib/productStops";
import { queryClient } from "@/lib/queryClient";
import { LATE_AFTER } from "@/lib/useLate";
import Emergency from "@/pages/Emergency";
import Stops from "@/pages/Stops";

/**
 * SAFETY: somebody who opens the page of the stops reads whether the kill switch is engaged, by whom, since when and
 * how it is turned off, whoever engaged it and wherever; "not known" where that cannot be read, and never that it is
 * off. The button is there and sends in every one of these.
 */
const AT = "2026-01-02T03:04:05.000Z";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const stopped = (killSwitch: unknown) => async () => json({ readAt: AT, killSwitch, deployments: false, achilles: [] });
const ENGAGED = { state: "engaged", at: AT, atIs: "pressed", by: "the night lead" };
const never = () => new Promise<Response>(() => undefined);
let reads: () => Promise<Response>, press: () => Promise<Response>, sent: string[];
beforeEach(() => {
  _resetProductStopsForTests();
  Object.assign(KILL_SWITCH_READ, { everyMs: 40 });
  LATE_AFTER.ms = 15_000;
  sent = []; press = never;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") { sent.push(`${init.method} ${url}`); return url === "/api/ai-control" ? press() : never(); }
    return url === "/api/stopped" ? reads() : json({ message: "not answered in this test" }, 503);
  });
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });
const show = (page = <Stops admin />) => render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
const stands = () => screen.getByTestId("kill-switch-stands");
const is = (state: string) => waitFor(() => expect(stands().dataset.state).toBe(state));

it("says that it is engaged, by whom, since when, and how to turn it off", async () => {
  reads = stopped(ENGAGED);
  show();
  await is("engaged");
  expect(stands().textContent).toMatch(/The kill switch is engaged since .*Jan 2.*, by the night lead, until an administrator lifts it\./);
  expect(screen.getByTestId("how-to-turn-it-off").textContent).toContain("Reactivate All Systems");
  expect(screen.getByTestId("how-to-turn-it-off").querySelector("a")?.getAttribute("href")).toBe("/ai-control");
  expect(document.body.textContent).not.toContain("Not pressed on this page");
});

it("says it to who cannot engage it, and an emergency session, which may not read it, says that it is not known", async () => {
  reads = stopped(ENGAGED);
  show(<Stops admin={false} />);
  await is("engaged");
  cleanup();
  show(<Emergency holder="The night lead" onLogout={() => undefined} />);
  await is("not_known");
  expect(document.body.textContent).not.toContain("Not pressed on this page");
  fireEvent.click(screen.getByTestId("button-change-password-kill-switch"));
  expect(sent).toEqual(["PATCH /api/ai-control"]);
});

it.each([
  ["the store was not read", stopped({ state: "not_read", why: "the store did not answer" }), "It could not be read: the store did not answer."],
  ["the read failed", async () => json({ message: "no" }, 500), "It could not be read: no."],
  ["the answer is no answer", async () => json({ hello: 1 }), "this server's answer could not be read"],
  ["nothing answers at all", never, "this console's server does not answer"],
])("says that it is not known where %s, and the button sends", async (_what, how, why) => {
  LATE_AFTER.ms = 30;
  reads = how;
  show();
  fireEvent.click(screen.getByTestId("button-change-password-kill-switch"));
  expect(sent).toEqual(["PATCH /api/ai-control"]);
  await waitFor(() => expect(stands().textContent).toContain(why));
  expect(stands().dataset.state).toBe("not_known");
  expect(stands().textContent).toContain("Not known: whether the kill switch is engaged");
});

it("keeps what it last read of one that is engaged once it cannot be read any more", async () => {
  reads = stopped(ENGAGED);
  show();
  await is("engaged");
  reads = async () => json({ message: "gone" }, 503);
  await is("not_known");
  expect(stands().textContent).toMatch(/When it was last read, at .*, it was engaged since .*by the night lead/);
});

it("says that it is not engaged as read at a time, and not after a press here until it is read again", async () => {
  reads = stopped({ state: "not_engaged" });
  show();
  await is("not_engaged");
  expect(stands().textContent).toContain("is not engaged, as read at");
  reads = never;
  await act(async () => { fireEvent.click(screen.getByTestId("button-change-password-kill-switch")); });
  await is("not_known");
  expect(stands().textContent).toContain("It was not read since your press.");
  reads = stopped({ ...ENGAGED, by: "admin" });
  await act(async () => { await queryClient.cancelQueries({ queryKey: ["/api/stopped"] }); await queryClient.invalidateQueries({ queryKey: ["/api/stopped"] }); });
  await is("engaged");
});
