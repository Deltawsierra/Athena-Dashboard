// @vitest-environment jsdom
/**
 * A finding reads as closed only where the engine said that a retest closed it.
 *
 * The engine's older verdict `closed` says that the retest did not report the finding again. Whether
 * ordinary work still succeeded is the other half, said in `scan_verdict`. So two findings with one and
 * the same `closed` are filed here through the real route, one beside "audit_incomplete" and one beside
 * "finding_closed_on_retest", with a third from before the word was kept. The register, its figures and
 * the exported file are then read over the very rows the server gives.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import CameTo from "@/components/CameTo";
import Risks from "@/pages/Risks";
import { retestVerdictOf, scanVerdictOf } from "@shared/scan-verdict";
import { makeApp, signIn, signInToBackend } from "./helpers";
import { hybridBackendStandIn, type HybridBackendStandIn } from "./helpers/hybrid-backend-stand-in";
import { strictRows } from "./helpers/lenient-csv";

const TARGET = "https://retested.example";
const said = (word: string, causes: string[] = []) => ({ schema: "mythos.scan-verdict/v1", subject: "retest", word, also: [], causes, counts: {} });
const TWINS = ["left_unchecked", "closed_whole"].map((type, i) => ({ id: 81 + i, run_id: "run-1", target: TARGET, finding_type: type, inputs: { endpoint: `${TARGET}/${type}` }, decision: {} }));
let server: Server, hybrid: HybridBackendStandIn, answer: Record<string, unknown>;

beforeAll(async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
  URL.createObjectURL ??= () => "";
  URL.revokeObjectURL ??= () => {};
  server = createServer((req, res) => {
    req.resume().on("end", () => {
      const url = req.url ?? "";
      res.writeHead(url.endsWith("/retest") ? 201 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(url === "/health" ? { status: "ok" } : url.startsWith("/api/decisions") ? { decisions: TWINS } : url.endsWith("/retest") ? answer
        : { run_id: "run-1", state: "completed", result: { results: [], scan_verdict: { ...said("audit_incomplete", ["check_failed"]), subject: "scan" } } }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.ATHENA_ENGINE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  hybrid = await hybridBackendStandIn({ engine: { url: process.env.ATHENA_ENGINE_URL, key: process.env.ATHENA_ENGINE_KEY } });
  process.env.ATHENA_FAILSAFE_URL = hybrid.url;
});
afterAll(async () => {
  cleanup();
  vi.restoreAllMocks();
  for (const name of ["ATHENA_FAILSAFE_URL", "ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"]) delete process.env[name];
  await hybrid.close();
  await new Promise<void>((done) => server.close(() => done()));
});

it("two retests with the same verdict are told apart by the engine's word, on the page, in its figures and in the file", async () => {
  const app = await makeApp(), agent = await signIn(app);
  await signInToBackend(agent);
  const { storage } = await import("../server/storage-unified"), { fingerprint } = await import("../server/findings");
  const client = (await agent.post("/api/clients").send({ name: "Retested", company: "Retested Ltd", email: "r@example.test" })).body;
  const site = (await agent.post("/api/sites").send({ clientId: client.id, name: "Main", url: TARGET })).body;
  const scan = (await agent.post("/api/scans").send({ consent: true, clientId: client.id, siteId: site.id, target: TARGET })).body;
  const testId = scan.test.id;
  // The scan's own word is kept on its row and served, and nobody sends one by hand.
  expect((await agent.get(`/api/scans/${testId}`)).body.scanVerdict).toMatchObject({ word: "audit_incomplete", causes: ["check_failed"] });

  const file = (type: string, more: object = {}) => storage.createFinding({
    clientId: client.id, engagementRef: "e", type, severity: "high", target: TARGET, endpoint: `${TARGET}/${type}`, status: "open",
    fingerprint: fingerprint(client.id, { type, severity: null, message: null, target: TARGET, endpoint: `${TARGET}/${type}`, header: null }), ...more,
  } as never);
  await file("left_unchecked");
  await file("closed_whole");
  await file("from_before", { status: "fixed", fixedAt: new Date(), fixedByRunId: "9", fixedVerdict: "closed", statusNote: "the engine went back to the target and the finding was gone" });
  for (const [twinId, word] of [[81, said("audit_incomplete", ["ordinary_work_not_checked"])], [82, said("finding_closed_on_retest")]] as const) {
    answer = { twin_id: twinId, verdict: "closed", detail: "", run_id: twinId, check: {}, scan_verdict: word };
    expect((await agent.post(`/api/tests/${testId}/retest`).send({ twinId })).status).toBeLessThan(300);
  }

  const view = (await agent.get(`/api/findings?clientId=${client.id}`)).body;
  // The stored word is what it was. What is counted beside it is new.
  expect(view.counts).toMatchObject({ open: 0, fixed: 3, closedOnRetest: 1, notReportedAgain: 2 });

  const known = new Map<string, unknown>([["/api/clients", [client]], ["/api/users/assignable", []], ["/api/tests", []], ["/api/findings", view], ["/api/findings/summary", { byClient: [] }],
    [`/api/record/clients/${client.id}/findings`, { clientId: client.id, engagementId: null, deployments: [], findings: [], readAt: "" }]]);
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async ({ queryKey }) => known.get(String(queryKey[0])) ?? {} } } });
  let blob: Blob | undefined;
  vi.spyOn(URL, "createObjectURL").mockImplementation((one) => { blob = one as Blob; return "blob:t"; });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  render(<QueryClientProvider client={query}><Risks /></QueryClientProvider>);
  const cell = async (type: string) => within((await screen.findAllByText(type)).map((one) => one.closest("tr")).find((one) => one !== null)!);
  expect((await cell("Closed Whole")).getByText("Finding closed on retest")).toBeTruthy();
  const unchecked = await cell("Left Unchecked");
  expect(unchecked.getByText("Not reported again on retest")).toBeTruthy();
  expect(unchecked.getByTestId("finding-came-to").textContent).toContain("Audit incomplete");
  expect((await cell("From Before")).getByTestId("finding-came-to").textContent).toContain("not said by the engine then");
  expect(screen.getByTestId("risks-closed-rate").textContent).toBe("33%");

  fireEvent.click(screen.getByTestId("button-export-findings"));
  await waitFor(() => expect(blob).toBeDefined());
  const text = await new Promise<string>((done) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result)); reader.readAsText(blob!); });
  // Reading it as text took the mark at its start away.
  const rows = strictRows(`\ufeff${text}`), at = (name: string) => rows[0].indexOf(name), of = (type: string) => rows.find((row) => row[at("Type")] === type)!;
  expect(rows.slice(1).map((row) => row[at("Status")]).sort()).toEqual(["Finding closed on retest", "Not reported again on retest", "Not reported again on retest"]);
  expect(of("left_unchecked")[at("Last retest came to")]).toBe("Audit incomplete: whether ordinary work still succeeds was not checked");
  expect(of("from_before")[at("Note")]).toBe("the engine went back to the target, and the retest did not report it again");
  expect(text).not.toMatch(/\bfixed\b|proved|was gone/i);
}, 60_000);

it("a word that is missing, unknown or more than the verdict beside it is never a favourable one, and each has its sign", () => {
  expect(retestVerdictOf({ word: "finding_closed_on_retest" }, "still_open")?.word).toBe("finding_open");
  expect(retestVerdictOf({ word: "finding_closed_on_retest" }, "another")?.word).toBe("audit_incomplete");
  expect(scanVerdictOf({ word: "finding_closed_on_retest" }, "scan")?.word).toBe("audit_incomplete");
  expect(scanVerdictOf(undefined, "scan")).toBeNull();
  render(<CameTo verdict={scanVerdictOf({ word: "audit_incomplete" }, "scan")} testId="incomplete" />);
  const drawn = screen.getByTestId("incomplete");
  expect(drawn.querySelector("svg")).not.toBeNull();
  expect(drawn.querySelector(".state-ok")).toBeNull();
});
