import { expect, it } from "vitest";
import type { FindingRepair } from "@shared/repair-and-standing";
import { MOST_RINGS, readLastHours, verifiedRepairs, watchModel, type LastChange } from "@/lib/watch";

/**
 * The rings of the start page (client/src/lib/watch.ts) say what an answer says and no more: a stretch is drawn as
 * watched only where somebody was heard, a gap only where somebody had been expected, a time only where the change is
 * on record, and the olive shoot only where the backend verified the repair.
 */
const NOW = Date.parse("2026-12-29T12:00:00Z"), ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const deployment = (uuid: string, decision: string | null) => ({ uuid, name: uuid, environment: "production", decision });
const today = (deployments: ReturnType<typeof deployment>[], lastChange: (uuid: string) => LastChange, repaired = new Map<string, { times: number; at: string }>()) =>
  watchModel({ deployments, now: NOW, lastHours: null, lastChange, repaired });

it("without a record of who was heard, draws the state from its last change on and dots everywhere else", () => {
  const model = today([deployment("bad", "needs_remediation"), deployment("fine", "ready"), deployment("new", null), deployment("odd", "a_word_from_later")],
    (uuid) => (uuid === "bad" ? { at: ago(5), to: "needs_remediation" } : uuid === "fine" ? { at: ago(72), to: "ready" } : null));
  const of = (uuid: string) => model.rows.find((one) => one.uuid === uuid)!;
  expect(of("bad").stretches).toEqual([{ from: 24, to: 5, kind: "unk", drawn: "dots" }, { from: 5, to: 0, kind: "bad", drawn: "solid" }]);
  for (const uuid of ["fine", "new", "odd"]) expect(of(uuid).stretches, uuid).toEqual([{ from: 24, to: 0, kind: "unk", drawn: "dots" }]);
  expect([of("new").sinceWords, of("odd").kind, of("odd").sinceWords]).toEqual(["never assessed", "unk", "since when is not known"]);
  expect([model.waits, model.waiting.map((one) => one.href)]).toEqual([1, ["/authority/repairs?deployment=bad"]]);
});

it("gives no time to a state its last change did not lead to", () => {
  const [row] = today([deployment("bad", "needs_remediation")], () => ({ at: ago(5), to: "ready" })).rows;
  expect([row.since, row.sinceWords, row.stretches]).toEqual([null, "since when is not known", [{ from: 24, to: 0, kind: "unk", drawn: "dots" }]]);
});

it("with the record, a gap is one that was asked about, and a word it does not know is not known", () => {
  const piece = (state: string, from: number, until: number) => ({ state, from: ago(from), until: ago(until) });
  const body = {
    from: ago(24), until: ago(0), cut: false, note: "Being heard proves running.", waits_not_looked_at: ["second signatures"],
    deployments: [{
      deployment: "d", name: "d", environment: "", state: { known: true, decision: "paused", since: ago(6) }, state_at_start: { known: true, decision: "ready" },
      changes: [{ at: ago(6), from: "ready", to: "paused" }], changes_cut: false, together: [piece("heard", 24, 18), piece("not_heard", 18, 15), piece("not_expected", 15, 9), piece("a_word_from_later", 9, 0)],
      waits: { answer: "yes", reasons: [{ reason: "paused", says: "It is paused.", count: null, go_to: "decision" }], not_read: [] },
    }],
  };
  const lastHours = readLastHours(body)!;
  const model = watchModel({ deployments: [deployment("d", "paused")], now: NOW, lastHours, lastChange: () => undefined, repaired: new Map() });
  expect(model.rows[0].stretches.map(({ from, to, kind, drawn }) => [Math.round(from), Math.round(to), kind, drawn])).toEqual([
    [24, 18, "ok", "solid"], [18, 15, "ok", "dots"], [15, 9, "ok", "thin"], [9, 6, "ok", "dots"], [6, 0, "held", "dots"],
  ]);
  expect([model.waits, model.heard]).toEqual([1, true]);
  expect(model.notes).toContain("Being heard proves running.");
  // An answer that is not one is no record: never an empty one.
  for (const not of [null, [], {}, { ...body, deployments: "none" }, { ...body, deployments: [{}] }]) expect(readLastHours(not)).toBeNull();
});

it("holds eight rings: the ones that need somebody first, and one for the rest, which says what they are", () => {
  const many = [...Array.from({ length: 12 }, (_, n) => deployment(`fine-${n}`, "ready")), deployment("bad", "not_recommended")];
  const model = today(many, () => null);
  expect([model.rows.length, model.rest.length, model.rows[0].uuid]).toEqual([MOST_RINGS - 1, 6, "bad"]);
});

it("puts the olive shoot on a ready system for seven days, and only where the backend verified the repair", () => {
  const repair = (days: number, more: Partial<FindingRepair> = {}): FindingRepair => ({
    state: "verified_within_scope", basis: "verifications", verified: true, retest: null, ...more,
    properties: [{ state: "verified_within_scope", kind: "root_fix", compensatingControl: false, recordedAt: ago(days * 24) }] as unknown as FindingRepair["properties"],
  });
  const found = verifiedRepairs([
    { deploymentUuid: "yes", repair: repair(6) }, { deploymentUuid: "old", repair: repair(8) }, { deploymentUuid: "unsaid", repair: repair(1, { verified: null }) },
    { deploymentUuid: "open", repair: repair(1, { state: "repaired_pending_verification" }) }, { deploymentUuid: "none", repair: null },
  ], NOW);
  expect(Array.from(found.keys())).toEqual(["yes"]);
  const rows = today([deployment("yes", "ready"), deployment("again", "needs_remediation")], () => null, new Map([...found, ["again", { times: 1, at: ago(1) }]])).rows;
  expect(rows.map((one) => [one.uuid, one.repaired !== null])).toEqual([["again", false], ["yes", true]]);
});
