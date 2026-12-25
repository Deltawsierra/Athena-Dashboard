import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { FOUR, LEAK, rows, standIn } from "./helpers/bad-rows";

/**
 * The engagements and the scans Athena-Backend lists were each read with the
 * rows that could not be read left out, and nothing said so: the Engagements
 * page counted the rest as the whole record, and the sync that gives each listed
 * scan its row here said every one had it. A scan that could not be read may be
 * one that is running.
 *
 * Each list's unread rows are counted now, on the answers that carry the lists.
 */

const ENGAGEMENTS = "/api/pentest/engagements/";
const SCANS = "/api/pentest/scans/";
const engagement = (id: number) => ({ id, name: `engagement ${id}`, status: "running", scope_hosts: [] });
const scan = (n: number) => ({
  uuid: `0000000${n}-1111-4222-8333-444444444444`, target_url: "https://k.example/", status: "pending", engine_run_id: null, engagement: { id: 1 },
});
// Records too, but of nothing this can name: an engagement with no id, a scan with no uuid.
const NAMELESS = [{ name: LEAK }, { status: "pending", target_url: LEAK }];

let backend: Awaited<ReturnType<typeof standIn>>;
beforeAll(async () => { backend = await standIn(); });
afterAll(async () => { await backend.close(); });
beforeEach(async () => { (await import("../server/backend-adoption"))._resetAdoptionForTests(); });

describe("the Engagements record", () => {
  it.each([["bare lists", (all: unknown[]) => all], ["pages", (all: unknown[]) => ({ count: all.length, next: null, previous: null, results: all })]])(
    "served as %s, shows the rows it can read and counts the rest", async (_as, wrap) => {
      backend.serve({ [ENGAGEMENTS]: wrap([...rows(engagement(1)), ...NAMELESS]) as never, [SCANS]: wrap([...rows(scan(1)), ...NAMELESS]) as never });
      const res = await backend.user.get("/api/record/engagements");
      expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
      expect(res.body.engagements.map((one: { id: number }) => one.id)).toEqual([1]);
      expect(res.body.scans.map((one: { uuid: string }) => one.uuid)).toEqual([scan(1).uuid]);
      expect(res.body.scansUnread).toBeNull();
      expect(res.body.unreadable).toEqual({ engagements: FOUR + 2, scans: FOUR + 2 });
      expect(JSON.stringify(res.body), "what a bad row held is never carried").not.toContain(LEAK);
    },
  );

  it("counts them across every page of the scans, and beside the deployments'", async () => {
    backend.serve({
      [ENGAGEMENTS]: [engagement(1)] as never,
      [SCANS]: { count: 9, next: "http://backend/api/pentest/scans/2/", previous: null, results: rows(scan(1)) } as never,
      "/api/pentest/scans/2/": { count: 9, next: null, previous: null, results: rows(scan(2)) } as never,
      "/api/assurance/deployments/": rows({ uuid: "d-1", name: "one" }) as never,
    });
    const res = await backend.user.get("/api/record/engagements");
    expect(res.body.scans).toHaveLength(2);
    expect(res.body.unreadable).toEqual({ scans: 2 * FOUR, deployments: FOUR });
  });

  it("every row readable: no count", async () => {
    backend.serve({ [ENGAGEMENTS]: [engagement(1)] as never, [SCANS]: [scan(1)] as never, "/api/assurance/deployments/": [] as never });
    const res = await backend.user.get("/api/record/engagements");
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("unreadable");
  });
});

describe("the sync that gives each listed scan its row here", () => {
  it.each([[rows(scan(1)), FOUR], [[scan(1)], 0]])("says how many it could not read", async (listed, unread) => {
    backend.serve({ [SCANS]: listed as never });
    const res = await backend.user.post("/api/record/adopt");
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200);
    expect(res.body).toMatchObject({ listed: 1, awaitingRun: 1, unreadable: unread });
  });
});
