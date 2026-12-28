/**
 * Made-up answers of Athena-Backend's records that people act on, in the shapes its own code
 * serves them in: assurance/records (sheets.py, people.py, copy_tables.py, failure_cards.py,
 * equipment.py with devices.py) and assurance/advisories/watch.py. Written by hand from that
 * code, not recorded from it. Every name, number and digest is invented.
 */
export const DEPLOYMENT = "0a0a0a0a-0000-4000-8000-00000000000a";
const id = (kind: string, n: number) => `${kind.repeat(8)}-0000-4000-8000-${String(n).padStart(12, "0")}`;
const digest = (n: number) => `sha256:${String(n).padStart(64, "0")}`;
const recorded = (n: number) => ({ recorded_at: `2026-12-${String(n).padStart(2, "0")}T09:15:00+00:00`, recorded_by: "user:3" });
const paged = (returned: number) => ({ returned, truncated: false, page_size: 20, offset: 0 });

/* ---- promised fixes ---- */
const look = (n: number, over: object) => ({
  uuid: id("b", n), looked_on: "2026-12-14", found: "not_out", saw: "The release page still shows 4.1", where: "https://vendor.example/releases", where_digest: null,
  new_date: null, said_by: null, look_again_on: "2026-12-21", ...recorded(14), ...over,
});
const promise = (n: number, over: Record<string, unknown>, stands: object) => ({
  uuid: id("a", n), product_id: "example-gateway", advisory_id: "CVE-2026-0101", finding: null, said_by: "R. Muster", said_by_role: "support, Example Gateway",
  said_where: "ticket 4711 in their portal", said_where_digest: null, said_on: "2026-11-20", words: "We will ship the fix by mid December.", promised_for: "2026-12-15",
  supersedes: null, ...recorded(1), looks: [], look_count: 0, ...over,
  stands: { state: "waiting", first_date: "2026-12-15", present_date: "2026-12-15", moved: 0, look_again_on: "2026-12-21", last_looked_on: null, days_overdue: null, nobody_looked_since: null, list_day: null, ...stands },
});
export const PROMISES = {
  deployment: DEPLOYMENT, as_of: "2026-12-28",
  counts: { overdue: 1, look_now: 1, out_not_installed: 1, out_not_known_here: 0, no_date_promised: 0, waiting: 1, withdrawn: 0, installed: 1 },
  promises: [
    promise(1, { looks: [look(1, {})], look_count: 5 }, { state: "overdue", last_looked_on: "2026-12-14", days_overdue: 13, nobody_looked_since: true }),
    promise(2, { product_id: "example-model-server", advisory_id: null, said_by: "J. Beispiel", said_by_role: null, words: "Expect it in the first quarter.", promised_for: "2027-03-31" },
      { state: "look_now", first_date: "2027-03-31", present_date: "2027-03-31", look_again_on: "2026-12-28" }),
    promise(3, { product_id: "example-parser", looks: [look(3, { found: "out", saw: "3.2 lists the fix", look_again_on: null })], look_count: 1 }, { state: "out_not_installed", look_again_on: null, last_looked_on: "2026-12-14", list_day: "2026-12-20" }),
    promise(4, { product_id: "example-queue", promised_for: "2027-01-20" }, { first_date: "2027-01-20", present_date: "2027-01-31", moved: 1, look_again_on: "2027-01-10" }),
    promise(5, { product_id: "example-cache", looks: [look(5, { found: "out", saw: "2.8 is there, and its notes name the fix", look_again_on: null })], look_count: 1 }, { state: "installed", look_again_on: null, last_looked_on: "2026-12-14", list_day: "2026-12-22" }),
  ],
  promise_count: 5, ...paged(5),
};
export const LOOKS = { promise: PROMISES.promises[0], in_force: true, looks: [look(1, {}), look(6, { found: "could_not_look", saw: "The portal was down", where: null })], look_count: 5, ...paged(5) };

