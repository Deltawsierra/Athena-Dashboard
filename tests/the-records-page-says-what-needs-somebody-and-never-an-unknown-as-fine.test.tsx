// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Authority from "@/pages/Authority";
import Copies from "@/components/records/Copies";
import Devices from "@/components/records/Devices";
import FailureCards from "@/components/records/FailureCards";
import FixPromises, { standOf } from "@/components/records/FixPromises";
import PeopleCounts, { countOf } from "@/components/records/PeopleCounts";
import Suppliers from "@/components/records/Suppliers";
import { mountAuthority, type Answered } from "./helpers/assurance-records";
import { ANSWERS, CARDS, COPIES, DEPLOYMENT, PEOPLE, PROMISE, PROMISES } from "./helpers/deployment-records";

/**
 * The records people act on (client/src/components/records), over a server that answers in the
 * backend's shapes: the first page names what needs somebody and reads one record at a time;
 * what is not known, not read or not recorded is said so and never as nothing or as fine; and a
 * form sends what it says it does.
 */
const AT = `/api/assurance/deployments/${DEPLOYMENT}`;
type Answer = (method: string, url: string, body: unknown) => Answered | undefined;
const served: Answer = (method, url) => (method === "GET" && Object.hasOwn(ANSWERS, url) ? [200, ANSWERS[url]] : undefined);
const today = (answer: Answer) => mountAuthority(Authority, "records", DEPLOYMENT, answer);
/** One record's own page, as the records screen draws it. */
const page = (Page: (props: { deployment: string }) => JSX.Element, answer: Answer, role = "admin") => mountAuthority(() => <Page deployment={DEPLOYMENT} />, "records", DEPLOYMENT, answer, { role });
const words = (id: string) => screen.getByTestId(id).textContent ?? "";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("the first page names what is due, what shows too much, what differs and who is missing", async () => {
  const { asked } = today(served);
  await waitFor(() => expect(words("today-cards")).toContain("2 of 4 open failures without a card"));
  expect(words("today-promises")).toContain("1 overdue, 1 to be looked at today.");
  expect(words("today-promises")).toContain("13 days overdue; nobody has looked since that day.");
  expect(words("today-copies")).toContain("Holds more of bank account, home address.");
  expect(words("today-copies")).toContain("1 copy was not read whole: what is in it is not known.");
  expect(words("today-devices")).toContain("Supply temperature: should be 18 °C, was read as 24 °C.");
  expect(words("today-devices")).toContain("1 more device has something that is not known.");
  expect(words("today-cards")).toContain("Who looks after the customer: a.frueher, no longer an active account.");
  expect(asked.filter((one) => one.includes(DEPLOYMENT))).toEqual(["fix-promises", "copy-tables", "devices", "failure-cards"].map((path) => `GET ${AT}/${path}`));
});

it("while a record is not answered only that one read is out, and one that could not be read is no empty one", async () => {
  const held = today((method, url, body) => (url.endsWith("/copy-tables") ? "never" : served(method, url, body)));
  await waitFor(() => expect(held.asked).toContain(`GET ${AT}/copy-tables`));
  expect(held.asked.some((one) => /devices|failure-cards/.test(one))).toBe(false);
  cleanup();
  today((_method, url) => (url.endsWith("/fix-promises") ? [503, { error: "Athena-Backend could not be reached for the promised fixes" }]
    : url.endsWith("/copy-tables") ? [200, { ...COPIES, copy_tables: [], copy_table_count: 0, coverage: { reported: false, complete: null, table: null, copies: [], summary: "" } }]
      : url.endsWith("/devices") ? [200, { deployment: DEPLOYMENT, devices: "none" }] : url.endsWith("/failure-cards") ? [403, { error: "Athena-Backend refused the read of the cards" }] : undefined));
  await waitFor(() => expect(words("today-cards")).toContain("refused the read"));
  expect(words("today-promises")).toContain("Could not read the promised fixes");
  expect(words("today-copies")).toContain("what each copy holds is not known");
  expect(words("today-devices")).toContain("could not be read");
  expect(document.body.textContent).not.toContain("none is overdue");
});

