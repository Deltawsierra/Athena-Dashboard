import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "fs";
import http from "http";
import type { AddressInfo } from "net";
import path from "path";
import ts from "typescript";
import { MAX_ANSWER_BYTES, bodyOf, bodyOfMessage, stopSentAgain } from "../server/answer-body";

/**
 * SAFETY: the engine's, Athena-Backend's and the assistant's answers are read on
 * the event loop every Stop is answered on, so each is read within a limit
 * (server/answer-body.ts). No server file reads one any other way: found with
 * the TypeScript parser, so a new read that has no limit fails here.
 *
 * Each place on the list below says why it may. Files named for settings are left
 * out of the walk, as they are out of every search of this repo.
 */

const ROOT = path.resolve(__dirname, "..");

/** Where an answer is read other than through server/answer-body.ts, how often, and what bounds it. */
const ALLOWED: Record<string, { times: number; why: string }> = {
  "server/answer-body.ts getReader": { times: 1, why: "bodyOf itself" },
  "server/answer-body.ts on(data)": { times: 1, why: "bodyOfMessage itself" },
  "server/assurance.ts getReader": { times: 1, why: "refusalCode: bounded by REFUSAL_BODY_BYTES and REFUSAL_BODY_MS" },
  "server/backend-health.ts on(data)": { times: 1, why: "bounded by backendHealthTiming.maxBodyBytes" },
  "server/economics.ts getReader": { times: 1, why: "heldBytes: bounded by RECEIPT_MAX_BYTES" },
  "server/economics.ts fromWeb": { times: 1, why: "a document passed on to the browser as it comes: never held, never parsed" },
  "server/rule-map.ts getReader": { times: 1, why: "bytesWithin: an export's bytes, bounded by RULE_MAP_EXPORT_MAX_BYTES" },
  "server/routes.ts fromWeb": { times: 1, why: "the backend's report passed on to the browser as it comes: never held, never parsed" },
  "server/control-plane.ts toWeb": { times: 1, why: "a node:http answer given fetch's shape: read by whoever is handed it, through bodyOf" },
  "server/engine.ts arrayBuffer": { times: 1, why: "an empty data: address, asked at start-up so fetch is loaded: no service answers it" },
};

/** What reads an answer whole when called with nothing. */
const WHOLE = new Set(["text", "json", "arrayBuffer", "blob", "bytes", "formData"]);

/** Every place in a file's source that reads an answer, by how. */
function readsIn(source: string, name = "a.ts"): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const called = node.expression.name.text;
      const first = node.arguments[0];
      if (WHOLE.has(called) && node.arguments.length === 0) found.push(called);
      else if (called === "getReader" || called === "fromWeb" || called === "toWeb") found.push(called);
      else if (called === "on" && first && ts.isStringLiteralLike(first) && (first.text === "data" || first.text === "readable")) found.push(`on(${first.text})`);
    }
    if (ts.isForOfStatement(node) && node.awaitModifier) found.push("for await");
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function serverFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (/settings/i.test(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return serverFiles(full);
    return /\.(ts|mjs|js)$/.test(entry.name) ? [full] : [];
  });
}

describe("every answer another service sends is read within a limit", () => {
  it("the walk finds each way of reading one, and nothing that only looks like it", () => {
    expect(readsIn("await response.text(); (await fetch(u)).json(); r.arrayBuffer(); r.body!.getReader(); res.on('data', f); for await (const c of r.body) {}"))
      .toEqual(["text", "json", "arrayBuffer", "getReader", "on(data)", "for await"]);
    expect(readsIn("res.json({ a: 1 }); z.text; text(raw); res.on('end', f); JSON.parse(raw);")).toEqual([]);
  });

  it("no server file reads one any other way", () => {
    const counted: Record<string, number> = {};
    for (const full of serverFiles(path.join(ROOT, "server"))) {
      const name = path.relative(ROOT, full).split(path.sep).join("/");
      for (const how of readsIn(fs.readFileSync(full, "utf8"), name)) counted[`${name} ${how}`] = (counted[`${name} ${how}`] ?? 0) + 1;
    }
    expect(counted, "read it with server/answer-body.ts, or list it above with what bounds it")
      .toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([where, { times }]) => [where, times])));
  });
});