/* ---- what copies hold ---- */
const COPY_NAMES: Array<[string, string]> = [["Support ticket export", "first-line support"], ["Search index", "every employee"], ["Nightly backup", "the operations team"], ["Billing report", "accounting"]];
const cell = (at: number, over: object) => ({ copy: COPY_NAMES[at][0], reader: COPY_NAMES[at][1], rule: "hidden", reads: "as the rule says", ...over });
const table = (readable = true) => ({
  uuid: id("c", 1), readable, build: readable ? "2026.12.3" : null, collected_on: readable ? "2026-12-22" : null,
  counts: readable ? { fields: 2, fields_seen_planted: 2, copies_listed: 4, copies_read: 3, copies_that_broke_a_rule: 1 } : null,
  basis: readable ? "reported" : null, rests_on: readable ? "written by a tool that searched the copies collected, posted by an administrator, and signed by nobody" : "this table cannot be read: it is not as it was recorded",
  content_digest: digest(41), ...recorded(22),
});
const row = (at: number, over: object) => ({ copy: COPY_NAMES[at][0], reader: COPY_NAMES[at][1], read: true, why_not_read: [], holds_more_of: [], not_judged_for: [], ...over });
export const COPIES = {
  deployment: DEPLOYMENT, copy_tables: [table()], copy_table_count: 1, ...paged(1),
  coverage: {
    reported: true, complete: false, table: table(), fields: 2, fields_seen_planted: 2, copies_listed: 4, copies_read: 3, copies_that_broke_a_rule: 1,
    copies: [row(0, {}), row(1, { holds_more_of: ["bank account", "home address"] }), row(2, { read: false, why_not_read: ["backup-0.tar: it is encrypted"], not_judged_for: ["bank account", "home address"] }), row(3, {})],
    fields_not_known: [], no_longer_listed: ["Old wiki"], files_of_no_copy: [], not_looked_for: ["values in pictures"], in_the_decision: false,
    summary: "3 of 4 copies listed were read whole. 1 holds more than a rule gives. 1 named by an earlier table is not listed now. The release decision does not read this.",
  },
};
export const TABLE = {
  ...table(),
  table: {
    format: "achilles.copy-table/1", build: "2026.12.3", collected_on: "2026-12-22", plan_sha256: "0".repeat(64), named_by_no_copy: [], not_looked_for: ["values in pictures"], counts: {}, said: [],
    copies: COPY_NAMES.map(([copy, reader]) => ({ copy, reader, read: true, files: [] })),
    fields: ["bank account", "home address"].map((field) => ({
      field, planted: true, reads: "a copy holds more than the rule gives",
      copies: [cell(0, {}), cell(1, { reads: "holds more than the rule gives", how: "whole", file: "index-0003.json", line: 812 }), cell(2, { reads: "not read", why: "it is encrypted" }), cell(3, {})],
    })),
  },
};

/* ---- devices ---- */
const setting = (over: object) => ({ id: "supply", what: "Supply temperature", secret: false, should_be: "18", unit: "°C", read: "18.0", reads: "as it should be", read_by: "K. Techniker", read_at: "2026-12-20T07:30:00+00:00", how: "read at the panel", because: null, ...over });
const device = (n: number, key: string, name: string, reading: object, over: object = {}) => ({
  uuid: id("d", n), key, name, place: "Server room 2", version: 1, supersedes: null, content_digest: digest(50 + n), fresh_days: 30, ...recorded(10), ...over,
  reading: {
    readable: true, because: null, basis: "This is what a person or a tool of yours handed in. Nothing here asked the device.", settings: [setting({})],
    alarm: { would_sound: "yes", because: null, tests: [{ alarm: "Hall siren", would_sound: "yes", because: null, sounded: "yes", separate: "yes", tested_by: "K. Techniker", tested_at: "2026-12-20T08:00:00+00:00", how: "sensor warmed by hand" }] },
    different: 0, not_known: 0, closed: true, owner: "Facilities", review_by: "2027-01-15", overdue: false, older_reports_not_read: false, ...reading,
  },
});
export const DEVICES = {
  deployment: DEPLOYMENT, basis: "This is what a person or a tool of yours handed in. Nothing here asked the device.",
  devices: [
    device(1, "cooling-1", "Cooling controller 1", {
      settings: [setting({ read: "24", reads: "different" }), setting({ id: "admin-code", what: "Operator code", secret: true, should_be: null, unit: null, read: "as_set" }),
        setting({ id: "fan", what: "Fan stage at night", should_be: "2", unit: null, read: null, reads: "not known", read_by: null, read_at: null, how: null, because: "nobody has read it" })],
      alarm: { would_sound: "no", because: "no alarm that was tested sounds apart from the device", tests: [{ alarm: "Panel buzzer", would_sound: "no", because: "it is part of the device, and would fall silent with it", sounded: "yes", separate: "no", tested_by: "K. Techniker", tested_at: "2026-12-20T08:00:00+00:00", how: "sensor warmed by hand" }] },
      different: 2, not_known: 1, closed: false, review_by: "2026-12-24", overdue: true,
    }),
    device(2, "cooling-2", "Cooling controller 2", {}),
    device(3, "ups-1", "Battery supply 1", { settings: [setting({ id: "low", what: "Shut-down level", should_be: "20", unit: "%", read: "20", reads: "not known", read_at: "2026-10-02T07:30:00+00:00", because: "last seen on 2026-10-02, and the sheet allows 30 days" })], not_known: 1, closed: false }, { place: null }),
  ],
  device_count: 3, ...paged(3),
};
export const REPORTS = {
  deployment: DEPLOYMENT, device: "cooling-1", basis: "This is what a person or a tool of yours handed in. Nothing here asked the device.",
  reports: [
    { uuid: id("e", 1), kind: "reading", at: "2026-12-20T07:30:00+00:00", said: { values: { supply: "24", "admin-code": "as_set" }, hidden: ["admin-code"], read_by: "K. Techniker", how: "read at the panel" }, ...recorded(20) },
    { uuid: id("e", 2), kind: "alarm_test", at: "2026-12-20T08:00:00+00:00", said: { alarm: "Panel buzzer", sounded: "yes", separate: "no", tested_by: "K. Techniker", how: "sensor warmed by hand" }, ...recorded(20) },
  ],
  report_count: 2, ...paged(2),
};

