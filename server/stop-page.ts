/**
 * A page this server writes by itself, at /stop, for the kill switch and the stops of the two other products.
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
 * ALL THREE, or one of the others. /stop/achilles and /stop/minotaur are handed on as the stops of
 * server/product-stops.ts. /stop/all is the switch's own request, marked so that the other two leave
 * as soon as the press is known to come from somebody signed in (server/routes.ts), whatever the
 * switch then answers. So does the stop of every scan on this console's list, which needs no
 * administrator; /stop/scans is that one by itself. Each product's outcome is a line of its own, and so
 * is each scan's; the others are waited for as long as their own pages wait, after the switch has answered.
 *
 * NO OTHER PAGE'S FORM. Who sent one is asked as for every write (server/own-page.ts), for the
 * press as for a stop and for the sign-in as for any other write: a form the browser says another
 * page sent is refused, and a press whose origin merely does not match goes. No other page may
 * frame this one, and no cache keeps it.
 */
import type { Express, NextFunction, Request, Response } from "express";
import { productStopsIn, saidOfRun, saidOfScans, saidOfStop, WHAT_IT_STOPS, whoseStop, type ProductStops } from "@shared/product-stops";
import { withoutTrailingSlashes } from "@shared/trim";
import { saidOfPress } from "@shared/kill-switch-said";
import { readForm, sentFrom } from "./own-page";
import { productStops } from "./product-stops";

const POLICY = "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const asText = (words: string) => words.replace(/[&<>"']/g, (one) => ENTITIES[one]);

/** What came of a press or a sign-in: a line for each product, or one. */
type Said = string | string[] | null;

function pageOf(said: Said): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="color-scheme" content="light dark"><title>Stop what is running</title></head>
<body>
<h1>Stop what is running</h1>
<p>This page is written by the console's server. It needs none of the console's own files, and works when the console does not start.</p>
${said === null ? "" : [said].flat().map((one) => `<p role="status">${asText(one)}</p>\n`).join("")}<form method="post" action="/stop/all">
<p>One press sends all three stops at the same moment, and none waits for another. What came of each is said by itself. Of Athena, everybody who is signed in stops every scan with it; an administrator engages the kill switch as well.</p>
<p><button type="submit">Stop Athena, Achilles and Minotaur</button></p>
</form>
<h2>Athena</h2>
<form method="post" action="/stop">
<p>The kill switch sends a stop to every running scan and retest, and refuses every write but a stop until it is lifted. This server takes it from an administrator.</p>
<p><button type="submit">Engage the kill switch</button></p>
</form>
<form method="post" action="/stop/scans">
<p>${WHAT_IT_STOPS.scans} Everybody who is signed in may press it.</p>
<p><button type="submit">Stop every scan</button></p>
</form>
<h2>Achilles</h2>
<form method="post" action="/stop/achilles">
<p>${WHAT_IT_STOPS.achilles}</p>
<p><button type="submit">Stop every customer</button></p>
</form>
<h2>Minotaur</h2>
<form method="post" action="/stop/minotaur">
<p>${WHAT_IT_STOPS.minotaur}</p>
<p><button type="submit">Stop all replicas</button></p>
</form>
<h2>If nobody is signed in on this browser</h2>
<p>A server that restarted has signed everybody out. Signing in stops nothing by itself.</p>
<form method="post" action="/stop/sign-in">
<p><label>User name <input name="username" autocomplete="username" required></label></p>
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
export function sendStopPage(res: Response, status: number, said: Said): void {
  res.status(status).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": POLICY, "X-Frame-Options": "DENY" }).end(pageOf(said));
}

function signedInOrNot(status: number, answer: unknown): string {
  const body = (answer !== null && typeof answer === "object" ? answer : {}) as { user?: { username?: unknown }; message?: unknown };
  if (status === 200 && typeof body.user?.username === "string") return `Signed in as ${body.user.username}. Nothing has been stopped yet: press the kill switch.`;
  return `Not signed in.${typeof body.message === "string" ? ` This server says: ${body.message.replace(/\.$/, "")}.` : ""}`;
}

/** The time as it stands in every time zone: this page cannot know the reader's. */
const inUtc = (iso: string) => `${iso.slice(0, 19).replace("T", " ")} UTC`;
const saidOfAchilles = ({ achilles }: ProductStops): string[] => (achilles.customers.length === 0
  ? [`Achilles: ${saidOfStop({ customer: "", notSetUp: achilles.notSetUp ?? "no customer is named", last: null }, inUtc)}`]
  : achilles.customers.map((one) => `Achilles, ${whoseStop(one)}: ${saidOfStop(one, inUtc)}`));
