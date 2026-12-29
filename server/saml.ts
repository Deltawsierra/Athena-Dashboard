/**
 * Signing in through the operator's own identity provider, by SAML 2.0: the second kind of
 * provider, beside the OpenID Connect one (server/oidc.ts) and the password, under the same
 * rules for who gets which account. Off until it is configured.
 *
 * Athena-Backend does the checking (its safety/saml_sign_in.py): it makes the request, holds
 * the provider's certificate, and says who signed in. This console carries things between it
 * and the browser, and believes nothing it carries:
 *
 *   1. BEGIN. The backend gives the provider's address and an `attempt`, which stands for its
 *      request. The attempt stays in this process; the browser gets a cookie with a random
 *      name for it, which no script reads and which comes back to the return path alone.
 *   2. BACK. The provider's page has the browser send a form here. That is the one route of
 *      this server that takes a form from another site (server/own-page.ts). It takes two
 *      fields, of a bounded size, and nothing else. The attempt is spent before the form is
 *      read, whatever comes of it, so a statement holds only in the browser that asked for it.
 *   3. The statement goes to the backend once, with the attempt. It is never opened here.
 *   4. The backend answers who that is and which page to open. The page is checked again.
 *
 * THE COOKIE. A form from another site brings no `SameSite=Lax` cookie, so this one is
 * `SameSite=None`, which a browser takes with `Secure` alone. Where this console's own address
 * is not https this way in is off, and the start-up log and the sign-in page say so. The
 * session's cookie keeps its own rule.
 *
 * What is never logged, recorded or answered: a statement, an attempt, a token. Of the
 * statement its SHA-256 is recorded, as of an ID token. Who somebody is, is the provider's
 * name and the lasting name it has for them; its issuer is kept with `saml:` before it, as
 * the backend does, so that it is never taken for an OpenID Connect issuer of the same name.
 *
 * NOT DONE. The provider is not asked again afterwards, as SAML gives nothing to ask with: a
 * session holds its account's rights for eight hours and its stops after that (server/auth.ts
 * whyStopsOnly). Signing out here leaves the session at the provider. A sign-in the provider
 * begins by itself is refused.
 *
 * SAFETY: none of this is on a stop's path. Whether there is such a provider is answered from
 * memory. Each request to the backend is bounded, and few go at once; none is a stop's, and a
 * backend that is away keeps nobody from the password or from an emergency code.
 */
import crypto from "crypto";
import express, { type Request, type Response } from "express";
import { bodyOf } from "./answer-body";
import { SignInRefused, address, loopback, type ProviderPerson } from "./oidc";
import { PROVIDER_RETURN } from "./own-page";
import { baseUrl, dropSignIn, holdSignIn, post, type BackendAnswer } from "./person-credential";
import { fetchWithin } from "./same-address";

/** The backend's three routes (athena-backend safety/saml_sign_in.py). */
export const START_AT_BACKEND = "/api/accounts/saml/start/";
export const SIGN_IN_AT_BACKEND = "/api/accounts/saml/sign-in/";
export const METADATA_AT_BACKEND = "/api/accounts/saml/metadata/";

/** `__Secure-`: a browser takes it over https alone, whoever sets it. */
export const SAML_COOKIE = "__Secure-athena.saml";
export const samlCookie = { httpOnly: true, sameSite: "none" as const, secure: true, path: PROVIDER_RETURN };
/** Names, for the sign-in page alone, the person this browser signed in as and nobody here has linked. */
export const UNLINKED_COOKIE = "__Secure-athena.saml-who";
export const UNLINKED_PATH = "/api/auth/saml/who";
export const unlinkedCookie = { httpOnly: true, sameSite: "lax" as const, secure: true, path: UNLINKED_PATH };

/** Tests shorten these. */
export const SAML_TIMING = {
  /** The longest one request to the backend may take. */
  requestMs: 10_000,
  /** How long a person has to sign in at the provider: as long as the backend's attempt is good. */
  attemptMs: 10 * 60 * 1000,
};

const MOST_ATTEMPTS = 1_000;
const MOST_UNLINKED = 200;
/** Requests to the backend at once, of each of the three kinds. */
const MOST_AT_ONCE = 4;
/** The longest statement the backend reads, as it is sent; and the form around it, where a few of its characters are written as three. */
const MOST_STATEMENT = 128 * 1024;
const MOST_FORM = 192 * 1024;
const MOST_METADATA = 64 * 1024;

