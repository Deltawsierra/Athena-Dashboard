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
 * On the Risks page, which `/findings` draws, above its own register: the page holds the
 * backend's findings too, so which list the file is of is said.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { Toaster } from "@/components/ui/toaster";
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

const button = () => screen.getByTestId("button-export-findings") as HTMLButtonElement;

/** The page over these findings; every file it saves and every request it makes. */
async function risksPage(rows: unknown[] = ROWS) {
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
  render(<QueryClientProvider client={client}><Risks /><Toaster /></QueryClientProvider>);
  await waitFor(() => expect(button().disabled).toBe(rows.length === 0));
  return { saved, asked };
}
/** The file's rows by their finding's id, below its columns: the register is drawn worst first. */
const byId = (rows: string[][]) => new Map(rows.slice(1).map((row) => [row[1], row]));
const COLUMNS = [
  "Engagement", "Finding id", "Type", "Severity", "Message", "Target", "Endpoint", "Header", "Status", "Owner", "Note", "Times seen", "First seen", "Last seen",
  "Not reported again at", "Run of that retest", "Last retest, the engine's verdict", "Last retest came to", "Last retest at", "Text marks added",
];

describe("Export these findings (CSV)", () => {
  it("saves every finding on screen, each column as recorded and \"not recorded\" where nothing is", async () => {
    const { saved } = await risksPage();
    fireEvent.click(button());
    expect(saved).toHaveLength(1);
    expect(saved[0].type).toMatch(/^text\/csv/);
    const rows = strictRows(await saved[0].text());
    expect(rows[0]).toEqual(COLUMNS);
    // In the order the register draws them: worst first.
    expect(rows.slice(1).map((row) => row[1])).toEqual(["f-1", "f-3", "f-2"]);
    expect(byId(rows).get("f-1")).toEqual([
      "Acme / North", "f-1", "sql_injection", "High", "a quoted parameter reached the query", "https://acme.example/login", "/login", "not recorded", "open", "alex",
      "with the platform team", "3", "2026-10-01T08:00:00.000Z", "2026-11-02T08:00:00.000Z", "not recorded", "not recorded", "not recorded", "not recorded", "not recorded", "0",
    ]);
    // The last retest is the latest by its own time, and its run is beside when.
    expect(byId(rows).get("f-2")).toEqual([
      "Acme / North", "f-2", "xss", "not recorded", "not recorded", "not recorded", "not recorded", "not recorded", "Not reported again on retest", "not recorded", "not recorded", "1",
      "2026-10-01T08:00:00.000Z", "2026-11-02T08:00:00.000Z", "2026-11-05T09:00:00.000Z", "run-77", "closed (the retest did not report it again)", "not said by the engine then", "2026-11-05T09:00:00.000Z", "0",
    ]);
  });

  it("a value a spreadsheet could read as a formula is marked as text, counted, and reads back as recorded", async () => {
    const { saved } = await risksPage();
    fireEvent.click(button());
    const row = byId(strictRows(await saved[0].text())).get("f-3")!;
    expect(row[4]).toBe(`'[text] =HYPERLINK("http://outside-host.example/","open")`);
    expect(row[5]).toBe("x;'[text] =1+1;y");
    expect([row[7], row[10]].map(withoutMarks)).toEqual(["@SUM(1)", "-2+3"]);
    expect(row[9]).toBe("name not known (u-gone)");
    expect(row[19]).toBe("4");
    // The page holds the backend's findings too: which list this is of is said.
    expect(screen.getByTestId("text-export-findings").textContent).toBe(
      "The Risk Register below, as filtered. Values that a spreadsheet could read as a formula are marked as text. The last column counts the marks in each row.",
    );
  });

  it("asks the server for nothing: the file is made from the rows in hand", async () => {
    const { saved, asked } = await risksPage();
    const before = asked.length;
    fireEvent.click(button());
    expect(saved).toHaveLength(1);
    await new Promise((done) => setTimeout(done, 0));
    expect(asked.slice(before)).toEqual([]);
  });

  it("the filters chosen are the rows saved, and are named in the file's name", async () => {
    const { saved, asked } = await risksPage();
    const before = asked.length;
    fireEvent.click(button());
    expect(saved[0].name).toMatch(/^findings Acme _ North everything \d{4}-\d{2}-\d{2}\.csv$/);
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "not_reported_again" } });
    fireEvent.change(screen.getByPlaceholderText("Search findings…"), { target: { value: "xss" } });
    fireEvent.click(button());
    expect(saved[1].name).toMatch(/^findings Acme _ North status not reported again, search xss \d{4}-\d{2}-\d{2}\.csv$/);
    expect(strictRows(await saved[1].text()).slice(1).map((row) => row[1])).toEqual(["f-2"]);
    expect(asked.slice(before)).toEqual([]);
  });

  it("with nothing on screen the button says so, and saves nothing", async () => {
    const { saved } = await risksPage([]);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toBe("No findings on screen to export");
    fireEvent.click(button());
    expect(saved).toEqual([]);
  });

  it("a browser that refuses the save is said, never as saved", async () => {
    await risksPage();
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => { throw new Error("the browser refused the file"); });
    fireEvent.click(button());
    expect((await screen.findByText("Not exported")).parentElement?.textContent).toContain("the browser refused the file");
  });

  it("in a sample build the file says it is a sample, in its name and on every row", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const { saved } = await risksPage();
    fireEvent.click(button());
    expect(saved[0].name).toMatch(/^SAMPLE findings /);
    const rows = strictRows(await saved[0].text());
    expect(rows[0][0]).toBe("Sample data");
    expect(rows.slice(1).map((row) => row[0])).toEqual(Array(3).fill("Sample data, not from your environment"));
  });
});