/** What a press for every scan came to: a line for it, and one for each scan. */
const saidOfAthenasScans = ({ scans }: ProductStops): string[] => [
  `Athena's scans: ${saidOfScans(scans, inUtc)}`, ...(scans?.runs ?? []).map((one) => `Athena, ${one.target ?? `${one.retest ? "retest" : "scan"} run ${one.runId}`}: ${saidOfRun(one, inUtc)}`),
];
const saidOfMinotaur = ({ minotaur }: ProductStops): string => `Minotaur: ${saidOfStop(minotaur, inUtc)}`;
/** The lines of a press on one of the others, by its route's answer: with nothing of the stops in it, it was refused before it was sent. */
const saidOfOther = (name: string, lines: (stops: ProductStops) => Said) => (_status: number, answer: unknown): Said => {
  const stops = productStopsIn(answer);
  const why = (answer as { message?: unknown } | null)?.message;
  return stops !== null ? lines(stops) : `${name}: refused, and no stop was sent.${typeof why === "string" ? ` This server says: ${why.replace(/\.$/, "")}.` : ""}`;
};

/** After the session is read; before the request log and every route of the API. */
export function registerStopPage(app: Express): void {
  /** Hand the request on as `method` `url` with `body`, and write its answer as this page, `saying` what it came to. */
  const handOn = (req: Request, res: Response, next: NextFunction, [method, url, body]: [string, string, unknown], saying: (status: number, answer: unknown) => Said) => {
    [req.method, req.url, req.body] = [method, url, body];
    res.json = (answer?: unknown) => {
      const status = res.statusCode;
      const write = () => sendStopPage(res, status, saying(status, answer));
      // The others of a press for all three: gone already, and each said once it is answered or was not in time.
      if (res.locals.others instanceof Promise) void res.locals.others.then(write, write);
      else write();
      return res;
    };
    next();
  };
  app.use((req, res, next) => {
    const at = withoutTrailingSlashes(req.path);
    if (at === "/stop" && (req.method === "GET" || req.method === "HEAD")) return sendStopPage(res, 200, null);
    if (req.method !== "POST" || !["/stop", "/stop/all", "/stop/scans", "/stop/achilles", "/stop/minotaur", "/stop/sign-in"].includes(at)) return next();
    const press = at !== "/stop/sign-in";
    const from = sentFrom(req, { stop: press });
    if (from !== null) {
      return sendStopPage(res, 403, `Refused: ${at === "/stop" ? "the kill switch was not engaged, and no stop was sent" : press ? "no stop was sent" : "nobody was signed in"}. ` +
        `The form was sent from ${from}, not from this page. Open /stop at this server's own address and ${press ? "press it" : "sign in"} there.`);
    }
    // Nothing of a press's form is read: it can only stop.
    if (at === "/stop/achilles") return handOn(req, res, next, ["POST", "/api/achilles/stop-all", {}], saidOfOther("Achilles", saidOfAchilles));
    if (at === "/stop/scans") return handOn(req, res, next, ["POST", "/api/scans/stop-all", {}], saidOfOther("Athena's scans", saidOfAthenasScans));
    if (at === "/stop/minotaur") return handOn(req, res, next, ["POST", "/api/replicas/stop-all", {}], saidOfOther("Minotaur", saidOfMinotaur));
    if (at === "/stop/all") {
      res.locals.stopEveryProduct = true;
      return handOn(req, res, next, ["PATCH", "/api/ai-control", { killSwitchEnabled: true }], (status, answer) => {
        const others = res.locals.others !== undefined;
        // Refused for not being an administrator's: that took nothing from the stops of the scans, said below it.
        const athena = `Athena: ${others && status === 403 ? "the kill switch was not engaged, as this server takes it from an administrator alone. Every scan was sent its stop." : saidOfPress(status, answer).said}`;
        if (!others) return [athena, "Achilles: no stop was sent.", "Minotaur: no stop was sent."];
        const stops = productStops();
        return [athena, ...saidOfAthenasScans(stops), ...saidOfAchilles(stops), saidOfMinotaur(stops)];
      });
    }
    if (press) return handOn(req, res, next, ["PATCH", "/api/ai-control", { killSwitchEnabled: true }], (status, answer) => saidOfPress(status, answer).said);
    readForm(req, res, (cause?: unknown) => {
      if (cause) return sendStopPage(res, 400, "Not signed in. The form could not be read.");
      const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
      handOn(req, res, next, ["POST", "/api/auth/login", { username, password }], signedInOrNot);
    });
  });
}
