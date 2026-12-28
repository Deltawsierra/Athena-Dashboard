// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Economics from "@/pages/Economics";
import { chanceFrom } from "@/components/economics/exposure/forms";
import { along, grouped, percent, ticks, units } from "@/lib/exposure";
import { mountAuthority, type Answered } from "./helpers/assurance-records";
import { ANSWERS, AT, DEPLOYMENT, DESK, NO_ROUTE, REPORT, SCENARIO, SCENARIOS, SIMULATION, UNREAD } from "./helpers/economics-exposure";

/**
 * The pages on what a loss would cost (client/src/components/economics/exposure), over answers
 * recorded from the real routes: the four questions are answered in words; every amount is the
 * served text; an unknown is "not known" and never nothing; "not yet" is no error; made-up periods
 * stand apart; and a form sends what was typed and shows a refusal in the backend's own words.
 */
type Answer = (method: string, url: string, body: unknown) => Answered | undefined;
const served: Answer = (method, url) => {
  if (method !== "GET") return undefined;
  if (url.startsWith("/api/economics/scenarios?")) return [200, SCENARIOS];
  if (url.startsWith("/api/economics/report?")) return [200, REPORT];
  if (url === "/api/assurance/deployments") return [200, [{ uuid: DEPLOYMENT, name: "payments-agent" }]];
  return Object.hasOwn(ANSWERS, url) ? [200, ANSWERS[url]] : undefined;
};
const open = (view: string, answer: Answer = served, role = "admin") => mountAuthority(Economics as never, "economics", `${DEPLOYMENT}&view=${view}`, answer, { role });
const words = (id: string) => screen.getByTestId(id).textContent ?? "";
const show = async (id: string) => { const part = await screen.findByTestId(id); fireEvent.click(within(part).getAllByRole("button")[0]); return part; };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("the first page answers four questions in words, from the newest result, and links to each detail", async () => {
  const { asked } = open("glance");
  await waitFor(() => expect(words("outages-short")).toContain("still open"));
  expect(words("bad-year")).toContain(grouped(REPORT.summary.lines.gross_cash.severe_plausible));
  expect(words("within")).toMatch(/^Over 1 of 3 lines you accepted\./);
  expect(words("sure")).toBe("2 of 3 parts of the counted frequency are measured, and 1 is a guess.");
  expect(words("left-with")).toContain(grouped(REPORT.summary.lines.retained_cash.severe_plausible));
  expect(words("since-stated")).toContain("was stated before CVE-2026-10001 was known to be exploited");
  expect(screen.getByRole("link", { name: "What each policy pays, and why the rest stays" }).getAttribute("href")).toBe(`/economics?deployment=${DEPLOYMENT}&scenario=${SCENARIO}&simulation=${SIMULATION}&view=insurance`);
  expect(asked.filter((one) => one.includes("simulate"))).toEqual([]);
});

it("what is not known is said, never as nothing: an old backend, no line, no policy, no reading", async () => {
  open("glance", (method, url, body) => (url.startsWith("/api/economics/report?") ? [200, { ...REPORT, tolerance: { lines: [], not_counted: [] }, tail_shapes: { not_reported: "not computed" }, occurrence: undefined, insurance: undefined }]
    : url.endsWith("/exploited-holes") ? [404, NO_ROUTE] : url.endsWith("/provider-outages") ? [200, UNREAD.outages] : served(method, url, body)));
  await waitFor(() => expect(words("outages-short")).toContain("not known, because no asset of this deployment declares its provider"));
  expect(words("not-kept-yet")).toContain("this Athena-Backend does not keep this yet");
  expect(words("within")).toContain("is not known");
  expect(words("q-sure")).toContain("How much rests on the shape we chose for expensive years: not known.");
  expect(words("q-insurance")).toContain("No policy is stated by its terms.");
  cleanup();
  open("glance", (method, url, body) => (url.startsWith("/api/economics/report?") ? [200, { ...REPORT, residual_of: { option: "x" } }] : served(method, url, body)));
  await waitFor(() => expect(screen.getAllByTestId("no-figures").length).toBe(3));
  expect(document.querySelector("[data-money]")).toBeNull();
});

