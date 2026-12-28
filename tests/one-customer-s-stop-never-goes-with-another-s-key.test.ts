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

  it("is in force only where the engine's own answer says so", () => {
    const body = (more: object) => JSON.stringify({ ok: true, record: "pending", answer: { stop: "s", since: 1767323045, ...more } });
    expect(readAnswer(202, body({ kept: false }))).toMatchObject({ state: "taken", since: "2026-01-02T03:04:05.000Z", notes: [expect.stringContaining("forgets the stop"), expect.stringContaining("still writing")] });
    expect([401, 400, 413, 422].map((status) => readAnswer(status, "{}").state)).toEqual(["refused", "refused", "refused", "refused"]);
    expect([readAnswer(200, "<html>"), readAnswer(200, "{}"), readAnswer(302, ""), readAnswer(403, "{}"), readAnswer(503, "{}")].map((one) => one.state)).toEqual(Array(5).fill("not_known"));
  });
});
