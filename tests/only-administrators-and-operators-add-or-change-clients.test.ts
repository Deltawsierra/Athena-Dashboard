import { beforeAll, describe, expect, it } from "vitest";
import type { Express } from "express";
import request from "supertest";
import { changesClients, USER_ROLES } from "@shared/roles";

import { makeApp, signIn } from "./helpers";

/** Any signed-in account used to add and change clients. A member still takes authority away: that is a stop. */
const PASSWORD = "a-long-password-1"; // pragma: allowlist secret
let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let clientId = "";
let siteId = "";

async function account(username: string, role: string) {
  const made = await admin.post("/api/users").send({ username, password: PASSWORD, role });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const agent = request.agent(app);
  expect((await agent.post("/api/auth/login").send({ username, password: PASSWORD })).status).toBe(200);
  return { agent, id: made.body.id as string };
}
const person = { name: "Shop", company: "Shop", email: "a@shop.example" };
const site = () => ({ clientId, name: "Main", url: "https://shop.example/" });
const changes = (): [string, string, object][] => [
  ["post", "/api/clients", person],
  ["patch", `/api/clients/${clientId}`, { company: "Shop Inc." }],
  ["post", `/api/clients/${clientId}/testing-window`, { start: "2020-01-01T00:00:00.000Z", end: "2099-01-01T00:00:00.000Z" }],
  ["post", `/api/clients/${clientId}/testing-window/renew`, {}],
  ["post", `/api/clients/${clientId}/backend-engagement`, {}],
  ["post", "/api/sites", site()],
  ["patch", `/api/sites/${siteId}`, { name: "Front" }],
];

beforeAll(async () => {
  app = await makeApp();
  admin = await signIn(app);
  clientId = (await admin.post("/api/clients").send(person)).body.id;
  siteId = (await admin.post("/api/sites").send(site())).body.id;
}, 60_000);

describe("who adds and changes clients", () => {
  it("is an administrator or an operator, and nobody a role is not known of", () => {
    expect(USER_ROLES.filter(changesClients)).toEqual(["admin", "operator"]);
    expect([null, undefined, "", "Operator"].map(changesClients)).toEqual([false, false, false, false]);
  });

  it("a member is refused each of them, in words that say who may, and nothing changes", async () => {
    const { agent } = await account("mia", "user");
    const before = (await admin.get("/api/clients")).body;
    for (const [method, path, body] of [...changes(), ["delete", `/api/clients/${clientId}`, {}] as [string, string, object]]) {
      const res = await (agent as unknown as Record<string, (path: string) => request.Test>)[method](path).send(body);
      expect([method, path, res.status, res.body.reason]).toEqual([method, path, 403, "role_changes_no_clients"]);
      expect(res.body.message).toMatch(/Only administrators and operators.*Nothing was changed/);
    }
    expect((await admin.get("/api/clients")).body).toEqual(before);
  });

  it("an operator is not, until the role is taken away, which counts from the next press", async () => {
    const { agent, id } = await account("otto", "operator");
    for (const [method, path, body] of changes()) {
      const res = await (agent as unknown as Record<string, (path: string) => request.Test>)[method](path).send(body);
      expect([method, path, res.body.reason], JSON.stringify(res.body)).not.toEqual([method, path, "role_changes_no_clients"]);
    }
    expect((await agent.post("/api/clients").send(person)).status).toBe(201);
    expect((await admin.patch(`/api/users/${id}`).send({ role: "user" })).status).toBe(200);
    expect((await agent.post("/api/clients").send(person)).status).toBe(403);
  });

  it("a member still closes the testing window and takes a site out: those are stops", async () => {
    const { agent } = await account("mo", "user");
    expect((await agent.post(`/api/clients/${clientId}/testing-window/close`).send({})).status).toBe(200);
    expect((await agent.delete(`/api/sites/${siteId}`)).status).toBe(200);
  });
});
