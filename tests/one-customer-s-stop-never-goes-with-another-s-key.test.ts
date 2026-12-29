import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeApp, signIn } from "./helpers";
import { clearProductEnv, inForce, productStandIn, type ProductStandIn } from "./helpers/product-stand-ins";
import { readAnswer } from "../server/achilles-stops";

/**
 * SAFETY: the engine stops the customer of the KEY it is sent (server/achilles-stops.ts). So a stop
 * goes with the key of the customer it was pressed for, and one whose key cannot be told from
 * another's is not sent at all, and said to be not set up.
 */
let achilles: ProductStandIn;
beforeEach(async () => { achilles = await productStandIn(() => inForce()); });
afterEach(async () => { vi.restoreAllMocks(); clearProductEnv(); await achilles.close(); });

async function agentWith(customers: string, keys: Record<string, string>) {
  Object.assign(process.env, { ATHENA_ACHILLES_STOP_URL: achilles.url, ATHENA_ACHILLES_STOP_CUSTOMERS: customers }, Object.fromEntries(Object.entries(keys).map(([name, key]) => [`ATHENA_ACHILLES_STOP_KEY_${name}`, key])));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.resetModules();
  return signIn(await makeApp());
}
const keysSent = () => achilles.seen.map((one) => one.headers.authorization);

describe("the stop of one customer", () => {
  it("goes with that customer's key alone, and a name that is not set sends nothing", async () => {
    const agent = await agentWith("acme,Harbor Bank", { ACME: "key-a", HARBOR_BANK: "key-h" });
    expect((await agent.post("/api/achilles/customers/Harbor%20Bank/stop")).status).toBe(200);
    expect(keysSent()).toEqual(["Bearer key-h"]);
    for (const name of ["ACME", "nobody"]) expect([(await agent.post(`/api/achilles/customers/${name}/stop`)).status, name]).toEqual([404, name]);
    expect(keysSent()).toEqual(["Bearer key-h"]);
  });

  it.each([
    ["two that hold one key", "acme,Harbor Bank", { ACME: "key-a", HARBOR_BANK: "key-a" }, "the same key as another customer's"],
    ["two that share a variable", "acme-1,acme.1", { ACME_1: "key-a" }, "the key of two customers"],
  ])("is not sent for %s: both are said to be not set up", async (_what, customers, keys, why) => {
    const agent = await agentWith(customers, keys);
    const answer = await agent.post("/api/achilles/stop-all");
    expect([answer.status, answer.body.code]).toEqual([503, "not_configured"]);
    expect(answer.body.products.achilles.customers.map((one: { notSetUp: string; last: null }) => [one.notSetUp.includes(why), one.last])).toEqual([[true, null], [true, null]]);
    expect(keysSent()).toEqual([]);
  });

  it("goes to every engine of a list, each with its own key, and each is an outcome of its own", async () => {
    const second = await productStandIn(() => ({ status: 401, body: {} }));
    const list = `${achilles.url}, ${second.url}, third.example`;
    const at = achilles.url;
    achilles.url = list;
    try {
      const agent = await agentWith("acme,Harbor Bank,Lakeside", { ACME: "key-1,key-2,key-3", HARBOR_BANK: "key-h", LAKESIDE: "a,b" });
      const answer = await agent.post("/api/achilles/customers/acme/stop");
      expect(answer.status).toBe(502);
      expect([keysSent(), second.seen.map((one) => one.headers.authorization)]).toEqual([["Bearer key-1"], ["Bearer key-2"]]);
      const rows = answer.body.products.achilles.customers as Array<{ customer: string; engine: number; notSetUp: string | null; last: { state: string } | null }>;
      expect(rows.filter((one) => one.customer === "acme").map((one) => [one.engine, one.last?.state ?? null])).toEqual([[1, "taken"], [2, "refused"], [3, null]]);
      expect(rows.filter((one) => one.engine === 3)[0].notSetUp).toContain("address 3");
      expect(rows.filter((one) => one.customer === "Lakeside").every((one) => one.notSetUp?.includes("holds 2 keys for 3 addresses"))).toBe(true);
      await agent.post("/api/achilles/customers/Harbor%20Bank/stop");
      expect([keysSent()[1], second.seen[1].headers.authorization]).toEqual(["Bearer key-h", "Bearer key-h"]);
      expect(answer.text).not.toContain(at);
    } finally { achilles.url = at; await second.close(); }
  });

  it("is in force only where the engine's own answer says so", () => {
    const body = (more: object) => JSON.stringify({ ok: true, record: "pending", answer: { stop: "s", since: 1767323045, ...more } });
    expect(readAnswer(202, body({ kept: false }))).toMatchObject({ state: "taken", since: "2026-01-02T03:04:05.000Z", notes: [expect.stringContaining("forgets the stop"), expect.stringContaining("still writing")] });
    expect([401, 400, 413, 422].map((status) => readAnswer(status, "{}").state)).toEqual(["refused", "refused", "refused", "refused"]);
    expect([readAnswer(200, "<html>"), readAnswer(200, "{}"), readAnswer(302, ""), readAnswer(403, "{}"), readAnswer(503, "{}")].map((one) => one.state)).toEqual(Array(5).fill("not_known"));
  });
});
