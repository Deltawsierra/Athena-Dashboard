// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import BeforeAKeyIsOff from "@/components/asked/BeforeAKeyIsOff";
import { AdvisoryUpdates, DecoyPart, FleetPart, Outages, RepairObjects, TimelinePart } from "@/components/asked/Parts";
import WasItABreakIn from "@/components/asked/WasItABreakIn";
import { AuthorityView, LoadedView, ProtectionView, StillOpenView, SupplierView } from "@/components/asked/views";
import { queryClient } from "@/lib/queryClient";
import Ask from "@/pages/Ask";
import answers from "./fixtures/asked-answers.json";
import held from "./fixtures/incident-questions.json";

/** The pages asked once something has gone wrong: the answer first, in one sentence, and what is not known said as that. */
const D = held.deployment, sent: Array<[string, unknown]> = [];
let role = "admin", backend: Record<string, unknown>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
beforeEach(() => {
  role = "admin"; sent.length = 0;
  backend = { "incident-records": held.incident_records, dependents: held.dependents };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      sent.push([url, JSON.parse(String(init.body))]);
      const asked = (answers as Record<string, object>)[url.replace("/api/engine/asked/", "")];
      return asked === undefined ? json({ recorded: true }, 201) : json({ answer: "question" in asked ? asked : { answer: asked, page: null }, readAt: "2026-12-28T09:00:00Z" });
    }
    if (url.startsWith("/api/auth/check")) return json({ authenticated: true, user: { id: "1", username: "ada", role, isActive: true } });
    const list = /deployments\/[^/]+\/([a-z-]+)/.exec(url)?.[1] ?? "";
    return list in backend ? json(backend[list]) : json({}, 404);
  }));
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });
const show = (page: JSX.Element) => render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
const verdict = () => screen.getByTestId("asked-verdict").textContent;

it.each([
  ["access", "ask-authority", "of 3 access rights need a look first"], ["access", "ask-supplier", "northwind: Yes: access outlived the contract."], ["open", "ask-open", "Not closed: "],
  ["loaded", "ask-loaded", "Of 2 loaded parts, 1 to look at"], ["protection", "ask-protection", "No: it does not work on 1 of 4 ways in."], ["protection", "ask-firewall", "1 stopped, 1 not stopped, 0 not known"],
])("/ask/%s answers %s from its example, marked as made up, with what was not looked at and what to do next", async (question, box, says) => {
  show(<Ask params={{ question }} />);
  fireEvent.click(screen.getByTestId(`${box}-ask`));
  expect(screen.getByTestId(`${box}-problem`).textContent).toMatch(/^Paste/);
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByTestId(`${box}-example`));
  fireEvent.click(screen.getByTestId(`${box}-ask`));
  const answer = await screen.findByTestId(`${box}-answer`);
  expect(verdict()).toContain(says);
  expect(within(answer).getByTestId("asked-made-up")).toBeTruthy();
  expect(within(answer).getByTestId("not-looked-at").querySelectorAll("li").length).toBeGreaterThan(0);
  if (box !== "ask-firewall") expect(within(answer).getByTestId("asked-steps").querySelectorAll("li").length).toBeGreaterThan(0);
  fireEvent.change(screen.getByTestId(`${box}-box`), { target: { value: "{" } });
  expect(answer.textContent).toContain("The box has changed since.");
});

it("a right that somebody looked at is not said to be one nobody looked at", () => {
  show(<AuthorityView made={answers.authority.answer} />);
  expect(screen.getAllByTestId("authority-line").map((one) => /Last looked at(never|[A-Z][a-z]{2} \d+, 2026)/.exec(one.textContent ?? "")?.[1])).toEqual(["never", "Feb 11, 2026", "Nov 30, 2026"]);
});

