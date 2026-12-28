// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Economics from "@/pages/Economics";
import { grouped } from "@/lib/exposure";
import { mountAuthority, type Answered } from "./helpers/assurance-records";
import { NO_ROUTE } from "./helpers/economics-exposure";

/**
 * The pages on what changed, the path to the money, what to measure, the news, the whole company,
 * learning, costs together and the reports, over answers recorded from the real routes with made-up
 * data: chance is named as chance, a way nobody confirmed is drawn apart and not counted, no known
 * way is never no way, the wrong sum stands beside the right one, a contradiction comes before any
 * figure, and an unknown or a missing route is said as that.
 */
type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const held = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "economics-answers.json"), "utf8")) as Record<string, { path: string; status: number; body: Doc }>;
const ids = (name: string) => { const parts = held[name].path.split("/"); return { deployment: parts[4], scenario: parts[6] === "scenarios" ? parts[7] : undefined }; };
type Change = (method: string, url: string, body: Doc) => Answered | undefined;

/** A page of one deployment, answered by these recordings; `change` answers first. */
function open(view: string, names: string[], change: Change = () => undefined) {
  const { deployment, scenario } = ids(names[0]);
  return mountAuthority(Economics as never, "economics", `${deployment}&view=${view}${scenario === undefined ? "" : `&scenario=${scenario}`}`, ((method: string, url: string, body: Doc) => {
    const changed = change(method, url, body);
    if (changed !== undefined) return changed;
    if (url.startsWith("/api/economics/scenarios?")) { const of = new URLSearchParams(url.split("?")[1]).get("deployment"), one = Object.values(held).find((row) => row.path === `/api/assurance/deployments/${of}/economics/scenarios/`); return [200, one?.body ?? { count: 0, pages: 1, scenarios: [] }]; }
    const name = names.find((one) => held[one].path.split("?")[0] === `${url.split("?")[0]}/`);
    return name === undefined ? undefined : [200, held[name].body];
  }) as never);
}
const words = (id: string) => screen.getByTestId(id).textContent ?? "";
const copy = <T,>(of: T): T => structuredClone(of);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("what changed: three sentences, each cause with its share, and chance and what is left over by their names", async () => {
  const doc = copy(held.changes.body), chance = doc.causes[2].shares.average_year;
  Object.assign(chance, { told: false, reads: "no difference that can be told" });
  doc.rest.average_year = { value: "-12.00", why: "chance: the two runs did not draw the same simulated years" };
  const { asked } = open("changed", ["changes"], (_, url) => (url.includes("/changes") ? [200, doc] : undefined));
  await screen.findByTestId("share-bars");
  expect(words("sentences")).toBe(doc.sentences.join(""));
  const shares = screen.getAllByTestId("share");
  expect(shares.map((one) => one.dataset.bar)).toEqual(["more", "less", "none", "more", "none", "less"]);
  expect(shares[0].textContent).toContain(`more by USD ${grouped(doc.causes[0].shares.average_year.value)}`);
  expect(shares[1].textContent).toContain("less by USD 99,710.49");
  expect(shares[2].textContent).toContain("chance: no difference that can be told");
  expect(shares[5].textContent).toMatch(/The rest.*did not draw the same simulated years/);
  fireEvent.click(screen.getByTestId("figure-chance_over_the_line"));
  expect(screen.getAllByTestId("share")[0].textContent).toContain("more by 29.47 percentage points");
  expect(asked.filter((one) => one.includes("/changes")).length).toBe(1);
  cleanup();
  open("changed", ["changes"], (_, url) => (url.includes("/changes") ? [400, { code: "backend_refused", error: "Athena-Backend refused the read of what changed (changes_no_earlier_run: there is no earlier completed run)" }] : undefined));
  expect((await screen.findByTestId("no-earlier-run")).textContent).toContain("That does not say that nothing changed.");
  cleanup();
  // A comparison that takes longer than a page's read is asked again only at a person's press.
  const late = open("changed", ["changes"], (method, url) => (url.includes("/changes") ? (method === "POST" ? [200, held.changes.body] : [504, { code: "backend_timeout", error: "late" }]) : undefined));
  fireEvent.click(within(await screen.findByTestId("took-long")).getByRole("button"));
  await screen.findByTestId("share-bars");
  expect(late.asked.filter((one) => one.includes("/changes")).map((one) => one.split(" ")[0])).toEqual(["GET", "POST"]);
});

