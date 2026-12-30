// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { AgreementView, RunsView } from "@/components/auditor/Agreement";
import { CrossoversView } from "@/components/auditor/Crossovers";
import PackageDocument from "@/components/auditor/PackageDocument";
import PackageScreen from "@/components/auditor/Packages";
import { DecisionTestedUnder } from "@/components/auditor/parts";
import type { Doc } from "@/lib/economics";
import { queryClient } from "@/lib/queryClient";
import { AGREEMENT_SAMPLE, CROSSOVERS_SAMPLE, PACKAGE_SAMPLE, RUNS_UNDER_SAMPLE } from "@/sample/workflow-packages";

/** The three pages under "One workflow, one package" (components/auditor), on the sample, which has the backend's shape. */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });
const show = (page: JSX.Element) => render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
const copy = (value: object) => JSON.parse(JSON.stringify(value)) as Record<string, any>;
const D = "00000000-0000-4000-8000-00000000d001";
const before = (one: Element, other: Element) => Boolean(one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);

it("reads a package in its order: the agreement, the recommendation, then every part, with the release decision apart", () => {
  const { container } = show(<PackageDocument answer={PACKAGE_SAMPLE as Doc} deployment={null} />);
  const text = container.textContent!, doc = copy(PACKAGE_SAMPLE).document;
  const order = [doc.tested_under.lines[0], ...doc.recommendation.because.map((one: any) => one.says), ...doc.parts.map((one: any) => one.asks)].map((one) => text.indexOf(one));
  expect(order.every((at) => at >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(screen.getByTestId("box-recommendation").textContent).not.toContain(doc.release_decision.reads);
  expect(screen.getByTestId("box-release").textContent).toContain(doc.release_decision.reads);
  expect(screen.getByTestId("sheet-foot").textContent).toContain(copy(PACKAGE_SAMPLE).digest);
});

it("draws cannot say as a state of its own, an unknown word as unknown, and what is not on record as that", () => {
  const drawn = (word: string) => {
    const one = copy(PACKAGE_SAMPLE);
    Object.assign(one.document.recommendation, { word, reads: `it reads ${word}` });
    Object.assign(one.document.parts[0], { reads: "nothing recorded", figures: [], tables: [] });
    one.document.system.name = "<img src=x onerror=alert(1)>";
    one.since = null;
    cleanup();
    show(<PackageDocument answer={one} deployment={null} />);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByTestId("part-not-on-record").textContent).toContain("Nothing recorded");
    expect(screen.getByTestId("changed-since").textContent).toContain("not known");
    return within(screen.getByTestId("box-recommendation")).getByTestId("recommendation");
  };
  expect(drawn("cannot_say").className).toContain("state-unk");
  expect(drawn("go_on").className).toContain("state-ok");
  const strange = drawn("go_on_soon");
  expect(strange.className).toContain("state-unk");
  expect(strange.textContent).toContain("not recognized here");
});

it("shows the warning first and no agreement as none, and keeps a run that does not count, with its reason", () => {
  const sample = copy(AGREEMENT_SAMPLE);
  show(<AgreementView answer={sample} deployment={null} />);
  expect(screen.getByTestId("agreement-lines").textContent).toBe(sample.now.lines.join(""));
  expect(screen.getByTestId("gate-and-agreement-differ").textContent).toBe(sample.now.warning);
  expect(screen.getAllByTestId("agreement-version")).toHaveLength(2);
  cleanup();
  const none = { ...sample, now: { contract: null, differs: null, warning: null, gate: null, none_because: "none was ever recorded", lines: ["No agreement is on record for this system now."] } };
  show(<AgreementView answer={none} deployment={null} />);
  expect(screen.getByTestId("agreement-facts").textContent).toBe("Agreementnone: none was ever recordedGate and agreement differnot known");
  cleanup();
  show(<RunsView answer={RUNS_UNDER_SAMPLE as Doc} />);
  const runs = screen.getAllByTestId("run-under");
  expect(runs.map((one) => within(one).getByTestId("run-counts").dataset.counts)).toEqual(["false", "true", "false"]);
  expect(runs[0].textContent).toContain(copy(RUNS_UNDER_SAMPLE).measured_runs[0].agreement.says);
  expect([runs[0].className, runs[1].className].map((one) => one.includes("border-dashed"))).toEqual([true, false]);
  cleanup();
  show(<DecisionTestedUnder said={undefined} />);
  expect(screen.getByTestId("tested-under-not-served")).toBeTruthy();
});

it("gives an administrator the form with the draft notice above its button, and nobody else a form", async () => {
  const words = "These words are a draft. No lawyer has read them yet.";
  const answer = { ...copy(AGREEMENT_SAMPLE), form: { wording: words, names: {}, lines: {} } };
  const as = async (role: string) => {
    cleanup(); queryClient.clear();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ authenticated: true, user: { id: "1", username: "somebody", role } }), { status: 200, headers: { "Content-Type": "application/json" } })));
    show(<AgreementView answer={answer} deployment={D} />);
    await vi.waitFor(() => expect(queryClient.getQueryData(["/api/auth/check"])).toBeTruthy());
  };
  await as("admin");
  fireEvent.click(await screen.findByTestId("agreement-form-fold-toggle"));
  const notice = screen.getByTestId("draft-notice");
  expect(notice.textContent).toBe(words);
  expect(before(notice, screen.getByRole("button", { name: "Record this agreement" }))).toBe(true);
  await as("user");
  expect(screen.queryByTestId("agreement-form-fold")).toBeNull();
});

it("never shows harm without good work not done, and calls no difference neither good nor bad", () => {
  const sample = copy(CROSSOVERS_SAMPLE);
  delete sample.crossovers[1].good_work_not_done;
  show(<CrossoversView answer={sample} deployment={null} />);
  const [whole, half] = screen.getAllByTestId("harm-and-good-work");
  for (const [side, says] of [["harm", sample.crossovers[0].harm.says], ["good-work", sample.crossovers[0].good_work_not_done.says]]) expect(within(whole).getByTestId(side).textContent).toContain(says);
  expect(within(whole).getByTestId("harm").textContent).toContain("Pairs: 30. No pair: 0.");
  expect(within(whole).getByTestId("good-work").textContent).toContain("Pairs: 28. No pair: 2.");
  expect(new Set(within(whole).getAllByTestId("change").map((one) => one.className)).size).toBe(1);
  expect(within(half).getByTestId("good-work").textContent).toContain("could not be read");
});

it("says of an older backend that it keeps no package yet, and of a failure that it is one", async () => {
  const answered = async (status: number, body: object) => {
    cleanup(); queryClient.clear();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })));
    show(<PackageScreen deployment={D} />);
  };
  await answered(404, { code: "not_served", error: "not served: Athena-Backend answered 404 for the packages (no such document, or no such route at this backend version)" });
  expect((await screen.findByTestId("not-kept-yet")).textContent).toContain("does not keep packages on one workflow yet");
  await answered(502, { code: "backend_error", error: "it did not answer" });
  expect((await screen.findByTestId("read-error")).textContent).toContain("Could not read packages on one workflow");
  expect(screen.queryByTestId("no-package")).toBeNull();
});
