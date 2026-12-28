// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Economics from "@/pages/Economics";
import { grouped } from "@/lib/exposure";
import { mountAuthority, type Answered } from "./helpers/assurance-records";
import { AT, DEPLOYMENT, NO_ROUTE, SCENARIOS } from "./helpers/economics-exposure";

/**
 * The pages on what to do about a loss, over answers recorded from the real routes with made-up
 * data: a sum after insurance never stands without the one before it; nobody confirms what they
 * entered, or what changed since they read it; and what is not known is said as that.
 */
type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const held = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "economics-what-to-do.json"), "utf8")) as Doc;
type Answer = (method: string, url: string, body: Doc) => Answered | undefined;
const served: Answer = (method, url) => {
  if (method === "POST") return url.endsWith("/best") ? [200, held.best] : undefined;
  if (url.startsWith("/api/economics/scenarios?")) return [200, SCENARIOS];
  const [at, query] = url.split("?"), hours = new URLSearchParams(query).get("hours"), state = new URLSearchParams(query).get("state");
  const key = hours !== null ? `${at}?hours=${hours}` : state !== null ? `${at}?state=${state}` : at;
  return Object.hasOwn(held, key) ? [200, held[key]] : undefined;
};
const open = (view: string, answer: Answer = served, role = "admin") => mountAuthority(Economics as never, "economics", `${DEPLOYMENT}&view=${view}`, answer as never, { role });
const words = (id: string) => screen.getByTestId(id).textContent ?? "";
const press = (within_: HTMLElement) => fireEvent.click(within(within_).getAllByRole("button")[0]);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ask = async (sum: string) => {
  fireEvent.change(await screen.findByTestId("field-sum"), { target: { value: sum } });
  fireEvent.click(screen.getByTestId("button-sum-form"));
};

it("the best repairs: one sentence with both years, before insurance and after it, what must be done, and where money stops helping", async () => {
  const sent: Doc[] = [];
  open("repairs", (method, url, body) => { if (method === "POST") sent.push(body); return served(method, url, body); });
  await ask("150000");
  const sentence = (await screen.findByTestId("answer-sentence")).textContent!, set = held.best.sets[held.best.answers[0].set];
  expect(sent).toEqual([{ budget: { amount: "150000", currency: "USD" }, years: 3, seed: 7 }]);
  const figures = ["before_insurance", "after_insurance"].flatMap((line) => [set.expected_loss_a_year.with_the_set[line], set.bad_year.with_the_set[line]]).map(grouped);
  expect(Array.from(sentence.matchAll(/USD ([0-9,.]+[0-9])/g), (one) => one[1]).slice(1)).toEqual(figures);
  expect(sentence.indexOf("before insurance")).toBeLessThan(sentence.indexOf("after insurance"));
  expect(words("must")).toContain("Access fix");
  expect(words("options-table")).toContain("never proposedit removes a human approval");
  expect(words("how-sure")).toContain("In 89.5 percent of 200 draws");
  // Costs whose spread nobody stated were not drawn: a chance of nought is not shown as one.
  expect(words("over-the-sum")).toMatch(/is not known.*At the most, the set costs USD 187,600\.00/);
  expect(words("no-longer-helps")).toMatch(/Past USD 196,000\.00.*before insurance and after it/);
  // Every table that names insurance has the figure before it first.
  for (const id of ["answer-table", "options-table"]) {
    const heads = within(screen.getByTestId(id)).getAllByRole("columnheader").map((one) => one.textContent ?? "");
    expect(heads.findIndex((one) => /before insurance/i.test(one)), id).toBeLessThan(heads.findIndex((one) => /after insurance/i.test(one)));
  }
  cleanup();
  open("repairs", (method, url, body) => (method === "POST" ? [200, held.short] : served(method, url, body)));
  await ask("20000");
  expect((await screen.findByTestId("no-answer")).textContent).toContain("No set is proposed for this sum.");
  expect(words("must")).toContain("11000.00 USD are missing");
});