it("the path: an open and an unconfirmed way differ by word and line, one repair cuts both, and no known way is not no way", async () => {
  open("path", ["paths"]);
  await screen.findAllByTestId("way");
  expect(words("one-repair")).toMatch(/One repair cuts all 2 known open ways: “record-search is connected to customer-records”.*at most USD 552,492\.36 a year before insurance.*assumed, not measured/);
  const ways = screen.getAllByTestId("way"), counted = ways.filter((one) => one.dataset.counted === "true");
  expect([ways.length, counted.length]).toEqual([5, 2]);
  for (const one of ways) {
    const open_ = one.dataset.counted === "true", steps = within(one).getAllByTestId("step");
    expect(one.textContent).toContain(open_ ? "Open" : "Not confirmed");
    for (const step of steps) expect(step.className, step.textContent!).toContain(step.dataset.standing === "open" ? "border-solid" : "border-dashed");
    expect(within(one).queryAllByTestId("cut-here").length).toBe(open_ ? 1 : 0);
  }
  expect(screen.getAllByTestId("event-says").map((one) => one.textContent)).toEqual(["2 known ways stand open.", expect.stringContaining("A way nobody recorded stays possible.")]);
  expect(words("cuts-table")).toContain("Another known way stays open, so how much of the loss goes away is not known");
  cleanup();
  open("path", ["paths-viewer"]);
  await screen.findAllByTestId("the-event");
  expect(words("one-repair")).not.toMatch(/USD/);
  expect(screen.getAllByTestId("the-event")[0].textContent).toMatch(/not known: working it out draws simulated years/);
});

it("what to measure, and the news: the decision and its worth, no difference as none, and what had no link is counted and not called harmless", async () => {
  const sent: Doc[] = [], answer = held.measure.body, repairs = answer.decisions.find((one: Doc) => one.unit_of_worth !== "chance");
  open("measure", ["path-repairs"], (method, _, body) => { if (method !== "POST") return undefined; sent.push(body); return [200, answer]; });
  fireEvent.change(await screen.findByTestId("field-sum"), { target: { value: "70000" } });
  fireEvent.click(screen.getByTestId("button-measure-form"));
  await screen.findByTestId("why-first");
  expect(sent).toEqual([{ seed: 7, policy: "quick_10k", repairs: { list: held["path-repairs"].body.lists[0].list, budget: { amount: "70000", currency: "USD" }, years: 1 } }]);
  expect(words("why-first")).toContain(`Today's choice then costs USD ${grouped(repairs.measure_first && repairs.inputs[0].when_it_does_today_costs)} more than the better one`);
  expect(words("inputs-table")).toContain("Go to the best repairs");
  expect(screen.getAllByTestId("silent").length).toBeGreaterThan(0);
  cleanup();
  open("measure", ["path-repairs"], (method) => (method === "POST" ? [200, held["measure-nothing"].body] : undefined));
  fireEvent.click(await screen.findByTestId("button-measure-form"));
  await waitFor(() => expect(words("no-decision")).toContain("There is no decision to inform"));
  cleanup();
  const news = copy(held.concerns.body);
  news.concerns[0].title = "<img src=x onerror=alert(1)>";
  news.concerns[0].source.looks_like_instruction = true;
  open("concerns", ["concerns"], (_, url) => (url.includes("/concerns") ? [200, news] : undefined));
  await screen.findAllByTestId("news");
  const listed = screen.getAllByTestId("news");
  expect(listed.map((one) => within(one).getAllByTestId("one-thing").length)).toEqual(news.concerns.map(() => 1));
  expect(listed[0].textContent).toMatch(/<img src=x.*They are quoted as data/);
  expect(document.querySelector("img[src=x], a[href^=http]")).toBeNull();
  expect(words("without-a-link")).toMatch(/4 more, no link found: .*does not say they do not concern you/);
});

