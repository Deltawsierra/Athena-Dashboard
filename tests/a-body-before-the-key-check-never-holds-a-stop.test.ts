import { beforeAll, describe, expect, it } from "vitest";
import http from "node:http";
import { performance } from "node:perf_hooks";

import { killSwitch, signIn, start, type Started } from "./helpers/the-built-server";

/**
 * SAFETY: a request's body is read before its session or key is looked at (server/app.ts),
 * so someone who never signs in still has a body parsed on the loop a stop runs on.
 *
 * Each round presses the kill switch alone, then again while ordinary JSON and form bodies
 * near the 100 kB limit are being read and refused. What the bodies add is read against the
 * same round's own quiet press; a machine loaded many times over still stretches it. The bodies
 * are large and well formed: this says what reading costs a stop, and nothing about any one flaw.
 */
const BODIES = 24;
const ROUNDS = 5;
/** What a crowd of bodies may add to a stop, over the quiet press of the same round. */
const ADDED_BOUND_MS = 400;

const json = JSON.stringify(Array.from({ length: 2_050 }, (_, id) => ({ id, name: `record ${id}`, open: true })));
const form = Array.from({ length: 900 }, (_, id) => `field${id}=${"x".repeat(90)}`).join("&");

/** One unsigned request with a large body; resolves to the status it was refused with. */
function send(port: number, type: string, body: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method: "POST", path: "/api/scans", agent: false, headers: { "Content-Type": type, "Content-Length": Buffer.byteLength(body) } },
      (res) => { res.resume(); res.on("end", () => resolve(res.statusCode ?? 0)); },
    );
    req.on("error", reject);
    req.end(body);
  });
}

const crowd = (port: number) => Promise.all(Array.from({ length: BODIES }, (_, i) =>
  i % 2 ? send(port, "application/x-www-form-urlencoded", form) : send(port, "application/json", json)));

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

describe("a body read before the key check never holds a stop", () => {
  let server: Started;
  let cookie: string;

  beforeAll(async () => {
    server = await start(["ignore", "ignore", "ignore"]);
    cookie = await signIn(server);
  });

  const press = async () => {
    const pressed = performance.now();
    await killSwitch(server, cookie);
    return performance.now() - pressed;
  };

  it("a crowd of large bodies from nobody signed in adds little to the kill switch's stop", async () => {
    for (const body of [json, form]) {
      expect(body.length).toBeGreaterThan(80 * 1024);
      expect(body.length).toBeLessThan(100 * 1024);
    }
    const quiet: number[] = [];
    const crowded: number[] = [];
    for (let round = 0; round < ROUNDS; round += 1) {
      quiet.push(await press());
      const refused = crowd(server.port);
      crowded.push(await press());
      // Each was refused for who sent it, not for its size: a body turned away unread measures nothing.
      for (const status of await refused) {
        expect(status).toBeGreaterThanOrEqual(400);
        expect(status).toBeLessThan(500);
        expect(status).not.toBe(413);
      }
    }
    const added = crowded.map((ms, round) => ms - quiet[round]);
    const show = (values: number[]) => values.map((ms) => ms.toFixed(0)).join(" ");
    console.log(`[stop beside bodies] quiet ${show(quiet)} | crowded ${show(crowded)} | added ${show(added)}, median ${median(added).toFixed(0)} ms`);
    expect(median(added)).toBeLessThanOrEqual(ADDED_BOUND_MS);
  });
});
