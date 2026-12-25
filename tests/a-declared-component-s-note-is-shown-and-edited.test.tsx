// @vitest-environment jsdom
/**
 * A declared component's note is on the page and in its editor.
 *
 * The backend keeps a note with each declared component, and the editor sent
 * back whatever note a row arrived with, but nothing drew it and no field could
 * write one: a note made elsewhere was invisible here, and none could be made.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { DeclaredArchitecturePanel } from "@/pages/Assurance";
import { queryClient } from "@/lib/queryClient";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  queryClient.clear();
});

const ROUTE = "/api/assurance/deployments/dep/declared-architecture";
const component = (over: Record<string, string>) => ({
  uuid: "c-1", kind: "model", kindLabel: "Model", name: "claims-model", identifier: "", providerName: "", note: "", ...over,
});
const DRIFT = {
  hasDeclared: true, driftDetected: false, undeclared: [], undeclaredProviders: [], missing: [],
  summary: { matched: 1, undeclared: 0, undeclaredProviders: 0, missing: 0 }, note: "",
};

function mount(declared: unknown[]) {
  const sent: Array<{ components: Array<Record<string, string>> }> = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ declared, drift: DRIFT }), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  queryClient.setQueryData([ROUTE], { declared, drift: DRIFT });
  render(<QueryClientProvider client={queryClient}><DeclaredArchitecturePanel deploymentUuid="dep" admin /></QueryClientProvider>);
  return sent;
}

describe("a declared component's note", () => {
  it("is shown beside the component it is about", () => {
    mount([component({ note: "Pinned until the March review" }), component({ uuid: "c-2", name: "router" })]);
    expect(screen.getByText("claims-model").closest("li")?.textContent).toContain("Pinned until the March review");
    expect(screen.getByText("router").closest("li")?.textContent).not.toContain("Pinned until the March review");
  });

  it("is edited in the declaration and saved with the component", async () => {
    const sent = mount([component({ note: "Pinned until the March review" })]);
    fireEvent.click(screen.getByRole("button", { name: /edit declaration/i }));
    const note = screen.getByLabelText("Note for component 1") as HTMLInputElement;
    expect(note.value).toBe("Pinned until the March review");
    fireEvent.change(note, { target: { value: "Moved to the April review " } });
    fireEvent.click(screen.getByRole("button", { name: "Save declaration" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].components).toEqual([
      { kind: "model", name: "claims-model", identifier: "", providerName: "", note: "Moved to the April review" },
    ]);
  });

  it("takes no more than the server accepts", () => {
    mount([component({})]);
    fireEvent.click(screen.getByRole("button", { name: /edit declaration/i }));
    expect((screen.getByLabelText("Note for component 1") as HTMLInputElement).maxLength).toBe(2000);
  });
});
