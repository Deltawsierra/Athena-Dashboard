/**
 * Signing in through the operator's own identity provider, by OpenID Connect (the
 * authorization code flow, with PKCE). Off until it is configured, and beside the
 * password sign-in, never in place of it.
 *
 * What the provider says is who a person is: an issuer and a subject, and nothing
 * else is taken as an identity -- an email address or a username may be given to
 * somebody else tomorrow (OpenID Connect Core 1.0, 5.7). What they may do here is an
 * administrator's to say, by name (server/routes.ts, "PROVIDER SIGN-IN"). Somebody the
 * provider knows and nobody here has mapped gets no session and no account.
 *
 * What is checked, and by what:
 *   - openid-client (and oauth4webapi under it) checks the state, the PKCE verifier,
 *     the nonce, the issuer of the answer and of the ID token, its audience, its times
 *     (30 s of clock difference allowed), and -- turned on here, as it is not by
 *     default -- its signature against the keys the provider publishes. No token or
 *     signature is parsed or judged by code of this repository;
 *   - here: only RS256, PS256 and ES256 are taken, never a shared-secret algorithm or
 *     none; the audience is this console and nobody beside it; an attempt is used once,
 *     by the browser that began it, within ten minutes; and where the browser goes
 *     afterwards is fixed, never read from a request. The callback's address comes from
 *     the configuration, never from a Host header.
 *
 * What is never logged, recorded or answered: a token, a code, a state, a nonce, a
 * verifier or the client secret. Of the ID token its SHA-256 is recorded, to match a
 * record of the same sign-in made elsewhere.
 *
 * SAFETY: none of this is on a stop's path. A stop is authorised from the session in
 * memory (auth.ts sessionUser) and asks the provider nothing, now or later. A provider
 * that is away keeps nobody from the password sign-in or from an emergency code. Each
 * request to it is bounded, and few go at once: each may hold a thread of the pool for
 * its name lookup.
 *
 * Afterwards the provider is asked again, in the background and by the refresh token it
 * gave, whether it still vouches for each session (watchProviderSession). It may say yes,
 * no, or nothing: what each leaves a session is auth.ts whyStopsOnly. The refresh token is
 * held in this process's memory only, by the session's id, and goes when the session does.
 */
import crypto from "crypto";
import * as client from "openid-client";

/** What a person is told of a sign-in that did not go through: a word of this list, and nothing of why beyond it. */
export type SignInReason =
  | "off" | "unreachable" | "expired" | "cancelled" | "not_accepted" | "busy" | "no_role" | "not_active" | "already_linked" | "not_signed_in"
  // And of one through a SAML provider (server/saml.ts), which Athena-Backend checks.
  | "backend_away" | "no_https" | "not_finished";

export class SignInRefused extends Error {
  constructor(readonly reason: SignInReason, detail: string) {
    super(detail);
  }
}

export interface ProviderSettings {
  issuer: URL;
  clientId: string;
  clientSecret: string | null;
  /** This console's own address, as a browser reaches it: the callback is under it. */
  publicUrl: URL;
  scope: string;
  /** What the sign-in button calls the provider. */
  label: string;
}

/** Tests shorten these. */
export const OIDC_TIMING = {
  /** The longest one request to the provider may take. */
  requestMs: 10_000,
  /** How long a person has to sign in at the provider. */
  attemptMs: 10 * 60 * 1000,
  /** How long what the provider publishes about itself is used before it is read again. */
  discoveredMs: 24 * 60 * 60 * 1000,
  /** How often the provider is asked again whether it vouches for a session. */
  askAgainMs: 10 * 60 * 1000,
  /** How long a session holds its account's rights on the provider's last yes. */
  vouchedMs: 60 * 60 * 1000,
  /** How often the sessions are looked over for one to ask about. */
  lookMs: 15_000,
};
/** Sessions asked about at once: two, so a provider that hangs holds two connections and no more. */
const MOST_ASKED_AT_ONCE = 2;

/** The algorithms an ID token may be signed with. No shared secret among them: the signature is checked with a published key. */
const ALGORITHMS = ["RS256", "PS256", "ES256"];
const MOST_ATTEMPTS = 1_000;
/** Code exchanges at once. */
const MOST_AT_ONCE = 4;

export const CALLBACK_PATH = "/api/auth/oidc/callback";
export const ATTEMPT_COOKIE = "athena.oidc";

/** This machine itself. */
export const loopback = (url: URL): boolean => ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);

/** An address from the configuration: https, or this machine's own. Why not, in words, else. */
export function address(name: string, raw: string): URL | string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return `${name} is not an address`;
  }
  if (url.username || url.password || url.hash || url.search) return `${name} carries more than an address`;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback(url))) return `${name} must be an https address (http only on this machine itself)`;
  return url;
}

