// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import LearnedScreen from "@/components/handovers/Learned";
import { getQueryFn } from "@/lib/queryClient";
import { LEARNED_SAMPLE as S } from "@/sample/learned";

/** The page "What we learned": how a share is drawn, what stands where nothing is known, and who may do what. */
const D = "00000000-0000-4000-8000-00000000d001";
type Answer = [status: number, body: unknown];
let sent: Array<{ url: string; body: unknown }> = [];
function open({ role = "admin", deployment = D, lessons = [200, S.lessons], system = [200, S.system], post = [201, { done: true, answer: S.lessons }] }: { role?: string; deployment?: string; lessons?: Answer; system?: Answer; post?: Answer } = {}) {
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") sent.push({ url, body: JSON.parse(String(init.body)) });
    const [status, body]: Answer = init?.method === "POST" ? post : url === "/api/auth/check" ? [200, { authenticated: true, user: { id: "1", username: "ada", role } }] : url === "/api/assurance/learned" ? lessons
      : url.endsWith("/handovers/learned") ? system : url.includes("/proposed") ? [200, S.proposed] : [200, S.offers];
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }));
  const at = memoryLocation({ path: "/authority/learned" });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { queryFn: getQueryFn({ on401: "throw" }), retry: false } } })}><Router hook={at.hook} searchHook={at.searchHook}><LearnedScreen deployment={deployment} /></Router></QueryClientProvider>);
}
const page = () => document.body.textContent ?? "";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("lists the lessons by rank, in steps, and draws each share with an open end", async () => {
  open({ lessons: [200, { ...S.lessons, lessons: [...(S.lessons.lessons as object[])].reverse() }] });
  const all = await screen.findAllByTestId("lesson"), told = all.map((one) => within(one).getByTestId("share"));
  expect(told.map((one) => [one.textContent, one.dataset.sure, one.dataset.upTo])).toEqual([["about 4 of 5 or more", "3.5", "5"], ["about 3 of 5", "2.5", "3.5"], ["about 1 of 5 or fewer", "0", "1.5"]]);
  expect(within(all[0]).getByTestId("lesson-steps").textContent).toBe("at least 10 tries3 or more customers");
  expect(all.map((one) => within(one).queryByTestId("olive") !== null)).toEqual([true, true, false]);
  expect(page()).not.toMatch(/0\.75|0\.57|%/);
  expect(screen.getByTestId("not-known-yet").textContent).toContain("Not known yet. Fewer than 20 repairs");
  expect(screen.getByTestId("held").textContent).toContain("Set aside by sample-admin");
});

it("says why nothing was learned, that a backend is too old, and never that there are 0 lessons", async () => {
  const none = { ...S.lessons, lessons: [], held: [] };
  for (const [lessons, words] of [
    [[200, none], "Too few customers have allowed it so far, or too few tries came back."],
    [[200, { ...none, why_nothing_learned: "nothing is learned for now, because something that counted does not count any more", learned_again_from: "2027-03-01T00:00:00Z" }], "Nothing is learned for now, because something that counted does not count any more."],
    [[200, { ...none, all_held: true }], "Every lesson is set aside"],
    [[404, { code: "not_served", error: "not served: Athena-Backend answered 404 for what was learned (no such document, or no such route at this backend version)" }], "Not on this backend yet."],
    [[200, { all_held: false }], "Not known: the lessons were not served."],
  ] as Array<[Answer, string]>) {
    open({ lessons, deployment: "" });
    await waitFor(() => expect(page()).toContain(words));
    expect(page()).not.toMatch(/\b0 lessons|no lessons? (was|were) learned/i);
    cleanup();
  }
});

it("lets an administrator set one aside with a reason, and says before Take back what it costs", async () => {
  open();
  const first = (await screen.findAllByTestId("lesson"))[0];
  fireEvent.click(await within(first).findByRole("button", { name: /how to set this lesson aside/ }));
  const press = within(first).getByRole("button", { name: "Set it aside" }) as HTMLButtonElement;
  expect(press.disabled).toBe(true);
  fireEvent.change(within(first).getByRole("textbox"), { target: { value: "one product twice" } });
  fireEvent.click(press);
  await waitFor(() => expect(sent).toEqual([{ url: "/api/assurance/learned/set-aside", body: { reason: "one product twice", kind: "permission_not_checked", place: "tool_call", name: "tool_narrowed" } }]));
  await waitFor(() => expect(screen.getByTestId("step-became").dataset.done).toBe("true"));
  fireEvent.click(await screen.findByRole("button", { name: /how to take the yes back/ }));
  expect(screen.getByTestId("before-take-back").textContent).toBe("Nothing is learned for any customer until the month ends.");
  expect(screen.getByTestId("before-take-back").compareDocumentPosition(screen.getByTestId("button-take-back")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByTestId("every-system").textContent).toContain("every system of this customer at once");
});

it("offers an analyst no write, and shows a person whom the lessons are refused their own system's counts all the same", async () => {
  open({ role: "analyst" });
  await screen.findAllByTestId("lesson");
  await screen.findByTestId("own");
  for (const name of [/aside/, /count again/, /take the yes back/]) expect(screen.queryByRole("button", { name })).toBeNull();
  cleanup();
  open({ role: "client", lessons: [403, { code: "backend_refused", error: "Athena-Backend refused the read of what was learned (This is for an administrator or an analyst.)" }] });
  expect((await screen.findByTestId("own")).textContent).toContain("held up in 1 of 3 tries");
  expect(page()).toContain("This is for an administrator or an analyst.");
  expect(screen.queryByTestId("orders-section")).toBeNull();
});

it("shows what moved and because of which lesson, and puts the shipped order back with one press that sends nothing", async () => {
  open();
  const checks = (await screen.findAllByTestId("order"))[0], places = () => within(checks).getAllByRole("list")[0].textContent;
  expect(places()).toMatch(/^1a check of permissionsup from place 2\. Because of this lesson: .*2a scannerdown from place 1\. It has no lesson and moved because another did\.3a check of routes$/);
  fireEvent.click(within(checks).getByTestId("button-shipped"));
  expect(places()).toBe("1a scanner2a check of permissions3a check of routes");
  expect(sent).toEqual([]);
  expect(screen.getByTestId("starts-nothing").textContent).toContain("Neither order starts anything.");
  expect(screen.getByTestId("the-rule").textContent).toContain("in half of its tries");
});
