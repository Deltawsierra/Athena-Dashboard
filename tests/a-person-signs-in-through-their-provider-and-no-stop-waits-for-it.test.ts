import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { oidcStandIn, type OidcStandIn } from "./helpers/oidc-stand-in";
import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";

/**
 * Signing in through an identity provider (server/oidc.ts), against a provider of the
 * test's own that can be made to misbehave: who gets in, who does not, what each broken
 * or forged answer comes to, and that no stop waits for any of it.
 */
const ENV = ["ATHENA_OIDC_ISSUER", "ATHENA_OIDC_CLIENT_ID", "ATHENA_OIDC_CLIENT_SECRET", "ATHENA_OIDC_LABEL", "ATHENA_PUBLIC_URL", "ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY"];
const PUBLIC = "http://127.0.0.1:5999";
const SECRET = "the-console-s-own-client-secret"; // pragma: allowlist secret

let provider: OidcStandIn;
let engine: http.Server;
let engineCalls: string[];
let app: Express;
let admin: ReturnType<typeof request.agent>;
let storage: typeof import("../server/storage-unified")["storage"];
let oidc: typeof import("../server/oidc");
let auth: typeof import("../server/auth");
let said: string[];

async function boot() {
  vi.resetModules();
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  ({ storage } = await import("../server/storage-unified"));
  oidc = await import("../server/oidc");
  auth = await import("../server/auth");
  app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  admin = request.agent(app);
  await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
}

beforeEach(async () => {
  provider = await oidcStandIn();
  engineCalls = [];
  engine = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      engineCalls.push(`${req.method} ${req.url}`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(req.url === "/api/scans/active" ? { active: [{ run_id: "run-1", target: "https://t.example/", kind: "scan", state: "running" }] } : {}));
    });
  });
  await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, {
    ATHENA_OIDC_ISSUER: provider.issuer, ATHENA_OIDC_CLIENT_ID: provider.clientId, ATHENA_OIDC_CLIENT_SECRET: SECRET, ATHENA_OIDC_LABEL: "Example Works",
    ATHENA_PUBLIC_URL: PUBLIC, ATHENA_ENGINE_URL: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "ce_op_test",
  });
  said = [];
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...words: unknown[]) => void said.push(words.map(String).join(" ")));
  await boot();
}, 120_000);
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await provider.close();
  engine.closeAllConnections?.();
  await new Promise<void>((done) => engine.close(() => done()));
  for (const name of ENV) delete process.env[name];
});

/** The browser at the provider: where it is sent back to. */
async function atTheProvider(url: string): Promise<string> {
  const answer = await fetch(url, { redirect: "manual" });
  const back = new URL(answer.headers.get("location")!);
  expect(back.origin).toBe(PUBLIC);
  return back.pathname + back.search;
}

/** A whole sign-in in one browser: where it ends, and the browser. */
async function signInThrough(agent = request.agent(app)) {
  const start = await agent.get("/api/auth/oidc/start");
  expect(start.status).toBe(302);
  if (!start.headers.location.startsWith(provider.issuer)) return { agent, ended: start.headers.location as string, came: "" };
  const came = await atTheProvider(start.headers.location);
  const back = await agent.get(came);
  return { agent, ended: back.headers.location as string, came };
}

/** The provider's person, given an account here by the administrator. */
async function accepted(role = "user", username = "ann") {
  expect((await signInThrough()).ended).toBe("/?signin=no_role");
  const { people } = (await admin.get("/api/provider-identities")).body;
  expect((await admin.post(`/api/provider-identities/${people[0].id}/accept`).send({ username, role })).status).toBe(201);
  return people[0].id as string;
}
const whoIs = async (agent: ReturnType<typeof request.agent>) => (await agent.get("/api/auth/check")).body;

