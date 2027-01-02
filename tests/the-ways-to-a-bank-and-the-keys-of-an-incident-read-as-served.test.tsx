// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import IncidentKeys, { IncidentKeysSample, KeysOf } from "@/components/asked/IncidentKeys";
import WasItABreakIn from "@/components/asked/WasItABreakIn";
import Places from "@/components/economics/exposure/Places";
import Ways from "@/components/economics/exposure/Ways";
import { ContractView } from "@/components/handovers/ContractOf";
import { looksLikeAKey } from "@/lib/keyShape";
import { queryClient } from "@/lib/queryClient";
import Stops from "@/pages/Stops";
import { INCIDENT_KEYS_SAMPLE } from "@/sample/incident-keys";
import held from "./fixtures/ways-to-a-bank-and-keys.json";

/** The page of the ways to a bank and the keys of an incident: what is on top, what is never said as none, and what is never sent. */
const D = "11111111-2222-4333-8444-555555555555", AT = { deployment: D, scenario: null, simulation: null }, sent: Array<[string, { document?: Record<string, never> } & Record<string, unknown>]> = [];
let role = "admin", backend: Record<string, unknown>, post: [unknown, number];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const OLDER = { error: "not served: no such route at this backend version", code: "not_served", upstream_status: 404 };
beforeEach(() => {
  role = "admin"; sent.length = 0; post = [{ recorded: true }, 201];
  backend = { "money-ways": held.money_ways, "economics/money-places": held.money_places, "incident-keys": held.incident_keys, "incident-records": held.incident_records, dependents: held.dependents };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") { sent.push([url, JSON.parse(String(init.body))]); return json(...post); }
    if (url.startsWith("/api/auth/check")) return json({ authenticated: true, user: { id: "1", username: "ada", role, isActive: true } });
    const list = /deployments\/[^/]+\/([a-z/-]+)/.exec(url)?.[1] ?? "";
    return list in backend ? json(backend[list]) : json(OLDER, 404);
  }));
  window.history.replaceState(null, "", "/economics");
});
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });
const show = (page: JSX.Element) => render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
const open = (within$: HTMLElement, id: string) => fireEvent.click(within(within$).getByTestId(`${id}-toggle`));
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const words = (id: string) => screen.getByTestId(id).textContent ?? "";

