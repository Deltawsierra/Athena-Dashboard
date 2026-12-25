import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";
import { format } from "node:util";

import { DEADLINE_MS, GATE_KEY_ENV, GATE_URL_ENV, LONGEST_ANSWER, _resetForTests, loadActionGate } from "../server/action-gate";
import { NOT_A_LIST } from "@shared/unreadable-rows";
import { makeApp, signIn } from "./helpers";
import { AT, REVIEW_KEY, actionGateStandIn, cancelled, list, notRead, unknown, type GateAnswer } from "./helpers/action-gate";

/**
 * The list of approvals a stop cancelled, read from the action gate for an administrator
 * (server/action-gate.ts, GET /api/action-gate/reapprovals), against a stand-in gate that
 * answers in the shapes achilles/reapprovals.py serves:
 *
 *   - one GET, with this console's review key, and nothing else ever sent to the gate;
 *   - an entry the gate could not read in full is listed and counted, and a list it could
 *     not read is not known: neither is ever none;
 *   - each way the gate does not give the list has its own code and words: no gate set,
 *     the key refused, the list not served, no answer in five seconds, an answer longer
 *     than is read, one that is not the list; a redirect is not followed;
 *   - someone who is not an administrator is refused, and nothing is sent to the gate;
 *   - the key is in no answer and no log line, even where the gate sends it back.
 */
const LIST = "/api/action-gate/reapprovals";
const ISO = (seconds: number) => new Date(seconds * 1000).toISOString();

let gate: Awaited<ReturnType<typeof actionGateStandIn>>;
let app: Express;
let admin: Awaited<ReturnType<typeof signIn>>;
let logged: string[];

beforeAll(async () => {
  gate = await actionGateStandIn();
  app = await makeApp();
  admin = await signIn(app);
}, 120_000);
afterAll(async () => { await gate.close(); });
beforeEach(() => {
  logged = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { logged.push(format(...args)); });
  set(gate.url, REVIEW_KEY);
  gate.answer = { status: 200, body: list([]) };
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env[GATE_URL_ENV];
  delete process.env[GATE_KEY_ENV];
  _resetForTests();
});
function set(url: string | undefined, key: string | undefined) {
  if (url === undefined) delete process.env[GATE_URL_ENV]; else process.env[GATE_URL_ENV] = url;
  if (key === undefined) delete process.env[GATE_KEY_ENV]; else process.env[GATE_KEY_ENV] = key;
  _resetForTests();
}
const read = () => admin.get(LIST);