/** The provider this console signs people in through; null when none is configured; or why the one configured cannot be used. */
export function readProviderSettings(env: NodeJS.ProcessEnv = process.env): ProviderSettings | string | null {
  const read = (name: string) => (env[name] ?? "").trim();
  const issuerText = read("ATHENA_OIDC_ISSUER");
  if (!issuerText) return null;
  const issuer = address("ATHENA_OIDC_ISSUER", issuerText);
  if (typeof issuer === "string") return issuer;
  const clientId = read("ATHENA_OIDC_CLIENT_ID");
  if (!clientId) return "ATHENA_OIDC_CLIENT_ID is not set";
  if (!read("ATHENA_PUBLIC_URL")) return "ATHENA_PUBLIC_URL, this console's own address, is not set";
  const publicUrl = address("ATHENA_PUBLIC_URL", read("ATHENA_PUBLIC_URL"));
  if (typeof publicUrl === "string") return publicUrl;
  return {
    issuer, clientId, publicUrl,
    clientSecret: read("ATHENA_OIDC_CLIENT_SECRET") || null,
    scope: Array.from(new Set(["openid", ...(read("ATHENA_OIDC_SCOPE") || "profile email").split(/\s+/)])).join(" "),
    label: read("ATHENA_OIDC_LABEL").slice(0, 60) || "your organisation",
  };
}

let settings: ProviderSettings | null = null;

/** Read the configuration, once, as the server starts; and what the provider says of itself, in the background. */
export function loadProvider(env: NodeJS.ProcessEnv = process.env): void {
  const read = readProviderSettings(env);
  settings = typeof read === "string" ? null : read;
  discovered = null;
  attempts.clear();
  if (typeof read === "string") {
    console.warn(`[oidc] signing in through an identity provider is off: ${read}. Signing in with a password is as it was.`);
  } else if (read !== null) {
    console.log(`[oidc] people may sign in through ${read.issuer.href}; it answers to ${new URL(CALLBACK_PATH, read.publicUrl).href}`);
    void configuration().catch((cause: unknown) => console.warn(`[oidc] the provider could not be read yet, and is asked again when somebody signs in: ${codeOf(cause)}`));
  }
}

/** The provider's name for the sign-in page; null while signing in through one is off. */
export function providerLabel(): string | null {
  return settings?.label ?? null;
}

/** An error as it may be written down: its code or its class, and never what it carries -- the library's errors can hold a token's claims. */
export function codeOf(cause: unknown): string {
  if (cause instanceof SignInRefused) return `${cause.reason} (${cause.message})`;
  const one = cause as { code?: unknown; error?: unknown; name?: unknown; cause?: { code?: unknown } } | null;
  const words = [one?.error, one?.code, one?.cause?.code, one?.name].filter((word): word is string => typeof word === "string" && /^[\w .-]{1,80}$/.test(word));
  return Array.from(new Set(words)).join(", ") || "an error with no name";
}

let discovered: { at: number; asked: Promise<client.Configuration> } | null = null;

function configuration(): Promise<client.Configuration> {
  if (settings === null) return Promise.reject(new SignInRefused("off", "no identity provider is configured"));
  if (discovered !== null && Date.now() - discovered.at < OIDC_TIMING.discoveredMs) return discovered.asked;
  const one = { at: Date.now(), asked: discover(settings) };
  discovered = one;
  // One that failed is asked again by the next sign-in, never kept.
  one.asked.catch(() => { if (discovered === one) discovered = null; });
  return one.asked;
}

async function discover({ issuer, clientId, clientSecret }: ProviderSettings): Promise<client.Configuration> {
  const seconds = OIDC_TIMING.requestMs / 1000;
  const insecure = issuer.protocol === "http:" ? [client.allowInsecureRequests] : [];
  const metadata = (await client.discovery(issuer, clientId, undefined, client.None(), { timeout: seconds, execute: insecure })).serverMetadata();
  const published = metadata.id_token_signing_alg_values_supported ?? ["RS256"];
  const taken = published.filter((alg) => ALGORITHMS.includes(alg));
  if (taken.length === 0) throw new SignInRefused("not_accepted", `the provider signs with none of ${ALGORITHMS.join(", ")}`);
  const methods = metadata.token_endpoint_auth_methods_supported;
  const auth = clientSecret === null ? client.None()
    : methods === undefined || methods.includes("client_secret_basic") ? client.ClientSecretBasic(clientSecret) : client.ClientSecretPost(clientSecret);
  // Only the algorithms taken here are named to the library, which refuses every other.
  const plain = Object.fromEntries(Object.entries(metadata).filter(([, value]) => typeof value !== "function")) as unknown as client.ServerMetadata;
  const config = new client.Configuration({ ...plain, id_token_signing_alg_values_supported: taken }, clientId, undefined, auth);
  config.timeout = seconds;
  client.enableNonRepudiationChecks(config);
  for (const each of insecure) each(config);
  return config;
}

