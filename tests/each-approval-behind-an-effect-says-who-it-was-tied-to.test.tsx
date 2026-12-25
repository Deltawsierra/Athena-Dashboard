// @vitest-environment jsdom
/**
 * Each observed effect says which approvals stood behind it, and whether each
 * was tied to a recipient.
 *
 * Athena-Backend serves them on every chain outcome row (`approval_recipients`,
 * assurance/serializers.py), exactly as the record signs them: `bound`, with the
 * destination and tenant the approval names, or `unbound`, an older approval that
 * names neither. This server dropped them. They go through the real route here,
 * and the observed effects' view draws what the route gave.
 *
 * Nothing not said is filled in: a record of a version with no place for them, a
 * record the backend holds no evidence for, a backend that serves none, a word not
 * known here and a row that cannot be read each say what they are, and none is
 * drawn as an approval tied to a recipient.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

import { ObservedEffectsView } from "@/components/authority/ObservedEffects";
import type { ChainOutcomes } from "@shared/observed-effect";
import { NOT_A_LIST } from "@shared/unreadable-rows";
import { standIn } from "./helpers/bad-rows";
import { APPROVAL_OPEN, APPROVAL_WINDOWED, BAD_ROWS, ROUTE, hostileText, older, outcomeRow, v5 } from "./helpers/observed-effects";

const DEP = "dep-recipients";
const entry = (over: Record<string, unknown> = {}) => ({
  obligation: "approval:refund", approval: APPROVAL_OPEN, recipient: "bound", destination: "acct-7731", tenant: "northwind", ...over,
});
const OLD = entry({ approval: APPROVAL_WINDOWED, recipient: "unbound", destination: null, tenant: null });

let backend: Awaited<ReturnType<typeof standIn>>;
beforeAll(async () => { backend = await standIn(); }, 120_000);
afterAll(async () => { await backend.close(); });
afterEach(cleanup);

/** The page this console's real route answers for these rows. */
async function answered(rows: Array<Record<string, unknown>>): Promise<ChainOutcomes> {
  backend.serve({
    [`/api/assurance/deployments/${DEP}/chain-outcomes/`]: {
      outcomes: rows, returned: rows.length, truncated: false, page_size: 100, recorded_count: rows.length, matching_count: rows.length, next: null,
    },
  });
  const res = await backend.user.get(ROUTE(DEP));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as ChainOutcomes;
}

/** The one effect's block, for what the backend served as its recipients. */
async function block(recipients: unknown, reading: unknown = v5(), over: Record<string, unknown> = {}) {
  const row = outcomeRow("oe-1", reading, { ...over, approval_recipients: recipients });
  if (recipients === undefined) delete row.approval_recipients;
  render(<ObservedEffectsView data={await answered([row])} />);
  return within(screen.getByTestId("observed-effect")).getByTestId("effect-recipients");
}
const entries = (from: HTMLElement) => within(from).queryAllByTestId("approval-recipient");

