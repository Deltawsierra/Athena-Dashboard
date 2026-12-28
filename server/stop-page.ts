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
 * NO OTHER PAGE'S FORM. Who sent one is asked as for every write (server/own-page.ts), for the
 * press as for a stop and for the sign-in as for any other write: a form the browser says another
 * page sent is refused, and a press whose origin merely does not match goes. No other page may
 * frame this one, and no cache keeps it.
 */
import type { Express, NextFunction, Request, Response } from "express";
import { withoutTrailingSlashes } from "@shared/trim";
import { saidOfPress } from "@shared/kill-switch-said";
import { readForm, sentFrom } from "./own-page";

const POLICY = "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const asText = (words: string) => words.replace(/[&<>"']/g, (one) => ENTITIES[one]);

function pageOf(said: string | null): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="color-scheme" content="light dark"><title>Stop what is running</title></head>
<body>
<h1>Stop what is running</h1>
<p>This page is written by the console's server. It needs none of the console's own files, and works when the console does not start.</p>
${said === null ? "" : `<p role="status">${asText(said)}</p>\n`}<form method="post" action="/stop">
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
  res.status(status).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": POLICY, "X-Frame-Options": "DENY" }).end(pageOf(said));
}

function signedInOrNot(status: number, answer: unknown): string {
  const body = (answer !== null && typeof answer === "object" ? answer : {}) as { user?: { username?: unknown }; message?: unknown };
  if (status === 200 && typeof body.user?.username === "string") return `Signed in as ${body.user.username}. Nothing has been stopped yet: press the kill switch.`;
  return `Not signed in.${typeof body.message === "string" ? ` This server says: ${body.message.replace(/\.$/, "")}.` : ""}`;
}

/** After the session is read; before the request log and every route of the API. */
export function registerStopPage(app: Express): void {
  /** Hand the request on as `method` `url` with `body`, and write its answer as this page, `saying` what it came to. */
  const handOn = (req: Request, res: Response, next: NextFunction, [method, url, body]: [string, string, unknown], saying: (status: number, answer: unknown) => string) => {
    [req.method, req.url, req.body] = [method, url, body];
    res.json = (answer?: unknown) => {
      sendStopPage(res, res.statusCode, saying(res.statusCode, answer));
      return res;
    };
    next();
  };
  app.use((req, res, next) => {
    const at = withoutTrailingSlashes(req.path);
    if (at === "/stop" && (req.method === "GET" || req.method === "HEAD")) return sendStopPage(res, 200, null);
    if (req.method !== "POST" || (at !== "/stop" && at !== "/stop/sign-in")) return next();
    const press = at === "/stop";
    const from = sentFrom(req, { stop: press });
    if (from !== null) {
      return sendStopPage(res, 403, `Refused: ${press ? "the kill switch was not engaged, and no stop was sent" : "nobody was signed in"}. ` +
        `The form was sent from ${from}, not from this page. Open /stop at this server's own address and ${press ? "press it" : "sign in"} there.`);
    }
    // Nothing of a press's form is read: it can only engage.
    if (press) return handOn(req, res, next, ["PATCH", "/api/ai-control", { killSwitchEnabled: true }], (status, answer) => saidOfPress(status, answer).said);
    readForm(req, res, (cause?: unknown) => {
      if (cause) return sendStopPage(res, 400, "Not signed in. The form could not be read.");
      const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
      handOn(req, res, next, ["POST", "/api/auth/login", { username, password }], signedInOrNot);
    });
  });
}