it("the whole company: the right figure beside the wrong sum, who is left out by name, the shared cause, and a line that does not count yet", async () => {
  const total = held.company.body.totals[0], line = total.figures.lines.before_insurance, sent: string[] = [];
  open("company", ["company"], (method, url) => { if (method !== "POST") return undefined; sent.push(url); return [403, { error: "refused", code: "stated_second_person_required", backendStatus: 403, said: "x" }]; });
  await screen.findByTestId("company-figures");
  expect(words("company-figures")).toContain(`USD ${grouped(line.severe_plausible)}`);
  expect(words("wrong-sum")).toContain(`USD ${grouped(line.sum_of_the_single_bad_years)}not a figure to use`);
  expect(words("wrong-sum")).toContain(`USD ${grouped(line.that_sum_is_off_by)} too much`);
  expect(within(screen.getByTestId("adds")).getAllByTestId("share").length).toBe(3);
  expect(words("not-in-it")).toMatch(/payments-agent.*chat-agent/);
  expect(words("cause")).toContain("the model provider");
  expect(screen.getByTestId("line").dataset.counts).toBe("false");
  fireEvent.click(screen.getByTestId("confirm-line-toggle"));
  fireEvent.click(screen.getByTestId("button-confirm-line"));
  await waitFor(() => expect(words("form-said")).toContain("nobody confirms what they stated"));
  expect(sent.length).toBe(1);
  cleanup();
  open("company", ["company-counts"]);
  await screen.findByTestId("line");
  expect(screen.getByTestId("line").dataset.counts).toBe("true");
  cleanup();
  // No figure yet: it is not known, and a person may ask for one over the systems' own scenarios.
  const asked: Doc[] = [], put = (id: string, value: string) => fireEvent.change(screen.getByTestId(`field-${id}`), { target: { value } });
  open("company", ["company-none"], (method, _, body) => { if (method !== "POST") return undefined; asked.push(body); return [201, { recorded: true, number: total.uuid }]; });
  expect((await screen.findByTestId("no-total")).textContent).toContain("is not known");
  fireEvent.click(screen.getByTestId("new-total-toggle"));
  await waitFor(() => expect(screen.getAllByTestId("choose-scenario").length).toBe(3));
  for (const box of [0, 1]) { fireEvent.click(screen.getAllByTestId("choose-scenario")[box]); fireEvent.click(screen.getAllByTestId("choose-shared")[box]); }
  put("why", "one figure for the board");
  put("currency", "usd");
  fireEvent.click(screen.getByTestId("button-company-form"));
  expect(words("form-problem")).toContain("A shared cause needs its name");
  put("cause", "the model provider");
  put("because", "both call it for every request");
  fireEvent.click(screen.getByTestId("button-company-form"));
  await waitFor(() => expect(asked.length).toBe(1));
  expect(asked[0].scenarios.length).toBe(2);
  expect(asked[0].causes).toEqual([{ name: "the model provider", kind: "provider", because: "both call it for every request", scenarios: asked[0].scenarios }]);
  expect(asked[0]).not.toHaveProperty("line");
});