describe("the approvals behind an observed effect", () => {
  it("an approval tied to a recipient names its destination and tenant", async () => {
    const shown = await block([entry()]);
    const [one] = entries(shown);
    expect(one.getAttribute("data-tied")).toBe("tied");
    expect(one.textContent).toContain("tied to a recipient");
    expect(within(one).getByTestId("recipient-destination").textContent).toBe("acct-7731");
    expect(within(one).getByTestId("recipient-tenant").textContent).toBe("northwind");
    expect(one.textContent).toContain(APPROVAL_OPEN);
    expect(one.textContent).toContain("approval:refund");
    // Tied is what the record signs, not a good result: never drawn in the positive tone.
    expect(one.querySelector("[data-tone='positive']")).toBeNull();
    // It stands above the tool binding on the card.
    const binding = screen.getByTestId("effect-binding");
    expect(shown.compareDocumentPosition(binding) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a value longer than its line wraps inside the card, whatever the backend serves", async () => {
    const [one] = entries(await block([entry({ obligation: `approval:${"r".repeat(300)}`, destination: "d".repeat(300) })]));
    for (const value of [APPROVAL_OPEN, `approval:${"r".repeat(300)}`, "d".repeat(300)]) {
      expect(within(one).getByText(value).className, value.slice(0, 20)).toMatch(/\bbreak-all\b/);
    }
  });

  it("a destination or a tenant named and empty is said to be, never as not named", async () => {
    const [one] = entries(await block([entry({ destination: "", tenant: "" })]));
    expect(one.getAttribute("data-tied")).toBe("tied");
    expect(within(one).getByTestId("recipient-destination").textContent).toBe("named, and empty");
    expect(within(one).getByTestId("recipient-tenant").textContent).toBe("named, and empty");
  });

  it("an older approval is said to be untied, never as tied", async () => {
    const [one] = entries(await block([OLD]));
    expect(one.getAttribute("data-tied")).toBe("untied");
    expect(one.textContent).toContain("not tied to a recipient: an older approval that names no destination and no tenant");
    expect(one.querySelector("[data-tone='caution']")).not.toBeNull();
    expect(within(one).queryByTestId("recipient-destination")).toBeNull();
  });

  it("a word this console does not know is never read as tied", async () => {
    const shown = await block([
      entry({ recipient: "loosely_bound" }), entry({ recipient: "BOUND" }), entry({ recipient: null }), entry({ recipient: 1 }),
      // Tied with no destination or no tenant, and untied with one: neither is a record the core signs.
      entry({ destination: null }), entry({ tenant: null }), entry({ destination: 7 }), entry({ recipient: "unbound" }),
    ]);
    const drawn = entries(shown);
    expect(drawn.map((one) => one.getAttribute("data-tied"))).toEqual(Array(8).fill("not-read"));
    expect(drawn[0].textContent).toContain("not recognised here: loosely_bound");
    expect(drawn[1].textContent).toContain("not recognised here: BOUND");
    for (const one of drawn.slice(2)) expect(one.textContent).toMatch(/not served|could not be read/);
    expect(shown.textContent).not.toMatch(/(?<!not )tied to a recipient/);
  });

  it("a permit that rested on no approval says so", async () => {
    const shown = await block([]);
    expect(shown.textContent).toContain("The permit rested on no approval.");
    expect(entries(shown)).toEqual([]);
  });

  it("a backend that serves no recipients is said not to report them", async () => {
    const shown = await block(undefined);
    expect(shown.textContent).toContain("Not reported by this backend.");
    expect(shown.textContent).not.toContain("rested on no approval");
  });

  for (const version of [1, 2, 3]) {
    it(`a version ${version} record is said to have no place for them`, async () => {
      const shown = await block(null, older(version));
      expect(shown.textContent).toContain("Not recorded: this version of the record has no place for it.");
    });
  }

  it("a record the backend holds no evidence for is not known, never none", async () => {
    const shown = await block(null, null);
    expect(shown.textContent).toContain("Not known: the backend holds no evidence document for this record that matches its signed digest.");
    expect(shown.textContent).not.toContain("rested on no approval");
  });

  it("a record whose signature no longer checks says that is why, and not that its evidence is missing", async () => {
    const shown = await block(null, null, { evidence_kind: "operator_attested", evidence_kind_label: "Operator attested", signed: false });
    expect(shown.textContent).toContain("Not known: the backend names these only while the record is an observed effect in force.");
    expect(shown.textContent).not.toContain("no evidence document");
  });

  it("a record that has a place for them and is served none is not known, and is not said to have no evidence", async () => {
    const shown = await block(null, v5());
    expect(shown.textContent).toContain("Not known: the backend served none for this record and did not say why.");
    expect(shown.textContent).not.toContain("no evidence document");
  });

  it("rows that cannot be read are counted, and a list that is not one is never read as none", async () => {
    const some = await block([entry(), ...BAD_ROWS]);
    expect(entries(some)).toHaveLength(1);
    expect(within(some).getByTestId("unreadable-rows").textContent).toContain(`${BAD_ROWS.length} rows could not be read`);
    cleanup();
    const none = await block("two approvals");
    expect(within(none).getByTestId("unreadable-rows").getAttribute("data-count")).toBe(NOT_A_LIST);
    expect(none.textContent).not.toContain("rested on no approval");
  });

  it("what a record names is text: markup is not drawn as markup", async () => {
    const shown = await block([entry({ destination: hostileText("destination"), obligation: hostileText("obligation") })]);
    expect(shown.querySelector("script, img, a")).toBeNull();
    expect(shown.textContent).toContain("<script>");
  });
});
