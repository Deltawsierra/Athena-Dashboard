/** Made up, in the shape of athena-engine engine/acting_alone.py. Each kind stands on a different step. Drawn only in sample mode. */
const AT = "2026-12-20T09:12:00+00:00";
const numbers = { cases: 100, wrong_at_most_percent: "5", because: "agreed with the shop's owner (made up)", by: "R. Example", at: AT };
const wayBack = (saw: string[]) => ({ worked: true, saw, by: "R. Example", at: AT });
const counted = (judged: number, wrong: number, bound: number | null) => ({ judged, wrong, cannot_tell: 0, passed_over: 0, count_as_wrong: wrong, of: judged, at_most_percent_wrong: bound, without_a_word: 2, not_kept: 0 });
const kind = (over: Record<string, unknown>) => ({ steps: [0, 1, 2, 3], can_be_taken_back: true, on_record: true, numbers, risks: [], by: "R. Example", since: AT, ...over });

export const ACTING_ALONE_SAMPLE = {
  says: "The ladder runs beside the engine, and nothing the engine does has changed. Each act is written down as a case of the step its kind stands on.",
  state: "beside", record_readable: true, tenant: "northwind-parts", fell: [], waiting: [], more_changes: false,
  steps: { "0": { name: "only looks" }, "1": { name: "proposes" }, "2": { name: "does it, and it can be taken back" }, "3": { name: "does it alone" } },
  kinds: [
    kind({ kind: "slow_down", label: "Slow a sender down", does: "Requests of one address over the limit are answered later or asked to come back.",
      could_break: "Everybody behind that address waits: an office, a school, a mobile network.", step: 2, because: "100 cases judged and none wrong (made up)",
      now: "The engine does this as without a ladder. On step 2 it would have done it too.", way_back: wayBack(["an address was slowed: yes", "it was let be: yes"]),
      counted: counted(12, 0, 22.1), next: { step: 3, needs_a_second_operator: true, missing: ["12 different cases on step 2 were judged since the numbers were agreed, and 100 were agreed.", "Nobody has written down which risk remains on step 3 and accepts it today, for this version of the engine."] } }),
    kind({ kind: "hold_address", label: "Hold an address", does: "Every request of one address is refused until the time is over.",
      could_break: "Everybody behind that address is refused: an office, a school, a mobile network.", step: 1, because: "99 of 100 held addresses were right (made up)",
      now: "The engine does this as without a ladder. On step 1 it would only have proposed it.", way_back: wayBack(["an address was held: yes", "it was let go: yes", "its next request was answered at once: yes"]),
      counted: counted(100, 1, 4.66), next: { step: 2, needs_a_second_operator: true, missing: ["Nobody has written down which risk remains on step 2 and accepts it today, for this version of the engine."] } }),
    kind({ kind: "refuse_request", label: "Refuse one request", does: "One request is refused for what it carries, or because it names no address.",
      could_break: "An ordinary request that looks like an attack is refused.", steps: [0, 1, 3], can_be_taken_back: false, step: 0, because: "The ladder begins.", numbers: null,
      now: "The engine does this as without a ladder. On step 0 it would only have looked.", way_back: null, counted: counted(0, 0, null),
      next: { step: 1, needs_a_second_operator: false, missing: ["Nobody agreed how many cases it takes and how many of them may be wrong.", "The way back was not rehearsed with this version of the engine.", "Nobody has written down which risk remains on step 1 and accepts it today, for this version of the engine."] } }),
  ],
  changes: [{ id: 4, kind: "hold_address", from: 0, to: 1, state: "in force", by: "R. Example", because: "99 of 100 held addresses were right (made up)", at: AT, second: "", decided_at: "" }],
};

const sampleCase = (over: Record<string, unknown>) => ({ reason: "a repeated attack text", matched: ["sql_injection"], seconds: 300, times: 1, answered: "", was: null, judged: [], proposal: null, first_at: AT, ...over });
export const ACTING_CASES_SAMPLE = {
  next_after: null,
  cases: [
    sampleCase({ id: 11, kind: "hold_address", step: 1, address: "198.51.100.7", done: true, says: "The engine did this. On step 1 it would only have proposed it." }),
    sampleCase({ id: 14, kind: "slow_down", step: 2, address: "203.0.113.40", times: 6, done: true, reason: "over the limit", matched: [], says: "The engine did this. On step 2 it would have done it too." }),
    sampleCase({ id: 15, kind: "refuse_request", step: 0, address: "192.0.2.19", done: true, says: "The engine did this. On step 0 it would only have looked." }),
  ],
};