it("the lines stand beside the result and in the chart, and a new line is sent as it was typed and refused in the backend's words", async () => {
  const sent: unknown[] = [];
  open("lines", (method, url, body) => (method === "POST" ? (sent.push([url, body]), [400, { code: "stated_chance_out_of_range", backendStatus: 400, said: "the accepted chance is above 0 and below 1" }]) : served(method, url, body)));
  await waitFor(() => expect(within(screen.getByTestId("lines-table")).getAllByRole("rowheader").length).toBe(3));
  expect(words("lines-table")).toMatch(/over.*Set by ann, confirmed by ben.*cannot be said/);
  await waitFor(() => expect(words("chart-reading")).toContain("With a chance of 5 percent, a year costs more than USD 3,777,728.88 before insurance and more than USD 2,243,169.20 after insurance."));
  fireEvent.change(screen.getByTestId("chart-slider"), { target: { value: "0" } });
  expect(words("chart-reading")).toContain("With a chance of 50 percent");
  expect(within(await show("chart-table")).getAllByRole("rowheader").length).toBe(9);
  expect(words("tail-shapes")).toContain("another shape of the tail moves this figure by up to USD 9246.40");
  const form = await show("new-line");
  const put = (name: string, value: string) => fireEvent.change(within(form).getByTestId(`field-${name}`), { target: { value } });
  fireEvent.click(within(form).getByTestId("button-line-form"));
  expect(words("form-problem")).toContain("Say the chance in percent");
  put("percent", "0.5"); put("amount", "1500000.10"); put("currency", "usd"); put("why", "The board"); put("from", "2027-01-01");
  fireEvent.click(within(form).getByTestId("button-line-form"));
  await waitFor(() => expect(words("form-said")).toContain("in its own words: “the accepted chance is above 0 and below 1”"));
  expect(sent).toEqual([[`${AT}/tolerance`, { chance: "0.005", amount: "1500000.10", currency: "USD", measure: "before_insurance", why: "The board", from: "2027-01-01", scenario: SCENARIO }]]);
});

it("how often: measured or a guess stands beside each part, and every level says if the study holds here", async () => {
  open("often");
  const parts = await screen.findAllByTestId("evidence-part");
  expect(parts.map((one) => /measured|a guess/.exec(one.textContent ?? "")?.[0])).toEqual(["measured", "measured", "a guess"]);
  const levels = within(screen.getByTestId("levels-table")).getAllByRole("rowheader");
  expect(levels.length).toBe(4);
  for (const one of levels) expect(one.textContent).toContain("If the study holds here:");
  expect(words("levels-table")).toContain("not known: its run was refused (");
  expect(levels.filter((one) => one.textContent?.includes("(chosen)")).length).toBe(1);
});

it("insurance shows both readings of an unclear term; the ledger says what is not in the sum; not yet is no error; made up stands apart", async () => {
  open("insurance");
  expect((await screen.findByTestId("open-question")).textContent).toContain("(counted)");
  expect(words("policies-table")).toContain("no yearly maximum is stated");
  cleanup();
  open("checks");
  await screen.findByTestId("made-up");
  expect(words("sums-table")).toContain("not known");
  expect(words("left-out")).toContain("2026: 1 entry, still open");
  const real = screen.getAllByTestId("forecast").filter((one) => one.dataset.origin === "real");
  expect(real.map((one) => one.dataset.state)).toEqual(["not yet", "not yet"]);
  expect(within(screen.getByTestId("forecasts")).queryByRole("alert")).toBeNull();
  expect(screen.getAllByTestId("over-all")[0].textContent).toContain("too few to say anything about accuracy");
  expect(screen.getAllByTestId("forecast").filter((one) => one.dataset.origin === "made_up").every((one) => screen.getByTestId("made-up").contains(one))).toBe(true);
});

it("the reading desk is an administrator's, says its three conditions first, and why a source is not read", async () => {
  open("desk");
  await waitFor(() => expect(screen.getAllByTestId("source").length).toBe(5));
  expect(words("desk")).toContain("Nothing is read from outside until all three conditions are met");
  expect(words("desk-now")).toContain("4 of 5 sources may be read");
  expect(words("source-why")).toContain("nobody has reviewed the licence of this source");
  cleanup();
  const { asked } = open("desk", served, "user");
  await waitFor(() => expect(words("desk")).toContain("for administrators"));
  expect(asked.some((one) => one.includes(DESK))).toBe(false);
});

it("an amount keeps its digits, and a place on the chart is worked out in whole numbers", () => {
  expect([grouped("999999999999999999.99"), grouped("1500000"), chanceFrom("5"), chanceFrom("0.5"), chanceFrom("12.25"), chanceFrom("0"), chanceFrom("100")]).toEqual(["999,999,999,999,999,999.99", "1,500,000", "0.05", "0.005", "0.1225", null, null]);
  expect([along(units("50.5")!, units("101")!), units(50.5), units("1e6"), percent("0"), percent("0.99996"), percent("0.00001"), percent("x")]).toEqual([50, null, null, "0 percent", "more than 99.9 percent", "less than 0.01 percent", null]);
  expect(ticks(units("8864000")!).map((one) => one.label)).toEqual(["0", "2 m", "4 m", "6 m", "8 m"]);
});
