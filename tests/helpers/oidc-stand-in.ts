import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * An OpenID Connect provider for tests, on this machine: it publishes itself and its
 * keys, sends the browser back with a code, and answers a code with an ID token -- or
 * misbehaves in the one way a test asks. A real provider will not do that on request.
 */
const b64 = (value: unknown) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

export interface StandInAnswers {
  /** The person who signs in at the provider. */
  subject: string;
  /** Claims put over the ID token's own. */
  claims: Record<string, unknown>;
  /** How the ID token is signed: with the published key, one nobody published, the public key as a shared secret, or not at all. */
  signed: "published" | "unpublished" | "public_key_as_secret" | "none";
  /** What the token endpoint does instead of answering. */
  token: "answers" | "hangs" | "refuses" | "drops";
  /** The provider sends the browser back with this error. */
  error: string | null;
  /** What it says of a refresh token: a new pair, a refusal, or nothing at all. */
  refresh: "yes" | "no" | "hangs" | "fails";
  /** Whether it gives a refresh token. */
  givesRefresh: boolean;
}

export async function oidcStandIn(clientId = "console") {
  const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: "jwk" }), kid: "k1", use: "sig", alg: "RS256" };
  const answers: StandInAnswers = { subject: "person-1", claims: {}, signed: "published", token: "answers", error: null, refresh: "yes", givesRefresh: true };
  const seen: string[] = [];
  const codes = new Map<string, { nonce: string | null; challenge: string | null; subject: string }>();
  const refreshTokens = new Map<string, string>();
  const issued: string[] = [];
  let issuer = "";

  const idToken = (subject: string, nonce: string | null): string => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: issuer, aud: clientId, sub: subject, iat: now, exp: now + 300, auth_time: now, amr: ["pwd", "otp"],
      name: `Person ${subject}`, email: `${subject}@people.test`, ...(nonce === null ? {} : { nonce }), ...answers.claims,
    };
    const alg = answers.signed === "none" ? "none" : answers.signed === "public_key_as_secret" ? "HS256" : "RS256";
    const body = `${b64({ alg, kid: "k1", typ: "JWT" })}.${b64(claims)}`;
    const signature = answers.signed === "none" ? ""
      : answers.signed === "public_key_as_secret"
        ? crypto.createHmac("sha256", pair.publicKey.export({ type: "spki", format: "pem" })).update(body).digest("base64url")
        : crypto.sign("sha256", Buffer.from(body), (answers.signed === "published" ? pair : other).privateKey).toString("base64url");
    const token = `${body}.${signature}`;
    issued.push(token);
    return token;
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", issuer);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      seen.push(`${req.method} ${url.pathname}`);
      if (url.pathname === "/.well-known/openid-configuration") {
        return json(200, {
          issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys`,
          response_types_supported: ["code"], subject_types_supported: ["public"], code_challenge_methods_supported: ["S256"],
          id_token_signing_alg_values_supported: ["RS256", "HS256", "none"], authorization_response_iss_parameter_supported: true,
        });
      }
      if (url.pathname === "/keys") return json(200, { keys: [jwk] });
      if (url.pathname === "/authorize") {
        const back = new URL(url.searchParams.get("redirect_uri")!);
        back.searchParams.set("state", url.searchParams.get("state") ?? "");
        back.searchParams.set("iss", issuer);
        if (answers.error !== null) back.searchParams.set("error", answers.error);
        else {
          const code = crypto.randomBytes(16).toString("hex");
          codes.set(code, { nonce: url.searchParams.get("nonce"), challenge: url.searchParams.get("code_challenge"), subject: answers.subject });
          back.searchParams.set("code", code);
        }
        res.writeHead(302, { Location: back.href });
        return res.end();
      }
      if (url.pathname === "/token") {
        const form = new URLSearchParams(raw);
        const pairFor = (subject: string, nonce: string | null) => {
          const refresh = crypto.randomBytes(16).toString("hex");
          refreshTokens.set(refresh, subject);
          const access = crypto.randomBytes(16).toString("hex");
          issued.push(access, refresh);
          return { access_token: access, token_type: "Bearer", expires_in: 300, id_token: idToken(subject, nonce), ...(answers.givesRefresh ? { refresh_token: refresh } : {}) };
        };
        if (form.get("grant_type") === "refresh_token") {
          if (answers.refresh === "hangs") return undefined;
          if (answers.refresh === "fails") return json(500, { error: "server_error" });
          const subject = refreshTokens.get(form.get("refresh_token") ?? "");
          refreshTokens.delete(form.get("refresh_token") ?? "");
          if (answers.refresh === "no" || subject === undefined) return json(400, { error: "invalid_grant" });
          return json(200, pairFor(subject, null));
        }
        if (answers.token === "hangs") return undefined;
        if (answers.token === "drops") return req.socket.destroy();
        const code = codes.get(form.get("code") ?? "");
        codes.delete(form.get("code") ?? "");
        const challenge = crypto.createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
        if (answers.token === "refuses" || !code || code.challenge !== challenge) return json(400, { error: "invalid_grant" });
        return json(200, pairFor(code.subject, code.nonce));
      }
      return json(404, {});
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    issuer, clientId, answers, seen,
    /** Every token this provider gave out. */
    issued,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}

export type OidcStandIn = Awaited<ReturnType<typeof oidcStandIn>>;