it("each record in full keeps an unknown an unknown", async () => {
  page(Devices, served, "viewer");
  await screen.findAllByTestId("device");
  const fan = screen.getAllByTestId("device-setting").find((one) => one.textContent?.includes("Fan stage"))!;
  expect([fan.dataset.reads, fan.textContent]).toEqual(["not known", expect.stringContaining("nobody yet")]);
  expect(screen.getAllByTestId("device-alarm").map((one) => one.dataset.wouldSound)).toEqual(["no", "yes", "yes"]);
  expect(document.body.textContent).toContain("a password or a code: its value is not recorded");
  cleanup();
  page(Copies, served);
  const copies = await screen.findAllByTestId("copy");
  expect(copies.map((one) => [one.dataset.more, one.dataset.read])).toEqual([["2", "true"], ["0", "false"], ["0", "true"], ["0", "true"]]);
  cleanup();
  page(Suppliers, served);
  expect((await screen.findByTestId("supplier-open")).textContent).toContain("who at the supplier receives it; how long it is kept; who has its key");
  cleanup();
  page(FixPromises, served, "viewer");
  await screen.findAllByTestId("promise");
  expect(screen.queryByTestId("promise-look")).toBeNull();
  // "installed" only with the day of the component list that shows it.
  const installed = PROMISES.promises[4];
  expect(standOf(installed).state).toBe("installed");
  expect(standOf({ ...installed, stands: { ...installed.stands, list_day: null } }).state).toBe("not known");
  cleanup();
  page(PeopleCounts, (_method, url) => (url.endsWith("/people-counts") ? [200, { ...PEOPLE, people_counts: [{ ...PEOPLE.people_counts[0], state: "unreadable", says: "This count was changed after it was recorded. Count again." }] }] : undefined));
  expect((await screen.findByTestId("people-count")).textContent).not.toMatch(/1180|1240/);
});

it("a look, a card's names and a count with its reason are sent as they were written, and said to be recorded only on a 201", async () => {
  const sent: unknown[] = [];
  const answers: Answer = (method, url, body) => {
    if (method === "GET") return served(method, url, body);
    sent.push([url, body]);
    return url.endsWith("/failure-cards") ? [409, { error: "x", code: "supersedes_not_head", backendStatus: 409 }] : [201, { recorded: true }];
  };
  const put = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

  page(FixPromises, answers);
  fireEvent.click((await screen.findAllByTestId("promise-look-toggle"))[0]);
  put("look-looked_on", "2026-12-28"); put("look-saw", "Still 4.1"); put("look-where", "their portal");
  fireEvent.click(screen.getByTestId("button-look"));
  expect(words("look-problem")).toBe("Say when to look again.");
  put("look-look_again_on", "2027-01-05");
  fireEvent.click(screen.getByTestId("button-look"));
  await waitFor(() => expect(screen.getByTestId("record-said").dataset.said).toBe("recorded"));
  expect(sent.pop()).toEqual([`${AT}/fix-promises/${PROMISE}/looks`, { looked_on: "2026-12-28", found: "not_out", saw: "Still 4.1", where: "their portal", look_again_on: "2027-01-05" }]);
  cleanup();

  page(FailureCards, answers);
  fireEvent.click((await screen.findAllByTestId("card-next-toggle"))[1]);
  put("card-customer_owner", "12");
  fireEvent.click(screen.getByTestId("button-card"));
  expect(words("card-problem")).toContain("two people");
  put("card-customer_owner", "21");
  fireEvent.click(screen.getByTestId("button-card"));
  await waitFor(() => expect(words("card-said")).toContain("another revision was written before this one arrived"));
  const { uuid, subject, tested_by } = CARDS.failure_cards[1], [url, body] = sent.pop() as [string, Record<string, unknown>];
  expect([url, body.supersedes, body.subject, body.customer_owner, body.trigger, body.noticed_by]).toEqual([`${AT}/failure-cards`, uuid, { kind: subject.kind, ref: subject.ref }, "user:21", "An instruction hidden in a customer's e-mail.", null]);
  expect(body.tested_by).toEqual(tested_by.map(({ kind, ref }) => ({ kind, ref })));
  cleanup();

  page(PeopleCounts, answers);
  const count = PEOPLE.people_counts[0];
  fireEvent.click(within((await screen.findAllByTestId("people-count"))[0]).getByTestId("count-next-toggle"));
  put("count-pasted", "name,email"); put("count-reason", "another export");
  fireEvent.click(screen.getByTestId("button-count"));
  expect(words("count-problem")).toContain("not what the counting tool writes");
  put("count-pasted", JSON.stringify(count.document));
  fireEvent.click(screen.getByTestId("button-count"));
  await waitFor(() => expect(screen.getByTestId("record-said").dataset.said).toBe("recorded"));
  expect(sent.pop()).toEqual([`${AT}/people-counts`, { finding: count.finding, count: count.document, supersedes: count.content_digest, reason: "another export" }]);
  expect("problem" in countOf("[]")).toBe(true);
});
