import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { TEST_ADMIN_PASSWORD, makeApp, signIn } from "./helpers";

/**
 * A person's sign-in to Athena-Backend carries their password, and its renewal
 * and its end the refresh token it gave (server/person-credential.ts). Each was
 * sent with fetch, which follows a redirect and sends the body on wherever it
 * points: a backend's address that answered 307 or 308 to another one had every
 * person's password posted there.
 *
 * They go to the address they were meant for, and to no other. Within it, and
 * from a host's http to its own https, a redirect is followed as before; to any
 * other address nothing is sent at all, and the person is told where it pointed,
 * that their password was not sent there, and what to have changed.
 */

vi.setConfig({ testTimeout: 60_000 });

type Seen = { method: string; path: string; body: string };
/** An address that keeps what it is sent, and answers sign-ins, renewals and ends of one; or sends every caller on. */
async function address() {
  const seen: Seen[] = [];
  const moved: { status: number; to: ((path: string) => string) | null } = { status: 307, to: null };
  let issued = 0;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      const path = req.url ?? "/";
      seen.push({ method: req.method ?? "", path, body });
      const to = path.startsWith("/within") ? null : moved.to?.(path) ?? null;
      if (to !== null) { res.writeHead(moved.status, { Location: to }); res.end(); return; }
      issued += 1;
      const known = /\/api\/token\/(refresh\/|revoke\/)?$/.test(path) && req.method === "POST";
      res.writeHead(known ? 200 : 405, { "Content-Type": "application/json" });
      res.end(JSON.stringify(known ? { access: `access-${issued}`, refresh: `refresh-${issued}` } : { detail: "Method not allowed." }));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    seen, moved, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  };
}

const SESSION = "session-1";
const OWN = "the-person-s-own-password"; // pragma: allowlist secret
let backend: Awaited<ReturnType<typeof address>>;
let elsewhere: Awaited<ReturnType<typeof address>>;
let persons: typeof import("../server/person-credential");

beforeEach(async () => {
  backend = await address();
  elsewhere = await address();
  process.env.ATHENA_FAILSAFE_URL = backend.url;
  vi.resetModules();
  persons = await import("../server/person-credential");
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.ATHENA_FAILSAFE_URL;
  await backend.close();
  await elsewhere.close();
});
const signedIn = () => persons.signInPerson(SESSION, "alice", OWN);
const renewed = async () => {
  const token = await persons.runAsPerson(SESSION, () => persons.personAccessToken());
  return persons.runAsPerson(SESSION, () => persons.renewPersonToken(token));
};

describe("a sign-in sent on to another address", () => {
  it.each([301, 302, 303, 307, 308])("(%s) is not made there, and the person is told", async (status) => {
    Object.assign(backend.moved, { status, to: (path: string) => `${elsewhere.url}${path}` });
    const state = await signedIn();
    expect(elsewhere.seen, "nothing at all reached the other address").toEqual([]);
    expect(state.state).toBe("sign_in_required");
    expect(state.detail).toContain(elsewhere.url);
    expect(state.detail).toContain("your password was not sent there");
    expect(state.detail).toContain("ATHENA_FAILSAFE_URL");
    expect(state.detail).not.toContain(OWN);
  });

  it("is said on the console to the person who asked for it", async () => {
    vi.resetModules();
    const admin = await signIn(await makeApp());
    backend.moved.to = (path) => `${elsewhere.url}${path}`;
    const answer = await admin.post("/api/auth/backend-sign-in").send({ password: TEST_ADMIN_PASSWORD });
    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(answer.body)).toContain("your password was not sent there");
    expect(JSON.stringify(answer.body)).toContain(elsewhere.url);
    expect(elsewhere.seen).toEqual([]);
  });
});

describe("the refresh token", () => {
  it("is not sent on by a renewal; it is kept, and renews once the address answers itself again", async () => {
    await signedIn();
    backend.moved.to = (path) => `${elsewhere.url}${path}`;
    await expect(renewed()).rejects.toThrow(/another address, .*: your sign-in was not sent there/);
    expect(elsewhere.seen).toEqual([]);
    backend.moved.to = null;
    expect(await renewed()).toMatch(/^access-/);
    expect(backend.seen.at(-1)).toMatchObject({ path: "/api/token/refresh/", body: expect.stringContaining("refresh-1") });
  });

  it("is not sent on when the session ends, and the log says it was not ended", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await signedIn();
    backend.moved.to = (path) => `${elsewhere.url}${path}`;
    persons.forgetPerson(SESSION);
    await persons._revocationsSettled();
    expect(elsewhere.seen).toEqual([]);
    const said = warned.mock.calls.map((call) => String(call[0])).join("\n");
    expect(said).toContain("could not be revoked");
    expect(said).toContain(elsewhere.url);
    expect(said).not.toContain("refresh-1");
  });
});

describe("a redirect within the backend's own address", () => {
  it.each([307, 308])("(%s) is followed, with the body", async (status) => {
    Object.assign(backend.moved, { status, to: (path: string) => `/within${path}` });
    expect((await signedIn()).state).toBe("signed_in");
    expect(backend.seen.map((one) => one.path)).toEqual(["/api/token/", "/within/api/token/"]);
    expect(JSON.parse(backend.seen[1].body)).toEqual({ username: "alice", password: OWN });
  });

  it("(302) is followed as before, as a GET, which the backend's sign-in is not", async () => {
    Object.assign(backend.moved, { status: 302, to: (path: string) => `/within${path}` });
    expect((await signedIn()).state).toBe("sign_in_required");
    expect(backend.seen[1]).toEqual({ method: "GET", path: "/within/api/token/", body: "" });
  });

  it("that never ends is given up, and said", async () => {
    backend.moved.to = (path) => path;
    const state = await signedIn();
    expect(state.detail).toMatch(/redirected more than 20 times/);
    expect(backend.seen.length).toBe(21);
  });
});

describe("from a host's http to its own https", () => {
  const NAME = "backend.athena.test";
  /** `http://NAME` is `backend`, and every https address `elsewhere`. (Neither standard port is one a test may listen on.) */
  function named() {
    const real = globalThis.fetch;
    const asked: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      asked.push(url.origin);
      return real(`${url.protocol === "https:" ? elsewhere.url : backend.url}${url.pathname}`, init);
    });
    process.env.ATHENA_FAILSAFE_URL = `http://${NAME}`;
    return asked;
  }

  it("the sign-in goes on, as the stops do: it is the same address", async () => {
    const asked = named();
    backend.moved.to = (path) => `https://${NAME}${path}`;
    expect((await signedIn()).state).toBe("signed_in");
    expect(asked).toEqual([`http://${NAME}`, `https://${NAME}`]);
    expect(JSON.parse(elsewhere.seen[0].body)).toMatchObject({ password: OWN });
  });

  it.each([["another host", "https://other.athena.test"], ["a name under it", `https://api.${NAME}`], ["another port of it", `https://${NAME}:8443`]])(
    "to %s it does not", async (_what, origin) => {
      const asked = named();
      backend.moved.to = (path) => `${origin}${path}`;
      expect((await signedIn()).detail).toContain("your password was not sent there");
      expect(asked).toEqual([`http://${NAME}`]);
      expect(elsewhere.seen).toEqual([]);
    },
  );
});
