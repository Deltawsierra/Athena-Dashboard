// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Economics from "@/pages/Economics";
import { mountAuthority, type Answered } from "./helpers/assurance-records";
import { NO_ROUTE } from "./helpers/economics-exposure";

/**
 * The pages of a first answer and of the values from outside, over answers recorded from the real
 * routes with made-up data: "seen" and "perhaps" are two words, one question is on the screen, "I do
 * not know" stands beside the other answers, no amount is drawn before the draft was confirmed and
 * run, an open answer is no nought, and a starting value never stands without its mark.
 */
type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const held = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "economics-first-answer.json"), "utf8")) as Record<string, { path: string; status: number; body: Doc }>;
const deployment = held.guided.body.deployment as string, scenario = held.confirmed.body.confirmed.scenario as string;
const sent: Array<[string, Doc]> = [];
/** A page of the deployment, its reads answered by these recordings; `change` answers first. */
function open(query: string, names: string[], change: (method: string, url: string, body: Doc) => Answered | undefined = () => undefined) {
  return mountAuthority(Economics as never, "economics", `${deployment}&view=${query}`, ((method: string, url: string, body: Doc) => {
    if (method === "POST") sent.push([url, body]);
    const changed = change(method, url, body);
    if (changed !== undefined) return changed;
    if (url.startsWith("/api/economics/report")) return [200, held[names.includes("open-round-run") ? "open-report" : "report"].body];
    if (url.startsWith("/api/economics/scenarios")) return [200, held.scenarios.body];
    if (/\/guided\/[0-9a-f-]{36}$/.test(url) && names.length > 0) return [200, held[names[0]].body];
    const name = names.find((one) => held[one].path === `${url.split("?")[0]}/`);
    return name === undefined ? undefined : [200, held[name].body];
  }) as never);
}
const words = (id: string) => screen.getByTestId(id).textContent ?? "";
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const choose = (id: string) => fireEvent.click(screen.getByTestId(id));
const amounts = () => document.querySelectorAll("[data-amount]").length;
beforeEach(() => { sent.length = 0; window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("the places: seen, perhaps and asked are kept apart, and one is dropped only with a reason", async () => {
  open("places", ["places-decided"], (method) => (method === "POST" ? [201, { recorded: true, number: null }] : undefined));
  expect(await screen.findByTestId("places-count")).toBeTruthy();
  const of = (id: string) => within(screen.getByTestId(id)).getAllByTestId("place");
  expect(of("places-seen").map((one) => one.dataset.word)).toEqual(["seen", "seen"]);
  expect(words("places-asked")).toContain("That is not a no");
  expect(of("places-asked").every((one) => within(one).getByTestId("place-word").textContent === "you are asked")).toBe(true);
  expect(words("places-dropped")).toContain("The page only explains how to ask for a refund.");
  // Only a taken place leads to the questions.
  expect(screen.getAllByTestId("begin-from-place").every((one) => one.closest("li[data-standing]")!.getAttribute("data-standing") === "taken")).toBe(true);
  const waiting = of("places-seen").find((one) => one.dataset.standing === "waits")!;
  fireEvent.click(within(waiting).getByTestId("decide-place-toggle"));
  choose("button-drop");
  expect(words("form-problem")).toContain("Say why");
  type("field-reason", "The desk only reads orders.");
  choose("button-drop");
  await waitFor(() => expect(sent.length).toBe(1));
  const place = held["places-decided"].body.proposals.find((one: Doc) => one.standing === "waits" && one.word === "seen");
  expect(sent[0][1]).toEqual({ place: place.place, record_digest: place.record_digest, choice: "dropped", reason: "The desk only reads orders." });
  cleanup();
  open("places", [], (_, url) => (url.endsWith("/money-places") ? [404, NO_ROUTE] : undefined));
  expect((await screen.findByTestId("not-kept-yet")).textContent).toContain("does not keep this yet");
});

it("one question is asked at a time, a range from its low end on, and what was typed is found again", async () => {
  const round = held.begun.body.round, at = `first&round=${round}`;
  open(at, ["begun"]);
  expect((await screen.findByTestId("asks")).textContent).toBe("How many times in a year would this happen?");
  expect(screen.getAllByTestId("question").length).toBe(1);
  expect(words("where-one-stands")).toBe("Question 1 of 7");
  expect(within(screen.getByTestId("ways")).getAllByRole("radio").map((one) => (one as HTMLInputElement).value)).toEqual(["range", "records", "unknown"]);
  expect(words("missing")).toContain("There is no figure yet. 7 questions have no answer yet.");
  expect(amounts()).toBe(0);
  choose("way-range");
  expect(screen.queryByTestId("field-likeliest")).toBeNull();
  type("field-low", "0.1");
  type("field-high", "2");
  type("field-likeliest", "0.5");
  cleanup();
  open(at, ["begun"]);
  await waitFor(() => expect((screen.getByTestId("field-likeliest") as HTMLInputElement).value).toBe("0.5"));
  choose("outside-no");
  choose("button-keep");
  expect(words("form-problem")).toContain("Make the low end lower or the high end higher");
  expect(sent.length, "a range that is too narrow is sent to nobody").toBe(0);
  cleanup();
  // The next question comes in the place of the one that was kept.
  let answered = false;
  open(at, [], (method, url) => { if (method === "POST") { answered = true; return [201, { recorded: true, number: round }]; } return url.endsWith(round) ? [200, held[answered ? "answer-1" : "begun"].body] : undefined; });
  await screen.findByTestId("field-likeliest");
  choose("outside-yes");
  choose("button-keep");
  await waitFor(() => expect(words("where-one-stands")).toBe("Question 2 of 7"));
  expect(sent[0][1]).toEqual({ question: "frequency", low: "0.1", high: "2", likeliest: "0.5", surprised_outside: true });
  expect(words("answers")).toMatch(/0\.1 to 2, most likely 0\.5.*a person's estimate/);
  expect(window.localStorage.length).toBe(0);
});

it("the draft names the source of every answer, and an open one is left out by name and never a nought", async () => {
  open(`first&round=${held.answered.body.round}`, ["answered"]);
  await screen.findByTestId("confirm-draft");
  const counts = [...screen.getByTestId("answers").querySelectorAll<HTMLElement>("[data-counts-as]")].map((one) => one.dataset.countsAs);
  expect(counts).toEqual(["estimate", "estimate", "assumption", "assumption", "from_records", "assumption", "estimate"]);
  expect(words("answers")).toContain("the provider's price list of December");
  expect(amounts()).toBe(0);
  const { parts: [part], findings: [finding] } = held.answered.body.choose;
  type("field-part", part.uuid);
  type("field-finding", finding.uuid);
  fireEvent.submit(screen.getByTestId("confirm-draft"));
  await waitFor(() => expect(sent.length).toBe(1));
  expect(sent[0][1]).toEqual({ digest: held.answered.body.draft.digest, part: part.uuid, finding: finding.uuid });
  cleanup();
  open(`first&round=${held["open-round-run"].body.round}`, ["open-round-run"]);
  await screen.findByTestId("first-range");
  expect(words("left-open")).toContain("incident response");
  expect(words("range-table")).toContain("at least USD 6,517.05");
  expect(words("grade")).toContain("Grade Unknown: a part of the loss is not known");
});

it("the first range: no amount before the run, then one event and a year, the grade in words and what would help most", async () => {
  open(`first&round=${held.confirmed.body.round}`, ["confirmed"], (method) => (method === "POST" ? [201, { recorded: true, number: null }] : undefined));
  await screen.findByTestId("button-run");
  expect(amounts()).toBe(0);
  choose("button-run");
  await waitFor(() => expect(sent.length).toBe(1));
  expect(sent[0]).toEqual([`/api/assurance/deployments/${deployment}/economics/scenarios/${scenario}/simulate`, { seed: 7, policy: "quick_10k" }]);
  cleanup();
  open(`first&round=${held["round-run"].body.round}`, ["round-run"]);
  await screen.findByTestId("first-range");
  const line = held.report.body.summary.lines.gross_cash, event = held.report.body.summary.per_occurrence.gross_cash;
  expect([...screen.getByTestId("range-table").querySelectorAll<HTMLElement>("[data-amount]")].map((one) => one.dataset.amount)).toEqual([event.mean, event.severe_plausible, line.expected_annual_loss, line.p90, line.severe_plausible]);
  expect(words("half-nothing")).toContain("At least half of the simulated years cost nothing");
  expect(words("grade")).toContain("Grade D: it rests mostly on estimates and assumptions. It is a first range to talk about");
  expect(within(screen.getByTestId("helps-most")).getAllByRole("listitem")[0].textContent).toContain("How many times in a year would this happen?");
});

it("the practice says that only the person sees it, and shows each range beside the truth", async () => {
  open("practice", ["practice"]);
  await screen.findByTestId("practice-form");
  expect(words("only-you")).toContain("Only you see this.");
  expect(screen.getAllByTestId("practice-question").length).toBe(10);
  fireEvent.submit(screen.getByTestId("practice-form"));
  expect(words("form-problem")).toContain("Question 1 needs a low and a high end");
  cleanup();
  open("practice", ["practice-after"]);
  await screen.findByTestId("practice-result");
  expect(words("practice-result")).toContain(held.practised.body.says);
  expect(words("practice-result")).not.toContain("%");
});

it("starting values: the release with its mark and what is missing, none with the reason, a newer value and a price that moved", async () => {
  open(`starting&scenario=${scenario}`, ["starting", "outside", "worth"], (method) => (method === "POST" ? [200, held.worth.body] : undefined));
  await screen.findByTestId("button-worth");
  const listed = [...(screen.getByTestId("exposure-scenario") as HTMLSelectElement).options].map((one) => one.value);
  expect(new Set(listed).size, "each scenario is offered once").toBe(listed.length);
  expect(words("release")).toContain("Release 2 is in force, published on 28 December 2026");
  expect(words("starting-value")).toMatch(/It is not yours: replace it.*11 cases.*1,047\.52.*6,419\.74.*94,277\.03.*about 10 times in 12.*Small losses are seldom reported/);
  expect(words("used-says")).toBe("A newer release holds another value for this question.");
  expect(words("price-says")).toBe("The price you stated is not the published one any more.");
  expect(words("price-of-a-unit")).toContain("USD 0.00035 stated, USD 0.00045 published");
  expect(sent.length, "nothing is worked out before somebody asks").toBe(0);
  choose("button-worth");
  expect((await screen.findByTestId("worth-table")).textContent).toMatch(/16,907\.48.*47,669\.83.*more by USD 30,762\.34/);
  cleanup();
  const says = "No release of starting values is in force, so there is no starting value for any question.";
  open("starting", [], (_, url) => (url === "/api/assurance/economics/starting-values" ? [200, { in_force: null, says, releases: [], method_says: "x" }] : url.startsWith("/api/economics/scenarios") ? [200, { count: 0, pages: 1, scenarios: [] }] : undefined));
  expect((await screen.findByTestId("no-release")).textContent).toBe(says);
  expect(amounts()).toBe(0);
});
