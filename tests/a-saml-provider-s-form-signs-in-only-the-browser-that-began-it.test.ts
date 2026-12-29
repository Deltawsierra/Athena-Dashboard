import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";
import request from "supertest";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { TEST_ADMIN_PASSWORD, adminHasSetPassword } from "./test-admin";

/**
 * Signing in through a SAML provider (server/saml.ts): the way there and back, against an
 * Athena-Backend of the test's own. A statement is an opaque string here, as it is to this
 * console: the backend below says what each one is worth. Cookies are carried by hand, because
 * what matters is which of them a browser would send with another site's form.
 */
const ENV = ["ATHENA_SAML_LABEL", "ATHENA_PUBLIC_URL", "ATHENA_FAILSAFE_URL"];
const PROVIDER = "https://idp.test/sso";
const ISSUER = "https://idp.test/";
const FROM_THE_PROVIDER = { Origin: "https://idp.test", "Sec-Fetch-Site": "cross-site" };
const CALLBACK = "/api/auth/saml/callback";
const STATEMENT = "PHNhbWxwOlJlc3BvbnNlPg==";

let app: Express;
let admin: ReturnType<typeof request.agent>;
let saml: typeof import("../server/saml");
let storage: typeof import("../server/storage-unified")["storage"];
let backend: http.Server;
let got: Array<{ path: string; body: Record<string, unknown> }>;
let begun = 0;
let said: string[] = [];
/** What the backend answers the next statements, and after how long. */
let answer: { status: number; body: Record<string, unknown>; afterMs: number };
/** While it is set, no statement is answered. */
let held: Promise<void> | null = null;
const signedIn = (subject: string, next = "/findings") => ({
  status: 200, afterMs: 0,
  body: { access: "an-access-token", refresh: "a-refresh-token", username: "ann.at.the.backend", person: { issuer: ISSUER, subject, protocol: "saml" }, next },
});

beforeAll(async () => {
  backend = http.createServer((req, res) => {
    let text = "";
    req.on("data", (piece) => { text += piece; });
    req.on("end", () => {
      const body = text ? JSON.parse(text) : {};
      got.push({ path: req.url!, body });
      const say = (status: number, what: unknown, type = "application/json") => {
        res.writeHead(status, { "Content-Type": type });
        res.end(typeof what === "string" ? what : JSON.stringify(what));
      };
      if (req.url === "/api/accounts/saml/start/") return say(200, { url: `${PROVIDER}?SAMLRequest=${++begun}`, attempt: `attempt:${begun}`, expires_in: 600 });
      if (req.url === "/api/accounts/saml/metadata/") return say(200, "<md:EntityDescriptor/>", "application/samlmetadata+xml");
      if (req.url === "/api/accounts/saml/sign-in/") return void Promise.resolve(held).then(() => setTimeout(() => say(answer.status, answer.body), answer.afterMs));
      say(200, {});
    });
  });
  await new Promise<void>((ready) => backend.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, {
    ATHENA_SAML_LABEL: "Example Works", ATHENA_PUBLIC_URL: "https://console.test", ATHENA_FAILSAFE_URL: `http://127.0.0.1:${(backend.address() as AddressInfo).port}`,
  });
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...words: unknown[]) => void said.push(words.map(String).join(" ")));
  vi.resetModules();
  got = [];
  const { createApp } = await import("../server/app");
  const { initializeDefaultData } = await import("../server/init-data");
  ({ storage } = await import("../server/storage-unified"));
  saml = await import("../server/saml");
  app = createApp();
  await initializeDefaultData();
  await adminHasSetPassword();
  admin = request.agent(app);
  await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
}, 120_000);
afterAll(async () => {
  vi.restoreAllMocks();
  backend.closeAllConnections?.();
  await new Promise<void>((done) => backend.close(() => done()));
  for (const name of ENV) delete process.env[name];
});
beforeEach(() => { got = []; answer = signedIn("person-1"); });