describe("the list of approvals a stop cancelled", () => {
  it("carries each entry as the gate serves it, its instants as ISO text, by one GET with the review key", async () => {
    gate.answer = { status: 200, body: list([cancelled()], { total: 700, returned: 500, truncated: true }) };
    const from = gate.seen.length;
    const res = await read();
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({
      entries: [{
        approval: "sha256:1a2b", step: "approval:refund", approver: "alex", tool: { kind: "tool", identifier: "payments" }, effectClass: "write",
        grantedFor: { action: "refund", resource: "claim 7", destination: "acct-7731" }, issuedAt: ISO(AT), expiresAt: ISO(AT + 3_600), singleUse: true, status: "cancelled",
      }],
      notKnown: 0, total: 700, returned: 500, truncated: true, rowsKept: "ledger file", rowsUnreadable: null, readAt: expect.stringMatching(/^\d{4}-/),
    });
    expect(gate.seen.slice(from).map(({ method, url, headers }) => [method, url, headers["x-api-key"], headers.authorization, headers.cookie])).toEqual([
      ["GET", "/action-gate/reapprovals", REVIEW_KEY, undefined, undefined],
    ]);
  });

  it("a gate under a path of its own is asked under it", async () => {
    set(`${gate.url}/tenant-gate//`, REVIEW_KEY);
    const from = gate.seen.length;
    expect((await read()).status).toBe(200);
    expect(gate.seen.slice(from).map(({ url }) => url)).toEqual(["/tenant-gate/action-gate/reapprovals"]);
  });

  it("an entry not known is listed and counted over the total, and what a gate does not say of its bounds is null, never filled in", async () => {
    gate.answer = { status: 200, body: list([cancelled(), unknown], { total: 700, returned: 2, truncated: true, not_known: 12 }) };
    const { body } = await read();
    expect(body.entries.map((one: { status: string }) => one.status)).toEqual(["cancelled", "not known"]);
    expect(body).toMatchObject({ notKnown: 12, total: 700, returned: 2, truncated: true });
    gate.answer = { status: 200, body: { entries: [cancelled()] } };
    expect((await read()).body).toMatchObject({ notKnown: null, total: null, returned: null, truncated: null, rowsKept: null, rowsUnreadable: null });
  });

  it("a list the gate could not read is not known, never none", async () => {
    gate.answer = { status: 200, body: notRead("the approval rows could not be read (OSError)") };
    expect((await read()).body).toMatchObject({ entries: [], total: null, returned: 0, truncated: false, notKnown: null, rowsUnreadable: "the approval rows could not be read (OSError)" });
    // Said, though not in words that can be read: still not known.
    gate.answer = { status: 200, body: notRead({ why: "an object" }) };
    expect((await read()).body.rowsUnreadable).toMatch(/did not say why/);
  });

  it("a row and a field that cannot be read are said, never dropped and never read as absent", async () => {
    gate.answer = { status: 200, body: list([cancelled({ expires_at: "tomorrow", approver: 7, single_use: "yes" }), "an entry", null]) };
    const { body } = await read();
    expect(body.unreadable).toEqual({ entries: 2 });
    expect(body.entries[0]).toMatchObject({ expiresAt: null, approver: null, singleUse: null, unreadableFields: ["approver", "expiresAt", "singleUse"] });
    // The gate names a tool by its kind and its identifier: a half of it that cannot be read is said, and a word alone is not one.
    gate.answer = { status: 200, body: list([cancelled({ tool: { kind: 7, identifier: "pay" } }), cancelled({ tool: "pay" }), cancelled({ tool: null }), cancelled({ tool: {} })]) };
    expect((await read()).body.entries.map((one: { tool: unknown; unreadableFields?: string[] }) => [one.tool, one.unreadableFields])).toEqual([
      [{ kind: null, identifier: "pay" }, ["tool.kind"]], [null, ["tool"]], [null, undefined], [{ kind: null, identifier: null }, undefined],
    ]);
    gate.answer = { status: 200, body: list("two of them", { total: 2 }) };
    expect((await read()).body).toMatchObject({ entries: [], total: 2, unreadable: { entries: NOT_A_LIST } });
  });
});

