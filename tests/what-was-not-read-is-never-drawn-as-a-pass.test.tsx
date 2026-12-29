// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { PostureDomainCard } from "@/pages/Assurance";
import DataRuleSaid from "@/components/DataRuleSaid";
import SeenFrom from "@/components/SeenFrom";
import { CameInView } from "@/components/alerts/CameIn";
import FromCsv from "@/components/asked/FromCsv";
import { DestinationsView, rulesOf } from "@/components/authority/DataDestinations";
import { VersionsView } from "@/components/authority/Obligations";
import { PlannedBesideSpent } from "@/components/economics/exposure/Checks";
import { DESTINATIONS_SAMPLE, FILES_SAMPLE, OBLIGATIONS_SAMPLE } from "@/sample/came-in";
import { getQueryFn } from "@/lib/queryClient";
import { familyAnswers, familySentence, lookedFrom } from "@shared/looked-from";
import { Boxes } from "lucide-react";

/** What the new parts say: a part that was not read, a place nobody looked, an end that has come and a row that was left out are each named. */
let say: (url: string) => unknown = () => ({});
const inClient = (what: JSX.Element) => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(say(String(url))), { status: 200, headers: { "Content-Type": "application/json" } })));
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { queryFn: getQueryFn({ on401: "throw" }), retry: false } } })}>{what}</QueryClientProvider>);
};
const page = () => document.body.textContent ?? "";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const check = (name: string, resource: string) => ({ check: name, title: name, status: "pass", severity: "high", evidenceClass: "technically_verified", evidenceClassLabel: "", detail: "", resource, category: "", fieldStateWords: null });
const domain = (reading: unknown) => ({ domain: "cloud", domainLabel: "Cloud", connected: true, detail: null, checks: [], findings: [check("logs are on", "trails"), check("keys are rotated", "access_keys")], reading, summary: { connected: true, planned: 2, total: 2, pass: 2, gap: 0, unknown: 0, gapsBySeverity: {}, maxRisk: "", weakestEvidence: null } });
const row = (resource: string, standing: string) => ({ resource, standing, standingWords: "", readAnewSince: null, why: standing === "whole" ? null : "our own limit came first", pages: 3 });

it("draws a pass only over a part that was read whole, and names the part that was not", async () => {
  say = () => domain([row("trails", "whole"), row("access_keys", "must_be_read_anew")]);
  const drawn = inClient(<PostureDomainCard icon={Boxes as never} deploymentUuid="d1" domain="Cloud" query="cloud-posture" />);
  await screen.findByTestId("how-much-was-read");
  expect(page()).toContain("Read whole: 1 of 2 parts.");
  expect(page()).toContain("access keys: has to be read again");
  expect(page()).toContain("1 no-gap");
  expect(screen.getAllByText("No gap observed")).toHaveLength(1);
  drawn.unmount();
  // A report from before how much was read was kept: none of its passes is one.
  say = () => domain(null);
  inClient(<PostureDomainCard icon={Boxes as never} deploymentUuid="d2" domain="Cloud" query="cloud-posture" />);
  await screen.findByTestId("reading-not-known");
  expect(screen.queryByText("No gap observed")).toBeNull();
});

it("says for each address family what a retest found, and never fills in one nobody looked over", () => {
  expect(familySentence(familyAnswers({ ipv4: { reads: "not reported again" }, ipv6: { reads: "still there" } })!)).toBe("Gone over IPv4, still there over IPv6.");
  expect(familySentence(familyAnswers({ ipv4: { reads: "a new word" } })!)).toBe("Not known over IPv4.");
  render(<><SeenFrom from={lookedFrom({ address_families: { ipv4: "looked at", ipv6: "not looked at" }, region: null })} what="Seen" /><SeenFrom from={null} what="Seen" /></>);
  expect(page()).toContain("Seen over IPv4; IPv6 was not looked at; the region is not known.");
  expect(page()).toContain("Seen from a place that was not written down.");
});

it("says that a rule held it, what no rule names, why a law was replaced, and what was planned beside what was spent", () => {
  render(<><DataRuleSaid deployment="d1" sent={false} rule={{ goes: false, said: "nobody has said what this destination may take", destination: "github:code.example", reasons: [], fieldsTakenOut: [] }} />
    <DestinationsView answer={DESTINATIONS_SAMPLE} /><VersionsView history={OBLIGATIONS_SAMPLE.history} />
    <PlannedBesideSpent ledger={{ planned_rule: "Never added.", planned: [{ year: "2026", kind_label: "Recovery", currency: "USD", entries: 2, planned: { least: "50000.00", most: "50000.00", exact: true }, both_known: { entries: 1, planned: { least: "30000.00", most: "30000.00", exact: true }, spent: { least: "21000.00", most: "21000.00", exact: true }, difference: { least: "-9000.00", most: "-9000.00", exact: true } }, not_known: null }] }} /></>);
  for (const words of ["Held by a data rule: nothing went to github:code.example.", "Data may go to 2 destinations. Anything else is held.", "Why: no rule names it", "Replaced: no reason was kept", "Why: The amendment asks for a notice within 30 days", "1 of 2 entries", "USD 9,000.00 under"]) expect(page(), words).toContain(words);
  // A rule that cannot be read is not dropped in silence: then nothing is written over it.
  expect(rulesOf([...DESTINATIONS_SAMPLE.destinations, { destination: "x:y", fields: { a: "maybe" } }])).toBeNull();
});

it("reads from each use, not from the state, whether a file may be used, and offers to withdraw only what may be", () => {
  inClient(<CameInView answer={{ ...FILES_SAMPLE, lines_not_read: 1 }} write={{ became: null, pending: false, send: vi.fn() }} />);
  expect(screen.getByTestId("came-in-verdict").textContent).toBe("3 files on record: 1 may be used now, 1 waits for a decision.");
  expect(page()).toContain("admitted once, not usable now");
  expect(page()).toContain("a decision may be missing here");
  // Each file's record opens beside the table: one after another, and only the one that may be used offers it.
  const files = screen.getAllByTestId("file").map((one) => one.closest("tr")!);
  expect(files).toHaveLength(3);
  const opened = files.map((row) => { fireEvent.click(row); return { said: screen.getByTestId("one-file").textContent ?? "", withdraws: screen.queryAllByTestId("withdraw").length }; });
  expect(opened.some(({ said }) => said.includes("its end has come"))).toBe(true);
  expect(opened.map(({ withdraws }) => withdraws).sort()).toEqual([0, 0, 1]);
});

it("shows each row of a CSV that was not read, with why, before any of it goes into the record", async () => {
  const put = vi.fn(() => null);
  say = () => ({ answer: { page: "", answer: { record: "authority", into: "links", rows: 2, read: 1, not_read: 1, rows_not_read: [{ row: 2, field: "who", why: "it is empty" }], links: [{ who: "anna" }], cannot_tell: "whether the export is whole" } } });
  inClient(<FromCsv takes={{ record: "authority", into: [{ list: "links", label: "one access right", fields: "who" }] }} onRead={put} />);
  fireEvent.change(screen.getByTestId("csv-export"), { target: { value: "Account\nanna\n\"\"" } });
  fireEvent.change(screen.getByTestId("csv-columns"), { target: { value: "who = Account" } });
  fireEvent.click(screen.getByTestId("csv-ask"));
  await screen.findByTestId("rows-not-read");
  expect(page()).toContain("1 of 2 rows read, 1 not:");
  expect(page()).toContain("Row 2, who: It is empty.");
  expect(put).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("csv-put"));
  await waitFor(() => expect(put).toHaveBeenCalledWith("links", [{ who: "anna" }]));
});