/** The `Set-Cookie` lines of an answer, and one of its cookies as a browser sends it back. */
const lines = (res: request.Response) => (res.headers["set-cookie"] as unknown as string[] | undefined) ?? [];
const cookie = (res: request.Response, name: string) => lines(res).find((one) => one.startsWith(`${name}=`))?.split(";")[0] ?? "";
const begin = async (query = "") => cookie(await request(app).get(`/api/auth/saml/start${query}`), saml.SAML_COOKIE);
/** The provider's page has the browser send its form: with the cookies that come along from another site, and no other. */
const comeBack = (attempt: string, form = `SAMLResponse=${encodeURIComponent(STATEMENT)}&RelayState=https%3A%2F%2Felsewhere.test`) =>
  request(app).post(CALLBACK).set(FROM_THE_PROVIDER).set("Cookie", attempt).type("form").send(form);
const handedOn = () => got.filter((one) => one.path === "/api/accounts/saml/sign-in/");
const whoIs = async (session: string) => (await request(app).get("/api/auth/check").set("Cookie", session)).body;

/** The provider's person, given an account here by the administrator. */
async function accepted(subject: string, username: string) {
  answer = signedIn(subject);
  expect((await comeBack(await begin())).headers.location).toBe("/?signin=no_role");
  const { people } = (await admin.get("/api/provider-identities")).body;
  const { id } = people.find((one: { subject: string }) => one.subject === subject);
  expect((await admin.post(`/api/provider-identities/${id}/accept`).send({ username, role: "user" })).status).toBe(201);
}

