// @vitest-environment jsdom
/**
 * "Export these findings (CSV)": the findings on screen, as they stand, in a file.
 *
 * It is made in the page from the rows already in hand, so it asks the server for
 * nothing: the same rows and the same filter, each column as recorded and "not recorded"
 * where nothing is. Every cell goes through the one rule for a CSV (shared/inert-csv.ts),
 * and the file through the one place a file is saved (lib/appFile.ts saveBlob), so its
 * name is a name and its Blob URL outlives the click.
 *
 * On both pages that list an engagement's findings: the Risks page, which `/findings`
 * draws, and pages/Findings.tsx.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

/* The Findings page picks its engagement and its filter with the shell's Radix select, which only a pointer drives: here, a native select. */
vi.mock("@/components/ui/select", async () => {
  const React = await import("react");
  const Picked = React.createContext<{ value: string; onValueChange: (value: string) => void }>({ value: "", onValueChange: () => undefined });
  return {
    Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: ReactNode }) =>
      React.createElement(Picked.Provider, { value: { value, onValueChange } }, children),
    SelectTrigger: ({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) => React.createElement("div", props, children),
    SelectValue: ({ placeholder }: { placeholder?: string }) => React.createElement("span", null, placeholder ?? ""),
    SelectContent: ({ children }: { children: ReactNode }) => {
      const picked = React.useContext(Picked);
      return React.createElement(
        "select", { value: picked.value, onChange: (event: { target: { value: string } }) => picked.onValueChange(event.target.value) },
        React.createElement("option", { value: "" }, "none"), children,
      );
    },
    SelectItem: ({ value, children }: { value: string; children: ReactNode }) => React.createElement("option", { value }, children),
  };
});

import { Toaster } from "@/components/ui/toaster";
import Findings from "@/pages/Findings";
import Risks from "@/pages/Risks";
import { strictRows, withoutMarks } from "./helpers/lenient-csv";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  // jsdom has neither: each is stood in for by the test that mounts a page.
  URL.createObjectURL ??= () => "";
  URL.revokeObjectURL ??= () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const finding = (over: Record<string, unknown>) => ({
  id: "f-1", type: "sql_injection", severity: "High", message: "a quoted parameter reached the query", target: "https://acme.example/login",
  endpoint: "/login", header: null, status: "open", ownerId: "u1", ownerName: "alex", statusNote: "with the platform team", timesSeen: 3,
  firstSeenAt: "2026-10-01T08:00:00.000Z", lastSeenAt: "2026-11-02T08:00:00.000Z", fixedAt: null, fixedByRunId: null, fixedVerdict: null, reopenedAt: null,
  sightings: [], checks: [], ...over,
});
const FIXED = finding({
  id: "f-2", type: "xss", severity: null, message: null, target: null, endpoint: null, status: "fixed", ownerId: null, ownerName: null, statusNote: null,
  timesSeen: 1, fixedAt: "2026-11-05T09:00:00.000Z", fixedByRunId: "run-77", fixedVerdict: "closed",
  checks: [
    { id: "c1", verdict: "still_open", detail: null, runId: "run-70", checkedAt: "2026-11-03T09:00:00.000Z" },
    { id: "c2", verdict: "closed", detail: null, runId: "run-77", checkedAt: "2026-11-05T09:00:00.000Z" },
  ],
});
const HOSTILE = finding({
  id: "f-3", type: "header", message: `=HYPERLINK("http://outside-host.example/","open")`, target: "x;=1+1;y", endpoint: null, header: "@SUM(1)",
  ownerId: "u-gone", ownerName: null, statusNote: "-2+3",
});
const ROWS = [finding({}), FIXED, HOSTILE];
const CLIENT = { id: "c1", name: "Acme / North", company: "Acme", email: "a@a.test", status: "active", lastTestDate: null };

interface Saved { name: string; type: string; text: () => Promise<string> }

