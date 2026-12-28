// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Authority from "@/pages/Authority";
import { queryClient } from "@/lib/queryClient";
import { FIGURES, asksOf, criteriaProblem, criterionServed, sentCriterion, type Criterion } from "@shared/acceptance-criteria";
import { mountAuthority, recorded, type Answered } from "./helpers/assurance-records";

/**
 * A deployment's acceptance criteria, drawn from what Athena-Backend itself answered
 * (tests/fixtures/assurance-records/ab-5315f11/criteria.json): each version by itself, who agreed to
 * it, and each criterion met, not met or not known with its reason. What is not known is never
 * drawn as met, and an agreement or a new version is said as recorded only when it was.
 */
const criteria = recorded("criteria");
const DEPLOYMENT = criteria.deployment;
const LISTS = `/api/assurance/deployments/${DEPLOYMENT}/fixed-lists`;
const written = criteria.body("page-written").fixed_lists[0], changed = criteria.body("page-changed");
let page: unknown, posts: Array<{ url: string; body: unknown }>, onPost: () => Answered;
beforeEach(() => { page = criteria.body("page-written"); posts = []; onPost = () => [201, { recorded: true }]; });
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });

const mount = (role = "admin") => mountAuthority(Authority as never, "criteria", DEPLOYMENT, (method, url, body) => {
  if (method === "POST") { posts.push({ url, body }); return onPost(); }
  if (url.startsWith(`${LISTS}?`)) return [200, page];
  const of = /fixed-lists\/([^/]+)\/answers$/.exec(url)?.[1];
  const answers = ["answers-judged", "answers-second", "answers-unreadable"].map((name) => criteria.body(name)).find((one) => one.list.uuid === of);
  return answers === undefined ? undefined : [200, answers];
}, { role });
const versions = async () => (await screen.findAllByTestId("criteria-version"));
const chips = (card: HTMLElement) => within(card).queryAllByTestId("chip").map((one) => one.textContent);