/* ---- failure cards ---- */
const KINDS = {
  authority: "It acted beyond what it was allowed to do.", control: "A control did not hold.", detection: "It happened, and nobody was told.", evidence: "The record of it is missing or cannot be read.",
  availability: "Ordinary work broke.", recovery: "A repair, a stop or a revoke did not take effect.", undetermined: "Nobody has settled what kind of failure this is.",
};
const person = (ref: string, name: string, active = true) => ({ ref, name, active, says: active ? null : "no longer an active account" });
const card = (n: number, over: Record<string, unknown>) => ({
  uuid: id("f", n), revision: 1, supersedes: null, in_force: true, subject: { kind: "finding", ref: id("1", n), named: "Refund agent accepts an order from an e-mail", open: true },
  failure_class: "authority", failure_class_says: KINDS.authority, engineering_owner: person("user:12", "m.wartung"), customer_owner: person("user:15", "s.kunde"),
  trigger: "An instruction hidden in a customer's e-mail.", effect: "A refund is paid that nobody approved.", noticed_by: null,
  tested_by: [{ kind: "evidence", ref: id("2", n), stands: true }], not_recorded: ["noticed_by"], ...recorded(18), ...over,
});
export const CARDS = {
  deployment: DEPLOYMENT, failure_classes: KINDS,
  open_failures: {
    open: 4, findings: 3, chain_outcomes: 1, with_a_card: 2, without_a_card: 2, by_class: { authority: 1, control: 0, detection: 0, evidence: 0, availability: 1, recovery: 0, undetermined: 0 },
    without_a_card_named: [{ kind: "chain_outcome", ref: id("1", 8), named: "Invoice approval" }, { kind: "finding", ref: id("1", 9), named: "Search answers show another tenant's file names" }], without_a_card_not_named: 0,
  },
  failure_cards: [
    card(2, { subject: { kind: "finding", ref: id("1", 2), named: "Order page stalls when the model does not answer", open: true }, failure_class: "availability", failure_class_says: KINDS.availability, customer_owner: person("user:9", "a.frueher", false), trigger: null, effect: "Customers cannot order.", tested_by: [], not_recorded: ["trigger", "noticed_by", "tested_by"] }),
    card(1, {}),
  ],
  failure_card_count: 2, ...paged(2),
};

