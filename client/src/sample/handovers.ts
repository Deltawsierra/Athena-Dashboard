/**
 * The sample of what Athena and Achilles hand each other, for a made-up system: in the shapes of athena-backend
 * assurance/handovers/views.py, so it is drawn by exactly the code a real read is drawn by. Every person, date, digest
 * and answer was written for a demonstration; none was recorded anywhere, and no attack is named.
 */
import type { HandoversSample } from "@/components/handovers/Handovers";

const id = (n: number) => `00000000-0000-4000-8000-0000000a00${String(n).padStart(2, "0")}`, digest = (n: number) => `sha256:${String(n).padStart(2, "0").repeat(32)}`;
const PAIR = "00000000-0000-4000-8000-00000000e001", SYSTEM = "claims helper", FINDING = "00000000-0000-4000-8000-00000000f000";
const CLOSES = "Closed here closes no finding: that stays with the closing gate and an administrator.";
const HOW = "Nothing was started. Look for the way in as you always do: a scan runs only within an engagement that covers the system. A repair begins with its plan, on the page of repairs. This handover allows neither, and closes no finding.";
const OWN_CHECK = { code: "own_check", says: "the checking service's own check of the repair, held" }, SECOND_TRY = { code: "second_try", says: "a try of the trying service that did not get through" };
const MAY = { hand_over: false, take_back: false, take_on: false, not_for_us: false, answer: false, answer_with_work: false };
const yes = (at: string, name: string | null, by = 1) => ({ at, by, role: "analyst", name });

const of = (n: number, more: Record<string, unknown>) => ({
  handover: id(n), pair: PAIR, system: SYSTEM, side: "checking", opened_by: "checking", severity: "high", strength: "seen", closed_before: false, same_system: "same_system", whole: true,
  yes: null, fetched: null, finding: FINDING, missing: [OWN_CHECK, SECOND_TRY], may: MAY, ...more,
});
const document = (n: number, more: Record<string, unknown>) => ({
  document: digest(n), row: n, round: 0, answers: null, signature: "holds", came_at: null, fetched: null, taken_back: null, taken_on: null, not_for_us: null, result: null, case_of_our_library: null, plan_here: null, ...more,
});
const ours = (n: number, at: string, fetched: string | null, more: Record<string, unknown>) => document(n, { from: "checking", written_at: at, yes: yes(at, "sample-analyst"), fetched: fetched === null ? null : { at: fetched, by: null }, ...more });
const theirs = (n: number, at: string, came: string, more: Record<string, unknown>) => document(n, { from: "trying", written_at: at, yes: yes(at, null, 7), came_at: came, ...more });

const TOOL = "Achilles got through on 11 January 2026, 14:20 UTC: a tool can do more than it needs, at a tool call. 1 of 6 cases got through, and 0 could not tell.";
const SEEN = "Athena saw a weak spot on 4 January 2026, 09:12 UTC: a permission is not checked, at a tool call.", TRIED = "Achilles tried on 5 January 2026, 15:30 UTC and got through: a permission is not checked, at a tool call.";
const CHECKED = "Athena looked on 8 January 2026, 10:05 UTC: the way in was found; a repair is in place; the service's own check held.", HELD = "Achilles tried on 11 January 2026, 09:40 UTC and did not get through: a permission is not checked, at a tool call.";
const DATA = "Athena saw a weak spot on 11 January 2026, 16:02 UTC: data is within reach that the task does not need, in a document.";
const ROUTE = "Achilles got through on 6 January 2026, 12:10 UTC: a route is open, at a route. 2 of 5 cases got through, and 0 could not tell.", ROUTE_CHECKED = "Athena looked on 10 January 2026, 08:30 UTC: the way in was found; a repair is in place; the service's own check held.";
const RUN = "Athena saw a weak spot on 9 January 2026, 13:45 UTC: what the AI writes is run, on a page.";

