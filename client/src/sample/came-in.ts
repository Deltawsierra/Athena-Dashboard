/**
 * Made-up answers for four pages: where data may go, the laws a deployment is bound by, the files that came in, and
 * the AI assistants that visit. Every name, date, address and digest is invented; the shapes are the ones served.
 */
const digest = (sign: string) => `sha256:${sign.repeat(64)}`;
const NOT = { may: false, why_not: "nobody admitted it for this" };
const FINDING_FIELDS = ["uuid", "fingerprint", "title", "severity", "description", "recommendation", "location"];

export const DESTINATIONS_SAMPLE = {
  written: true, said: "what a destination may take is written down; any other destination is held", version: 2, digest: digest("a"),
  why: "Tickets leave out where a weakness is", by: "sample-admin", at: "2026-12-20T09:00:00+00:00",
  destinations: [
    { destination: "jira:tickets.example", classes: ["internal", "confidential"], fields: { uuid: "take", fingerprint: "take", title: "take", severity: "take", description: "take", recommendation: "take", location: "remove" } },
    { destination: "mail:auditor.example", classes: ["confidential"], fields: { target: "take", findings: "take", evidence: "take" } },
  ],
  connected: [
    { destination: "jira:tickets.example", takes: "finding", answer: { goes: true, written: true, said: "the rule on where data may go permits it", destination: "jira:tickets.example", version: 2, reasons: [], fields_taken_out: ["location"] } },
    { destination: "github:code.example", takes: "finding", answer: { goes: false, written: true, said: "nobody has said what this destination may take", destination: "github:code.example", version: 2, reasons: ["destination_unknown"], fields_taken_out: [] } },
  ],
  sent_out: [
    { kind: "finding", is: "a finding, as a ticket, an issue or an event", data_class: "confidential", fields: FINDING_FIELDS, not_without: ["uuid", "severity"] },
    { kind: "scan_report", is: "a scan's report, by e-mail", data_class: "confidential", fields: ["target", "findings", "evidence"], not_without: ["target", "findings", "evidence"] },
  ],
  classes: { public: "published already, or allowed to be", internal: "for the people and systems of the organization that holds it", personal: "about a person who is named in it or can be told from it", confidential: "for the recipients it was given for, and nobody else", restricted: "goes nowhere outside without a permission that names it" },
  not_covered: ["A file that a signed-in person downloads: whoever may read it takes it, and this service does not send it."],
};

const obligation = { jurisdiction: "US-XX", authority_tier: "statute", source: "Sample Consumer Privacy Act", thresholds: {}, exemptions: [], recorded_by: "sample-admin" };
export const OBLIGATIONS_SAMPLE = {
  list: { count: 2, truncated: false, obligations: [
    { ...obligation, uuid: "00000000-0000-4000-8000-0000000000b2", source_version: "2026 amendment", operative_date: "2027-01-01", current: true, superseded_by: null, replaced_because: null, recorded_at: "2026-12-15T10:00:00+00:00" },
    { ...obligation, uuid: "00000000-0000-4000-8000-0000000000b1", source_version: "2023", operative_date: "2023-07-01", current: false, superseded_by: "00000000-0000-4000-8000-0000000000b2", replaced_because: { reason: "rule_changed", reason_words: "the rule itself changed", why: "The amendment asks for a notice within 30 days" }, recorded_at: "2026-02-01T10:00:00+00:00" },
  ] },
  history: { truncated: false, versions: [
    { source_version: "2020", operative_date: "2020-01-01", recorded_by: null, recorded_at: "2025-11-01T10:00:00+00:00", superseded_by: "b1", replaced_because: { reason: null, reason_words: "no reason was kept", why: null } },
    { source_version: "2023", operative_date: "2023-07-01", recorded_by: "sample-admin", recorded_at: "2026-02-01T10:00:00+00:00", superseded_by: "b2", replaced_because: { reason: "rule_changed", reason_words: "the rule itself changed", why: "The amendment asks for a notice within 30 days" } },
    { source_version: "2026 amendment", operative_date: "2027-01-01", recorded_by: "sample-admin", recorded_at: "2026-12-15T10:00:00+00:00", superseded_by: null, replaced_because: null },
  ] },
};

export const FILES_SAMPLE = {
  as_of: "2026-12-28T10:00:00Z", lines_not_read: 0,
  files: [
    { digest: digest("c"), kind: "signatures", name: "signatures_v7.json", file_name: "update.json", state: "admitted", size_bytes: 7210, looks_like: "a JSON object", trust: "unknown", handed_in: { by: "sample-operator", at: "2026-12-20T09:00:00Z", from: "sample-supplier" }, looked_at: ["Its digest is the one the supplier published", "It holds nothing that runs"], not_looked_at: ["Whether its patterns find what they say"], last: { state: "admitted", at: "2026-12-20T11:00:00Z", by: "sample-admin", why: "checked against the supplier's page" }, uses: { read: { may: true, why_not: null, admitted_by: "sample-admin", at: "2026-12-20T11:00:00Z", why: "checked against the supplier's page", until: "2027-03-20T00:00:00Z" }, analyzed: NOT, run: NOT } },
    { digest: digest("d"), kind: "package", name: "report-helper-1.4.tar.gz", file_name: null, state: "quarantined", size_bytes: 48210, looks_like: "a compressed file", trust: "unknown", handed_in: { by: "sample-operator", at: "2026-12-27T15:00:00Z", from: "a download page" }, looked_at: [], not_looked_at: ["What it runs when it is installed", "Who signed it"], last: { state: "quarantined", at: "2026-12-27T15:01:00Z", by: "sample-operator", why: "nobody knows who made it" }, uses: { read: NOT, analyzed: NOT, run: NOT } },
    { digest: digest("e"), kind: "dataset", name: "helpdesk-2025.jsonl", file_name: null, state: "admitted", size_bytes: null, looks_like: null, trust: "unknown", handed_in: { by: "nobody wrote down who handed this in", at: null, from: null }, looked_at: [], not_looked_at: ["nobody wrote down what was looked at"], last: { state: "admitted", at: "2026-06-01T09:00:00Z", by: "sample-admin", why: "one comparison" }, uses: { read: NOT, analyzed: { may: false, why_not: "its end has come", admitted_by: "sample-admin", at: "2026-06-01T09:00:00Z", why: "one comparison", until: "2026-12-01T00:00:00Z" }, run: NOT } },
  ],
  in_use: [{ name: "sample_model", digest: digest("f"), in_use: true, basis: "shipped with this source", why_not: null }],
};

export const VISITORS_SAMPLE = {
  on: true, because: "", everybody_else: "Everybody else keeps the limit that holds for each address.",
  assistants: [
    { name: "ShopHelper", says: "ShopHelper/", networks: ["192.0.2.0/28"], published_at: "https://shophelper.example/networks", signature: true, requests: 60, seconds: 60, until: "2027-03-01T00:00:00+00:00", by_name: "sample-admin", because: "Customers order through it", at: "2026-12-01T09:00:00+00:00", state: "in force" },
    { name: "TripPlanner", says: "TripPlanner/", networks: ["198.51.100.0/28"], published_at: "https://tripplanner.example/networks", signature: false, requests: 20, seconds: 60, until: "2026-12-01T00:00:00+00:00", by_name: "sample-admin", because: "A trial of three months", at: "2026-09-01T09:00:00+00:00", state: "ended" },
  ],
};
