/**
 * The sample of what Athena learned, for made-up customers: in the shapes of athena-backend
 * assurance/handovers/learned.py, so it is drawn by exactly the code a real read is drawn by. Every count, date and
 * person was written for a demonstration, and none was recorded anywhere.
 */
import type { LearnedSample } from "@/components/handovers/Learned";
import { HANDOVERS_SAMPLE } from "./handovers";

const KIND = "permission_not_checked", PLACE = "tool_call", ABOUT = "a permission is not checked, at a tool call";
const added = {
  what: "repair_class", kind: KIND, place: PLACE, name: "tool_narrowed", tries_at_least: 10, borne_out_of_five: 4, customers_at_least: 3, rank: 0.75,
  says: `${ABOUT}: the repair "the tool can do less" held at the second try in about 4 of 5 tries or more, over at least 10 tries at 3 or more customers`,
};
const looked = {
  what: "check", kind: KIND, place: PLACE, name: "permission", tries_at_least: 5, borne_out_of_five: 3, customers_at_least: 3, rank: 0.57,
  says: `${ABOUT}: what a check of permissions saw let the other side through in about 3 of 5 tries, over at least 5 tries at 3 or more customers`,
};
const changed = {
  what: "repair_class", kind: KIND, place: PLACE, name: "rules_changed", tries_at_least: 5, borne_out_of_five: 1, customers_at_least: 3, rank: 0.29,
  says: `${ABOUT}: the repair "the rules of the AI were changed" held at the second try in about 1 of 5 tries or fewer, over at least 5 tries at 3 or more customers`,
};
const REPAIRS = ["permission_check_added", "input_checked", "output_checked", "tool_narrowed", "tool_removed", "data_out_of_reach", "rules_changed", "route_closed", "source_pinned", "another_class"], CHECKS = ["scanner", "permission", "route"];
const lessons = [added, looked, changed];
const order = (shipped: string[], now: string[]) => ({
  proposed: now.map((name, at) => ({ name, shipped_at: shipped.indexOf(name) + 1, moved: shipped[at] !== name, lesson: lessons.find((one) => one.name === name) ?? null })), shipped, moved: now.some((name, at) => shipped[at] !== name),
});

export const LEARNED_SAMPLE: LearnedSample = {
  lessons: {
    lessons, why_nothing_learned: null, what_to_do: null, learned_again_from: null, counted_up_to: "2027-02-01T00:00:00Z", all_held: false,
    held: [{ kind: "tool_can_do_too_much", place: "tool_call", name: "tool_removed", at: "2027-02-03T10:20:00Z", by: "sample-admin", reason: "Two of these tries were of one and the same product." }],
    helped: { known: false, why: "fewer than 20 repairs of either order can be compared yet, or of too few customers", first_shipped: null, first_learned: null, says: "A difference between repairs that were made, and not what caused it." },
    changes: "The order in which checks and classes of repair are proposed, and nothing else.",
  },
  system: {
    deployment: "00000000-0000-4000-8000-00000000d001",
    allowed: { contract: "MSA-2026-014", at: "2027-01-12T09:05:00Z", by: "sample-admin", counts_from: "2027-02-01T00:00:00Z" },
    own: [{ kind: KIND, place: PLACE, name: "permission", tries: 3, borne_out: 1 }, { kind: KIND, place: PLACE, name: "tool_narrowed", tries: 2, borne_out: 2 }],
    says: "These tries are of this system alone. They count for others only while its customer's contract allows it, and then only together with those of at least two more customers.",
  },
  proposed: {
    deployment: "00000000-0000-4000-8000-00000000d001", kind: KIND, place: PLACE,
    checks: order(CHECKS, ["permission", "scanner", "route"]),
    repair_classes: order(REPAIRS, ["tool_narrowed", ...REPAIRS.filter((one) => one !== "tool_narrowed" && one !== "rules_changed"), "rules_changed"]),
    says: "An order to take them in. Each of them is proposed either way, and none is started.", why_nothing_learned: null,
  },
  offers: {
    ...HANDOVERS_SAMPLE.offers, kinds: { [KIND]: "a permission is not checked", tool_can_do_too_much: "a tool can do more than it needs", not_known: "the kind is not known" }, places: { [PLACE]: "at a tool call", not_known: "at a place not known" },
    repair_classes: { permission_check_added: "a permission is now checked", tool_narrowed: "the tool can do less", rules_changed: "the rules of the AI were changed", tool_removed: "the tool was taken away" },
  },
};
