import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import Database from "better-sqlite3";

import { TEST_ADMIN_PASSWORD } from "./test-admin";
import { killSwitch, newData, NEXT_PASSWORD, setPassword, signIn, start, type Started } from "./helpers/the-built-server";

/** What is typed where the sign-in is not meant to succeed. */
const NOBODYS = ["no", "body", "has", "this"].join("-");

/**
 * SAFETY: a disk that takes no more writes keeps nobody from a Stop.
 *
 * A sign-in writes a line of the activity log, and on a full disk that line's
 * failure refused the sign-in; and a server started on a full disk could not open
 * its database at all -- SQLite writes an index beside it before the first read --
 * though every account in it could still be read. Either way nobody could sign in,
 * and nobody signed in means no Stop, no pause and no kill switch from this console.
 *
 * The built server is started with a limit of no bytes on every file it writes, as
 * a full disk is (the kernel's own limit, lifted again while it runs): the reads
 * go on and every write fails. Whoever has the password signs in and presses the
 * kill switch, and its stop must reach the engine. A password is checked as ever,
 * and where the accounts cannot be read nobody signs in.
 */

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

const has = process.platform === "linux" && spawnSync("prlimit", ["--version"]).status === 0;
const FULL = { under: (node: string, server: string) => ["prlimit", "--fsize=0:", node, server] };

/** From now on the disk takes nothing the server writes; or all of it again. */
function disk(server: Started, room: boolean): void {
  expect(spawnSync("prlimit", ["--pid", String(server.child.pid), `--fsize=${room ? "unlimited" : "0"}:`]).status).toBe(0);
}

const health = async (server: Started) => JSON.parse((await server.ask("GET", "/health")).body) as Record<string, unknown>;

/** Everything the server says, as it says it. */
function said(server: Started): () => string {
  let text = "";
  for (const stream of [server.child.stdout!, server.child.stderr!]) stream.setEncoding("utf8").on("data", (piece: string) => { text += piece; });
  return () => text;
}

describe.runIf(has)("a disk that is full", () => {
  it("filled while the server runs: a sign-in is let in, its stop goes, and it is said that nothing is saved until it is again", async () => {
    const server = await start(["ignore", "pipe", "pipe"]);
    const text = said(server);
    expect(await health(server)).toEqual({ status: "ok" });
    await setPassword(server);
    disk(server, false);

    const cookie = await signIn(server, NEXT_PASSWORD);
    expect(JSON.parse((await server.ask("GET", "/api/auth/check", undefined, cookie)).body)).toMatchObject({ authenticated: true, user: { username: "admin", role: "admin" } });
    // Asked for a write, it says what is so, and never that the server is at fault.
    const refused = await server.ask("POST", "/api/clients", { name: "A client", company: "Company", email: "client@example.test" }, cookie);
    expect(refused.status).toBe(503);
    expect(JSON.parse(refused.body).message).toMatch(/not saved/);
    // The flag cannot be kept, and says so; the stop goes.
    expect((await killSwitch(server, cookie)).body).toMatch(/memory/);

    expect(await health(server)).toMatchObject({ status: "degraded", store: { saves: false, reads: true, since: expect.stringMatching(/^\d{4}-/) } });
    await vi.waitFor(() => expect(text()).toMatch(/\[store\] nothing is being saved/i));
    expect(text().match(/\[store\] nothing is being saved/gi), "once, not at every write").toHaveLength(1);

    // Signing out is a sign-out, recorded or not.
    expect((await server.ask("POST", "/api/auth/logout", {}, cookie)).status).toBe(200);

    disk(server, true);
    await signIn(server, NEXT_PASSWORD);
    await vi.waitFor(async () => expect(await health(server)).toEqual({ status: "ok" }), { timeout: 15_000 });
    // Said from the output's own queue, so it may come after the answer that all is well.
    await vi.waitFor(() => expect(text()).toMatch(/\[store\] Saving again: \d+ writes? .*not saved/), { timeout: 15_000 });
  });

  it("full before the server starts: the accounts are read, a sign-in is let in and its stop goes; no check is weaker", async () => {
    const data = newData();
    const before = await start(["ignore", "pipe", "pipe"], { data });
    await signIn(before);
    before.child.kill("SIGKILL");
    await vi.waitFor(() => expect(before.child.signalCode).toBe("SIGKILL"));
    // An account whose hash an early release wrote: a sign-in writes it anew, which a full disk does not take either.
    const early = crypto.createHash("sha256").update(TEST_ADMIN_PASSWORD).digest("hex");
    const hashed = () => {
      const file = new Database(path.join(data, "athena.db"));
      try {
        return (file.prepare("SELECT password FROM users WHERE username = 'admin'").get() as { password: string }).password;
      } finally {
        file.close();
      }
    };
    const file = new Database(path.join(data, "athena.db"));
    file.prepare("UPDATE users SET password = ? WHERE username = 'admin'").run(early);
    file.close();

    const server = await start(["ignore", "pipe", "pipe"], { data, ...FULL });
    const text = said(server);
    const wrong = async () => (await server.ask("POST", "/api/auth/login", { username: "nobody-here", password: NOBODYS })).status;
    expect(await wrong()).toBe(401);
    expect((await killSwitch(server)).body).toMatch(/memory/);
    expect(await health(server)).toMatchObject({ status: "degraded", store: { saves: false, reads: true } });
    // The limit on wrong passwords counts as ever: in memory.
    const answers: number[] = [];
    for (let i = 0; i < 12; i += 1) answers.push(await wrong());
    expect(answers).toContain(429);

    // With room again the database is opened as it always is, and saves.
    disk(server, true);
    await vi.waitFor(() => expect(text()).toMatch(/\[db\] the database is open as usual again/), { timeout: 40_000, interval: 250 });
    await signIn(server);
    await vi.waitFor(async () => expect(await health(server)).toEqual({ status: "ok" }), { timeout: 15_000 });
    expect(hashed(), "rehashed by the sign-in that could").not.toBe(early);
  });

  it("with no accounts it can read: nobody signs in, and the answer says what still stops without this console", async () => {
    const server = await start(["ignore", "pipe", "pipe"], FULL);
    const answer = await server.ask("POST", "/api/auth/login", { username: "admin", password: NOBODYS });
    expect(answer.status).toBe(503);
    expect(answer.cookie).toBe("");
    const { message } = JSON.parse(answer.body) as { message: string };
    expect(message).toMatch(/cannot read its accounts/);
    expect(message).toMatch(/mythos-failsafe/);
    expect(message).toMatch(/engine's own key/);
    expect(await health(server)).toMatchObject({ status: "degraded", store: { saves: false, reads: false } });
  });
});