export interface SamlSettings {
  /** What the sign-in button calls the provider. */
  label: string;
}

/** What is configured; null when nothing is; or why it cannot be used, and whether that is for want of https. */
export function readSamlSettings(env: NodeJS.ProcessEnv = process.env): SamlSettings | { off: string; needsHttps: boolean; label: string } | null {
  const label = (env.ATHENA_SAML_LABEL ?? "").trim().slice(0, 60);
  if (!label) return null;
  const off = (why: string, needsHttps = false) => ({ off: why, needsHttps, label });
  const own = (env.ATHENA_PUBLIC_URL ?? "").trim();
  if (!own) return off("ATHENA_PUBLIC_URL, this console's own address, is not set");
  const publicUrl = address("ATHENA_PUBLIC_URL", own);
  if (typeof publicUrl === "string" && !/^http:/i.test(own)) return off(publicUrl);
  // A browser keeps a cookie that comes back with another site's form over https alone.
  if (typeof publicUrl === "string" || publicUrl.protocol !== "https:") return off("ATHENA_PUBLIC_URL is not an https address, and the provider's answer needs a cookie that a browser takes over https alone", true);
  if (baseUrl() === null) return off("no Athena-Backend is configured (ATHENA_FAILSAFE_URL), and it is what checks a SAML provider's statement");
  return { label };
}

let settings: SamlSettings | null = null;
let needsHttps: string | null = null;

/** Read the configuration, once, as the server starts. Nobody is asked anything. */
export function loadSaml(env: NodeJS.ProcessEnv = process.env): void {
  const read = readSamlSettings(env);
  settings = read !== null && !("off" in read) ? read : null;
  needsHttps = read !== null && "off" in read && read.needsHttps ? read.label : null;
  attempts.clear();
  unlinked.clear();
  if (read !== null && "off" in read) {
    console.warn(`[saml] signing in through a SAML provider is off: ${read.off}. Signing in with a password is as it was.`);
  } else if (read !== null) {
    console.log(`[saml] people may sign in through ${read.label}, by SAML; Athena-Backend names the provider, which sends them back to ${PROVIDER_RETURN} of this console`);
  }
}

/** For the sign-in page, from memory: what the provider is called, or that this way in is off for want of https; null while there is none. */
export function samlForThePage(): { label: string; needsHttps?: true } | null {
  if (settings !== null) return { label: settings.label };
  return needsHttps === null ? null : { label: needsHttps, needsHttps: true };
}

/** The provider's name while people may sign in through it. */
export function samlLabel(): string | null {
  return settings?.label ?? null;
}

function mustBeOn(): string {
  if (needsHttps !== null) throw new SignInRefused("no_https", "this console's own address is not https");
  const base = baseUrl();
  if (settings === null || base === null) throw new SignInRefused("off", "no SAML provider is configured");
  return base;
}

/**
 * `path` as a page of this console, or its first page: never another site, however it is
 * written, and never the API. A browser drops tabs and line ends from an address, reads `\` as
 * `/`, and takes `/.//elsewhere` for `//elsewhere`, so what it would read is what is judged.
 */
export function pageOfThisConsole(path: unknown): string {
  if (typeof path !== "string" || path.length > 500 || !/^\/[\x21-\x5b\x5d-\x7e]*$/.test(path)) return "/";
  const here = "https://this-console.invalid";
  let url: URL;
  try {
    url = new URL(path, here);
  } catch {
    return "/";
  }
  if (url.origin !== here || url.pathname.startsWith("//") || /^\/api(\/|$)/i.test(url.pathname)) return "/";
  return url.pathname + url.search + url.hash;
}

const atOnce = { begin: 0, finish: 0, metadata: 0 };

/** Ask the backend, a few at once. Rejects with SignInRefused only: the backend that is away or late is said as that. */
async function asked<T>(kind: keyof typeof atOnce, ask: () => Promise<T>): Promise<T> {
  if (atOnce[kind] >= MOST_AT_ONCE) throw new SignInRefused("busy", "too many sign-ins at once");
  atOnce[kind] += 1;
  try {
    return await ask();
  } catch (cause) {
    throw cause instanceof SignInRefused ? cause : new SignInRefused("backend_away", cause instanceof Error ? cause.message : String(cause));
  } finally {
    atOnce[kind] -= 1;
  }
}