it("nobody confirms what they entered, and what changed since it was read is read again before it is confirmed", async () => {
  const [entry] = held[`${AT}/losses`].waiting, later = { ...entry, digest: `sha256:${"b".repeat(64)}`, stated: { ...entry.stated, what: "two wrong answers went to customers" } };
  const sent: Doc[] = [];
  let now = entry;
  open("waiting", (method, url, body) => {
    if (method === "POST") {
      sent.push([url, body]);
      if (body.digest === now.digest && now !== entry) { now = null; return [201, { recorded: true, number: entry.uuid }]; }
      now = later;
      return [409, { error: "refused", code: "stated_read_differs", backendStatus: 409, said: held.differs.detail }];
    }
    return url === `${AT}/losses` ? [200, { waiting: now === null ? [] : [now] }] : served(method, url, body);
  });
  const losses = await screen.findByTestId("waits-loss");
  await waitFor(() => within(losses).getByTestId("read-in-full"));
  expect(within(losses).queryByTestId("button-confirm-read")).toBeNull();
  press(within(losses).getByTestId("read-in-full"));
  expect(losses.textContent).toMatch(/outside help.*invoice 17.*EUR 1,200\.5/);
  fireEvent.click(within(losses).getByTestId("button-confirm-read"));
  await waitFor(() => expect(losses.textContent).toContain("It changed since you read it, and nothing was confirmed."));
  await waitFor(() => expect(losses.textContent).toContain("two wrong answers went to customers"));
  fireEvent.click(within(losses).getByTestId("button-confirm-read"));
  await waitFor(() => expect(words("record-said")).toContain("Confirmed, and recorded"));
  expect(sent).toEqual([entry, later].map((one) => [`${AT}/losses/${entry.uuid}/confirm`, { digest: one.digest }]));
  cleanup();
  // The author's own view, and an Athena-Backend that does not list what waits.
  open("waiting", (method, url, body) => (url === `${AT}/losses` ? [200, held.ownLosses] : url === `${AT}/tolerance` ? [200, { waiting: undefined }] : url === `${AT}/forecasts` ? [404, NO_ROUTE] : served(method, url, body)));
  const own = await screen.findByTestId("waits-loss");
  await waitFor(() => press(within(own).getByTestId("read-in-full")));
  expect(own.textContent).toContain("Somebody else has to confirm it: nobody confirms what they entered.");
  expect(screen.queryByTestId("button-confirm-read")).toBeNull();
  expect(words("waits-line")).toContain("does not list yet what waits here");
  await waitFor(() => expect(words("waits-period")).toContain("does not keep this yet"));
});

it("insurance, one provider, the dates and the losses of others say what is not known, and add nothing up", async () => {
  open("cover");
  await screen.findByTestId("renewal");
  expect(words("answers-table")).toMatch(/recovery.*unclear.*nobody has entered what this policy says about AI/);
  expect(words("stake-table")).toContain("USD 14,576.40");
  expect(words("not-compared")).toContain("nobody has entered what kind of policy this is");
  expect(screen.getAllByTestId("question").length).toBe(held[`${AT}/insurance-check`].questions.length);
  cleanup();
  open("provider");
  await waitFor(() => expect(words("down-week")).toMatch(/at least this much.*USD 69,400\.00/));
  expect(words("down-day")).toMatch(/at least this much.*USD 47,800\.00/);
  expect(words("nameless")).toContain("Archive search: no record names a provider of this system");
  cleanup();
  open("ahead");
  await waitFor(() => expect(words("month-2027-04")).toContain("yours is not recorded"));
  expect(words("month-2027-04")).toContain("not known");
  expect(words("month-2027-04")).toContain("https://filings.example.org/7");
  expect(words("month-2027-03")).toContain("there are 2 changes you may be asked about");
  expect(words("month-2027-05")).toContain("nothing on record");
  expect(document.querySelector('a[href^="http"]')).toBeNull();
  cleanup();
  open("ahead", (method, url, body) => (url.endsWith("/dates-ahead") ? [200, held.datesRecorded] : url.endsWith("/duties") ? [200, held.dutiesRecorded] : served(method, url, body)));
  await waitFor(() => expect(words("month-2027-04")).toContain("may concern you"));
  cleanup();
  const { asked } = open("others", served, "user");
  await waitFor(() => expect(screen.getAllByTestId("incident").length).toBe(3));
  expect(screen.getAllByTestId("incident-cost").map((one) => /not known/.test(one.textContent ?? ""))).toEqual([true, false]);
  expect(words("others")).toMatch(/EUR 12,000\.00.*claimed, not counted.*EUR 9,000,000\.00/);
  expect(words("drafts")).toContain("An administrator accepts it.");
  expect(words("never-typical")).toContain("never what is typical");
  expect(asked.some((one) => one.startsWith("POST"))).toBe(false);
});