describe("signing in through a SAML provider", () => {
  it("goes there with a cookie for the return path alone, and names the two values an administrator needs to that browser alone", async () => {
    expect((await request(app).get("/api/auth/providers")).body).toEqual({ oidc: null, saml: { label: "Example Works" } });
    const start = await request(app).get("/api/auth/saml/start?next=%2Ffindings");
    expect([start.status, start.headers.location]).toEqual([302, `${PROVIDER}?SAMLRequest=${begun}`]);
    expect(got.filter((one) => one.path.includes("saml"))).toEqual([{ path: "/api/accounts/saml/start/", body: { next: "/findings" } }]);
    const line = lines(start).find((one) => one.startsWith(saml.SAML_COOKIE))!;
    for (const part of ["Path=/api/auth/saml/callback", "HttpOnly", "Secure", "SameSite=None", "Max-Age=600"]) expect(line).toContain(part);
    expect(line).not.toContain("attempt:");

    const back = await comeBack(cookie(start, saml.SAML_COOKIE));
    expect([back.status, back.headers.location]).toEqual([303, "/?signin=no_role"]);
    expect(cookie(back, "athena.sid")).toBe("");
    expect(handedOn()).toEqual([{ path: "/api/accounts/saml/sign-in/", body: { saml_response: STATEMENT, attempt: `attempt:${begun}` } }]);
    const who = cookie(back, saml.UNLINKED_COOKIE);
    expect((await request(app).get("/api/auth/saml/who").set("Cookie", who)).body).toEqual({ person: { issuer: ISSUER, subject: "person-1" } });
    expect((await request(app).get("/api/auth/saml/who")).body).toEqual({ person: null });
    // The backend signed them in, and nobody is here to use it.
    await vi.waitFor(() => expect(got.some((one) => one.path === "/api/token/revoke/" && one.body.refresh === "a-refresh-token")).toBe(true));
  });

  it("opens a new session of the account an administrator gave them, on the page the backend answered, with the role it has here", async () => {
    await accepted("ann-1", "ann");
    const back = await comeBack(await begin());
    expect([back.status, back.headers.location]).toEqual([303, "/findings"]);
    const line = lines(back).find((one) => one.startsWith("athena.sid="))!;
    expect(line).toContain("SameSite=Lax");
    const session = cookie(back, "athena.sid");
    expect(await whoIs(session)).toMatchObject({ authenticated: true, user: { username: "ann", role: "user" } });
    expect((await request(app).get("/api/auth/backend").set("Cookie", session)).status).not.toBe(401);
    // A provider on this console's own site brings the session along: the session after is another one all the same.
    const again = await comeBack(`${await begin()}; ${session}`);
    expect(again.status).toBe(303);
    expect(cookie(again, "athena.sid")).not.toBe(session);
    expect(await whoIs(session)).toEqual({ authenticated: false });
    // Linked here and to nobody at the backend: the statement held, so they are in, as through the other provider.
    answer = { status: 403, afterMs: 0, body: { code: "no_account", detail: "x", person: { issuer: ISSUER, subject: "ann-1", protocol: "saml" }, next: "/" } };
    expect((await comeBack(await begin())).headers.location).toBe("/");
    await vi.waitFor(async () => expect((await storage.getAllActivityLogs()).find((one) => one.action === "login" && (one.details as { how?: string } | null)?.how === "saml")?.details)
      .toMatchObject({ issuer: `saml:${ISSUER}`, subject: "ann-1", tokenDigest: expect.stringMatching(/^[0-9a-f]{64}$/) }));
  });

  it("takes an attempt once, in the browser that began it, while it is good", async () => {
    await accepted("ben-1", "ben");
    const mine = await begin();
    expect((await comeBack(mine)).headers.location).toBe("/findings");
    const asked = handedOn().length;
    const nobody = async (attempt: string) => {
      const back = await comeBack(attempt);
      expect([back.status, back.headers.location, cookie(back, "athena.sid")]).toEqual([303, "/?signin=expired", ""]);
    };
    await nobody(mine);
    await nobody("");
    await nobody(`${saml.SAML_COOKIE}=${"a".repeat(43)}`);
    // Somebody else's, put beside this browser's own by another host of this site.
    const [own, theirs] = [await begin(), await begin()];
    await nobody(`${theirs}; ${own}`);
    await nobody(own);
    const late = await begin();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => now + saml.SAML_TIMING.attemptMs + 1);
    await nobody(late);
    clock.mockRestore();
    expect(handedOn()).toHaveLength(asked);
  });

  it("spends the attempt whatever came of it, takes two fields of a bounded size, and says why in the log alone", async () => {
    const refused = async (said: string, form?: string) => {
      const mine = await begin();
      const back = await comeBack(mine, form);
      expect([back.status, back.headers.location]).toEqual([303, `/?signin=${said}`]);
      expect(lines(back).find((one) => one.startsWith(`${saml.SAML_COOKIE}=;`))).toContain("Expires=Thu, 01 Jan 1970");
      expect((await comeBack(mine)).headers.location).toBe("/?signin=expired");
    };
    await refused("not_accepted", `SAMLResponse=${STATEMENT}&next=%2Fx`);
    await refused("not_accepted", `SAMLResponse=${STATEMENT}&SAMLResponse=${STATEMENT}`);
    await refused("not_accepted", "RelayState=x");
    await refused("not_accepted", `SAMLResponse=${"A".repeat(200 * 1024)}`);
    expect(handedOn()).toEqual([]);
    answer = { status: 401, afterMs: 0, body: { code: "not_accepted", detail: `about ${STATEMENT}` } };
    await refused("not_accepted");
    answer = { status: 503, afterMs: 0, body: {} };
    await refused("backend_away");
    // Late: what the backend says after the deadline signs nobody in.
    const before = saml.SAML_TIMING.requestMs;
    saml.SAML_TIMING.requestMs = 100;
    answer = { ...signedIn("ben-1"), afterMs: 400 };
    await refused("backend_away");
    saml.SAML_TIMING.requestMs = before;
    expect(said.some((one) => one.startsWith("[saml] a sign-in through the provider was refused: not_accepted"))).toBe(true);
    const everything = JSON.stringify([said, await storage.getAllActivityLogs(), await storage.getProviderIdentities()]);
    for (const secret of [STATEMENT, "attempt:", "an-access-token", "a-refresh-token"]) expect(everything).not.toContain(secret);
  });

  it("ends on a page of this console alone, whatever is asked for and whatever the backend answers", async () => {
    await accepted("cat-1", "cat");
    for (const elsewhere of ["https://elsewhere.test/", "//elsewhere.test", "/\\elsewhere.test", "/.//elsewhere.test", "/\t/elsewhere.test", "/x/../api/clients", "javascript:alert(1)", 7]) {
      expect(saml.pageOfThisConsole(elsewhere)).toBe("/");
      answer = signedIn("cat-1", elsewhere as string);
      expect((await comeBack(await begin(`?next=${encodeURIComponent(elsewhere)}`))).headers.location).toBe("/");
    }
    expect(got.filter((one) => one.path.endsWith("/start/")).every((one) => one.body.next === "/")).toBe(true);
    expect(saml.pageOfThisConsole("/findings/7?tab=proof")).toBe("/findings/7?tab=proof");
  });

  it("opens no other route to another site's form", async () => {
    const session = cookie(await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD }), "athena.sid");
    const form = (at: string, cookies: string) => request(app).post(at).set(FROM_THE_PROVIDER).set("Cookie", cookies).type("form").send(`SAMLResponse=${STATEMENT}`);
    for (const at of ["/api/auth/login", "/api/auth/logout", "/api/auth/saml/link", "/api/clients", `${CALLBACK}/`, "/api/auth/SAML/callback", "/api/auth/oidc/callback"]) {
      expect((await form(at, session)).status, at).toBe(403);
      expect((await form(at, "")).status, at).toBe(415);
    }
    expect((await request(app).put(CALLBACK).set(FROM_THE_PROVIDER).set("Cookie", session).type("form").send("a=b")).status).toBe(403);
  });

  it("links the account of the session that asked, which the provider's form does not bring", async () => {
    answer = signedIn("the-admin");
    const session = cookie(await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD }), "athena.sid");
    const link = (password: string) => request(app).post("/api/auth/saml/link").set("Cookie", session).send({ password });
    expect((await link("not-the-password")).status).toBe(400);
    const [first, second] = [await link(TEST_ADMIN_PASSWORD), await link(TEST_ADMIN_PASSWORD)];
    expect(first.body.url).toContain(PROVIDER);
    expect((await comeBack(cookie(first, saml.SAML_COOKIE))).headers.location).toBe("/link-sign-in?signin=linked");
    expect((await request(app).get("/api/auth/oidc/mine").set("Cookie", session)).body).toMatchObject({ label: null, saml: "Example Works", linked: { how: "saml" } });
    // Signed out before the form came: nothing is linked.
    await request(app).post("/api/auth/logout").set("Cookie", session).send({});
    expect((await comeBack(cookie(second, saml.SAML_COOKIE))).headers.location).toBe("/?signin=not_signed_in");
  });

  it("holds no stop, and not the sign-in page, while the backend keeps every sign-in waiting", async () => {
    answer = { status: 503, body: {}, afterMs: 0 };
    let letGo = () => undefined as void;
    held = new Promise((done) => { letGo = done; });
    const attempts = [];
    for (let n = 0; n < 6; n += 1) attempts.push(await begin());
    let ended = 0;
    const waiting = attempts.map((one) => comeBack(one).then((back) => { ended += 1; return back.headers.location; }));
    // Four wait at the backend, and no more; the others are told so at once.
    await vi.waitFor(() => expect([handedOn().length, ended]).toEqual([4, 2]));
    expect((await request(app).get("/stop")).status).toBe(200);
    expect((await request(app).get("/api/auth/providers")).status).toBe(200);
    expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: true })).status).toBe(200);
    expect(ended).toBe(2);
    letGo();
    held = null;
    expect((await Promise.all(waiting)).sort()).toEqual([...Array(4).fill("/?signin=backend_away"), ...Array(2).fill("/?signin=busy")]);
    expect((await admin.patch("/api/ai-control").send({ killSwitchEnabled: false })).status).toBe(200);
  });

  it("hands on the backend's description of the service, and is off without https, saying why", async () => {
    const metadata = await request(app).get("/api/auth/saml/metadata");
    expect([metadata.status, metadata.headers["content-type"]]).toEqual([200, expect.stringContaining("application/samlmetadata+xml")]);
    expect(metadata.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
    const mine = await begin();
    saml.loadSaml({ ...process.env, ATHENA_PUBLIC_URL: "http://127.0.0.1:5000" });
    expect((await request(app).get("/api/auth/providers")).body).toEqual({ oidc: null, saml: { label: "Example Works", needsHttps: true } });
    expect((await request(app).get("/api/auth/saml/start")).headers.location).toBe("/?signin=no_https");
    expect((await comeBack(mine)).headers.location).toBe("/?signin=expired");
    expect((await request(app).get("/api/auth/saml/metadata")).status).toBe(404);
    expect(said.some((one) => one.includes("[saml] signing in through a SAML provider is off: ATHENA_PUBLIC_URL is not an https address"))).toBe(true);
    expect((await request(app).post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD })).status).toBe(200);
  });
});