/** The page over these findings; every file it saves and every request it makes. */
function mount(page: ReactElement, rows: unknown[] = ROWS) {
  const saved: Saved[] = [];
  const asked: string[] = [];
  const view = { findings: rows, counts: { open: 2, acknowledged: 0, accepted: 0, fixed: 1 } };
  const data = new Map<string, unknown>([
    ["/api/clients", [CLIENT]], ["/api/users/assignable", [{ id: "u1", username: "alex" }]], ["/api/tests", []], ["/api/findings", view], ["/api/findings?clientId=c1", view],
    ["/api/findings/summary", { byClient: [], openBySeverity: {} }], ["/api/sample-data", { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 }],
    ["/api/record/clients/c1/findings", { clientId: "c1", engagementId: null, deployments: [], findings: [], readAt: "2026-11-05T09:00:00.000Z" }],
  ]);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, queryFn: async ({ queryKey }) => {
      asked.push(String(queryKey[0]));
      if (!data.has(String(queryKey[0]))) throw new Error(`unexpected ${String(queryKey[0])}`);
      return data.get(String(queryKey[0]));
    } } },
  });
  const blobs = new Map<string, Blob>();
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => { const url = `blob:t/${blobs.size}`; blobs.set(url, blob as Blob); return url; });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    const blob = blobs.get(this.href)!;
    saved.push({ name: this.download, type: blob.type, text: () => new Promise((done) => { const reader = new FileReader(); reader.onload = () => done(new TextDecoder("utf-8", { ignoreBOM: true }).decode(reader.result as ArrayBuffer)); reader.readAsArrayBuffer(blob); }) });
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { asked.push(`fetch ${url}`); return new Response("{}", { status: 200 }); }));
  render(<QueryClientProvider client={client}>{page}<Toaster /></QueryClientProvider>);
  return { saved, asked };
}
const button = () => screen.getByTestId("button-export-findings") as HTMLButtonElement;
async function findingsPage(rows?: unknown[]) {
  const mounted = mount(<Findings />, rows);
  await waitFor(() => expect(document.querySelectorAll("select")[0].querySelector('option[value="c1"]')).not.toBeNull());
  fireEvent.change(document.querySelectorAll("select")[0], { target: { value: "c1" } });
  await screen.findByTestId("button-export-findings");
  return mounted;
}
async function risksPage(rows?: unknown[]) {
  const mounted = mount(<Risks />, rows);
  await waitFor(() => expect(button().disabled).toBe((rows ?? ROWS).length === 0));
  return mounted;
}
const COLUMNS = [
  "Engagement", "Finding id", "Type", "Severity", "Message", "Target", "Endpoint", "Header", "Status", "Owner", "Note", "Times seen", "First seen", "Last seen",
  "Fixed at", "Run that proved it fixed", "Last retest verdict", "Last retest at", "Text marks added",
];

