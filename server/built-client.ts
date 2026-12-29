/**
 * The built client, as a browser is served it (server/index-electron.ts, the
 * server `npm start` and the desktop app run; server/vite.ts, a production start
 * from source), and what its page may load and run.
 *
 * The console holds the kill switch and shows text a scanned target wrote. Text
 * is drawn as text everywhere, and this is the second line: were some of it ever
 * read as markup, the page would still run no script but the console's own files,
 * send nothing anywhere but to this server, and be framed by no other page.
 *
 * It is the strictest policy the built console runs whole under: every page of
 * it is opened in a browser, with every menu, list and dialog, and none is
 * refused anything (tests/the-built-console-runs-whole-under-the-policy-it-is-
 * served-with.test.ts). A page that comes to need more fails there.
 *
 * SAFETY: no stop depends on it. It goes on the page alone: the API's answers,
 * and so every Stop, carry none. And were a page refused all that it could
 * refuse there, its stops' buttons still send them (the same test). Should a
 * browser, or something between it and this server, make the policy hold back
 * what a page needs, ATHENA_CONTENT_POLICY=report-only has browsers say so on
 * their console and refuse nothing.
 *
 * This file is bundled for the desktop app, so it must not import Vite or
 * anything that depends on import.meta. (The desktop window sets a policy of its
 * own, electron-main.cjs, in place of this one.)
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sendStopPage } from "./stop-page";
import express, { type Express, type Request, type Response, type NextFunction } from "express";

const POLICY_ENV = "ATHENA_CONTENT_POLICY";

/** Where the built page is told its nonce (client/index.html). */
const NONCE_PLACE = /nonce="STYLE_NONCE"/g;

/**
 * The page's policy. `nonce`: the one its own libraries put on the styles they
 * add as a menu, a list or a dialog opens (client/src/lib/styleNonce.ts), new
 * for each page. Images are the console's own files, a picture drawn in its
 * stylesheet (data:), or one read from this server and held by the page (blob:).
 */
export function contentPolicy(nonce: string): string {
  return [
    "default-src 'none'",
    "script-src 'self'",
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob:",
    // The faces are files of the console's own; none is written into a stylesheet (vite.config.ts assetsInlineLimit).
    "font-src 'self'",
    "connect-src 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Serve the client built into `directory`: each file as itself, and for any other path that is not the API's, its page. */
export function serveBuiltClient(app: Express, directory: string): void {
  const header = (process.env[POLICY_ENV] ?? "").trim().toLowerCase() === "report-only"
    ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
  const page = (_req: Request, res: Response, next: NextFunction) => {
    fs.promises.readFile(path.join(directory, "index.html"), "utf8").then((html) => {
      const nonce = randomBytes(18).toString("base64");
      res.set({
        [header]: contentPolicy(nonce),
        // Its nonce is the answer's own: never one answer's page under another's policy.
        "Cache-Control": "no-cache",
        "Content-Type": "text/html; charset=utf-8",
      });
      res.send(html.replace(NONCE_PLACE, `nonce="${nonce}"`));
    }).catch((cause: unknown) => {
      // The console cannot be drawn at all: the page this server writes by itself still presses the kill switch.
      if (res.headersSent) return next(cause);
      console.error(`[client] the console's own page could not be read: ${cause instanceof Error ? cause.message : String(cause)}`);
      sendStopPage(res, 500, "The console's own page could not be read on this server. This one needs none of its files.");
    });
  };
  app.get("/index.html", page);
  app.use(express.static(directory, { index: false }));
  // Client-side routing: any path that is not the API's is the app's to route.
  app.get("*", page);
}
