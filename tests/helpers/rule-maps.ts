/** A rule map as Athena-Backend serves it (assurance/rule_map.py served), about made-up rules. */
export const MAP_ROUTE = "/api/assurance/rule-map";
export const NOTICE = "DRAFT. No lawyer has read this. It names records that could be evidence for a part of a rule. It does not say that anyone meets a rule.";
const DIGEST = `sha256:${"0".repeat(64)}`;

const rule = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id, name, addresses: [`https://rules.example/${id}`], version: "Edition 4", in_force_since: "1 January 2030",
  made_from_reading_of: "2031-03-01", last_read_on: "2031-03-01", read_again_by: "2031-03-31", coming: [],
  state: "draft", why: "As read on 2031-03-01. No lawyer has read these rows.", rows: 1, rows_with_nothing_of_ours: 0, no_evidence: null, ...over,
});
export const part = (rule: string, number: string, over: Record<string, unknown> = {}) => ({
  rule, number, asks: "Keep a list of the doors opened.", nothing_of_ours: false, state: "draft",
  records: [{ what: "The made-up ledger of doors opened.", how_to_get_it: "By API, as JSON." }],
  not_shown: ["Doors opened by hand."], customer_does: "Counts its own doors.", ...over,
});
export const NOTHING = { nothing_of_ours: true, records: [], not_shown: [] };

export const servedMap = (over: Record<string, unknown> = {}) => ({
  switched_on: true, notice: NOTICE, map_version: 3, digest: DIGEST, written_on: "2031-03-01", signed: false,
  rules: [
    rule("door-rule", "The Door Rule", {
      coming: [{ kind: "proposed", of: "this_rule", what: "The doors get numbers.", address: "https://rules.example/n", date: null }],
    }),
    rule("window-rule", "The Window Rule", {
      rows_with_nothing_of_ours: 1, no_evidence: "We hold no record that could be evidence for any part of The Window Rule listed here.",
    }),
  ],
  rows: [part("door-rule", "D 1"), part("window-rule", "W 1", NOTHING)],
  periods: [{ rule: "door-rule", number: "D 1", the_rule_says: "\"for four years\"", we_keep: "No period is set.", state: "draft" }],
  ...over,
});
export { DIGEST, rule };