describe("Export these findings (CSV)", () => {
  it("saves every finding on screen, each column as recorded and \"not recorded\" where nothing is", async () => {
    const { saved } = await findingsPage();
    fireEvent.click(button());
    expect(saved).toHaveLength(1);
    expect(saved[0].type).toMatch(/^text\/csv/);
    const [columns, first, second] = strictRows(await saved[0].text());
    expect(columns).toEqual(COLUMNS);
    expect(first).toEqual([
      "Acme / North", "f-1", "sql_injection", "High", "a quoted parameter reached the query", "https://acme.example/login", "/login", "not recorded", "open", "alex",
      "with the platform team", "3", "2026-10-01T08:00:00.000Z", "2026-11-02T08:00:00.000Z", "not recorded", "not recorded", "not recorded", "not recorded", "0",
    ]);
    // The last retest is the latest by its own time, and the run that proved it fixed is beside when.
    expect(second).toEqual([
      "Acme / North", "f-2", "xss", "not recorded", "not recorded", "not recorded", "not recorded", "not recorded", "fixed", "not recorded", "not recorded", "1",
      "2026-10-01T08:00:00.000Z", "2026-11-02T08:00:00.000Z", "2026-11-05T09:00:00.000Z", "run-77", "closed", "2026-11-05T09:00:00.000Z", "0",
    ]);
  });

  it("a value a spreadsheet could read as a formula is marked as text, counted, and reads back as recorded", async () => {
    const { saved } = await findingsPage();
    fireEvent.click(button());
    const row = strictRows(await saved[0].text())[3];
    expect(row[4]).toBe(`'[text] =HYPERLINK("http://outside-host.example/","open")`);
    expect(row[5]).toBe("x;'[text] =1+1;y");
    expect([row[7], row[10]].map(withoutMarks)).toEqual(["@SUM(1)", "-2+3"]);
    expect(row[9]).toBe("name not known (u-gone)");
    expect(row[18]).toBe("4");
    expect(screen.getByTestId("text-export-findings").textContent).toBe(
      "Values that a spreadsheet could read as a formula are marked as text. The last column counts the marks in each row.",
    );
  });

  it("asks the server for nothing: the file is made from the rows in hand", async () => {
    const { saved, asked } = await findingsPage();
    const before = asked.length;
    fireEvent.click(button());
    expect(saved).toHaveLength(1);
    await new Promise((done) => setTimeout(done, 0));
    expect(asked.slice(before)).toEqual([]);
  });

  it("the filter chosen is the rows saved, and is named in the file's name", async () => {
    const { saved } = await findingsPage();
    fireEvent.click(button());
    expect(saved[0].name).toMatch(/^findings Acme _ North everything \d{4}-\d{2}-\d{2}\.csv$/);
    fireEvent.change(document.querySelectorAll("select")[1], { target: { value: "fixed" } });
    fireEvent.click(button());
    expect(saved[1].name).toMatch(/^findings Acme _ North fixed \d{4}-\d{2}-\d{2}\.csv$/);
    expect(strictRows(await saved[1].text()).slice(1).map((row) => row[1])).toEqual(["f-2"]);
  });

  it("the Risks page, which /findings draws, exports its register with its own filters named", async () => {
    const { saved, asked } = await risksPage();
    const before = asked.length;
    fireEvent.click(button());
    const rows = strictRows(await saved[0].text());
    expect(rows[0]).toEqual(COLUMNS);
    expect(rows.slice(1).map((row) => row[1]).sort()).toEqual(["f-1", "f-2", "f-3"]);
    expect(rows.find((row) => row[1] === "f-2")![15]).toBe("run-77");
    expect(saved[0].name).toMatch(/^findings Acme _ North everything /);
    // The page holds the backend's findings too: which list this is of is said.
    expect(screen.getByTestId("text-export-findings").textContent).toMatch(/^The Risk Register below, as filtered\. Values that/);
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "fixed" } });
    fireEvent.change(screen.getByPlaceholderText("Search findings…"), { target: { value: "xss" } });
    fireEvent.click(button());
    expect(strictRows(await saved[1].text()).slice(1).map((row) => row[1])).toEqual(["f-2"]);
    expect(saved[1].name).toMatch(/^findings Acme _ North status fixed, search xss /);
    expect(asked.slice(before)).toEqual([]);
  });

  it("with nothing on screen the button says so, and saves nothing", async () => {
    const { saved } = await findingsPage([]);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe("No findings on screen to export");
    fireEvent.click(button());
    expect(saved).toEqual([]);
  });

  it("a browser that refuses the save is said, never as saved", async () => {
    await findingsPage();
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => { throw new Error("the browser refused the file"); });
    fireEvent.click(button());
    expect((await screen.findByText("Not exported")).parentElement?.textContent).toContain("the browser refused the file");
  });

  it("in a sample build the file says it is a sample, in its name and on every row", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const { saved } = await findingsPage();
    fireEvent.click(button());
    expect(saved[0].name).toMatch(/^SAMPLE findings /);
    const rows = strictRows(await saved[0].text());
    expect(rows[0][0]).toBe("Sample data");
    expect(rows.slice(1).map((row) => row[0])).toEqual(Array(3).fill("Sample data, not from your environment"));
  });
});