describe("the reader", () => {
  let server: http.Server;
  let url = "";
  /** What the server answers next: the pieces of a body, each written on its own; `cut` closes the connection after them. */
  let pieces: Buffer[] = [];
  let cut = false;
  beforeAll(async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(200, cut ? { "Content-Length": "1000000" } : {});
      void (async () => {
        for (const piece of pieces) { res.write(piece); await new Promise((r) => setTimeout(r, 5)); }
        if (cut) res.destroy(); else res.end();
      })();
    });
    await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });
  afterAll(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(() => r(null))); });

  /** Both readers on the same answer: fetch's, and node:http's. */
  async function both(limit: number) {
    const viaFetch = await bodyOf(await fetch(url), limit);
    const viaHttp = await new Promise<Awaited<ReturnType<typeof bodyOf>>>((resolve, reject) => {
      const req = http.get(url, { agent: false }, (res) => { bodyOfMessage(res, () => { req.destroy(); }, limit).then(resolve, reject); });
      req.on("error", () => undefined);
    });
    expect(viaHttp).toEqual(viaFetch);
    return viaFetch;
  }

  it("an answer of exactly the limit is whole; one byte more is cut, and says so", async () => {
    pieces = [Buffer.from("x".repeat(1000))];
    expect(await both(1000)).toEqual({ text: "x".repeat(1000), cut: false });
    expect(await both(999)).toEqual({ text: "x".repeat(999), cut: true });
    pieces = [Buffer.from("x".repeat(600)), Buffer.from("y".repeat(600))];
    expect(await both(1000)).toEqual({ text: "x".repeat(600) + "y".repeat(400), cut: true });
    expect((await both(1200)).cut).toBe(false);
  });

  it("the limit is in bytes, and a character that arrives in two pieces is one character", async () => {
    const bytes = Buffer.from("é😀é");
    pieces = [bytes.subarray(0, 1), bytes.subarray(1, 4), bytes.subarray(4)];
    expect(await both(bytes.length)).toEqual({ text: "é😀é", cut: false });
    expect((await both(bytes.length - 1)).cut).toBe(true);
  });

  it("an empty answer is empty, and one whose connection closed before it ended is no answer", async () => {
    pieces = [];
    expect(await both(10)).toEqual({ text: "", cut: false });
    expect(await bodyOf(new Response(null))).toEqual({ text: "", cut: false });
    pieces = [Buffer.from("half")];
    cut = true;
    try {
      await expect(both(1000)).rejects.toThrow();
      await expect(new Promise((resolve, reject) => {
        const req = http.get(url, { agent: false }, (res) => { res.on("error", () => undefined); bodyOfMessage(res, () => { req.destroy(); }).then(resolve, reject); });
        req.on("error", () => undefined);
      })).rejects.toThrow();
    } finally {
      cut = false;
    }
  });

  it("the limit is the one every read has: 4 MiB", () => {
    expect(MAX_ANSWER_BYTES).toBe(4 * 1024 * 1024);
  });
});

describe("a stop whose answer is too large to read", () => {
  class Large extends Error {}
  const answer = (status: number, said: string | Error) => ({ status, ok: status >= 200 && status < 300, said, body: { cancel: async () => undefined } });
  type Said = ReturnType<typeof answer>;
  const read = async (one: Said) => { if (one.said instanceof Error) throw one.said; return one.said; };
  const settle = (first: Said, second: () => Promise<Said>) => {
    let sent = 0;
    return stopSentAgain(first, {
      read, again: () => { sent += 1; return second(); },
      tooLarge: (cause) => cause instanceof Large, unknown: (why) => new Error(`unknown: ${why}`),
    }).then((got) => ({ said: got.said, sent }), (cause: Error) => ({ failed: cause.message, sent }));
  };

  it("one that can be read is not sent again, and neither is one that failed another way", async () => {
    expect(await settle(answer(200, "taken"), async () => answer(200, "again"))).toEqual({ said: "taken", sent: 0 });
    expect(await settle(answer(200, new Error("stalled")), async () => answer(200, "again"))).toEqual({ failed: "stalled", sent: 0 });
  });

  it("is sent once more, and only a second 2xx that was read is its answer", async () => {
    const large = answer(200, new Large());
    expect(await settle(large, async () => answer(200, "taken"))).toEqual({ said: "taken", sent: 1 });
    for (const second of [answer(200, new Large()), answer(200, new Error("stalled")), answer(400, "refused"), answer(500, "failed")]) {
      const got = await settle(large, async () => second);
      expect(got.sent).toBe(1);
      expect("failed" in got && got.failed).toMatch(/^unknown: /);
    }
    const none = await settle(large, async () => { throw new Error("no connection"); });
    expect("failed" in none && none.failed).toMatch(/^unknown: .*no answer came: no connection/);
  });
});