interface Attempt {
  state: string;
  nonce: string;
  verifier: string;
  at: number;
  /** The account that is linking its provider sign-in; null for somebody signing in. */
  link: string | null;
}

/** The sign-ins begun and not finished, by what the browser's cookie says. */
const attempts = new Map<string, Attempt>();

function tidy(now: number): void {
  for (const [id, one] of Array.from(attempts.entries())) if (now - one.at > OIDC_TIMING.attemptMs) attempts.delete(id);
  // Full of attempts nobody finished: the oldest goes. A person whose attempt went begins again.
  while (attempts.size >= MOST_ATTEMPTS) attempts.delete(attempts.keys().next().value as string);
}

/** Begin a sign-in, or `link`'s linking: the value for the browser's cookie, and where the browser goes. */
export async function beginSignIn(link: string | null = null): Promise<{ attempt: string; url: string }> {
  if (settings === null) throw new SignInRefused("off", "no identity provider is configured");
  let config: client.Configuration;
  try {
    config = await configuration();
  } catch (cause) {
    throw cause instanceof SignInRefused ? cause : new SignInRefused("unreachable", codeOf(cause));
  }
  const one: Attempt = { state: client.randomState(), nonce: client.randomNonce(), verifier: client.randomPKCECodeVerifier(), at: Date.now(), link };
  tidy(one.at);
  const attempt = crypto.randomBytes(32).toString("base64url");
  attempts.set(attempt, one);
  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: new URL(CALLBACK_PATH, settings.publicUrl).href,
    scope: settings.scope, state: one.state, nonce: one.nonce,
    code_challenge: await client.calculatePKCECodeChallenge(one.verifier), code_challenge_method: "S256",
  });
  return { attempt, url: url.href };
}

/** Who the provider says signed in. */
export interface ProviderPerson {
  issuer: string;
  subject: string;
  /** For an administrator to know them by; never an identity. */
  name: string | null;
  email: string | null;
  /** SHA-256 of the ID token. */
  tokenDigest: string;
  /** When they signed in at the provider, and how, where it says: its word, recorded as that. */
  signedInAt: string | null;
  methods: string[];
}

let exchanging = 0;

/**
 * Finish the attempt the browser's cookie names with the query it came back with.
 * The attempt is spent here, whatever comes of it. Rejects with SignInRefused only.
 */
export async function finishSignIn(attempt: string | null, query: string): Promise<{ person: ProviderPerson; link: string | null; refresh: string | null; statement: string }> {
  if (settings === null) throw new SignInRefused("off", "no identity provider is configured");
  const one = attempt === null ? undefined : attempts.get(attempt);
  if (attempt !== null) attempts.delete(attempt);
  if (!one || Date.now() - one.at > OIDC_TIMING.attemptMs) throw new SignInRefused("expired", "this browser has no sign-in under way");
  if (exchanging >= MOST_AT_ONCE) throw new SignInRefused("busy", "too many sign-ins at once");
  exchanging += 1;
  try {
    const { clientId, publicUrl } = settings;
    const back = new URL(CALLBACK_PATH, publicUrl);
    back.search = query;
    const tokens = await client.authorizationCodeGrant(await configuration(), back, {
      expectedState: one.state, expectedNonce: one.nonce, pkceCodeVerifier: one.verifier, idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims || !tokens.id_token) throw new SignInRefused("not_accepted", "the provider sent no ID token");
    // The library takes an ID token for others too when it names this console as its authorised party. This does not.
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (audience.length !== 1 || audience[0] !== clientId) throw new SignInRefused("not_accepted", "the ID token is for others beside this console");
    const text = (value: unknown, most: number) => (typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, most) : null);
    return {
      link: one.link,
      refresh: tokens.refresh_token ?? null,
      // The ID token itself, for Athena-Backend to check for itself (person-credential.ts): passed on once, and kept nowhere.
      statement: tokens.id_token,
      person: {
        issuer: claims.iss, subject: claims.sub, name: text(claims.name, 200) ?? text(claims.preferred_username, 200), email: text(claims.email, 254),
        tokenDigest: crypto.createHash("sha256").update(tokens.id_token).digest("hex"),
        signedInAt: typeof claims.auth_time === "number" ? new Date(claims.auth_time * 1000).toISOString() : null,
        methods: Array.isArray(claims.amr) ? claims.amr.filter((word): word is string => typeof word === "string").slice(0, 10).map((word) => word.slice(0, 40)) : [],
      },
    };
  } catch (cause) {
    if (cause instanceof SignInRefused) throw cause;
    if (cause instanceof client.AuthorizationResponseError) throw new SignInRefused("cancelled", codeOf(cause));
    const code = String((cause as { code?: unknown } | null)?.code ?? "");
    const unanswered = cause instanceof TypeError || /TIMEOUT|ECONN|ENOTFOUND|EAI_AGAIN/i.test(`${code} ${codeOf(cause)}`);
    throw new SignInRefused(unanswered ? "unreachable" : "not_accepted", codeOf(cause));
  } finally {
    exchanging -= 1;
  }
}

