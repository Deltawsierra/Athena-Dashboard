/**
 * A page this server writes by itself, at /stop, for the kill switch.
 *
 * SAFETY: every stop's route answers whatever becomes of the console's own files, but the only
 * controls that sent one were drawn by them: a bundle broken by an update, or a file that is
 * gone, left a blank window with nothing to press. This page needs none of them. It is a form
 * and no script, it reads nothing, and nothing a stop waits for is on it.
 *
 * NOTHING NEW DECIDES. A press is handed on, in place, as the switch's own request (PATCH
 * /api/ai-control, `{killSwitchEnabled: true}` and nothing the form carried), so it meets that
 * route's guards, its order and its stops exactly as a press on the AI Control page does. A
 * sign-in is handed on as the sign-in's own (POST /api/auth/login), with its limits: sessions
 * are in this server's memory, so one that restarted has nobody signed in. Only the answer is
 * written as a page.
 *
 * NO OTHER SITE'S FORM. The session's cookie goes with no form another site sends (SameSite=Lax,
 * server/app.ts), but a page on another port or name of this host is the same site to a browser,
 * so what the browser says of the sender is read too (`sentFrom`), for the press and the sign-in.
 * Two things are let through on purpose. A form with none of those headers, from an old browser:
 * the session still decides, and it falls to the stop, because one nobody needed is lifted
 * again and one that was needed and refused is not made up for. And a form that carries the word
 * only this session's own page was shown, whatever the headers say: a server in front of this one
 * may hide the address a person asked at. No other page may frame this one, and no cache keeps it.
 */
import { createHmac, randomBytes } from "node:crypto";
import type { Express, Request, Response } from "express";
import { withoutTrailingSlashes } from "@shared/trim";
import { saidOfPress } from "@shared/kill-switch-said";

const POLICY = "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const asText = (words: string) => words.replace(/[&<>"']/g, (one) => ENTITIES[one]);

/** The word on the pages one signed-in session is shown. New each time this server starts, as its sessions are. */
const KEY = randomBytes(32);
const wordOf = (req: Request): string | null =>
  (req.session?.userId ? createHmac("sha256", KEY).update(req.sessionID).digest("base64url") : null);

/** Who sent a form that is not this page's: its origin, or "another site"; null for this page's own, or where nothing says. */
function sentFrom(req: Request): string | null {
  const word = wordOf(req);
  if (word !== null && (req.body as { page?: unknown } | undefined)?.page === word) return null;
  const origin = req.get("origin");
  let host: string | null = null;
  try {
    host = origin === undefined ? null : new URL(origin).host;
  } catch {
    // "null": the browser withholds it.
  }
  const named = host === null ? "another site" : origin!;
  // What the browser itself found, against the address it asked at: right behind any proxy.
  const site = req.get("sec-fetch-site");
  if (site !== undefined) return site === "same-origin" || site === "none" ? null : named;
  if (origin === undefined) return null;
  // Neither can be set by a form: the address asked at, or the one a server in front of this one names.
  const own = [req.get("host"), ...(req.get("x-forwarded-host") ?? "").split(",")].map((one) => one?.trim().toLowerCase());
  return host !== null && own.includes(host) ? null : named;
}

function pageOf(said: string | null, word: string | null): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="color-scheme" content="light dark"><title>Stop what is running</title></head>
<body>
<h1>Stop what is running</h1>
<p>This page is written by the console's server. It needs none of the console's own files, and works when the console does not start.</p>
${said === null ? "" : `<p role="status">${asText(said)}</p>\n`}<form method="post" action="/stop">${word === null ? "" : `<input type="hidden" name="page" value="${word}">`}
<p>The kill switch sends a stop to every running scan and retest, and refuses every write but a stop until it is lifted. This server takes it from an administrator.</p>
<p><button type="submit">Engage the kill switch</button></p>
</form>
<h2>If nobody is signed in on this browser</h2>
<p>A server that restarted has signed everybody out. Signing in stops nothing by itself.</p>
<form method="post" action="/stop/sign-in">
<p><label>Username <input name="username" autocomplete="username" required></label></p>
<p><label>Password <input name="password" type="password" autocomplete="current-password" required></label></p>
<p><button type="submit">Sign in</button></p>
</form>
<p>To pause, stand down or terminate the engine itself, use the Failsafe console, or draft and sign the command on the failsafe control plane.</p>
<p><a href="/">Open the console</a></p>
</body>
</html>
`;
}

/** Answer with the page, and with what a press or a sign-in came to when there is something to say. */
export function sendStopPage(res: Response, status: number, said: string | null): void {
  res.status(status).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": POLICY, "X-Frame-Options": "DENY" }).end(pageOf(said, wordOf(res.req)));
}

function signedInOrNot(status: number, answer: unknown): string {
  const body = (answer !== null && typeof answer === "object" ? answer : {}) as { user?: { username?: unknown }; message?: unknown };
  if (status === 200 && typeof body.user?.username === "string") return `Signed in as ${body.user.username}. Nothing has been stopped yet: press the kill switch.`;
  return `Not signed in.${typeof body.message === "string" ? ` This server says: ${body.message.replace(/\.$/, "")}.` : ""}`;
}

/** After the session and the body are read; before the request log and every route of the API. */
export function registerStopPage(app: Express): void {
  app.use((req, res, next) => {
    const at = withoutTrailingSlashes(req.path);
    if (at === "/stop" && (req.method === "GET" || req.method === "HEAD")) return sendStopPage(res, 200, null);
    if (req.method !== "POST" || (at !== "/stop" && at !== "/stop/sign-in")) return next();
    const typed = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const press = at === "/stop";
    const from = sentFrom(req);
    if (from !== null) {
      return sendStopPage(res, 403, `Refused: ${press ? "the kill switch was not engaged, and no stop was sent" : "nobody was signed in"}. ` +
        `The form was sent from ${from}, not from this page. Open /stop at this server's own address and ${press ? "press it" : "sign in"} there.`);
    }
    [req.method, req.url, req.body] = press ? ["PATCH", "/api/ai-control", { killSwitchEnabled: true }]
      : ["POST", "/api/auth/login", { username: typed.username, password: typed.password }];
    res.json = (answer?: unknown) => {
      sendStopPage(res, res.statusCode, press ? saidOfPress(res.statusCode, answer).said : signedInOrNot(res.statusCode, answer));
      return res;
    };
    next();
  });
}
