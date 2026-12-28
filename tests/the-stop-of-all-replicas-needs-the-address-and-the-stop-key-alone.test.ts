import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeApp, signIn } from "./helpers";
import { clearProductEnv, counted, productStandIn, type ProductStandIn } from "./helpers/product-stand-ins";

/**
 * SAFETY: the stop of all replicas stands on the address and the STOP key, and on no other
 * (server/replicas.ts). No other key stands in for it: one that builds can do more than stop.
 */
let minotaur: ProductStandIn;
let warned: string[];
beforeEach(async () => { minotaur = await productStandIn(() => counted(3)); warned = []; });
afterEach(async () => { vi.restoreAllMocks(); clearProductEnv(); await minotaur.close(); });

async function agentWith(keys: Record<string, string>) {
  Object.assign(process.env, { ATHENA_REPLICA_URL: minotaur.url }, keys);
  vi.spyOn(console, "warn").mockImplementation((...words: unknown[]) => void warned.push(words.join(" ")));
  vi.resetModules();
  return signIn(await makeApp());
}

describe("the stop of all replicas", () => {
  it("goes with the stop key alone, whether the service says a count or names the jobs", async () => {
    const agent = await agentWith({ ATHENA_REPLICA_STOP_KEY: "key-that-stops" });
    const one = await agent.post("/api/replicas/stop-all");
    expect([one.status, one.body.count]).toEqual([200, 3]);
    minotaur.answer = () => ({ status: 200, body: { jobs: [{ id: "a" }, { id: "b" }] } });
    const two = await agent.post("/api/replicas/stop-all");
    expect([two.status, two.body.count, JSON.stringify(two.body).includes('"jobs"')]).toEqual([200, 2, false]);
    // The pages have no key to read with, and say so.
    expect((await agent.get("/api/replicas/about")).body.configured).toBe(false);
    expect((await agent.get("/api/replicas")).body.code).toBe("not_configured");
    expect(minotaur.seen.map((seen) => [seen.path, seen.headers["x-minotaur-key"]])).toEqual(Array(2).fill(["/replicas/stop-all", "key-that-stops"]));
    expect(warned.filter((line) => line.includes("[replicas]"))).toEqual([]);
  });

  it("is said to be not set up where only other keys are, and the start says which go away", async () => {
    const agent = await agentWith({ ATHENA_REPLICA_READ_KEY: "key-that-reads", ATHENA_REPLICA_BUILD_KEY: "key-that-builds" });
    const answer = await agent.post("/api/replicas/stop-all");
    expect([answer.status, answer.body.code, answer.body.products.minotaur.notSetUp]).toEqual([503, "not_configured", "ATHENA_REPLICA_STOP_KEY is not set, or cannot be used"]);
    expect(minotaur.seen).toEqual([]);
    const said = warned.join("\n");
    expect(said).toMatch(/Still set: ATHENA_REPLICA_READ_KEY, ATHENA_REPLICA_BUILD_KEY\..*go away/);
    expect(said).toContain("NO REPLICA CAN BE STOPPED FROM HERE");
    expect(said).not.toContain("key-that");
  });

  it("is refused where the service refuses the key, and is not sent again", async () => {
    const agent = await agentWith({ ATHENA_REPLICA_STOP_KEY: "key-that-stops" });
    minotaur.answer = () => ({ status: 403, body: { error: "no" } });
    const answer = await agent.post("/api/replicas/stop-all");
    expect([answer.status, answer.body.code, answer.body.products.minotaur.last.state]).toEqual([502, "stop_refused", "refused"]);
    expect(minotaur.seen).toHaveLength(1);
  });
});