/** An answer of the backend that is not the one hoped for, as a refusal: its status and its own code, and none of its words. */
function refusalOf(answer: Pick<BackendAnswer, "status" | "body">): SignInRefused {
  const code = typeof answer.body?.code === "string" && /^\w{1,40}$/.test(answer.body.code) ? answer.body.code : null;
  const detail = `Athena-Backend answered ${answer.status}${code === null ? "" : ` (${code})`}`;
  if (answer.status === 404) return new SignInRefused("off", `${detail}: it takes no SAML sign-in, or none is set up there`);
  if (answer.status === 429) return new SignInRefused("busy", detail);
  return new SignInRefused(answer.status >= 500 ? "backend_away" : "not_accepted", detail);
}

/** The session that is linking its account's provider sign-in, and that account; null for somebody signing in. */
export type Linking = { userId: string; sessionId: string } | null;

interface Attempt {
  /** The backend's own word for its request. */
  attempt: string;
  until: number;
  link: Linking;
}

/** The sign-ins begun and not finished, by what the browser's cookie says. */
const attempts = new Map<string, Attempt>();

/** Begin a sign-in that ends on `next`, or `link`'s linking: the value for the browser's cookie, and where the browser goes. */
export async function beginSaml(next: unknown, link: Linking = null): Promise<{ cookie: string; url: string }> {
  const base = mustBeOn();
  const answer = await asked("begin", () => post(base, START_AT_BACKEND, { next: pageOfThisConsole(next) }, "the request to begin a sign-in", SAML_TIMING.requestMs));
  if (answer.status !== 200) throw refusalOf(answer);
  const { url, attempt } = answer.body ?? {};
  if (typeof attempt !== "string" || attempt === "" || attempt.length > 2048 || typeof url !== "string" || !URL.canParse(url)) {
    throw new SignInRefused("backend_away", "Athena-Backend answered no address and attempt to sign in with");
  }
  const to = new URL(url);
  if (to.protocol !== "https:" && !(to.protocol === "http:" && loopback(to))) throw new SignInRefused("not_accepted", "the provider's address is not https");
  const now = Date.now();
  for (const [id, one] of Array.from(attempts.entries())) if (one.until <= now) attempts.delete(id);
  // Full of attempts nobody finished: the oldest goes. A person whose attempt went begins again.
  while (attempts.size >= MOST_ATTEMPTS) attempts.delete(attempts.keys().next().value as string);
  const cookie = crypto.randomBytes(32).toString("base64url");
  attempts.set(cookie, { attempt, until: now + SAML_TIMING.attemptMs, link });
  return { cookie, url: to.href };
}

/** The values a browser sent of the cookie `name`. */
function cookiesOf(req: Request, name: string): string[] {
  return (req.headers.cookie ?? "").split(";").map((one) => one.trim()).filter((one) => one.startsWith(`${name}=`)).map((one) => one.slice(name.length + 1));
}

/** The attempt this browser began, spent here. Two cookies of the name are one that another host of this site put beside it: neither is taken. */
function spend(req: Request): Attempt {
  const sent = cookiesOf(req, SAML_COOKIE);
  const found = sent.map((one) => attempts.get(one));
  for (const one of sent) attempts.delete(one);
  const [attempt] = found;
  if (sent.length !== 1 || attempt === undefined || attempt.until <= Date.now()) throw new SignInRefused("expired", "this browser has no sign-in under way");
  return attempt;
}

const readReturn = express.text({ type: "application/x-www-form-urlencoded", limit: MOST_FORM, inflate: false });

/** The statement out of the provider's form: two fields, each at most once, and no third. The other, RelayState, is not read. */
async function statementOf(req: Request, res: Response): Promise<string> {
  const refused = (why: string) => new SignInRefused("not_accepted", `the form that came back ${why}`);
  if (!req.is("application/x-www-form-urlencoded")) throw refused("is no form");
  await new Promise<void>((done, fail) => readReturn(req, res, (cause?: unknown) => (cause ? fail(refused("is too large, or could not be read")) : done())));
  if (typeof req.body !== "string") throw refused("could not be read");
  const fields = Array.from(new URLSearchParams(req.body).entries());
  const names = fields.map(([name]) => name);
  if (names.some((name) => name !== "SAMLResponse" && name !== "RelayState") || new Set(names).size !== names.length) throw refused("has other fields than it may");
  const statement = fields.find(([name]) => name === "SAMLResponse")?.[1] ?? "";
  if (statement === "" || statement.length > MOST_STATEMENT) throw refused("has no statement, or one that is too long");
  return statement;
}

