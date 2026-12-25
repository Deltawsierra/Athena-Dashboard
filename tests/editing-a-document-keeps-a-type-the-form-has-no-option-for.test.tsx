// @vitest-environment jsdom
/**
 * Editing a document changes its type only when the person changes it.
 *
 * The edit form offers five types. A document whose recorded type is not one of
 * them, spelled as recorded (a seeded "Compliance", "Test Results" or "Report"),
 * opened with no type shown, and saving a new title sent the first option in
 * place of the type on record. The real select is used here: which value it
 * hands the form is the point.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import Documents from "@/pages/Documents";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  (Element.prototype as any).hasPointerCapture ??= () => false;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The page with one document of the type, its edit form open; what a save sends. */
async function editing(documentType: string) {
  const document = {
    id: "d1", clientId: "c1", title: "Checklist", description: null, documentType, fileUrl: null, createdBy: null,
    createdAt: "2026-09-20T00:00:00Z", updatedAt: "2026-09-20T00:00:00Z", isSample: false,
  };
  const sent: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PATCH") sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(document), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, queryFn: () => new Promise(() => {}) } },
  });
  client.setQueryData(["/api/documents"], [document]);
  client.setQueryData(["/api/clients"], [{ id: "c1", name: "Acme", company: "Acme", email: "a@a.test", status: "active" }]);
  render(<QueryClientProvider client={client}><Documents /></QueryClientProvider>);
  fireEvent.click(await screen.findByTestId("button-edit-d1"));
  const dialog = await screen.findByRole("dialog");
  return { dialog, sent };
}

async function saveNewTitle(dialog: HTMLElement) {
  fireEvent.change(within(dialog).getByTestId("input-edit-title"), { target: { value: "Checklist, reviewed" } });
  fireEvent.click(within(dialog).getByRole("button", { name: /save|update/i }));
}

describe("the document edit form", () => {
  for (const [recorded, shown] of [
    ["Compliance", "Compliance"], ["Test Results", "Test Results"], ["Report", "Report"], ["contract", "Contract"],
  ]) {
    it(`shows a type recorded as "${recorded}", and a new title leaves it as recorded`, async () => {
      const { dialog, sent } = await editing(recorded);
      expect(within(dialog).getByTestId("select-edit-type").textContent).toBe(shown);
      await saveNewTitle(dialog);
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ title: "Checklist, reviewed", documentType: recorded });
    });
  }

  it("offers each type once, the recorded one among them", async () => {
    for (const [recorded, offered] of [
      ["Report", ["Report", "Contract", "Invoice", "Test Results", "Other"]],
      ["Compliance", ["Report", "Contract", "Invoice", "Test Results", "Other", "Compliance"]],
    ] as const) {
      const { dialog } = await editing(recorded);
      fireEvent.keyDown(within(dialog).getByTestId("select-edit-type"), { key: "Enter" });
      expect((await screen.findAllByRole("option")).map((one) => one.textContent)).toEqual(offered);
      cleanup();
    }
  });
});
