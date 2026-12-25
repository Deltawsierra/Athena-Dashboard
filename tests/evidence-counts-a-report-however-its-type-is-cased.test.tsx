// @vitest-environment jsdom
/**
 * The Evidence page's Reports tile counts every report on record.
 *
 * It counted documents whose type is exactly "Report". The Documents page's
 * forms save the type as "report", so a report filed from this app was on
 * record, was listed in the table below, and was missing from the tile. The
 * spelling is the form's own: the test takes it from the form's own list.
 */
import { afterEach, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { DOCUMENT_TYPES } from "@/lib/documentTypes";
import Evidence from "@/pages/Evidence";

afterEach(cleanup);

/** The value the Documents forms save for a report. */
const FORM_VALUE = DOCUMENT_TYPES.find((one) => one.label === "Report")!.value;

function mount(types: string[]) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false, staleTime: Infinity, gcTime: Infinity,
        queryFn: async ({ queryKey }) => { throw new Error(`unexpected fetch for ${JSON.stringify(queryKey)}`); },
      },
    },
  });
  client.setQueryData(["/api/documents"], types.map((documentType, i) => ({
    id: `d${i}`, title: `Document ${i}`, description: null, documentType, fileUrl: null, createdAt: "2026-09-20T00:00:00Z", createdBy: null,
  })));
  client.setQueryData(["/api/users/assignable"], []);
  client.setQueryData(["/api/clients"], []);
  client.setQueryData(["/api/tests"], []);
  render(<QueryClientProvider client={client}><Evidence /></QueryClientProvider>);
}

/** The Reports tile's whole text: its label, its figure and its line. */
const tile = () => screen.getByText("Assessment reports").parentElement?.textContent ?? "";

describe("the Reports tile", () => {
  it("counts a report filed from the Documents page beside a seeded one, and nothing that is not a report", () => {
    mount(["Report", FORM_VALUE, "invoice", "test-results", "Compliance"]);
    expect(tile()).toContain("2");
  });

  it("reads 0 where no document is a report", () => {
    mount(["invoice", "report-draft"]);
    expect(tile()).toContain("0");
  });
});

/** The type filters above the table, in order. */
const filters = () =>
  within(screen.getByTestId("document-type-filters")).getAllByRole("button").map((one) => one.textContent);
/** The titles the table lists. */
const listed = () => screen.getAllByRole("row").slice(1).map((row) => row.textContent?.match(/Document \d/)?.[0]);

describe("the type filters", () => {
  it("are one for each type however it is written, and each lists every document of its type", () => {
    mount(["Report", FORM_VALUE, "Test Results", "test-results", "Compliance", "compliance"]);
    expect(filters()).toEqual(["All", "Report", "Test Results", "Compliance"]);
    expect(screen.getByText("Distinct categories").parentElement?.textContent).toContain("3");

    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(listed()).toEqual(["Document 0", "Document 1"]);
    fireEvent.click(screen.getByRole("button", { name: "Test Results" }));
    expect(listed()).toEqual(["Document 2", "Document 3"]);
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(listed()).toHaveLength(6);
  });

  it("name a type by the form's word for it, and one the form does not have as it is recorded", () => {
    mount(["test-results", "Board minutes"]);
    expect(filters()).toEqual(["All", "Test Results", "Board minutes"]);
  });
});