/** What came of a statement the backend took: who it is about, and what the backend gave for them. */
export interface CameBack {
  person: ProviderPerson;
  link: Linking;
  /** The page to open, checked. */
  next: string;
  /** The session is this person's: the backend's sign-in is held for it, or why there is none. */
  hold: (sessionId: string, username: string) => void;
  /** No session came of it: what the backend gave is taken back. */
  drop: () => void;
}

/** Finish the sign-in this browser began, with the form the provider had it send. Rejects with SignInRefused only. */
export async function finishSaml(req: Request, res: Response): Promise<CameBack> {
  const { attempt, link } = spend(req);
  const base = mustBeOn();
  const statement = await statementOf(req, res);
  const answer = await asked("finish", () => post(base, SIGN_IN_AT_BACKEND, { saml_response: statement, attempt }, "your identity provider's sign-in", SAML_TIMING.requestMs));
  const body = answer.body ?? {};
  // Whoever is linked to no account of the backend's own is named all the same: the statement held. Which account they
  // are here is this console's to say, as for an ID token.
  const known = answer.status === 200 || (answer.status === 403 && body.code === "no_account");
  if (!known) throw refusalOf(answer);
  const said = (body.person ?? {}) as { issuer?: unknown; subject?: unknown; protocol?: unknown };
  const name = (value: unknown): value is string => typeof value === "string" && value !== "" && value.length <= 300;
  if (!name(said.issuer) || !name(said.subject) || said.protocol !== "saml") {
    dropSignIn(answer);
    throw new SignInRefused("not_accepted", "Athena-Backend did not say who signed in");
  }
  const { issuer, subject } = { issuer: said.issuer, subject: said.subject };
  return {
    link, next: pageOfThisConsole(body.next),
    person: {
      issuer: `saml:${issuer}`, subject, name: null, email: null, signedInAt: null, methods: [],
      tokenDigest: crypto.createHash("sha256").update(statement).digest("hex"),
    },
    hold: (sessionId, username) => holdSignIn(sessionId, username, answer,
      `Athena-Backend has no account linked to you at your identity provider: its administrator links one to "${subject}" of "${issuer}". Until then sign in to it with a password, if you have one there`),
    drop: () => dropSignIn(answer),
  };
}

/** The people who came back and nobody here has linked, for the page of the browser they came back in. */
const unlinked = new Map<string, { issuer: string; subject: string; until: number }>();

/** Keep who this browser signed in as, for its sign-in page to show: the value for its cookie. */
export function keepUnlinked({ issuer, subject }: Pick<ProviderPerson, "issuer" | "subject">): string {
  const now = Date.now();
  for (const [id, one] of Array.from(unlinked.entries())) if (one.until <= now) unlinked.delete(id);
  while (unlinked.size >= MOST_UNLINKED) unlinked.delete(unlinked.keys().next().value as string);
  const cookie = crypto.randomBytes(32).toString("base64url");
  unlinked.set(cookie, { issuer: issuer.replace(/^saml:/, ""), subject, until: now + SAML_TIMING.attemptMs });
  return cookie;
}

/** Who this browser signed in as and nobody has linked: the two values an administrator needs, or null. */
export function unlinkedOf(req: Request): { issuer: string; subject: string } | null {
  const [sent, second] = cookiesOf(req, UNLINKED_COOKIE);
  const one = sent === undefined || second !== undefined ? undefined : unlinked.get(sent);
  return one === undefined || one.until <= Date.now() ? null : { issuer: one.issuer, subject: one.subject };
}

/** The backend's description of the service for the provider, handed on as it is; or null, where it has none or did not answer. */
export async function samlMetadata(): Promise<string | null> {
  const base = mustBeOn();
  return asked("metadata", async () => {
    const answer = await fetchWithin(new URL(`${base}${METADATA_AT_BACKEND}`), { signal: AbortSignal.timeout(SAML_TIMING.requestMs) }, (status) =>
      new Error(`Athena-Backend answered ${status}, to another address`));
    const { text, cut } = await bodyOf(answer, MOST_METADATA);
    return answer.status === 200 && !cut ? text : null;
  });
}
