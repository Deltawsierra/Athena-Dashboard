import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { FOUR, LEAK, NOT_A_LIST, rows, standIn } from "./helpers/bad-rows";
import { UNREADABLE_ROWS_HEADER } from "@shared/unreadable-rows";

/**
 * The assurance lists this server answers as bare arrays -- the deployments,
 * findings, unknowns, assets, providers, claims, a claim's events, a
 * deployment's claims, the retest requirements -- handed each row the backend
 * served to its mapper unread, so one null row failed the whole read (500), and
 * a finding with one bad evidence row, or a provider with one bad assertion,
 * failed the list it was in.
 *
 * Each is read through rowsOf now. The body stays the array it always was,
 * holding the rows that could be read; the rest are counted in the header the
 * failsafe lists already use (shared/unreadable-rows.ts). A list inside a row is
 * counted on the row.
 */

const DEP = "dep-bare";
const CLAIM = "claim-bare";
const LISTS: Array<[route: string, backend: string, list: string, good: Record<string, unknown>]> = [
  ["/api/assurance/deployments", "/api/assurance/deployments/", "deployments", { uuid: "g-1", name: "one" }],
  ["/api/assurance/findings", "/api/assurance/findings/", "findings", { uuid: "g-1", title: "one" }],
  ["/api/assurance/unknowns", "/api/assurance/unknowns/", "unknowns", { uuid: "g-1", title: "one" }],
  ["/api/assurance/assets", "/api/assurance/assets/", "assets", { uuid: "g-1", name: "one" }],
  ["/api/assurance/providers", "/api/assurance/providers/", "providers", { uuid: "g-1", name: "one" }],
  ["/api/assurance/claims", "/api/assurance/claims/", "claims", { uuid: "g-1" }],
  [`/api/assurance/claims/${CLAIM}/events`, `/api/assurance/claims/${CLAIM}/events/`, "events", { uuid: "g-1" }],
  [`/api/assurance/deployments/${DEP}/assurance-claims`, `/api/assurance/deployments/${DEP}/assurance-claims/`, "claims", { uuid: "g-1" }],
  ["/api/assurance/retest-requirements", "/api/assurance/retest-requirements/", "retestRequirements", { uuid: "g-1" }],
];

let backend: Awaited<ReturnType<typeof standIn>>;
beforeAll(async () => { backend = await standIn(); });
afterAll(async () => { await backend.close(); });

const counted = (res: { headers: Record<string, string> }) => {
  const raw = res.headers[UNREADABLE_ROWS_HEADER.toLowerCase()];
  return raw === undefined ? undefined : (JSON.parse(raw) as unknown);
};

describe.each(LISTS)("%s", (route, served, list, good) => {
  it.each([["a bare list", (all: unknown[]) => all], ["a page", (all: unknown[]) => ({ count: all.length, next: null, previous: null, results: all })]])(
    "served as %s, shows the rows it can read and counts the rest", async (_as, wrap) => {
      backend.serve({ [served]: wrap(rows(good)) as never });
      const res = await backend.user.get(route);
      expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].uuid).toBe("g-1");
      expect(JSON.stringify(res.body), "what a bad row held is never carried").not.toContain(LEAK);
      expect(counted(res)).toEqual({ [list]: FOUR });
    },
  );

  it("every row readable: the array alone, and no header", async () => {
    backend.serve({ [served]: [good] as never });
    const res = await backend.user.get(route);
    expect(res.body).toHaveLength(1);
    expect(counted(res)).toBeUndefined();
  });

  it("a body that is not a list is said to be one that could not be read, never none", async () => {
    backend.serve({ [served]: { detail: LEAK } as never });
    const res = await backend.user.get(route);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(counted(res)).toEqual({ [list]: NOT_A_LIST });
  });
});

describe("a list inside a row", () => {
  it("a finding's evidence and retest checks are each counted on the finding", async () => {
    backend.serve({
      "/api/assurance/findings/": [
        { uuid: "f-1", title: "one", evidence: rows({ uuid: "e-1" }), retest_checks: [...rows({ engine_run_id: "run-1" }), { verdict: "names no run" }] },
        { uuid: "f-2", title: "two", evidence: [{ uuid: "e-2" }], retest_checks: [] },
      ] as never,
    });
    const res = await backend.user.get("/api/assurance/findings");
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    expect(res.body[0].evidence).toHaveLength(1);
    expect(res.body[0].retestChecks).toHaveLength(1);
    expect(res.body[0].unreadable).toEqual({ evidence: FOUR, retestChecks: FOUR + 1 });
    expect(res.body[1]).not.toHaveProperty("unreadable");
    expect(counted(res), "the findings themselves were all read").toBeUndefined();
  });

  it("a provider's assertions are counted on the provider", async () => {
    backend.serve({ "/api/assurance/providers/": [{ uuid: "p-1", name: "one", assertions: rows({ uuid: "a-1" }) }, { uuid: "p-2", name: "two", assertions: LEAK }] as never });
    const res = await backend.user.get("/api/assurance/providers");
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    expect(res.body[0].assertions).toHaveLength(1);
    expect(res.body[0].unreadable).toEqual({ assertions: FOUR });
    expect(res.body[1].unreadable).toEqual({ assertions: NOT_A_LIST });
    expect(JSON.stringify(res.body)).not.toContain(LEAK);
  });
});
