/**
 * Where a write came from, asked once in front of every route.
 *
 * WHY. A browser sends this console's session cookie with every request to this host that
 * another page of the same site makes, and a page on another port or name of this host is the
 * same site to it (SameSite=Lax keeps out only other sites). Its form needs nobody's leave. So a
 * write the cookie carries is taken from this console's own pages alone, and a body is read as
 * JSON or not at all: no form carries JSON, and a script of another origin that would send it has
 * to ask first, which this server grants none (server/routes.ts ALLOWED_ORIGINS).
 *
 * WHAT SAYS SO, in this order:
 *   1. Sec-Fetch-Site, which the browser works out itself against the address it asked at, so no
 *      server in front disturbs it: `same-origin`, or `none` (the person, and no page).
 *   2. Without it (a browser before 2023, or any over plain HTTP to another machine): the page's
 *      own word (shared/own-page.ts), which another page cannot send; else an Origin that is the
 *      address asked at, or the one a server in front names.
 *   3. With no Origin either: nothing says it is another page's, and it is taken, as a script's is.
 *
 * SAFETY: a stop is refused only by 1, where the sender is known. An Origin that merely does not
 * match refuses none: it may be this console, by an old browser, behind a server that hides the
 * address. A stop nobody needed can be lifted; one that was needed and refused is not made up for.
 *
 * ONE ROUTE takes a form, and from another site: PROVIDER_RETURN, where a SAML provider sends the
 * browser back. It is let through by its method and its exact path, and stands on two things of its
 * own, the cookie of the sign-in this browser began and a statement Athena-Backend checks
 * (server/saml.ts). It gives no other route anything.
 *
 * A caller with no session cookie is not asked: a key goes in a header no form can carry, and
 * whoever has neither is told to sign in. Whether a session is still good is server/auth.ts's to
 * say, not this file's. Nothing here is read or waited for.
 */
import express, { type NextFunction, type Request, type Response } from "express";
import { OWN_PAGE } from "@shared/own-page";
import { withoutTrailingSlashes } from "@shared/trim";
import { isStopFromTheRequest, presentedApiKey } from "./auth";
import { knownActionOf } from "./failsafe";

/** The session's cookie (server/app.ts). */
export const SESSION_COOKIE = "athena.sid";
/** Where a SAML provider's form arrives (server/saml.ts). */
export const PROVIDER_RETURN = "/api/auth/saml/callback";
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Who sent a request that is not this console's own page's: its origin, or "another site"; null for its own, or where nothing says. */
export function sentFrom(req: Request, { stop }: { stop: boolean }): string | null {
  const origin = req.get("origin");
  let host: string | null = null;
  try {
    host = origin === undefined ? null : new URL(origin).host;
  } catch {
    // "null": the browser withholds it.
  }
  const elsewhere = host === null ? "another site" : origin!;
  const site = req.get("sec-fetch-site");
  if (site !== undefined) return site === "same-origin" || site === "none" ? null : elsewhere;
  if (stop || origin === undefined || req.get(OWN_PAGE) !== undefined) return null;
  const own = [req.get("host"), ...(req.get("x-forwarded-host") ?? "").split(",")].map((one) => one?.trim().toLowerCase());
  return host !== null && own.includes(host) ? null : elsewhere;
}

/**
 * Whether a write is a stop, or may be one, as far as the request and this process's memory say.
 * A signature may be a stop's: only its command's action tells, and without one in its body the
 * route refuses it. A withdrawal is a stop only where its command is known here to be a start (a
 * resume or a release): any other takes a stop away, and cannot be taken back.
 */
function mayBeAStop(req: Request): boolean {
  if (isStopFromTheRequest(req)) return true;
  const command = req.method === "POST" ? /^\/api\/failsafe\/commands\/([^/]+)\/(signatures|cancel)$/i.exec(withoutTrailingSlashes(req.path)) : null;
  if (command === null) return false;
  const action = knownActionOf(command[1]);
  return command[2].toLowerCase() === "signatures" || action === "resume" || action === "release";
}

/** Whether a request carries a body. One of no length is none. */
const hasBody = (req: Request) => req.headers["transfer-encoding"] !== undefined || Number(req.headers["content-length"] ?? 0) > 0;

/**
 * The parser of form bodies. It has two users and no other (a SAML provider's form is read by server/saml.ts): the plain page's sign-in
 * (server/stop-page.ts), and a caller that presents a key, whose script may pause with one.
 */
export const readForm = express.urlencoded({ extended: false, limit: "100kb" });

export function readAKeysForm(req: Request, res: Response, next: NextFunction): void {
  if (presentedApiKey(req) === undefined) return next();
  readForm(req, res, next);
}

/** After the session and the JSON body are read, before every route. /stop, a page of its own, asks `sentFrom` itself. */
export function onlyOwnWrites(req: Request, res: Response, next: NextFunction): void {
  if (!WRITES.has(req.method) || !/^\/api(\/|$)/i.test(req.path)) return next();
  if (req.method === "POST" && req.path === PROVIDER_RETURN) return next();
  const stop = mayBeAStop(req);
  if ((req.headers.cookie ?? "").split(";").some((one) => one.trim().startsWith(`${SESSION_COOKIE}=`))) {
    const from = sentFrom(req, { stop });
    if (from !== null) {
      console.warn(`[writes] refused ${req.method} ${req.path}: sent from ${from}, not from this console's own page`);
      res.status(403).json({
        message: `Refused: this was sent from ${from}, not from this console's own page, so nothing was done. Open the console at its own address and do it there.`,
        reason: "sent_from_elsewhere",
      });
      return;
    }
  }
  // A stop that needs no body goes whatever is sent with it.
  if (!stop && hasBody(req) && !req.is("application/json") && presentedApiKey(req) === undefined) {
    res.status(415).json({ message: "Nothing was done: this server reads a body as JSON (Content-Type: application/json), and this one was sent as something else.", reason: "body_not_json" });
    return;
  }
  next();
}