interface Watched {
  subject: string;
  refresh: string;
  /** The provider's last yes. */
  vouchedAt: number;
  askedAt: number;
  asking: boolean;
  /** The provider said no: the session keeps its stops until `endsAt`, and then nothing. */
  refused: boolean;
  endsAt: number;
}

/** The sessions the provider is asked about, by the session's id. */
const watched = new Map<string, Watched>();
let hooks: { refused: (sessionId: string) => void; ended: (sessionId: string) => void } = { refused: () => undefined, ended: () => undefined };
let looking: ReturnType<typeof setInterval> | null = null;

/** What is done to a session the provider refuses, and to one whose time is over after that (app.ts). */
export function whenProviderRefuses(done: typeof hooks): void {
  hooks = done;
}

/** Ask the provider about this session from now on. Without a refresh token there is nothing to ask with: its rights end by its age alone. */
export function watchProviderSession(sessionId: string, subject: string, refresh: string | null, endsAt: number): void {
  if (refresh === null) return;
  const now = Date.now();
  watched.set(sessionId, { subject, refresh, vouchedAt: now, askedAt: now, asking: false, refused: false, endsAt });
  if (looking === null) {
    looking = setInterval(() => void askAboutSessions(), OIDC_TIMING.lookMs);
    looking.unref?.();
  }
}

/** The session is over: its refresh token is forgotten with it. */
export function forgetProviderSession(sessionId: string): void {
  watched.delete(sessionId);
  if (watched.size === 0 && looking !== null) {
    clearInterval(looking);
    looking = null;
  }
}

/** What the provider last said of a session: from memory. `vouched` too for one it is not asked about. */
export function providerSays(sessionId: string): "vouched" | "refused" | "silent" {
  const one = watched.get(sessionId);
  if (!one) return "vouched";
  if (one.refused) return "refused";
  return Date.now() - one.vouchedAt > OIDC_TIMING.vouchedMs ? "silent" : "vouched";
}

/** Ask about every session it is time to, a few at once. Never rejects; nothing waits for it. */
export async function askAboutSessions(): Promise<void> {
  const now = Date.now();
  for (const [sessionId, one] of Array.from(watched.entries())) {
    if (one.refused && one.endsAt <= now) {
      forgetProviderSession(sessionId);
      hooks.ended(sessionId);
    }
  }
  const asking = Array.from(watched.values()).filter((one) => one.asking).length;
  const due = Array.from(watched.entries())
    .filter(([, one]) => !one.refused && !one.asking && now - one.askedAt >= OIDC_TIMING.askAgainMs)
    .sort(([, a], [, b]) => a.askedAt - b.askedAt)
    .slice(0, Math.max(0, MOST_ASKED_AT_ONCE - asking));
  await Promise.all(due.map(([sessionId, one]) => askAbout(sessionId, one)));
}

async function askAbout(sessionId: string, one: Watched): Promise<void> {
  one.asking = true;
  try {
    const tokens = await client.refreshTokenGrant(await configuration(), one.refresh);
    const said = tokens.claims();
    if (said && said.sub !== one.subject) throw new SignInRefused("not_accepted", "the provider answered for somebody else");
    one.vouchedAt = Date.now();
    if (tokens.refresh_token) one.refresh = tokens.refresh_token;
  } catch (cause) {
    // Only its own no is a no. A provider that is away, or that refuses this console rather than the person, has not said one.
    const no = (cause instanceof client.ResponseBodyError && cause.error === "invalid_grant") || cause instanceof SignInRefused;
    if (!no) {
      console.warn(`[oidc] the provider did not say whether it still vouches for a session (${codeOf(cause)}); it is asked again`);
    } else if (watched.get(sessionId) === one) {
      one.refused = true;
      console.warn("[oidc] the provider no longer vouches for a session: it holds only its stops now");
      hooks.refused(sessionId);
    }
  } finally {
    one.asking = false;
    one.askedAt = Date.now();
  }
}

/** Test seam: how many sign-ins are under way. */
export function _attemptsForTests(): number {
  return attempts.size;
}