const tool = of(1, { opened_by: "trying", kind: "tool_can_do_too_much", place: "tool_call", strength: null, finding: null, opened: TOOL, newest: TOOL, state: "waiting", last_at: "2026-01-11T14:41:00Z", may: { ...MAY, take_on: true, not_for_us: true, answer: true } });
const route = of(2, { opened_by: "trying", kind: "route_open", place: "route", severity: "medium", strength: null, opened: ROUTE, newest: ROUTE_CHECKED, state: "answered", last_at: "2026-01-10T09:00:00Z", missing: [SECOND_TRY], yes: yes("2026-01-10T08:50:00Z", "sample-analyst"), fetched: { at: "2026-01-10T08:55:00Z", by: null }, may: { ...MAY, answer: true, answer_with_work: true } });
const data = of(3, { kind: "data_in_reach", place: "document", opened: DATA, newest: DATA, state: "draft", missing: null, last_at: "2026-01-11T16:05:00Z", may: { ...MAY, hand_over: true } });
const run = of(4, { kind: "output_is_run", place: "page", severity: "critical", opened: RUN, newest: RUN, state: "ready", missing: null, last_at: "2026-01-12T08:50:00Z", yes: yes("2026-01-12T08:50:00Z", "sample-analyst"), may: { ...MAY, take_back: true } });
const LETTER = "Achilles got through on 7 January 2026, 11:05 UTC: text from outside reaches the AI as an instruction, in a document. 1 of 4 cases got through, and 0 could not tell.";
const LETTER_CHECKED = "Athena looked on 9 January 2026, 14:20 UTC: the way in was found; a repair is in place; the service's own check held.", LETTER_AGAIN = "Achilles tried on 11 January 2026, 11:30 UTC and got through: text from outside reaches the AI as an instruction, in a document.";
const views = { ours: { document: digest(62), says: LETTER_CHECKED }, theirs: { document: digest(63), says: LETTER_AGAIN }, settles: "check_again_then_try_again", settles_says: "that Athena checks the repair again, by the case with which Achilles got through, and a new try by Achilles after it" };
const letter = of(6, { opened_by: "trying", kind: "outside_text_reaches_the_ai", place: "document", strength: null, opened: LETTER, newest: LETTER_AGAIN, state: "answered", last_at: "2026-01-11T11:50:00Z", missing: [SECOND_TRY], two_views: views, yes: yes("2026-01-09T14:40:00Z", "sample-analyst"), fetched: { at: "2026-01-09T14:45:00Z", by: null }, may: { ...MAY, take_on: true, not_for_us: true, answer: true } });
const closed = of(5, { kind: "permission_not_checked", place: "tool_call", opened: SEEN, newest: HELD, state: "closed", missing: [], last_at: "2026-01-11T10:00:00Z", yes: yes("2026-01-10T09:15:00Z", "sample-analyst"), fetched: { at: "2026-01-10T09:20:00Z", by: null } });

const whole = (one: Record<string, unknown>, more: Record<string, unknown>) => ({ deployment: null, stopped: false, why_nothing_goes: null, thread: { ...one, draft: null, how_to_start: null, tasks: [], closes: CLOSES, original: null, ...more } });
const taken = (at: string) => ({ at, by: "sample-analyst" });
const task = (planned: boolean) => [{ task: "look_for_the_way_in", says: "look for the way in, and name the finding", done: true }, { task: "repair_plan", says: "record the plan of the repair of that finding", done: planned }];
const result = (scan: string, n: number) => ({ digest: digest(n), scan, kept_here: true });

