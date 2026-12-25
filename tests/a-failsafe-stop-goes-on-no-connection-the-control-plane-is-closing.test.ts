import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { makeApp, signIn } from "./helpers";
import { newServiceToken } from "./helpers/control-plane-stand-in";

/**
 * SAFETY: no failsafe stop goes on a connection the control plane is closing.
 *
 * A server closes a connection it has kept open once it has been quiet for a
 * while, and what is written on it meanwhile is reset, unread. The console reads
 * the failsafe state every few seconds, so a connection was nearly always kept,
 * and a pause drafted, or a signature relayed, as the control plane closed it was
 * lost: "read ECONNRESET", and no command there. The engine's stops and the
 * deployment pauses go on a connection of their own; so do these.
 */

vi.setConfig({ testTimeout: 60_000 });

const COMMAND = { uuid: "11111111-2222-4333-8444-555555555555", engine_id: "engine-1", action: "pause", nonce: "n", status: "pending", signers: [], required_signatures: 1, signing_bytes: "00" };

let server: http.Server;
let admin: Awaited<ReturnType<typeof signIn>>;
/** What was read whole, and on which connection; and how many connections were reset with a request on them. */
let read: Array<{ what: string; port: number | undefined }> = [];
let reset = 0;

beforeEach(async () => {
  read = [];
  reset = 0;
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const { socket } = req;
      const path = (req.url ?? "").split("?")[0];
      read.push({ what: `${req.method} ${path}`, port: socket.remotePort });
      res.writeHead(req.method === "POST" && path === "/api/failsafe/commands/" ? 201 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(path === "/api/token/" ? { access: "access-1", refresh: "refresh-1" }
        : path === "/api/failsafe/state/" ? { engine_id: "engine-1", engine_state: null, engine_state_available: false, awaiting_signatures: [], ready: [], recent: [] }
          : path === "/api/failsafe/commands/" && req.method === "GET" ? [COMMAND] : COMMAND));
      // Kept open, and about to be closed: whatever is written on it from now on is never read.
      res.once("finish", () => setImmediate(() => {
        socket.removeAllListeners("data");
        socket.on("data", () => { reset += 1; socket.resetAndDestroy(); });
        socket.resume();
      }));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.ATHENA_FAILSAFE_USER = "svc-failsafe";
  process.env.ATHENA_FAILSAFE_PASSWORD = "svc-password"; // pragma: allowlist secret
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  for (const name of ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD", "ATHENA_FAILSAFE_SERVICE_TOKEN"]) delete process.env[name];
});

const boot = async () => {
  vi.resetModules();
  admin = await signIn(await makeApp());
};
/** The page's own poll, which leaves a connection open behind it. */
async function polled() {
  await admin.get("/api/failsafe/state?engineId=engine-1");
  await new Promise((r) => setTimeout(r, 30));
}
const drafted = () => read.filter((one) => one.what === "POST /api/failsafe/commands/").length;

describe.each([["with the service token", true], ["on the service account's own sign-in", false]])("%s", (_how, token) => {
  beforeEach(async () => {
    if (token) process.env.ATHENA_FAILSAFE_SERVICE_TOKEN = newServiceToken();
    await boot();
  });

  it.each(["pause", "stand_down", "terminate"])("a %s drafted just as the kept connection is closed reaches the control plane", async (action) => {
    await polled();
    const answer = await admin.post("/api/failsafe/commands").send({ action, engineId: "engine-1", reason: "now" });
    expect(answer.status, JSON.stringify(answer.body)).toBe(201);
    expect(drafted()).toBe(1);
    expect(reset, "nothing of it was written on the one being closed").toBe(0);
  });

  it("so does a signature on one", async () => {
    await polled();
    const answer = await admin.post(`/api/failsafe/commands/${COMMAND.uuid}/signatures`).send({ keyId: "k1", sig: "abcd" });
    expect(answer.status, JSON.stringify(answer.body)).toBeLessThan(300);
    expect(read.filter((one) => one.what.endsWith("/signatures/")).length).toBe(1);
  });
});