it("no answer without its counts is read as none, held or closed", () => {
  for (const [View, says] of [[AuthorityView, "not known of not known access rights need a look first."], [LoadedView, "No part that was loaded is on this record. That does not show that nothing was loaded."],
    [ProtectionView, "On how many ways in it works is not known."], [StillOpenView, "Not closed: not known still open"], [SupplierView, "No contract was sent, so whether access outlived one is not known."]] as const) {
    cleanup();
    show(<View made={{}} />);
    expect(verdict()).toContain(says);
  }
  cleanup();
  show(<><RepairObjects answer={{}} /><AdvisoryUpdates answer={{}} /><Outages answer={{}} /></>);
  expect(screen.getAllByTestId("asked-verdict").map((one) => one.textContent)).toEqual(["What the repairs touched could not be read.", "What the updates closed could not be read.", "The outages could not be read."]);
  cleanup();
  show(<><RepairObjects answer={held.repair_objects} /><AdvisoryUpdates answer={held.advisory_updates} /><Outages answer={held.outages} /></>);
  for (const says of ["Orders were read out", "1 closed, 1 still open, 0 not known", "12 orders were taken on paper"]) expect(document.body.textContent).toContain(says);
});

it("the smaller questions answer on their pages", async () => {
  show(<><FleetPart /><DecoyPart /><TimelinePart /></>);
  for (const box of ["ask-fleet", "ask-decoys", "ask-timeline"]) { fireEvent.click(screen.getByTestId(`${box}-example`)); fireEvent.click(screen.getByTestId(`${box}-ask`)); }
  await waitFor(() => expect(screen.getAllByTestId("asked-verdict").map((one) => one.textContent)).toEqual([
    "0 of 4 parts of the shop tills report as expected.", "2 touches nobody expected, 1 of them more than a request.", "2 events of disk 1, in order. This is what the tool said."]));
});

it("an incident that nobody judged reads not known, and a judgment is begun from what nobody has answered", async () => {
  show(<WasItABreakIn deployment={D} />);
  const [first, second] = await screen.findAllByTestId("incident-record");
  expect(within(first).getByTestId("asked-verdict").textContent).toBe("Not known whether somebody got in. What is on record: orders read out.");
  expect(within(second).getByTestId("asked-verdict").textContent).toBe("Not known: nobody has judged this incident yet.");
  await waitFor(() => expect(within(second).getByTestId("judge")).toBeTruthy());
  fireEvent.click(within(second).getByTestId("judge").querySelector("button") ?? within(second).getByTestId("judge"));
  const box = await screen.findByTestId("incident-word-box") as HTMLTextAreaElement;
  expect(JSON.parse(box.value).happened).toEqual(held.incident_records.incidents[1].record.unanswered.happened);
  fireEvent.submit(screen.getByTestId("incident-word"));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual([`/api/assurance/deployments/${D}/incident-records`, { subject: held.incident_records.incidents[1].subject, part: "record", document: JSON.parse(box.value) }]);
});

it("what still uses a key is said before it is turned off, no button turns one off, and only the backend's word makes it revoked", async () => {
  role = "user";
  show(<BeforeAKeyIsOff deployment={D} />);
  const [old, fresh] = await screen.findAllByTestId("key-subject");
  expect(within(old).getByTestId("asked-verdict").textContent).toBe("2 on record still use reports key of 2025, and there may be more: the list is not said to be whole.");
  expect(within(old).getByTestId("asked-steps").querySelector("li")!.textContent).toContain("Move restore from backup to the new one.");
  expect(within(fresh).getByTestId("asked-verdict").textContent).toBe("Not known: nobody has written down what uses reports key of 2026.");
  expect(screen.getByTestId("before-a-key-is-off").textContent).toContain("Turn it off now, where it was made, and read this after.");
  expect(screen.queryAllByRole("button").map((one) => one.textContent).filter((one) => /turn|revoke|off/i.test(one ?? ""))).toEqual([]);
  expect(document.body.textContent).not.toMatch(/is off already|revoked/i);
});
