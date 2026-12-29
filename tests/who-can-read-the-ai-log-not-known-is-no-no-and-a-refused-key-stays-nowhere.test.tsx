// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { AiLogView, toBeMade } from "@/components/asked/AiLog";
import { queryClient } from "@/lib/queryClient";
import { TRACE_STORES_SAMPLE } from "@/sample/traces";
import type { Doc } from "@/lib/economics";

/** The page of who can read what an AI was asked (components/asked/AiLog.tsx). */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });
const show = (page: JSX.Element) => render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
const sample = TRACE_STORES_SAMPLE as unknown as Doc;

it("draws not known apart from no, gives a store nobody read out one cell, and keeps the limits and names as they should be", () => {
  show(<AiLogView answer={sample} deployment={null} />);
  const table = screen.getByTestId("over-table");
  const of = (store: string, question: string) => Array.from(table.querySelectorAll(`[data-question="${question}"]`)).find((cell) => cell.textContent!.startsWith(`${store}:`))!.querySelector("[data-reads]")!;
  expect(of("support-traces", "links_open_to_anybody")!.textContent).toBe("not known");
  expect(of("help-desk", "links_open_to_anybody")!.textContent).toBe("no");
  expect(of("support-traces", "links_open_to_anybody")!.className).not.toBe(of("help-desk", "links_open_to_anybody")!.className);
  expect(of("help-desk", "reads_everything")!.textContent).toBe("yes 5 of 6");
  expect(within(table).getAllByTestId("unread-column").map((cell) => cell.textContent)).toEqual(["Nobody has read this out"]);
  expect(table.textContent).not.toContain("order-table:");
  expect(screen.getByTestId("does-not-show").closest("details")).toBeNull();
  expect(screen.getByTestId("without-a-list").textContent).toContain("Phoenix");
  expect(screen.queryByTestId("who")).toBeNull();
  fireEvent.click(table.querySelector('[data-question="reads_everything"]')!);
  expect(screen.getAllByTestId("who")[0].textContent).toContain("anna (made up)");
  const unread = screen.getAllByTestId("trace-store")[2];
  expect(within(unread).getByTestId("not-read-out").textContent).toContain("not known");
  fireEvent.click(within(unread).getByTestId("store-press"));
  expect(within(unread).queryByTestId("store-no")).toBeNull();
  expect(within(unread).getByText(/a table of their own/)).toBeTruthy();
  expect(toBeMade(sample.stores as Doc[])).toBe(4);
  // An answer this console does not know is not taken for a no.
  cleanup();
  const store = { store: "a", said: { read_out: {} }, answers: [{ question: "keys_old", reads: "maybe" }] };
  show(<AiLogView answer={{ ...sample, stores: [store], questions: [{ question: "keys_old", asks: "Old?" }] }} deployment={null} />);
  expect(screen.getByTestId("over-table").querySelector("[data-reads]")!.textContent).toBe("not known");
});

it("keeps a refused key nowhere: not in a field, the page, the address or what the query library holds", async () => {
  // Made up, in the shape of a key.
  const key = ["sk", "live", "0000111122223333"].join("-"); // pragma: allowlist secret
  const sent: string[] = [], logged = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (init?.method !== "POST") return json({ authenticated: true, user: { id: "1", username: "ada", role: "admin", isActive: true } });
    sent.push(String(init.body));
    return json({ error: "refused", code: "looks_like_a_secret", backendStatus: 400, said: "row 1: id looks like a key or a password, so nothing was taken in" }, 400);
  }));
  show(<AiLogView answer={{ ...sample, form: { columns: ["kind", "id"], words: [{ product: "langfuse", name: "Langfuse", words: {} }] } }} deployment="00000000-0000-4000-8000-00000000d001" />);
  fireEvent.click(await screen.findByText("Show the form to hand in a list"));
  fireEvent.change(screen.getByTestId("trace-name"), { target: { value: "a-store" } });
  fireEvent.change(screen.getByTestId("trace-logs"), { target: { value: key } });
  fireEvent.change(screen.getByTestId("trace-csv"), { target: { value: `kind,id\nservice_key,${key}` } });
  fireEvent.click(screen.getByText("Hand in the list"));
  expect((await screen.findByTestId("trace-became")).textContent).toContain("row 1: id looks like a key");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain(key);
  const held = [
    document.body.innerHTML, ...Array.from(document.querySelectorAll("input, textarea")).map((field) => (field as HTMLInputElement).value), window.location.href,
    JSON.stringify(queryClient.getMutationCache().getAll().map((one) => [one.state.variables, one.state.error, one.state.data])),
    JSON.stringify(logged.flatMap((spy) => spy.mock.calls)),
  ];
  for (const where of held) expect(where).not.toContain(key);
});
