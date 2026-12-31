// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import GotThroughElsewhere from "@/components/handovers/GotThroughElsewhere";
import HandoversScreen from "@/components/handovers/Handovers";
import { getQueryFn } from "@/lib/queryClient";
import { HANDOVERS_SAMPLE as S } from "@/sample/handovers";

/** The page "From Achilles": what stands first, what a yes is to, what is off while stopped or not known, and what an older backend reads as. */
const D = "00000000-0000-4000-8000-00000000d001", H = (n: number) => `00000000-0000-4000-8000-0000000a000${n}`;
type Answer = [status: number, body: unknown];
let sent: Array<{ url: string; body: unknown }> = [], most = 0;
function open(thread: string | null, say: (url: string, method: string) => Answer | undefined) {
  sent = []; most = 0;
  let out = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET", [status, body] = say(url, method) ?? [503, { error: "not part of this" }];
    if (method === "POST") sent.push({ url, body: JSON.parse(String(init!.body)) }); else { out += 1; most = Math.max(most, out); }
    await new Promise((soon) => { setTimeout(soon, 5); });
    if (method !== "POST") out -= 1;
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }));
  const at = memoryLocation({ path: `/authority/handovers?deployment=${D}${thread === null ? "" : `&thread=${thread}`}` });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { queryFn: getQueryFn({ on401: "throw" }), retry: false } } })}><Router hook={at.hook} searchHook={at.searchHook}><HandoversScreen deployment={D} /></Router></QueryClientProvider>);
}
const page = () => document.body.textContent ?? "";
const beside = (known: boolean) => ({ gotThroughElsewhere: { known, why: known ? null : "it could not be read", count: known ? 2 : null, threads: known ? S.through.map((handover) => ({ handover, system: null, severity: "high", says: null, state: null, gotThroughAt: null })) : [] } });
const one = (n: number, more: object = {}) => (url: string): Answer | undefined => (url.includes("/words") ? [200, S.words[`draft of ${H(n)}`]] : url.endsWith(H(n)) ? [200, { ...S.threads[H(n)], ...more }] : url.endsWith("decision-support") ? [200, beside(true)] : undefined);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("lists first what Achilles got through and is not closed, and asks one thing after another", async () => {
  open(null, (url) => (url.endsWith("/handovers") ? [200, S.list] : [200, beside(true)]));
  await waitFor(() => expect(screen.queryByTestId("through-not-known")).toBeNull());
  await screen.findByTestId("group-through");
  expect(screen.getAllByTestId("weak-spot").map((each) => each.getAttribute("data-stand"))).toEqual(["got_through", "two_views", "checked", "seen", "handed_over", "closed"]);
  expect(most).toBe(1);
});

it("does not know whether Achilles got through where that could not be read, and says so", async () => {
  open(null, (url) => (url.endsWith("/handovers") ? [200, S.list] : [200, beside(false)]));
  expect((await screen.findByTestId("through-not-known")).textContent).toContain("is not known");
  cleanup();
  for (const [served, words] of [[undefined, "does not say it yet"], [beside(false).gotThroughElsewhere, "It could not be read."]] as const) {
    render(<GotThroughElsewhere served={served} deployment={D} />);
    expect(page()).toContain("Whether Achilles got through anywhere is not known.");
    expect(page()).toContain(words);
    expect(page()).toContain("The release does not wait for it");
    expect(document.querySelector('[data-tone="positive"]')).toBeNull();
    cleanup();
  }
});

it("shows both views side by side where the two say the opposite, and says of neither that it is right", async () => {
  open(H(6), one(6));
  const views = await screen.findByTestId("two-views"), of = (name: string) => within(views).getByTestId(`view-of-${name}`).textContent;
  expect(of("athena")).toContain("own check held");
  expect(of("achilles")).toContain("and got through");
  expect(screen.getByTestId("what-settles-it").textContent).toContain("checks the repair again, by the case with which Achilles got through");
  expect(views.textContent).toContain("neither has the last word");
  expect(screen.getByTestId("stand").textContent).toBe("Athena and Achilles do not agree");
  expect(document.querySelector('[data-tone="positive"]')).toBeNull();
  cleanup();
  // An older backend does not say it: then nothing is made up.
  const { two_views: _none, ...older } = S.threads[H(6)].thread as Record<string, unknown>;
  open(H(6), one(6, { thread: older }));
  await screen.findByTestId("stand");
  expect(screen.queryByTestId("two-views")).toBeNull();
});

it("shows the whole document before a yes, sends the number that came with it, and says done where it could not be read back", async () => {
  const say = one(3);
  open(H(3), (url, method) => (method === "POST" ? [201, { done: true, answer: null }] : say(url)));
  const yes = await screen.findByTestId("button-yes");
  expect(screen.getAllByTestId("word-line")).toHaveLength((S.words[`draft of ${H(3)}`].words as string[]).length - 1);
  expect(within(screen.getByTestId("rests-on")).getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(yes);
  await waitFor(() => expect(screen.getByTestId("step-became").textContent).toContain("It was done; read it again."));
  expect(sent).toEqual([{ url: `/api/assurance/deployments/${D}/handovers/${H(3)}/hand-over`, body: { draft: 31 } }]);
});

it("keeps the steps in sight and off, with why, while the system is stopped or that is not known", async () => {
  for (const [stopped, why] of [[true, "the system is stopped"], [null, "it is not known whether the system is stopped"]] as const) {
    open(H(3), one(3, { stopped, why_nothing_goes: "the engine does not answer" }));
    expect((await screen.findByTestId("button-yes") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("off-because").textContent).toContain(why);
    expect(screen.getByTestId("stop-first").getAttribute("data-stopped")).toBe(stopped === true ? "true" : "not-known");
    cleanup();
  }
});

it("shows what a stop ended, and says in one sentence that there is no such system for you, or no such route yet", async () => {
  open(H(5), one(5));
  expect((await screen.findByTestId("point-ended")).textContent).toContain("A stop came in between");
  expect(screen.getByTestId("closes-no-finding").textContent).toContain("closes no finding");
  for (const [error, testId] of [["not served: x (there is no such system for you)", "no-such-system"], ["not served: x (no such document, or no such route at this backend version)", "older-backend"]] as const) {
    cleanup();
    open(null, () => [404, { error, code: "not_served" }]);
    await screen.findByTestId(testId);
  }
});