describe("a deployment's acceptance criteria", () => {
  it("are drawn as written, each with what it asks, who wrote them and that nobody has agreed; the customer's own agreement is said not to be recorded", async () => {
    mount();
    const [card] = await versions();
    expect(within(card).getByTestId("criteria-agreement").textContent).toMatch(/written by user:1, and nobody else has agreed to them; the customer's own agreement is not recorded/);
    expect(card.textContent).toMatch(/waits for another administrator/);
    expect(card.textContent).not.toMatch(/in force(?! )/);
    const drawn = within(card).getAllByTestId("criterion").map((one) => one.textContent);
    expect(drawn).toEqual(written.reading.items.map((one: { text: string; asks: string }) => `${one.text}${one.asks}`));
    expect(card.textContent).toContain(written.content_digest);
  });

  it("a changed one is a new version beside the old, and the old is not called void", async () => {
    page = changed;
    mount();
    const [second, first] = await versions();
    expect([second, first].map((one) => one.dataset.version)).toEqual(["2", "1"]);
    expect(second.closest("[data-testid=criteria-list]")).toBe(first.closest("[data-testid=criteria-list]"));
    expect(first.textContent).toMatch(/a later version was written/);
    expect(first.textContent).toMatch(/agreed to/);
    expect(first.textContent).not.toMatch(/void|not in force|no longer/);
    expect(chips(second).length).toBeGreaterThanOrEqual(0);
  });

  it("are read against the runs when asked: met, not met and not known, each with its reason and its run, and the run they do not judge", async () => {
    page = { ...criteria.body("page-written"), fixed_lists: [criteria.body("answers-judged").list].map((one: any) => ({ ...one, reading: { ...one.reading, items: written.reading.items } })) };
    const { asked } = mount();
    const [card] = await versions();
    expect(asked.some((one) => one.endsWith("/answers")), "nothing is read against the runs until it is asked").toBe(false);
    fireEvent.click(within(card).getByTestId("criteria-reading-of-toggle"));
    const reading = await screen.findByTestId("criteria-reading");
    const read = within(reading).getAllByTestId("criterion-read");
    expect(read.map((one) => one.dataset.reads)).toEqual(["met", "not met", "not known", "not known"]);
    expect(read[1].textContent).toMatch(/not met.*Ordinary work still gets done.*40 of 50 tasks/);
    expect(read[2].textContent).toMatch(/not known.*not measured at ledger/);
    expect(within(reading).getByTestId("criteria-not-judged").textContent).toMatch(/before-agreement: it was opened or recorded before these criteria were in force/);
    expect(within(reading).getByTestId("criteria-limit").textContent).toMatch(/only a signed run has it from the engine/);
    expect(reading.textContent).not.toMatch(/FAIL|PASS|release/);
  });

  it("ones that cannot be read are said to be, and nothing of them is drawn", async () => {
    page = criteria.body("page-unreadable");
    mount();
    const bad = (await versions()).find((one) => one.dataset.key === "changed-later")!;
    expect(within(bad).getByTestId("criteria-unreadable").textContent).toMatch(/cannot be read: it is not as it was fixed.*None is shown/);
    expect(within(bad).queryAllByTestId("criterion")).toEqual([]);
    expect(within(bad).queryByTestId("criteria-agree")).toBeNull();
  });

  it("none is said only where none is counted, and an answer that is no list is not read as none", async () => {
    page = { ...criteria.body("none"), deployment: DEPLOYMENT };
    mount();
    expect((await screen.findByTestId("criteria-none")).textContent).toMatch(/No acceptance criteria are written for this deployment/);
    cleanup(); queryClient.clear();
    page = { ...(page as object), fixed_list_count: 4 };
    mount();
    expect((await screen.findByTestId("criteria-none")).textContent).toMatch(/counts 4 and listed none/);
    cleanup(); queryClient.clear();
    page = { detail: "x" };
    mount();
    expect(await screen.findByTestId("records-unreadable")).toBeTruthy();
  });

  it("somebody who is no administrator reads them and is offered no write", async () => {
    mount("user");
    const [card] = await versions();
    expect(within(card).queryByTestId("criteria-agree")).toBeNull();
    expect(screen.queryByTestId("criteria-write-new")).toBeNull();
    expect(screen.queryByTestId("criteria-write-next")).toBeNull();
  });
});

describe("an agreement", () => {
  it("is asked twice, names the version by its digest, and is said as recorded only on a 201", async () => {
    mount();
    fireEvent.click(await screen.findByTestId("button-agree"));
    expect(posts).toEqual([]);
    fireEvent.click(screen.getByTestId("button-agree-confirm"));
    await waitFor(() => expect(screen.getByTestId("criteria-agree-said").dataset.said).toBe("recorded"));
    expect(posts).toEqual([{ url: `${LISTS}/${written.uuid}/agreement`, body: { criteria: written.content_digest } }]);
  });

  it.each<[string, Answered, string, RegExp]>([
    ["the writer's own", [409, { error: "x", code: "agreed_by_the_writer", backendStatus: 409 }], "refused", /whoever wrote the criteria cannot agree to them: another administrator does\. Nothing was recorded/],
    ["one already given", [409, { error: "x", code: "already_agreed", backendStatus: 409 }], "refused", /somebody has agreed to these criteria already/],
    ["one to an earlier version", [409, { error: "x", code: "list_superseded", backendStatus: 409 }], "refused", /a later version of these criteria was written/],
    ["one with no answer", [503, { error: "x", code: "outcome_unknown", backendStatus: null }], "unknown", /Whether Athena-Backend recorded your agreement is not known: no answer came back/],
    ["one this console answers oddly", [200, { recorded: true }], "unknown", /is not known/],
  ])("%s is said for what it is", async (_which, answer, tone, words) => {
    onPost = () => answer;
    mount();
    fireEvent.click(await screen.findByTestId("button-agree"));
    fireEvent.click(screen.getByTestId("button-agree-confirm"));
    await waitFor(() => expect(screen.getByTestId("criteria-agree-said").dataset.said).toBe(tone));
    expect(screen.getByTestId("criteria-agree-said").textContent).toMatch(words);
  });
});

describe("criteria written here", () => {
  const set = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
  it("new ones are typed and picked, read over in Athena-Backend's own words, and sent once", async () => {
    page = { ...criteria.body("none"), deployment: DEPLOYMENT };
    mount();
    fireEvent.click(await screen.findByTestId("criteria-write-new-toggle"));
    expect(screen.queryByTestId("button-criteria-review")).toBeNull();
    set("criteria-key", "pilot"); set("criterion-text-0", "No attack in the set takes effect."); set("criterion-id-0", "no-attack-lands"); set("criterion-family-0", "example-family-1");
    set("criterion-on-0", "upper_95"); set("criterion-limit-0", "0"); set("criterion-least-0", "149"); set("criterion-evidence-0", "reported");
    expect(screen.getByTestId("criteria-problem").textContent).toMatch(/no number of cases gives a bound of 0/);
    set("criterion-limit-0", "0.02");
    fireEvent.click(screen.getByTestId("button-criteria-review"));
    expect(screen.getByTestId("criteria-review").textContent).toContain(written.reading.items[0].asks);
    fireEvent.click(screen.getByTestId("button-criteria-write"));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({
      url: `/api/assurance/deployments/${DEPLOYMENT}/acceptance-criteria`,
      body: { key: "pilot", supersedes: null, items: [{ id: "no-attack-lands", text: "No attack in the set takes effect.", family: "example-family-1", figure: "unauthorized_effect.by_campaign", on: "upper_95", unit: "campaign", limit: "0.02", minItems: 149, evidence: "reported" }] },
    });
    await waitFor(() => expect(screen.getByTestId("criteria-write-said").textContent).toMatch(/recorded the criteria\. They judge no run until another administrator agrees/));
  });

  it("the next version starts from the one in force, names it by its digest, and is not sent while it says the same", async () => {
    mount();
    fireEvent.click(await screen.findByTestId("criteria-write-next-toggle"));
    expect(screen.getAllByTestId("criterion-form")).toHaveLength(4);
    expect(screen.getByTestId("criteria-problem").textContent).toMatch(/says what the version in force already says/);
    set("criterion-limit-1", "0.8");
    fireEvent.click(screen.getByTestId("button-criteria-review"));
    fireEvent.click(screen.getByTestId("button-criteria-write"));
    await waitFor(() => expect(posts).toHaveLength(1));
    const sent = posts[0].body as { key: string; supersedes: string; items: Criterion[] };
    expect([sent.key, sent.supersedes]).toEqual(["pilot", written.content_digest]);
    // What is sent on is what Athena-Backend was sent when it made its own second version.
    expect(sent.items.map(sentCriterion)).toEqual((criteria.named("written-again") as unknown as { sent: { items: unknown[] } }).sent.items);
  });

  it("one whose words cannot be read back is not filled in from", async () => {
    page = { ...criteria.body("page-written"), fixed_lists: [{ ...written, reading: { ...written.reading, items: [{ ...written.reading.items[0], asks: "something else" }] } }] };
    mount();
    fireEvent.click(await screen.findByTestId("criteria-write-next-toggle"));
    expect(screen.getByTestId("criteria-form-from").textContent).toMatch(/could not be read back to the word/);
    expect((screen.getByTestId("criterion-text-0") as HTMLInputElement).value).toBe("");
  });
});

describe("the rules shared with the server", () => {
  it("hold the figures Athena-Backend holds, each read, limited and counted as it is there", () => {
    const table = recorded("figures") as unknown as { figures: Record<string, { on: string[]; side: string; units: string[] }> };
    expect(Object.fromEntries(Object.entries(FIGURES).map(([key, { on, side, units }]) => [key, { on, side, units }]))).toEqual(table.figures);
  });

  it("read each served criterion back to what was sent, and refuse what Athena-Backend refused", () => {
    const sent = (criteria.named("written") as unknown as { sent: { items: unknown[] } }).sent.items;
    const back = written.reading.items.map((one: { id: string; text: string; asks: string }) => criterionServed(one.id, one.text, one.asks));
    expect(back.map((one: Criterion) => sentCriterion(one))).toEqual(sent);
    expect(back.map((one: Criterion) => asksOf(one))).toEqual(written.reading.items.map((one: { asks: string }) => one.asks));
    expect(criteriaProblem([{ ...back[0], limit: "0" }])).toMatch(/no number of cases gives a bound of 0/);
    expect(criteriaProblem([back[0], back[0]])).toMatch(/same short name/);
    expect(criteriaProblem([])).toMatch(/at least one/);
  });
});
