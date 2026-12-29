import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";

import { makeApp, signIn } from "./helpers";

/** The console's server between the page and the engine's ladder (server/acting-alone.ts). */
const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
const seen: Array<[string, unknown]> = [];
let say: [number, unknown] = [201, { step: 0 }];
const stub = http.createServer((req, res) => {
  let body = "";
  req.on("data", (part) => { body += part; }).on("end", () => {
    seen.push([`${req.method} ${req.url}`, body === "" ? null : JSON.parse(body)]);
    res.writeHead(say[0], { "Content-Type": "application/json" }).end(JSON.stringify(say[1]));
  });
});
let app: Awaited<ReturnType<typeof makeApp>>, admin: ReturnType<typeof request.agent>, member: ReturnType<typeof request.agent>;

beforeAll(async () => {
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
  Object.assign(process.env, { ATHENA_ENGINE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "stand-in-operator-key" }); // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await admin.post("/api/users").send({ username: "member.one", password: "a-Long-made-up-1", role: "user" }); // pragma: allowlist secret
  member = request.agent(app);
  await member.post("/api/auth/login").send({ username: "member.one", password: "a-Long-made-up-1" }); // pragma: allowlist secret
}, 60_000);
afterAll(async () => {
  stub.closeAllConnections();
  await new Promise((done) => stub.close(done));
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

describe("what Athena may do alone, at this console's server", () => {
  it("a write is said by the signed-in account, a member only reads, and a refusal is in the engine's words", async () => {
    expect((await admin.post("/api/engine/acting-alone/down").send({ kind: "slow_down" })).status).toBe(201);
    const [line, body] = seen[0] as [string, { by: string }];
    expect([line, body]).toEqual(["POST /api/acting-alone/down", { kind: "slow_down", by: body.by }]);
    expect(body.by).not.toBe("");
    expect((await admin.post("/api/engine/acting-alone/down").send({ kind: "slow_down", by: "somebody else" })).status).toBe(400);
    for (const path of ["down", "take", "waiting/7", "cases/3/do"]) expect((await member.post(`/api/engine/acting-alone/${path}`).send({ kind: "slow_down" })).status, path).toBe(403);
    expect(seen).toHaveLength(1);
    say = [200, { state: "nothing", kinds: [] }];
    expect((await member.get("/api/engine/acting-alone")).body.answer).toEqual(say[1]);
    say = [409, { detail: "The second person is somebody else, with a key of their own." }];
    expect((await admin.post("/api/engine/acting-alone/waiting/7").send({ agrees: true })).body.error).toBe("The engine refused it, in its own words: “The second person is somebody else, with a key of their own.”");
    say = [404, { detail: "Not Found" }];
    expect((await admin.get("/api/engine/acting-alone")).body.code).toBe("engine_not_served");
  });
});
