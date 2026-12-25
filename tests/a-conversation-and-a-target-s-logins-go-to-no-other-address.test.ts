import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { makeApp, signIn } from "./helpers";

/**
 * Two bodies this server sends that are nobody else's to read: a conversation with
 * the assistant, which carries this deployment's own summary (server/assistant.ts),
 * and a scan's launch, which carries the logins for its target (server/engine.ts
 * startScan). Each was sent on, whole, wherever a 307 or a 308 pointed.
 *
 * They go to the address configured for them. Within it a redirect is followed as
 * before; to another address nothing of them is sent, and whoever asked is told
 * where it pointed and what to have changed. A Stop is not one of them: it is sent
 * on, without the key (tests/a-stop-goes-on-no-connection-the-engine-is-closing-
 * and-follows-a-redirect.test.ts).
 */

vi.setConfig({ testTimeout: 60_000 });

type Seen = { method: string; path: string; body: string; authorization: string | undefined };
/** An address that keeps what it is sent and answers it, or sends every caller on to `to`. */
async function address(answer: unknown) {
  const seen: Seen[] = [];
  const moved: { status: number; to: ((path: string) => string) | null } = { status: 307, to: null };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      const path = req.url ?? "/";
      seen.push({ method: req.method ?? "", path, body, authorization: req.headers.authorization });
      const to = path.startsWith("/within") ? null : moved.to?.(path) ?? null;
      if (to !== null) { res.writeHead(moved.status, { Location: to }); res.end(); return; }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    seen, moved, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  };
}

const ENV = ["ATHENA_ASSISTANT_URL", "ATHENA_ASSISTANT_KEY", "ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"];
const SAID = "what did the scan of the payroll host find";
let own: Awaited<ReturnType<typeof address>>;
let elsewhere: Awaited<ReturnType<typeof address>>;
beforeEach(() => vi.resetModules());
afterEach(async () => {
  for (const name of ENV) delete process.env[name];
  await own.close();
  await elsewhere.close();
});

describe("a conversation with the assistant", () => {
  const REPLY = { choices: [{ message: { content: "the reply" } }] };
  beforeEach(async () => {
    own = await address(REPLY);
    elsewhere = await address(REPLY);
    process.env.ATHENA_ASSISTANT_URL = own.url;
    process.env.ATHENA_ASSISTANT_KEY = "assistant-key";
  });
  const ask = async () => (await signIn(await makeApp())).post("/api/chat").send({ message: SAID });

  it.each([301, 302, 303, 307, 308])("(%s) is sent on to no other address, and whoever wrote it is told", async (status) => {
    Object.assign(own.moved, { status, to: (path: string) => `${elsewhere.url}${path}` });
    const answer = await ask();
    expect(own.seen.at(-1)!.body, "it did go where it was meant to").toContain(SAID);
    expect(elsewhere.seen, "nothing at all reached the other address").toEqual([]);
    expect(answer.body.reply).toBeNull();
    const told = JSON.stringify(answer.body);
    expect(told).toContain(elsewhere.url);
    expect(told).toContain("nothing of the conversation was sent there");
    expect(told).not.toContain("assistant-key");
  });

  it("is followed within its own address, whole and with its key", async () => {
    own.moved.to = (path) => `/within${path}`;
    const answer = await ask();
    expect(own.seen.at(-1)).toMatchObject({ method: "POST", path: "/within/chat/completions", body: expect.stringContaining(SAID), authorization: "Bearer assistant-key" });
    expect(JSON.stringify(answer.body.reply)).toContain("the reply");
  });
});

describe("a launch with a target's logins", () => {
  beforeEach(async () => {
    const started = { answer: "status", run_id: "0b0e7c1e-1111-4222-8333-444444444444", state: "running", findings: [] };
    own = await address(started);
    elsewhere = await address(started);
    process.env.ATHENA_ENGINE_URL = own.url;
    process.env.ATHENA_ENGINE_KEY = "ce_op_test";
  });
  const launch = async () => (await import("../server/engine")).startScan(
    { target: "https://target.example.test", engagementRef: "eng-1", auth: { cookies: { session: "the-target-s-cookie" } } as never } as never);

  it.each([307, 308])("(%s) is sent on to no other address: refused, as one nothing was started by", async (status) => {
    Object.assign(own.moved, { status, to: (path: string) => `${elsewhere.url}${path}` });
    const engine = await import("../server/engine");
    const failed = await launch().then(() => null, (cause: unknown) => cause);
    expect(failed).toBeInstanceOf(engine.EngineRefused);
    expect((failed as Error).message).toContain(elsewhere.url);
    expect((failed as Error).message).toContain("not sent there");
    expect((failed as Error).message).not.toContain("the-target-s-cookie");
    expect(own.seen.at(-1)!.body).toContain("the-target-s-cookie");
    expect(elsewhere.seen, "nothing at all reached the other address").toEqual([]);
  });

  it("is followed within the engine's own address, whole and with the key", async () => {
    own.moved.to = (path) => `/within${path}`;
    await launch();
    expect(own.seen.at(-1)).toMatchObject({ method: "POST", path: "/within/api/scan", body: expect.stringContaining("the-target-s-cookie") });
  });

  it("while a Stop still follows the engine there, without its key: its body names nothing but the stop", async () => {
    own.moved.to = (path) => `${elsewhere.url}${path}`;
    const engine = await import("../server/engine");
    await engine.abortRun("0b0e7c1e-1111-4222-8333-444444444444").catch(() => undefined);
    expect(elsewhere.seen.map((one) => `${one.method} ${one.path}`)).toEqual(["POST /api/scans/0b0e7c1e-1111-4222-8333-444444444444/abort"]);
    expect(elsewhere.seen[0].authorization).toBeUndefined();
  });
});
