import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

import { makeApp, signIn } from "./helpers";
import { controlPlaneStandIn, newServiceToken, type ControlPlaneStandIn, type TokenFault } from "./helpers/control-plane-stand-in";

/**
 * With ATHENA_FAILSAFE_SERVICE_TOKEN set, a resume or a release can be found,
 * read and signed in the console, and no stop waits for what that takes.
 *
 * The control plane shows the service token the stops in flight and nothing
 * else, and the stand-in here answers the same way. What the token is not shown
 * is read as the console's own account, and only then (server/failsafe.ts
 * asOwnAccount). The second test holds that account's sign-in unanswered: every
 * draft, read and signature of a stop is answered while it is still held.
 */
const TOKEN = newServiceToken();
let plane: ControlPlaneStandIn | null = null;
afterEach(async () => {
  await plane?.close();
  plane = null;
  for (const name of ["URL", "USER", "PASSWORD", "SERVICE_TOKEN"]) delete process.env[`ATHENA_FAILSAFE_${name}`];
});

async function boot(serviceSignIn: TokenFault | null = null) {
  const p = plane = await controlPlaneStandIn({ serviceToken: TOKEN });
  Object.assign(process.env, {
    ATHENA_FAILSAFE_URL: p.url, ATHENA_FAILSAFE_USER: "svc-failsafe", ATHENA_FAILSAFE_PASSWORD: "svc-password", ATHENA_FAILSAFE_SERVICE_TOKEN: TOKEN, // pragma: allowlist secret
  });
  vi.resetModules();
  const app = await makeApp();
  const failsafe = await import("../server/failsafe");
  failsafe.failsafeTimeouts.accountReadMs = serviceSignIn === "hang" ? 300 : 5_000;
  const admin = await signIn(app); // the person's own sign-in to the control plane goes through first
  p.settings.signIn = serviceSignIn;
  return { p, admin, failsafe };
}
const accountSignIns = (p: ControlPlaneStandIn) => p.seen.filter((one) => one.path === "/api/token/" && one.account === "svc-failsafe").length;

describe("with the service token set", () => {
  it("a release is drafted, found by the second operator, read with its signing bytes, and signed as the signed-in person", async () => {
    const { p, admin, failsafe } = await boot();
    const uuid = (await admin.post("/api/failsafe/commands").send({ action: "release", engineId: "engine-1", reason: "clear" })).body.command.uuid;
    failsafe._resetForTests(); // another console, or this one restarted: nothing is remembered

    const state = (await admin.get("/api/failsafe/state")).body;
    expect(state).toMatchObject({ startsApart: true, awaitingSignatures: [] });
    expect((await admin.get("/api/failsafe/starts?engineId=engine-1")).body.awaitingSignatures.map((one: { uuid: string }) => one.uuid)).toEqual([uuid]);
    const read = await admin.get(`/api/failsafe/commands/${uuid}`);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ command: { action: "release" }, signingBytes: "00", draft: { action: "release" } });
    // Asked with the token first; the account only for what the token was not shown, and without the token.
    expect(p.seen.filter((one) => one.path.endsWith(`/commands/${uuid}/`)).map((one) => one.by)).toEqual(["service token", "bearer"]);

    expect((await admin.post(`/api/failsafe/commands/${uuid}/signatures`).send({ keyId: "k1", sig: "abcd" })).status).toBe(200);
    expect(p.seen.at(-1)).toMatchObject({ by: "bearer", account: "admin", serviceToken: undefined });
    // A command nobody holds is still no such command.
    expect((await admin.get(`/api/failsafe/commands/${randomUUID()}`)).status).toBe(404);
  }, 30_000);

  it("every draft, read and signature of a stop is answered while the account's sign-in hangs; the release alone is not, and says why", async () => {
    const { p, admin } = await boot("hang");
    const release = p.command("release");
    // A stop whose draft was superseded is not shown to the token, and can still be signed: nothing waits to learn what it is.
    const superseded = p.command("pause", "superseded");
    const waiting = admin.get(`/api/failsafe/commands/${release}`).then((res) => res);
    await p.waitFor((one) => one.path === "/api/token/" && one.account === "svc-failsafe");

    for (const action of ["pause", "stand_down", "terminate"]) {
      const drafted = await admin.post("/api/failsafe/commands").send({ action, engineId: "engine-1", reason: "x" });
      expect(drafted.status, action).toBe(201);
      const uuid = drafted.body.command.uuid;
      expect((await admin.get(`/api/failsafe/commands/${uuid}`)).body.command.action).toBe(action);
      expect((await admin.post(`/api/failsafe/commands/${uuid}/signatures`).send({ keyId: "k1", sig: "abcd" })).status, action).toBe(200);
    }
    expect((await admin.get("/api/failsafe/state")).status).toBe(200);
    expect((await admin.post(`/api/failsafe/commands/${superseded}/signatures`).send({ keyId: "k1", sig: "abcd" })).status).toBe(200);
    // All of it with the sign-in still unanswered, asked for once, and nothing of a stop sent without the token.
    expect(p.holding()).toBe(true);
    expect(accountSignIns(p)).toBe(1);
    expect(p.seen.filter((one) => one.path.startsWith("/api/failsafe/") && one.by !== "service token")).toEqual([]);

    const refused = await waiting;
    expect(refused.status).toBe(503);
    expect(refused.body.error).toMatch(/service token shows this console the stops in flight only.*own account.*ATHENA_FAILSAFE_USER and ATHENA_FAILSAFE_PASSWORD/s);
  }, 30_000);

  it("an account the control plane refuses is said, and its sign-in is not tried again on every read", async () => {
    const { p, admin } = await boot(401);
    const release = p.command("release");
    for (let reads = 0; reads < 3; reads += 1) {
      const res = await admin.get(`/api/failsafe/commands/${release}`);
      expect(res.status).toBe(503);
      expect(res.body.error).toContain("rejected the service credential");
    }
    expect(accountSignIns(p)).toBe(1);
  }, 30_000);
});