describe("a gate that does not give the list", () => {
  const cases: Array<[string, GateAnswer, number, string, RegExp]> = [
    ["its key is refused (401)", { status: 401, body: { detail: "no such key" } }, 502, "action_gate_refused_key", /refused this console's key/],
    ["its key may not read this (403)", { status: 403, body: { detail: "another role" } }, 502, "action_gate_refused_key", /refused this console's key/],
    ["it has no such route", { status: 404, body: { detail: "Not Found" } }, 502, "action_gate_list_not_served", /does not serve the list/],
    ["it errors", { status: 500, body: "Internal Server Error" }, 502, "action_gate_answer_unreadable", /answered 500/],
    ["it answers something that is not JSON", { status: 200, body: "<html>" }, 502, "action_gate_answer_unreadable", /could not be read/],
    ["it answers JSON with no list", { status: 200, body: { total: 0 } }, 502, "action_gate_answer_unreadable", /could not be read/],
    ["it answers an array", { status: 200, body: [] }, 502, "action_gate_answer_unreadable", /could not be read/],
    ["it closes the connection", "close", 504, "action_gate_no_answer", /could not be reached/],
    ["it answers more than is read", { status: 200, body: `{"entries":[],"said":"${"x".repeat(LONGEST_ANSWER)}"}` }, 502, "action_gate_answer_too_long", /longer than this console reads/],
  ];
  for (const [name, answer, status, code, words] of cases) {
    it(`${name}: said as that, with no list`, async () => {
      gate.answer = answer;
      const res = await read();
      expect([res.status, res.body.code], JSON.stringify(res.body).slice(0, 200)).toEqual([status, code]);
      expect(res.body.error).toMatch(words);
      expect(res.body.entries).toBeUndefined();
    });
  }

  it("it redirects: the redirect is not followed, so the key is presented nowhere else", async () => {
    const elsewhere = await actionGateStandIn();
    gate.answer = { status: 302, body: "", headers: { Location: `${elsewhere.url}/action-gate/reapprovals` } };
    expect((await read()).body.code).toBe("action_gate_answer_unreadable");
    expect(elsewhere.connections()).toBe(0);
    await elsewhere.close();
  });

  for (const answer of ["hang", "stall"] as const) {
    it(`it ${answer === "hang" ? "never answers" : "stops mid-answer"}: cut at five seconds in all, its connection closed; presses made meanwhile share the one read`, async () => {
      gate.answer = answer;
      const from = gate.seen.length;
      const presses = await Promise.all([read(), read(), read()]);
      for (const res of presses) expect([res.status, res.body.code]).toEqual([504, "action_gate_late"]);
      expect(presses[0].body.error).toBe(`The gate did not answer in ${DEADLINE_MS / 1000} s: read it again.`);
      expect(gate.seen.length - from, "three presses, one read").toBe(1);
      await vi.waitFor(() => expect(gate.holding()).toBe(0));
      // The next press reads again: nothing is kept of the one that failed.
      gate.answer = { status: 200, body: list([cancelled()]) };
      expect((await read()).body.entries).toHaveLength(1);
    }, 30_000);
  }

  it("no gate set, or one that cannot be used: said so, and nothing is sent", async () => {
    const before = gate.connections();
    for (const [url, key] of [[undefined, undefined], [gate.url, undefined], [undefined, REVIEW_KEY], ["not an address", REVIEW_KEY], ["file:///etc/x", REVIEW_KEY], [gate.url, "a key\u00a0with a space"]] as const) {
      set(url, key);
      const res = await read();
      expect([res.status, res.body.code], `${url} ${key}`).toEqual([503, "action_gate_not_configured"]);
    }
    expect(gate.connections()).toBe(before);
    expect(logged.join("\n")).not.toContain("with a space");
  });
});

describe("who reads it, and the key", () => {
  it("someone who is not an administrator is refused, and nothing is sent to the gate", async () => {
    const made = await admin.post("/api/users").send({ username: "analyst", password: "a-long-enough-one-1", role: "user" }); // pragma: allowlist secret
    expect(made.status, JSON.stringify(made.body)).toBeLessThan(300);
    const analyst = await signIn(app, "analyst", "a-long-enough-one-1"); // pragma: allowlist secret
    const before = gate.connections();
    expect((await analyst.get(LIST)).status).toBe(403);
    expect((await request(app).get(LIST)).status).toBe(401);
    expect(gate.connections()).toBe(before);
  });

  it("the key is in no answer and no log line, even where the gate sends it back", async () => {
    const echoes: GateAnswer[] = [
      { status: 200, body: list([cancelled({ approver: `you sent ${REVIEW_KEY}` })], { rows_unreadable: `for ${REVIEW_KEY}` }) },
      { status: 401, body: { detail: `no such key: ${REVIEW_KEY}` } }, { status: 500, body: REVIEW_KEY }, "close",
    ];
    loadActionGate();
    for (const answer of echoes) {
      gate.answer = answer;
      expect(JSON.stringify((await read()).body)).not.toContain(REVIEW_KEY);
    }
    expect(logged.join("\n")).not.toContain(REVIEW_KEY);
  });
});