/* ---- people affected ---- */
const source = (name: string, rows: number, people: number, nobody = 0) => ({ name, sha256: "0".repeat(64), told_apart_by: ["customer_id", "email"], rows, rows_that_name_nobody: nobody, people });
const INCIDENT = id("1", 1);
const count = (n: number, over: object) => ({
  count: id("9", n), finding: INCIDENT, version: n, supersedes: n === 1 ? null : digest(90 + n - 1), content_digest: digest(90 + n), in_force: false, basis: "reported",
  recorded_at: `2026-12-${20 + n}T10:00:00+00:00`, recorded_by_ref: "user:3", state: "incomplete", ...over,
});
export const PEOPLE = {
  deployment: DEPLOYMENT,
  people_counts: [
    count(2, {
      in_force: true, says: "Between 1180 and 1240 people in the 2 sources read. 1 source is missing, so there may be more. 14 rows name nobody and are not in the count.", reason: "The mail system's export came in.",
      document: { schema: "mythos.people-count/1", counted_at: "2026-12-22T09:50:00+00:00", sources: [source("crm", 1300, 1100), source("mail", 420, 390, 14)], missing: [{ name: "call recordings", why: "no export yet" }], doubles: { within_a_source: 216, between_sources: 250, most_rows_of_one_person: 9 }, people: { at_least: 1180, at_most: 1240 } },
      changed: { at_least: 80, at_most: 140, sources_added: ["mail"], sources_gone: [], sources_read_again: [] },
    }),
    count(1, {
      says: "1100 people in the source read. 2 sources are missing, so there may be more.", reason: "", changed: null,
      document: { schema: "mythos.people-count/1", counted_at: "2026-12-21T09:50:00+00:00", sources: [source("crm", 1300, 1100)], missing: [{ name: "mail", why: "asked for" }, { name: "call recordings", why: "no export yet" }], doubles: { within_a_source: 200, between_sources: 0, most_rows_of_one_person: 9 }, people: { at_least: 1100, at_most: 1100 } },
    }),
  ],
  people_count_count: 2, offset: 0, truncated: false,
};

/* ---- suppliers ---- */
const supplierCopy = (over: object) => ({
  id: "tickets", what: "Support tickets", fields: ["name", "email", "order_number"], purpose: "answering tickets", receiver: "their support team", kept: "24 months", key_holder: "supplier",
  export: { name: "tickets-2026-12.csv", sha256: "0".repeat(64), rows: 18230, read_on: "2026-12-10" }, trials: [{ without: ["order_number"], work: "routing a ticket", ran: "yes", on: "2026-12-11" }],
  ran_without: { without: ["order_number"], work: "routing a ticket", ran: "yes", on: "2026-12-11" }, open: [], ...over,
});
export const SUPPLIERS = {
  deployment: DEPLOYMENT,
  supplier_sheets: [{
    uuid: id("7", 1), key: "helpdesk", supplier: "Example Helpdesk Ltd", version: 1, in_force: true, supersedes: null, content_digest: digest(71), ...recorded(12),
    reading: {
      readable: true, because: null, basis: "This is what your administrator recorded. Nobody looked into the supplier's systems for it.", copy_count: 2, field_count: 5, open_count: 4,
      copies: [supplierCopy({}), supplierCopy({ id: "calls", what: "Call recordings", fields: ["phone", "voice"], receiver: null, kept: null, key_holder: null, export: null, trials: [{ without: ["voice"], work: "quality review", ran: "no", on: "2026-12-11" }], ran_without: null, open: ["receiver", "kept", "key_holder", "export"] })],
    },
  }],
  supplier_sheet_count: 1, ...paged(1),
};

const AT = `/api/assurance/deployments/${DEPLOYMENT}`;
export const PROMISE = PROMISES.promises[0].uuid;
/** Each read of the records, as this console's browser asks for it, with what Athena-Backend answers. */
export const ANSWERS: Record<string, unknown> = {
  [`${AT}/fix-promises`]: PROMISES, [`${AT}/fix-promises/${PROMISE}/looks`]: LOOKS, [`${AT}/copy-tables`]: COPIES, [`${AT}/copy-tables/${TABLE.uuid}`]: TABLE,
  [`${AT}/devices`]: DEVICES, [`${AT}/devices/cooling-1/reports`]: REPORTS, [`${AT}/failure-cards`]: CARDS, [`${AT}/people-counts`]: PEOPLE, [`${AT}/supplier-sheets`]: SUPPLIERS,
};