it("learning and costs together: a contradiction before any figure, a takeover only with a reason and the digest read, and the figures with and without", async () => {
  const sent: Doc[] = [], doc = held["learning-nine"].body, [proposal] = doc.proposals;
  open("learning", ["learning-nine"], (method, _, body) => { if (method !== "POST") return undefined; sent.push(body); return [201, { recorded: true, number: proposal.scenario }]; });
  const first = await screen.findByTestId("says-first"), ranges = screen.getByTestId("ranges");
  expect(first.compareDocumentPosition(ranges) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(first.getAttribute("role")).toBe("alert");
  expect(["range-stated", "range-evidence_alone", "range-together"].map((id) => words(id))).toEqual([expect.stringContaining("2 times a yearfrom 0.87 to 3.5"), expect.stringContaining("10 times a year"), expect.stringContaining("3.75 times a year")]);
  expect(words("weighs")).toContain("Your estimate counts like 3 years of watching");
  fireEvent.click(screen.getByTestId("decide-toggle"));
  fireEvent.click(screen.getByTestId("button-take"));
  expect(words("form-problem")).toContain("Say why.");
  expect(sent).toEqual([]);
  fireEvent.change(screen.getByTestId("field-because"), { target: { value: "nine are on record" } });
  fireEvent.click(screen.getByTestId("button-take"));
  await waitFor(() => expect(words("record-said")).toContain("No figure changed."));
  expect(sent).toEqual([{ figure: "frequency", choice: "taken", because: "nine are on record", digest: proposal.digest }]);
  cleanup();
  open("together", ["together"], (_, url) => (url.startsWith("/api/economics/report") ? [200, held["together-report"].body] : undefined));
  await screen.findByTestId("with-table");
  expect(words("stated-links")).toContain("rise strongly together");
  const stated: Doc[] = [];
  for (const side of ["with_it", "without_it"]) for (const key of ["mean", "severe_plausible"]) expect(words("with-table")).toContain(grouped(held["together-report"].body.together[side][key]));
  cleanup();
  open("together", ["together-none"], (method, url, body) => { if (method === "POST") { stated.push(body); return [201, { recorded: true, number: null }]; } return url.startsWith("/api/economics/report") ? [200, held["together-report-none"].body] : undefined; });
  expect((await screen.findByTestId("nothing-stated")).textContent).toContain("A bad year can then look better than it is.");
  fireEvent.click(screen.getByTestId("state-it-toggle"));
  for (const box of screen.getAllByTestId("choose-figure")) fireEvent.click(box);
  fireEvent.change(screen.getByTestId("field-how"), { target: { value: "clearly" } });
  fireEvent.change(screen.getByTestId("field-because"), { target: { value: "seen twice" } });
  fireEvent.click(screen.getByTestId("button-together-form"));
  await waitFor(() => expect(stated).toEqual([{ links: [{ figures: held["together-none"].body.figures.map((one: Doc) => one.figure), how: "clearly", because: "seen twice" }] }]));
});

it("the reports: the open fields are counted before a page is offered, and a service without the routes says so", async () => {
  open("reports", ["changes", "report-board", "report-eu-ict-costs", "report-us-materiality", "report-insurer", "losses"]);
  await waitFor(() => expect(within(screen.getByTestId("report-insurer")).getByTestId("open-fields")).toBeTruthy());
  const board = screen.getByTestId("report-board"), link = within(board).getByTestId("open-page");
  expect(board.textContent).toContain("2 fields are open, to be filled in by you.");
  expect(link.getAttribute("href")).toBe(`/api/assurance/deployments/${ids("report-board").deployment}/economics/reports/board/page`);
  expect([link.getAttribute("target"), link.getAttribute("rel")]).toEqual(["_blank", "noopener noreferrer"]);
  cleanup();
  for (const [view, name] of [["changed", "changes"], ["path", "paths"], ["concerns", "concerns"], ["company", "company"], ["learning", "learning-nine"], ["together", "together"], ["reports", "report-board"]]) {
    open(view, [name], (_, url) => (url.startsWith("/api/assurance/deployments/") && url.includes("/economics/") ? [404, NO_ROUTE] : undefined));
    await waitFor(() => expect(screen.getAllByTestId("not-kept-yet").length, view).toBeGreaterThan(0));
    if (view === "reports") expect(within(screen.getByTestId("report-board")).queryByTestId("open-page")).toBeNull();
    cleanup();
  }
});
