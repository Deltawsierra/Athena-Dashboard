// @vitest-environment jsdom
/**
 * The Documents page's type filter offers a type once, however its documents
 * spell it, and lists every one of them under it.
 *
 * It offered each spelling: "Report" and "report", "Test Results" and
 * "test-results", each with its own half of the documents. The Evidence page
 * joins them (tests/evidence-counts-a-report-however-its-type-is-cased.test.tsx);
 * both take their list from lib/documentTypes.ts documentTypesOf.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import Documents from "@/pages/Documents";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  (Element.prototype as any).hasPointerCapture ??= () => false;
});
afterEach(cleanup);

function mount(types: string[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, queryFn: () => new Promise(() => {}) } },
  });
  client.setQueryData(["/api/documents"], types.map((documentType, i) => ({
    id: `d${i}`, clientId: "c1", title: `Document ${i}`, description: null, documentType, fileUrl: null, createdBy: null,
    createdAt: "2026-09-20T00:00:00Z", updatedAt: "2026-09-20T00:00:00Z", isSample: false,
  })));
  client.setQueryData(["/api/clients"], [{ id: "c1", name: "Acme", company: "Acme", email: "a@a.test", status: "active" }]);
  render(<QueryClientProvider client={client}><Documents /></QueryClientProvider>);
}

/** Opens the filter; what it offers. */
const offered = () => {
  fireEvent.keyDown(screen.getByTestId("select-filter-type"), { key: "Enter" });
  return screen.getAllByRole("option");
};
const listed = () => screen.queryAllByText(/^Document \d$/).map((one) => one.textContent);

describe("the Documents type filter", () => {
  it("offers each type once, by the form's word for it, and lists every document of the one chosen", () => {
    mount(["Report", "report", "Test Results", "test-results", "Compliance"]);
    expect(listed()).toHaveLength(5);
    const options = offered();
    expect(options.map((one) => one.textContent)).toEqual(["All Types", "Report", "Test Results", "Compliance"]);
    fireEvent.keyDown(options[2], { key: "Enter" });
    expect(listed()).toEqual(["Document 2", "Document 3"]);
  });

  it("a type recorded as \"all\" is a type, not every document", () => {
    mount(["all", "report"]);
    const options = offered();
    expect(options.map((one) => one.textContent)).toEqual(["All Types", "all", "Report"]);
    fireEvent.keyDown(options[1], { key: "Enter" });
    expect(listed()).toEqual(["Document 0"]);
  });
});
