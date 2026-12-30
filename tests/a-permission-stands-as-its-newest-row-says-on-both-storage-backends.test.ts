import { expect, it } from "vitest";
import type { IStorage } from "../server/storage";

/** What was allowed and taken back (server/permissions.ts): rows are only added, and the newest of a scope is how it stands. */
const BACKENDS: { name: string; open: () => Promise<IStorage> }[] = [
  { name: "memory", open: async () => new (await import("../server/storage")).MemStorage() },
  { name: "sqlite", open: async () => { process.env.ATHENA_DB_PATH = ":memory:"; return (await import("../server/storage-sqlite")).storage; } },
];

it.each(BACKENDS)("on $name", async ({ open }) => {
  const storage = await open();
  const say = (scope: string, allowed: boolean, changedBy: string | null, permission = "p") =>
    storage.addPermissionChange({ permission, scope, allowed, changedBy, boundTo: "b", boundWords: "words", because: null });
  await say("customer:1", true, "one");
  await say("customer:2", true, "one");
  await say("customer:1", false, "two");
  await say("customer:2", false, null, "another permission");
  const states = await storage.getPermissionStates("p");
  expect(states.map((one) => [one.scope, one.allowed]).sort()).toEqual([["customer:1", false], ["customer:2", true]]);
  const [newest, first] = await storage.getPermissionChanges("p", "customer:1", 10);
  expect(newest).toMatchObject({ allowed: false, changedBy: "two" });
  expect(first).toMatchObject({ allowed: true, changedBy: "one", boundTo: "b" });
  expect(newest.at).toBeInstanceOf(Date);
  expect(await storage.getPermissionChanges("p", "customer:1", 1)).toHaveLength(1);
});