it("each currency has a ranking of its own, unknown amounts stand beside them, and the list says that it is no proof", async () => {
  show(<Ways at={AT} />);
  const no = await screen.findByTestId("ways-no-proof");
  expect(no.textContent).toContain("no proof that there is no other way");
  expect(no.compareDocumentPosition(screen.getAllByTestId("way")[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const groups = screen.getAllByTestId("ways-of-currency");
  expect(groups.map((one) => [one.dataset.currency, [...one.querySelectorAll("[data-amount]")].map((each) => each.textContent)])).toEqual(
    held.money_ways.on_top.by_currency.map((one) => [one.currency, one.ways.map((way) => `${one.currency} ${way.at_most.amount.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`)]));
  expect(words("ways-amount-not-known")).toContain("Card reload");
  // The four words differ by their text, their sign and their border.
  const drawn = new Map(screen.getAllByTestId("way-approved").map((one) => [one.dataset.word, [one.textContent, one.querySelector("svg")!.getAttribute("class"), /border-(dashed|dotted)/.exec(one.className)?.[0]].join()]));
  expect([drawn.size, new Set(drawn.values()).size]).toEqual([4, 4]);
  const changed = screen.getAllByTestId("way").find((one) => one.textContent!.includes("Vendor payouts"))!;
  open(changed, "way-versions");
  expect(within(changed).getByTestId("way-history").textContent).toMatch(/The bank lowered the daily limit.*before “one day: USD 900,000\.00”, now “one day: USD 750,000\.00”/);
});

it("a correction sends back what nobody touched, and a place without a way opens the form for it", async () => {
  show(<Ways at={AT} />);
  const way = held.money_ways.ways.find((one) => one.name === "Vendor payouts")!, card = (await screen.findAllByTestId("way")).find((one) => one.textContent!.includes(way.name))!;
  open(card, "correct-way");
  type("way-day", "500000.00");
  fireEvent.click(screen.getByTestId("button-way"));
  expect(words("form-problem")).toContain("Say why");
  type("way-why", "The bank lowered it again");
  fireEvent.click(screen.getByTestId("button-way"));
  await waitFor(() => expect(sent).toHaveLength(1));
  const { asset_name: _, ...writes } = way.writes_the_order!, { asset_name: __, ...stands } = way.approval!.stands_in!, was = way.approval!.held_back!;
  expect(sent[0]).toEqual([`/api/assurance/deployments/${D}/money-ways`, { way: way.ref, says: "there", supersedes: way.word.digest, why: "The bank lowered it again", document: {
    name: way.name, writes_the_order: writes, carried_by: way.carried_by, pays_from: way.pays_from, taken_by: way.taken_by, pays_at_most: { ...way.pays_at_most, in_one_day: { amount: "500000.00", currency: "USD" } },
    approval: { ...way.approval, stands_in: stands, held_back: { at: was.at, what: was.what, crossover: was.crossover } }, source: { kind: "person", says: way.source!.says, seen_at: way.source!.seen_at, rests_on: [] },
  } }]);
  cleanup();
  show(<Places at={AT} />);
  const link = await screen.findByTestId("enter-this-way"), place = held.money_places.proposals.find((one) => one.ways?.length === 0)!;
  expect(link.getAttribute("href")).toBe(`/economics?deployment=${D}&view=ways&part=${place.part}`);
  cleanup();
  window.history.replaceState(null, "", link.getAttribute("href")!);
  show(<Ways at={AT} />);
  expect((await screen.findByTestId("way-software") as HTMLInputElement).value).toBe("refund service");
});

it("a key still accepted stands on top with since when, and what our side did is never drawn as an end", async () => {
  show(<IncidentKeys deployment={D} />);
  const keys = await screen.findAllByTestId("incident-key");
  expect(keys.map((one) => one.dataset.says)).toEqual(["still_accepted", "not_known", "not_tried", "refused"]);
  expect(within(keys[0]).getByTestId("key-open-since").textContent).toMatch(/^Open since .*2026/);
  expect(within(keys[0]).getByTestId("key-our-side").textContent).toMatch(/Deleted in a list of our own.*What our side did ends no key/);
  expect(within(keys[0]).queryByText(/^Ended: /)).toBeNull();
  expect(words("keys-say")).toBe(held.incident_keys.counts.says);
  // No button on the page tries a key or turns one off.
  expect(screen.getAllByRole("button").map((one) => one.textContent).filter((one) => /\b(try|test|revoke|turn|end)\b/i.test(one ?? ""))).toEqual([]);
});

it("a key refused once reads as turned off with when to ask again, and ended only after half an hour of refusals", async () => {
  show(<IncidentKeysSample answer={INCIDENT_KEYS_SAMPLE} />);
  const keys = screen.getAllByTestId("incident-key"), [once, ended] = [keys[3], keys[4]];
  expect(within(once).getByTestId("key-ask-again").textContent).toMatch(/^Turned off already\. Ask its issuer once more from .*2026.* on\.$/);
  expect(within(once).getByTestId("key-issuer").textContent).toContain("only one more look is missing");
  expect(within(once).queryByText(/^Ended: /)).toBeNull();
  expect(within(ended).getByText(/^Ended: its issuer has refused it over half an hour, since/)).toBeTruthy();
  expect(within(ended).queryByTestId("key-ask-again")).toBeNull();
  expect(screen.getByTestId("incident-keys").textContent).toContain("End it now, where it was issued, and read this after");
  cleanup();
  // A backend that does not serve since when: its "ended" is drawn as the refusal it rests on.
  show(<IncidentKeys deployment={D} />);
  const older = (await screen.findAllByTestId("incident-key"))[3];
  expect(held.incident_keys.keys[3].issuer.ended).toBe(true);
  expect(within(older).queryByText(/^Ended: /)).toBeNull();
  expect(within(older).getByTestId("key-issuer").textContent).toMatch(/Its issuer refused it, so it is turned off already\..*look once more/);
});

it("what looks like a key is not sent and its field is emptied, and so is a field the backend refused", async () => {
  const pasted = "Zx9".repeat(9), [first] = held.incident_keys.keys;
  expect([pasted, "hf_abc...", "…9f3c", "sha256:0a1b2c"].map(looksLikeAKey)).toEqual([true, true, true, true]);
  expect(["401, key revoked", "the build server's list", "Package publish key"].map(looksLikeAKey)).toEqual([false, false, false]);
  show(<IncidentKeys deployment={D} />);
  open((await screen.findAllByTestId("incident-key"))[0], "record-answer");
  expect(words("answer-form")).toContain("Never paste a key here");
  for (const [id, value] of [["key-says", "refused"], ["key-tried_by", "The nightly check"], ["key-tried_at", "2026-12-30T08:00"], ["key-answered_by", "issuer"], ["key-came_back", pasted], ["key-why", "Tried again"]] as const) type(id, value);
  fireEvent.click(screen.getByTestId("button-answer-form"));
  expect([(screen.getByTestId("key-came_back") as HTMLInputElement).value, sent.length]).toEqual(["", 0]);
  expect(words("key-problem")).toContain("It was not sent");
  type("key-came_back", "401, key revoked");
  type("key-answered_by", "something_else");
  fireEvent.click(screen.getByTestId("button-answer-form"));
  expect(words("key-problem")).toContain("Only the issuer's own refusal ends a key");
  type("key-answered_by", "issuer");
  post = [{ error: "x", code: "looks_like_a_key", backendStatus: 400, said: "came_back looks as if it holds a key" }, 400];
  fireEvent.click(screen.getByTestId("button-answer-form"));
  await waitFor(() => expect((screen.getByTestId("key-came_back") as HTMLInputElement).value).toBe(""));
  expect(sent[0][1]).toMatchObject({ subject: first.ref, part: "issuer_answer", says: "refused", supersedes: first.issuer.word!.digest, document: { tried_by: "The nightly check", answered_by: "issuer", came_back: "401, key revoked" } });
  expect(document.body.textContent).not.toContain(pasted);
});

it("an older backend and an unread list are said as that, never as none, and the incident counts its keys", async () => {
  backend = {};
  show(<><Ways at={AT} /><KeysOf deployment={D} incident={null} /></>);
  await waitFor(() => expect(screen.getAllByTestId("not-kept-yet")).toHaveLength(2));
  expect(document.body.textContent).not.toMatch(/No way is entered|No key is on record|0 of/);
  cleanup(); queryClient.clear();
  backend = { "money-ways": { is: "x" }, "incident-keys": { is: "x" } };
  show(<><Ways at={AT} /><KeysOf deployment={D} incident={null} /></>);
  expect(await screen.findByText(/the list of ways could not be read/)).toBeTruthy();
  expect(await screen.findByTestId("records-unreadable")).toBeTruthy();
  cleanup(); queryClient.clear();
  backend = { "incident-records": held.incident_records };
  show(<WasItABreakIn deployment={D} />);
  expect((await screen.findByTestId("keys-say")).textContent).toBe(held.incident_keys.counts.says);
  cleanup(); queryClient.clear();
  const [one] = held.incident_records.incidents, { keys: _, ...beside } = one.beside;
  backend = { "incident-records": { ...held.incident_records, incidents: [{ ...one, beside }] } };
  show(<WasItABreakIn deployment={D} />);
  expect((await screen.findByTestId("keys-say")).textContent).toMatch(/^Its keys: not known/);
});

it("a signed result shows the contract it names; none, an older backend and a result that is not listed differ", () => {
  const digest = `sha256:${"1".repeat(64)}`, contract = { authorization: `sha256:${"2".repeat(64)}`, additions: [`sha256:${"3".repeat(64)}`] };
  const said = (result: object) => { show(<ContractView digest={digest} answer={{ results: [{ evidence_digest: digest, not_checked: ["The replies.", "The customer's recorded contract. It was held against neither."], ...result }] }} />); const read = words("result-contract"); cleanup(); return read; };
  expect(said({ contract })).toMatch(/The recorded contract it names.*Additions to it.*Not checked: The customer's recorded contract/);
  expect([said({ contract: null }), said({}), said({ contract, evidence_digest: "other" })].map((one) => one.slice(0, 32))).toEqual(["No recorded contract is shown for", "Not known: this Athena-Backend do", "Not known: this result is not am"].map((one) => one.slice(0, 32)));
});

it("SAFETY: with every one of these reads broken, Stop is pressed and goes, and the page of stops asks for none of them", async () => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${url}`);
    if (/money-ways|money-places|incident-keys|dependents|achilles-scan-results/.test(url)) return new Promise<Response>(() => undefined);
    if (url.startsWith("/api/auth/check")) return Promise.resolve(json({ authenticated: true, user: { id: "1", username: "ada", role: "admin", isActive: true } }));
    return Promise.resolve(init?.method === "POST" ? json({ stopped: true }) : json({}, 503));
  }));
  show(<><Ways at={AT} /><KeysOf deployment={D} incident={null} /></>);
  await waitFor(() => expect(asked.some((one) => one.includes("incident-keys"))).toBe(true));
  const before = asked.length;
  show(<Stops />);
  const stop = (await screen.findAllByRole("button")).filter((one) => /stop/i.test(one.textContent ?? "") && !(one as HTMLButtonElement).disabled)[0];
  expect(stop, "a Stop that can be pressed").toBeTruthy();
  fireEvent.click(stop);
  const sure = screen.queryAllByRole("button").find((one) => /^(yes|confirm)/i.test(one.textContent ?? ""));
  if (sure) fireEvent.click(sure);
  await waitFor(() => expect(asked.slice(before).filter((one) => one.startsWith("POST")).length).toBeGreaterThan(0));
  expect(asked.slice(before).filter((one) => /money-ways|incident-keys|achilles-scan-results/.test(one))).toEqual([]);
});
