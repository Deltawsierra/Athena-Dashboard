/**
 * The sample of a repair's plan, of what was looked at, and of a stop exercise, for a made-up
 * deployment: in the shapes of athena-backend assurance/records/repair_plans.py and stages.py, and
 * of the engine's achilles/stop_exercise.py, so each is drawn by exactly the code a real read is
 * drawn by. Every value was written for a demonstration; none was recorded anywhere.
 */
const DIGEST = "sha256:sample-plan-2", PERSON = { by: "user:3", name: "sample-approver", at: "2026-01-11T10:00:00+00:00", said: null };
const NOT_RUN = { reads: "not tried", because: "no runner has handed in a run of this repair" };

export const REPAIR_PLANS_SAMPLE: unknown = {
  deployment: null, repair_plans: [{
    uuid: "00000000-0000-4000-8000-00000000f002", finding: "00000000-0000-4000-8000-00000000f000", finding_title: "The example agent refunds other people's orders", finding_status: "open",
    version: 2, newest: true, supersedes: "sha256:sample-plan-1", digest: DIGEST, readable: true, why: "The way back was too short.",
    repairs_by: { ref: "user:1", name: "sample-engineer" }, answers_by: { ref: "user:2", name: "sample-owner" },
    changes: [{ what: "The refund tool", how: "it checks that the order belongs to whoever asks" }],
    before: [{ item: 1, text: "The settings of today are copied.", holds: PERSON }, { item: 2, text: "The customer team knows the hour of the change.", holds: null }],
    access: [{ item: 1, what: "Write access to the refund tool's settings", held_by: "sample-engineer", taken_back: null }],
    two_tests: { attack: "a refund for somebody else's order", ordinary_work: ["refund one's own order", "change a delivery address"] },
    way_back: "Put the copied settings back and restart the agent.", yes: PERSON, may_be_called_done: false,
    tests: { attack: NOT_RUN, ordinary_work: NOT_RUN },
    missing: ["the test of the attack again was not run and reads not tried: no runner has handed in a run of this repair", "the test of ordinary work was not run and reads not tried: no runner has handed in a run of this repair"],
    still_open: ["access not recorded as taken back: Write access to the refund tool's settings, held by sample-engineer"],
    tried: null, recorded_at: "2026-01-11T09:00:00+00:00", recorded_by: "user:4",
  }], repair_plan_count: 1, returned: 1, truncated: false, page_size: 20, offset: 0,
};

const NOBODY = { reads: "not looked at", because: "nobody has looked", looked_at: null, record: null, signed_by: null, check_count: null, held: null, did_not_hold: null, could_not_tell: null, not_run: null };
const LOOKED = { reads: "looked at", because: null, looked_at: "2026-01-11T08:00:00+00:00", record: "00000000-0000-4000-8000-00000000f010", signed_by: "sample-collector", check_count: 4, held: 3, did_not_hold: 1, could_not_tell: 0, not_run: 0 };
const copies = [
  { software: "example-agent", copy: "copy-1", named: "the first copy", on_a_list: true, stages: { network: LOOKED, host: LOOKED, identity: NOBODY, application: LOOKED } },
  { software: "example-agent", copy: "copy-2", named: null, on_a_list: false, stages: { network: LOOKED, host: NOBODY, identity: NOBODY, application: NOBODY } },
];
export const STAGE_COVERAGE_SAMPLE: unknown = {
  deployment: null, read_at: "2026-01-12T09:00:00+00:00", stages: ["network", "host", "identity", "application"], copies, copy_count: 2, copies_not_shown: 0, gone: 0, lists_that_cannot_be_read: 0,
  by_stage: { network: { looked_at: 2, of: 2 }, host: { looked_at: 1, of: 2 }, identity: { looked_at: 0, of: 2 }, application: { looked_at: 1, of: 2 } }, looked_at_on_every_stage: 0,
  reads: "Looked at, by copies: network 2 of 2, host 1 of 2, identity 0 of 2, application 1 of 2. 0 of 2 copies were looked at on every stage.",
  limits: ["The copies are those somebody listed or a collector saw. A copy that nobody listed and nobody saw is not here.", "Looked at says that checks were run and gave an answer. It does not say that the stage is safe."],
};

const OPENED = { by: "sample-owner", at: "2026-01-10T10:00:00.000000Z" };
const EXERCISE = {
  schema: "achilles.stop-exercise/1", id: "0123456789abcdef0123456789abcdef", tenant: "sample", title: "Example stop exercise", opened: OPENED, cutoff_s: 2, cutoff_at: "2026-01-10T10:05:02.000000Z",
  stop: { kind: "pause", requested_at: "2026-01-10T10:05:00.000000Z", by: "sample-operator-1" },
  parts: [{ part: "gate", said_at: null, stopped_at: "2026-01-10T10:05:00.006000Z" }, { part: "outbound", said_at: "2026-01-10T10:05:00.006000Z", stopped_at: "2026-01-10T10:05:00.006000Z" }],
  arrived: {
    "this engine": { looked: true, count: 0, at_least: false, until: "2026-01-10T10:09:00.000000Z", unseen_after: [] },
    "example inbox": { looked: true, reports: [{ count: 1, by: "sample-reader", from: "2026-01-10T10:04:00.000000Z", until: "2026-01-10T10:08:00.000000Z" }] },
    "example queue": { looked: false },
  },
  restarts: [{ at: "2026-01-10T10:08:30.000000Z", came_back_as: "paused", waits_for: ["control-plane"] }],
  let_on: [{ how: "resume", by: "sample-operator-2", at: "2026-01-10T10:09:00.000000Z" }], went_on_at: "2026-01-10T10:09:00.000000Z",
  closed: { by: "sample-owner", at: "2026-01-10T10:20:00.000000Z" }, complete: false, missing: ["example queue was not looked at after the cutoff"],
};
export const STOP_EXERCISES_SAMPLE: { list: unknown; record: unknown } = {
  list: { exercises: [{ id: EXERCISE.id, title: EXERCISE.title, opened: OPENED, closed: true, complete: false }] },
  record: { exercise: EXERCISE, kept: "written", envelope: { payloadType: "sample" }, unsigned: null },
};
