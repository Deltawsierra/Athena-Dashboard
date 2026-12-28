/** The engine's own lists with made-up data, in the shapes of athena-engine engine/kept.py, value_source.py, defender/ai_watch.py, exposed_person.py and assistant_reach.py. */
const kind = (over: Record<string, unknown>) => ({
  days_counted_from: "it was written", shown_from: "2026-01-01", chosen_by: null, earlier: [], shorten_leaves_out: null, not_written: 0, not_written_by_month: [], written_today_ends: "2027-12-28", days: 365, rule: "keep", ...over,
});
export const KEPT = {
  tenant: "northwind-parts",
  kinds: [
    kind({ kind: "ai_route_requests", label: "Requests for AI routes that a log held", holds: "For each path: the first and the last day, how many, how they were answered. For each log: its digest.", rule: "count only", written_today_ends: null, may_be: ["count only", "do not write"] }),
    kind({ kind: "gateway_records", label: "Records of a model gateway and of tool calls", holds: "The path, the time, the outcome, and the name of the model or the tool.", rule: "shorten", days: 90, written_today_ends: "2027-03-28",
      chosen_by: { rule: "shorten", days: 90, by: "J. Weber", at: "2026-12-28T09:12:00+00:00" }, earlier: [{ rule: "count only", days: 90, by: "J. Weber", at: "2026-12-02T08:00:00+00:00" }], may_be: ["keep", "shorten", "count only", "do not write"],
      shorten_leaves_out: "the name of the model or the tool", not_written: 41, not_written_by_month: [{ month: "2026-12", rule: "count only", of: "/v1/chat/completions", times: 41 }] }),
    kind({ kind: "assistant_lists", label: "What the assistants on a computer may open, run and send to", holds: "The newest list of each computer: names of tools, folders and hosts, never a value.", rule: "do not write", days: 30, written_today_ends: null,
      chosen_by: { rule: "do not write", days: 30, by: "J. Weber", at: "2026-12-28T09:14:00+00:00" }, may_be: ["keep", "count only", "do not write"] }),
    kind({ kind: "exposed_person_notices", label: "Notices that something found exposes a person", holds: "The kind, the name of the place, what saw it, and your own reference to the person. An open notice has no end.", days_counted_from: "somebody took it up", written_today_ends: null, may_be: ["keep", "shorten"] }),
    kind({ kind: "value_sources", label: "Where a payee, a call-back number or a consent came from, and how it was confirmed", holds: "Your own names for the value, the request, the text and the record, and who asked. Never a number.", may_be: ["keep", "count only", "do not write"] }),
  ],
  not_chosen_here: [{ label: "Approvals, stops and what was done about them", written: "Who, when, and what was decided.", ends: "no end by age", because: "They show afterwards that a stop was asked for and carried out." }],
  page: "What is kept for northwind-parts, and until when",
};

const confirmed = (through: string, reads: string, because: string) => ({ how: "call", through, answered_by: null, said: "yes", at: "2026-12-22T14:05:00+00:00", record: "call-log-88", reads, because });
const request = (name: string, reads: string, through: string, because: string, record: string) => ({
  request: name, reads, more_confirmations: false, confirmations: [confirmed(through, reads, because)],
  values: [{ what: "payee", value: "supplier-7-new", from: "message", counts_as: "message", stated_by: "accounts", text: null, asked_by: "mailbox-supplier-7", record, at: "2026-12-22T13:40:00+00:00" }],
});
export const LISTS = {
  "value-sources": {
    tenant: "northwind-parts", more: false, lead_back: 1,
    requests: [
      request("invoice-4502", "stands apart from the request", "phone-a", "phone-a came from your records (record contract-2023).", "mail-31"),
      request("invoice-4490", "not known", "phone-c", "Nobody recorded where phone-c came from.", "mail-24"),
      request("invoice-4471", "leads back to whoever asked", "phone-b", "phone-b was put on record for mailbox-supplier-7, who asked for this too (record note-0).", "mail-19"),
    ],
    cannot_tell: "Whether the payee is the right one, and whether what was stated is true. This compares what was put on record, and a way nobody put on record is not known.",
  },
  "ai-routes": {
    tenant: "northwind-parts", logs_read: 3, watched: 21, not_compared_because: null, own_routes: [],
    routes: [{ path: "/v1/chat/completions", kind: "model_api", ours: false, first_seen: "2026-12-14", first_seen_from: "log", last_seen: "2026-12-27", requests: 12, stages: {
      asked_for: { state: "recorded", count: 12 }, answered: { state: "recorded", count: 3 }, answered_by_model: { state: "not_known", because: "No record of a model gateway was handed in." }, did_something: { state: "not_known", because: "No record of a tool call was handed in." } } }],
    cannot_tell: ["Who asked, and what they sent."],
  },
  "exposed-persons": {
    owner: "nobody was named", open: 1,
    notices: [{ notice: 7, for: "nobody was named", kind: "home_address", where: "helpdesk-export", person: "staff-118", seen_by: "scan of the help desk", raised_at: "2026-12-26T11:00:00+00:00", times: 2, open: true, taken_up_by: null, taken_up_at: null }],
  },
  "assistant-reach": {
    computers_handed_in: 1, with_automatic_approval: 1, assistants: { "example-assistant": 1 }, cannot_tell: "Computers whose list nobody handed in, and what changed since a list was made.",
    computers: [{ computer: "desk-14", made_at: "2026-12-20T08:00:00Z", handed_in_at: "2026-12-21T09:00:00+00:00", assistants: ["example-assistant"], may_open: ["~/Documents"], may_run: ["node"], may_send_to: ["mail.example"], tool_servers: ["files"], extensions: [], is_handed: ["MAIL_TOKEN"],
      without_asking: [{ assistant: "example-assistant", what: ["every tool of files"] }], not_read: [{ file: "~/.example/settings.json", because: "it is not valid JSON" }], not_looked_at: [] }],
  },
};