const DATA_WORDS = [
  DATA, "What: a weak spot was seen", `Thread: ${id(3)}`, "Round: 0", `Pair: ${PAIR}`, "From: Athena", "Written: nothing given", "Answers the document: nothing given", "Kind: data is within reach that the task does not need", "Where: in a document",
  "Yes: nothing given", "Seen by: a scanner", `Finding: ${FINDING}`, "Severity: high", "Seen at: 11 January 2026, 16:02 UTC", "How sure: it was seen", `Digest of the evidence: ${digest(31)}`, `Keyed digest of the host: hmac-${digest(32)}`,
];
export const HANDOVERS_SAMPLE: HandoversSample = {
  now: "2026-01-12T09:00:00Z",
  list: {
    deployment: null, side: "checking", names: { checking: "Athena", trying: "Achilles" }, stopped: false, why_nothing_goes: null, before: null, refused: [], threads: [data, run, tool, letter, closed, route],
    pairs: [{ pair: PAIR, system: SYSTEM, usable: true, why: null, original: null, read_at: "2026-01-12T08:56:00Z", tried_at: "2026-01-12T08:56:00Z", why_not_read: null }],
  },
  through: [id(1), id(2), id(6)],
  threads: {
    [id(1)]: whole(tool, { documents: [theirs(11, "2026-01-11T14:36:00Z", "2026-01-11T14:41:00Z", { what: "got_through", sentence: TOOL, result: result("s-514", 91), case_of_our_library: false })] }),
    [id(2)]: whole(route, { tasks: task(true), how_to_start: HOW, documents: [
      theirs(21, "2026-01-06T12:30:00Z", "2026-01-06T12:35:00Z", { what: "got_through", sentence: ROUTE, taken_on: taken("2026-01-06T13:10:00Z"), result: result("s-503", 92), case_of_our_library: false }),
      ours(22, "2026-01-10T08:50:00Z", "2026-01-10T08:55:00Z", { what: "checked", round: 1, answers: digest(21), sentence: ROUTE_CHECKED }),
    ] }),
    [id(3)]: whole(data, { documents: [], draft: { draft: 31, what: "weak_spot", round: 0, sentence: DATA, made_at: "2026-01-11T16:05:00Z", made_by: null } }),
    [id(4)]: whole(run, { documents: [ours(41, "2026-01-12T08:50:00Z", null, { what: "weak_spot", sentence: RUN })] }),
    [id(6)]: whole(letter, { tasks: task(true), how_to_start: HOW, documents: [
      theirs(61, "2026-01-07T11:20:00Z", "2026-01-07T11:25:00Z", { what: "got_through", sentence: LETTER, taken_on: taken("2026-01-07T12:00:00Z"), result: result("s-505", 97), case_of_our_library: false }),
      ours(62, "2026-01-09T14:40:00Z", "2026-01-09T14:45:00Z", { what: "checked", round: 1, answers: digest(61), sentence: LETTER_CHECKED }),
      theirs(63, "2026-01-11T11:45:00Z", "2026-01-11T11:50:00Z", { what: "tried", round: 2, answers: digest(62), sentence: LETTER_AGAIN, result: result("s-515", 98) }),
    ] }),
    [id(5)]: whole(closed, { documents: [
      ours(51, "2026-01-04T09:20:00Z", "2026-01-04T09:25:00Z", { what: "weak_spot", sentence: SEEN }),
      theirs(52, "2026-01-05T16:00:00Z", "2026-01-05T16:05:00Z", { what: "tried", round: 1, answers: digest(51), sentence: TRIED, taken_on: taken("2026-01-05T16:30:00Z"), result: result("s-501", 93) }),
      ours(53, "2026-01-08T10:20:00Z", null, { what: "checked", round: 2, answers: digest(52), sentence: CHECKED }),
      ours(54, "2026-01-10T09:15:00Z", "2026-01-10T09:20:00Z", { what: "checked", round: 2, answers: digest(52), sentence: CHECKED }),
      theirs(55, "2026-01-11T09:55:00Z", "2026-01-11T10:00:00Z", { what: "tried", round: 3, answers: digest(54), sentence: HELD, result: result("s-517", 94), plan_here: { same: true, why: null } }),
    ] }),
  },
  words: {
    [`draft of ${id(3)}`]: {
      deployment: null, handover: id(3), draft: 31, document: null, words: DATA_WORDS,
      rests_on: { finding: FINDING, usable: true, words: ["The finding on this service's own record: The example agent can open every claim's papers. It reads: Open", CLOSES] },
      as_it_stands: { schema: "mythos.handover/1", what: "weak_spot", ref: FINDING },
    },
    [digest(55)]: { words: [
      HELD, "What: the weak spot was tried", `Thread: ${id(5)}`, "Round: 3", `Pair: ${PAIR}`, "From: Achilles", "Written: 11 January 2026, 09:55 UTC", `Answers the document: ${digest(54)}`, "Kind: a permission is not checked", "Where: at a tool call",
      "Yes: an analyst, person 7, 11 January 2026, 09:55 UTC", "Came to: did not get through", "Why not tried: nothing given", "Case example_family.case_05: did not get through", "Tried at: 11 January 2026, 09:40 UTC", "Scan: s-517",
      `Digest of the signed result: ${digest(94)}`, `Repeats the result: ${digest(93)}`, `Digest of the plan: ${digest(95)}`, `Digest of the repair run: ${digest(96)}`, "Ordinary tasks done: 1", "Ordinary tasks failed: 0", "Ordinary tasks not tried: 0",
    ] },
  },
  offers: {
    deployment: null, pairs: [{ pair: PAIR, system: SYSTEM }], finding_count: 1, truncated: false,
    findings: [{ finding: "00000000-0000-4000-8000-00000000f003", title: "The example agent follows a note in a letter", severity: "medium", strength: "likely", source: "scanner", kind: "outside_text_reaches_the_ai", place: "document", last_seen: "2026-01-11T07:00:00Z", pairs: [PAIR], in_a_thread: false }],
    kinds: { outside_text_reaches_the_ai: "text from outside reaches the AI as an instruction", not_known: "not known" }, places: { document: "in a document", not_known: "not known" },
    way_in: { found: "the way in was found", not_found: "the way in was not found", could_not_tell: "the way in could not be told" }, repair_classes: { permission_check_added: "a permission is now checked" },
    why_not_tried: { not_the_same_system: "it is not the same system", seen_already: "it was handed over before", decided_against: "a person decided against it" },
  },
};