describe("signing in through an identity provider", () => {
  it("gives somebody nobody here has mapped nothing, and the account an administrator gives them after that", async () => {
    expect((await request(app).get("/api/auth/providers")).body).toEqual({ oidc: { label: "Example Works" } });
    const first = await signInThrough();
    expect(first.ended).toBe("/?signin=no_role");
    expect(await whoIs(first.agent)).toEqual({ authenticated: false });
    expect((await first.agent.get("/api/clients")).status).toBe(401);
    expect(await storage.getAllUsers()).toHaveLength(1);
    const { people } = (await admin.get("/api/provider-identities")).body;
    expect(people).toMatchObject([{ subject: "person-1", name: "Person person-1", email: "person-1@people.test", userId: null, username: null }]);
    expect((await admin.post(`/api/provider-identities/${people[0].id}/accept`).send({ username: "ann", role: "user" })).status).toBe(201);
    const second = await signInThrough();
    expect(second.ended).toBe("/");
    expect(await whoIs(second.agent)).toMatchObject({ authenticated: true, user: { username: "ann", role: "user" } });
    expect((await second.agent.get("/api/clients")).status).toBe(200);
    expect((await second.agent.get("/api/users")).status).toBe(403);
    // Nobody signs in to that account with a password, and nobody is given it twice.
    expect((await admin.post(`/api/provider-identities/${people[0].id}/accept`).send({ username: "ben", role: "user" })).status).toBe(409);
  });

  it("takes the issuer and the subject for who somebody is, whatever name or address the provider gives them", async () => {
    await accepted("user", "ann");
    provider.answers.subject = "person-2";
    provider.answers.claims = { name: "Person person-1", email: "person-1@people.test", preferred_username: "admin" };
    expect((await signInThrough()).ended).toBe("/?signin=no_role");
  });

  it.each([
    ["an ID token signed with a key nobody published", () => { provider.answers.signed = "unpublished"; }],
    ["an ID token signed with no key at all", () => { provider.answers.signed = "none"; }],
    ["an ID token signed with the public key as a shared secret", () => { provider.answers.signed = "public_key_as_secret"; }],
    ["another issuer", () => { provider.answers.claims = { iss: "https://elsewhere.test" }; }],
    ["another audience", () => { provider.answers.claims = { aud: "another-console" }; }],
    ["an audience beside this console", () => { provider.answers.claims = { aud: ["console", "another-console"], azp: "console" }; }],
    ["an ID token that has expired", () => { provider.answers.claims = { iat: 1_700_000_000, exp: 1_700_000_300 }; }],
    ["another sign-in's nonce", () => { provider.answers.claims = { nonce: "not-the-one-that-was-sent" }; }],
    ["no subject", () => { provider.answers.claims = { sub: undefined }; }],
    ["a refusal of the code", () => { provider.answers.token = "refuses"; }],
  ])("opens nothing for %s", async (_what, misbehave) => {
    await accepted("admin");
    misbehave();
    const { agent, ended } = await signInThrough();
    expect(ended).toBe("/?signin=not_accepted");
    expect(await whoIs(agent)).toEqual({ authenticated: false });
  });

  it("uses an attempt once, in the browser that began it, and no answer decides where the browser goes", async () => {
    await accepted("admin");
    const { agent, came } = await signInThrough();
    // The same answer again, in the same browser and in another.
    expect((await agent.get(came)).headers.location).toBe("/?signin=expired");
    const mine = request.agent(app);
    const start = await mine.get("/api/auth/oidc/start");
    const back = await atTheProvider(start.headers.location);
    const theirs = request.agent(app);
    expect((await theirs.get(back)).headers.location).toBe("/?signin=expired");
    await theirs.get("/api/auth/oidc/start");
    expect((await theirs.get(back)).headers.location).toBe("/?signin=not_accepted");
    expect(await whoIs(theirs)).toEqual({ authenticated: false });
    // An address in the answer is not followed, and a Host header does not move the callback.
    expect((await mine.get(`${back}&next=https%3A%2F%2Felsewhere.test&returnTo=//elsewhere.test`)).headers.location).toBe("/");
    const hosted = await request(app).get("/api/auth/oidc/start").set("Host", "elsewhere.test").set("X-Forwarded-Host", "elsewhere.test");
    expect(new URL(hosted.headers.location).searchParams.get("redirect_uri")).toBe(`${PUBLIC}/api/auth/oidc/callback`);
  });

  it("says a cancelled sign-in and a provider that is away for what they are, and the password sign-in goes on", async () => {
    provider.answers.error = "access_denied";
    expect((await signInThrough()).ended).toBe("/?signin=cancelled");
    provider.answers.error = null;
    provider.answers.token = "drops";
    expect((await signInThrough()).ended).toBe("/?signin=unreachable");
    await provider.close();
    await boot();
    expect((await signInThrough()).ended).toBe("/?signin=unreachable");
    expect(await whoIs(admin)).toMatchObject({ authenticated: true });
    provider = await oidcStandIn();
  }, 60_000);

  it("with the provider silent, a person signed in through it sends every stop, and none asks it anything", async () => {
    await accepted("admin");
    const { agent } = await signInThrough();
    const client = await storage.createClient({ name: "R", company: "R", email: "r@r.test" });
    const scan = await storage.createTest({ clientId: client.id, testType: "vulnerability-scan", status: "running", findings: { runId: "run-7", target: "https://t.example/", results: [] } });
    provider.answers.token = "hangs";
    provider.answers.refresh = "hangs";
    // Other people's sign-ins hang at it meanwhile, as many as are let through at once and more.
    const hanging = Array.from({ length: 8 }, async () => {
      const one = request.agent(app);
      const start = await one.get("/api/auth/oidc/start");
      return one.get(await atTheProvider(start.headers.location)).then((r) => r.headers.location, () => "gone");
    });
    // Every one of them has been to the provider, and four, no more, wait on it for their answer.
    await vi.waitFor(() => {
      expect(provider.seen.filter((one) => one === "GET /authorize")).toHaveLength(2 + 8);
      expect(provider.seen.filter((one) => one === "POST /token")).toHaveLength(2 + 4);
    }, { timeout: 20_000 });
    const asked = provider.seen.length;
    expect((await agent.post(`/api/scans/${scan.id}/abort`).send({})).status).toBe(200);
    expect((await agent.get("/api/stop-list")).status).toBe(200);
    expect((await agent.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    expect(engineCalls.filter((one) => one.includes("abort")).length).toBeGreaterThanOrEqual(2);
    expect(provider.seen.length).toBe(asked);
    await provider.close();
    const ends = await Promise.all(hanging);
    expect(ends.every((one) => one === "/?signin=unreachable" || one === "/?signin=busy")).toBe(true);
    provider = await oidcStandIn();
  }, 60_000);

  it("eight hours after the sign-in a session holds its stops, and is asked to sign in again for the rest, never sent away", async () => {
    await accepted("admin");
    const { agent } = await signInThrough();
    expect((await agent.get("/api/clients")).status).toBe(200);
    const now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now + auth.PROVIDER_SESSION_MS + 1_000);
    const refused = await agent.get("/api/clients");
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("sign_in_again");
    expect((await agent.post("/api/clients").send({})).body.code).toBe("sign_in_again");
    expect((await agent.patch("/api/ai-control").send({ killSwitchEnabled: false })).status).toBe(403);
    expect(await whoIs(agent)).toMatchObject({ authenticated: true, stopsOnly: "old", user: { username: "ann" } });
    expect((await agent.get("/api/stop-list")).status).toBe(200);
    expect((await agent.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    // A password session is as it was.
    expect((await admin.get("/api/clients")).status).toBe(200);
  });

  /** Later: the provider is asked about the sessions it is time to ask about. */
  const later = async (ms: number) => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now + ms);
    await oidc.askAboutSessions();
  };
  const MINUTES = 60 * 1000;

  it("removed at the provider, a person holds only their stops within ten minutes, and nothing eight hours after signing in", async () => {
    await accepted("admin");
    const { agent } = await signInThrough();
    await later(5 * MINUTES);
    expect(provider.seen.filter((one) => one === "POST /token")).toHaveLength(2);
    // Still vouched for: asked, and goes on.
    await later(6 * MINUTES);
    expect(provider.seen.filter((one) => one === "POST /token")).toHaveLength(3);
    expect((await agent.get("/api/clients")).status).toBe(200);
    provider.answers.refresh = "no";
    await later(11 * MINUTES);
    expect((await agent.get("/api/clients")).body.code).toBe("sign_in_again");
    expect(await whoIs(agent)).toMatchObject({ authenticated: true, stopsOnly: "refused" });
    expect((await agent.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    await later(auth.PROVIDER_SESSION_MS);
    await vi.waitFor(async () => expect((await agent.get("/api/stop-list")).status).toBe(401));
  });

  it("a provider that fails is no refusal: the session goes on for an hour, then holds its stops, and is whole again when it answers", async () => {
    await accepted("admin");
    const { agent } = await signInThrough();
    provider.answers.refresh = "fails";
    await later(11 * MINUTES);
    expect((await agent.get("/api/clients")).status).toBe(200);
    await later(50 * MINUTES);
    expect((await agent.get("/api/clients")).body.code).toBe("sign_in_again");
    expect(await whoIs(agent)).toMatchObject({ stopsOnly: "silent" });
    provider.answers.refresh = "yes";
    await later(11 * MINUTES);
    expect((await agent.get("/api/clients")).status).toBe(200);
  });

  it("links an account that was here before by its holder's own session and password, one person to one account", async () => {
    expect((await admin.post("/api/auth/oidc/link").send({ password: "not-the-password" })).status).toBe(400); // pragma: allowlist secret
    const begun = await admin.post("/api/auth/oidc/link").send({ password: TEST_ADMIN_PASSWORD });
    expect(begun.status).toBe(200);
    expect((await admin.get(await atTheProvider(begun.body.url))).headers.location).toBe("/link-sign-in?signin=linked");
    expect((await admin.get("/api/auth/oidc/mine")).body.linked).toMatchObject({ name: "Person person-1" });
    const { agent, ended } = await signInThrough();
    expect(ended).toBe("/");
    expect(await whoIs(agent)).toMatchObject({ user: { username: "admin" } });
    // Another account cannot take the same person, nor this account another person.
    await admin.post("/api/users").send({ username: "ben", password: "a-long-password-of-bens", role: "user" }); // pragma: allowlist secret
    const ben = request.agent(app);
    await ben.post("/api/auth/login").send({ username: "ben", password: "a-long-password-of-bens" }); // pragma: allowlist secret
    const his = await ben.post("/api/auth/oidc/link").send({ password: "a-long-password-of-bens" }); // pragma: allowlist secret
    expect((await ben.get(await atTheProvider(his.body.url))).headers.location).toBe("/link-sign-in?signin=already_linked");
    provider.answers.subject = "person-2";
    const again = await admin.post("/api/auth/oidc/link").send({ password: TEST_ADMIN_PASSWORD });
    expect((await admin.get(await atTheProvider(again.body.url))).headers.location).toBe("/link-sign-in?signin=already_linked");
    // Begun in one session and finished in none: nothing is linked.
    const other = await admin.post("/api/auth/oidc/link").send({ password: TEST_ADMIN_PASSWORD });
    const came = await atTheProvider(other.body.url);
    await admin.post("/api/auth/logout");
    expect((await admin.get(came)).headers.location).toBe("/?signin=not_signed_in");
  });

  it("ends a person's sessions, stops included, when an administrator lets go of them, with the kill switch engaged too", async () => {
    const id = await accepted("admin");
    const { agent } = await signInThrough();
    await admin.patch("/api/ai-control").send({ killSwitchEnabled: true });
    expect((await admin.delete(`/api/provider-identities/${id}`)).status).toBe(200);
    await vi.waitFor(async () => expect((await agent.get("/api/stop-list")).status).toBe(401));
    expect((await signInThrough()).ended).toBe("/?signin=no_role");
  });

  it("refuses an account that is not active, and records who signed in and how, and never a token, a code or a secret", async () => {
    await accepted("user");
    const { came } = await signInThrough();
    const ann = (await storage.getUserByUsername("ann"))!;
    await vi.waitFor(async () => {
      const login = (await storage.getAllActivityLogs()).find((one) => one.action === "login" && one.userId === ann.id);
      expect(login?.details).toMatchObject({ how: "oidc", issuer: provider.issuer, subject: "person-1", tokenDigest: expect.stringMatching(/^[0-9a-f]{64}$/), providerSaid: { methods: ["pwd", "otp"] } });
    });
    await admin.patch(`/api/users/${ann.id}`).send({ isActive: false });
    expect((await signInThrough()).ended).toBe("/?signin=not_active");
    provider.answers.signed = "unpublished";
    await signInThrough();
    await vi.waitFor(async () => expect((await storage.getAllActivityLogs()).some((one) => (one.details as { reason?: string } | null)?.reason === "not_accepted")).toBe(true));
    const everything = JSON.stringify([said, await storage.getAllActivityLogs(), await storage.getAllUsers(), await storage.getProviderIdentities(), (await admin.get("/api/provider-identities")).body]);
    const secrets = [...provider.issued, SECRET, new URL(came, PUBLIC).searchParams.get("code")!, new URL(came, PUBLIC).searchParams.get("state")!];
    expect(secrets.length).toBeGreaterThan(8);
    for (const one of secrets) expect(everything).not.toContain(one);
    expect(said.some((one) => one.includes("a sign-in through the provider was refused"))).toBe(true);
  });

  it("holds an account signed in through it to the cap on sessions: the one used least recently ends, says why, and still sends its stops", async () => {
    await accepted("admin");
    const { sessionCap } = await import("../server/session-cap");
    sessionCap.perAccount = 2;
    const [first, second, third] = [await signInThrough(), await signInThrough(), await signInThrough()];
    const ended = await whoIs(first.agent);
    expect([ended.authenticated, ended.signedOut?.message]).toEqual([false, expect.stringContaining("signed in at more than 2 places")]);
    expect((await first.agent.get("/api/clients")).status).toBe(401);
    expect((await first.agent.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    for (const { agent } of [second, third]) expect(await whoIs(agent)).toMatchObject({ authenticated: true });
  });

  it("signs them in to the backend by the provider's own statement, sent once and waited for by nobody", async () => {
    const seen: Array<{ url: string; body: string; bearer: string | undefined }> = [];
    let answer: () => [number, unknown] | null = () => null;
    const backend = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        seen.push({ url: req.url ?? "", body, bearer: req.headers.authorization });
        const said = req.url === "/api/accounts/provider-sign-in/" ? answer() : [200, []] as [number, unknown];
        if (said === null) return; // it never answers
        res.writeHead(said[0], { "Content-Type": "application/json" });
        res.end(JSON.stringify(said[1]));
      });
    });
    await new Promise<void>((ready) => backend.listen(0, "127.0.0.1", ready));
    process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
    try {
      await accepted("admin");
      // It hangs: the person is signed in here all the same.
      expect((await signInThrough()).ended).toBe("/");
      // It knows nobody by that name: said in words, and nothing is read as anybody else.
      answer = () => [403, { code: "no_account", detail: "No account here is linked to this person." }];
      const unknown = await signInThrough();
      await vi.waitFor(async () => {
        const read = await unknown.agent.get("/api/assurance/deployments");
        expect(read.status).toBe(503);
        expect(read.body.error).toContain("no account linked to you at your identity provider");
      });
      expect(seen.filter((one) => one.url.startsWith("/api/assurance/"))).toEqual([]);
      answer = () => [200, { access: "an-access-token", refresh: "a-refresh-token", username: "ann.at.the.backend" }];
      const { agent } = await signInThrough();
      await agent.get("/api/assurance/deployments");
      expect(seen.find((one) => one.url.startsWith("/api/assurance/deployments/"))?.bearer).toBe("Bearer an-access-token");
      const sent = seen.filter((one) => one.url === "/api/accounts/provider-sign-in/").map((one) => JSON.parse(one.body) as { id_token: string });
      expect(sent).toHaveLength(3);
      // Three sign-ins, three statements of the provider's own, each sent once; and none is in what is kept or said.
      expect(new Set(sent.map((one) => one.id_token)).size).toBe(3);
      for (const { id_token } of sent) {
        expect(provider.issued).toContain(id_token);
        expect(JSON.stringify([said, await storage.getAllActivityLogs()])).not.toContain(id_token);
      }
      expect(seen.some((one) => one.url === "/api/token/" && one.body.includes("ann"))).toBe(false);
    } finally {
      delete process.env.ATHENA_FAILSAFE_URL;
      backend.closeAllConnections?.();
      await new Promise<void>((done) => backend.close(() => done()));
    }
  }, 60_000);

  it("is off with nothing configured, and off, saying why, with something configured wrong", async () => {
    const read = (env: Record<string, string>) => oidc.readProviderSettings(env as NodeJS.ProcessEnv);
    const right = { ATHENA_OIDC_ISSUER: "https://idp.example/realms/one", ATHENA_OIDC_CLIENT_ID: "console", ATHENA_PUBLIC_URL: "https://console.example" };
    expect(read({})).toBeNull();
    expect(read(right)).toMatchObject({ clientId: "console", clientSecret: null, scope: "openid profile email", label: "your organisation" });
    expect(read({ ...right, ATHENA_OIDC_ISSUER: "http://idp.example" })).toContain("must be an https address");
    expect(read({ ...right, ATHENA_PUBLIC_URL: "http://console.example" })).toContain("must be an https address");
    expect(read({ ...right, ATHENA_PUBLIC_URL: "" })).toContain("is not set");
    expect(read({ ...right, ATHENA_OIDC_CLIENT_ID: "" })).toContain("is not set");
    expect(read({ ...right, ATHENA_OIDC_ISSUER: "https://someone@idp.example" })).toContain("carries more than an address");
    delete process.env.ATHENA_OIDC_ISSUER;
    await boot();
    expect((await request(app).get("/api/auth/providers")).body).toEqual({ oidc: null });
    expect((await request(app).get("/api/auth/oidc/start")).headers.location).toBe("/?signin=off");
    expect((await request(app).get("/api/auth/oidc/callback?code=x&state=y")).headers.location).toBe("/?signin=off");
  });
});
