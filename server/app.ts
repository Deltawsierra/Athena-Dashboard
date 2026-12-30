import express, { type Express, type ErrorRequestHandler } from "express";
import { ORDERS_PATH, ORDERS_READ_LIMIT } from "./own-orders";
import { TRACES_PATH, TRACES_READ_LIMIT } from "@shared/trace-stores";
import session from "express-session";
import createMemoryStore from "memorystore";
import { ZodError } from "zod";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { sessionUser } from "./auth";
import { registerRoutes } from "./routes";
import { registerStopPage } from "./stop-page";
import { SESSION_COOKIE, onlyOwnWrites, readAKeysForm } from "./own-page";
import * as settings from "./settings";
import { endWhereTheEndpointChanged } from "./assistant-switches";
import * as health from "./health";
import * as engine from "./engine";
import { callerIsKnown } from "./served-connections";
import { forgetPerson } from "./person-credential";
import { sessionGone, sessionUsed } from "./session-cap";
import { forgetProviderSession, whenProviderRefuses } from "./oidc";
import { whyTheStoreFailed } from "./store-health";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Session secret, in priority order:
 *   1. SESSION_SECRET env var
 *   2. a per-install secret persisted under ATHENA_USER_DATA (Electron)
 *   3. a random per-process secret in development
 * Production without any of the above is a configuration error.
 */
const MIN_SECRET_LENGTH = 32;

export function resolveSessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET;
  if (fromEnv) {
    // The persisted-file path already enforced a length; the environment
    // variable was taken at any length, so SESSION_SECRET=x was accepted in
    // production.
    if (fromEnv.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `SESSION_SECRET must be at least ${MIN_SECRET_LENGTH} characters (got ${fromEnv.length})`,
      );
    }
    return fromEnv;
  }

  const userData = process.env.ATHENA_USER_DATA;
  if (userData) {
    const file = path.join(userData, "session-secret");
    try {
      const existing = fs.readFileSync(file, "utf8").trim();
      if (existing.length >= MIN_SECRET_LENGTH) return existing;
    } catch {
      // fall through and create one
    }
    const secret = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(userData, { recursive: true });
    // 0600 keeps the file to its owner on POSIX. Windows does not apply mode
    // bits to who may read a file, so there the folder's access list decides
    // (see server/init-data.ts and the README, "First sign-in").
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be set in production");
  }
  return crypto.randomBytes(32).toString("hex");
}

interface CreateAppOptions {
  /**
   * Skip the error handler, because the caller mounts static or Vite
   * middleware after the routes and must install it themselves afterwards.
   * Only the two entry points need this; everything else gets it by default.
   */
  deferErrorHandler?: boolean;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const MemoryStore = createMemoryStore(session);
  const store = new MemoryStore({ checkPeriod: 24 * 60 * 60 * 1000 });
  // Every session that ends -- signed out, signed in again (regenerated), or
  // ended by an admin's deactivation or removal, or a password change -- is
  // destroyed here; its person's Athena-Backend sign-in ends with it, revoked at
  // the backend in the background (T6, server/person-credential.ts). Nothing
  // waits on that.
  const destroy = store.destroy.bind(store);
  store.destroy = (sid: string, callback?: (err?: unknown) => void) => {
    forgetPerson(sid);
    sessionGone(sid);
    forgetProviderSession(sid);
    return destroy(sid, callback);
  };

  // A session the identity provider no longer vouches for reads and acts at Athena-Backend no more; and it ends,
  // its stops with it, once it is as old as any such session gets (server/oidc.ts, auth.ts whyStopsOnly).
  whenProviderRefuses({ refused: forgetPerson, ended: (sid) => void store.destroy(sid, () => undefined) });

  app.disable("x-powered-by");

  app.use(
    session({
      name: SESSION_COOKIE,
      secret: resolveSessionSecret(),
      store,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        // The renderer is served by this server, so requests are same-site and
        // a Lax cookie is attached to them.
        sameSite: "lax",
        secure: process.env.COOKIE_SECURE === "true",
        maxAge: SEVEN_DAYS_MS,
      },
    }),
  );

  // Which of an account's sessions was used last: what its cap goes by (session-cap.ts). From memory, and never waited on.
  app.use((req, _res, next) => {
    if (req.session?.userId) sessionUsed(req.session.userId, req.sessionID);
    next();
  });

  // Before the body is read: a signed-in caller's connection keeps its place (served-connections.ts).
  app.use((req, res, next) => {
    if (sessionUser(req)) callerIsKnown(req, res);
    next();
  });

  // Counted orders are a file of up to 1 MiB (server/own-orders.ts): read larger for a signed-in caller, on that one path.
  const readOrders = express.json({ limit: ORDERS_READ_LIMIT });
  app.use(ORDERS_PATH, (req, res, next) => (sessionUser(req) ? readOrders(req, res, next) : next()));
  // A list of who can read a store is a file of up to 512 KiB (server/trace-stores.ts), the same way.
  const readTraces = express.json({ limit: TRACES_READ_LIMIT });
  app.use(TRACES_PATH, (req, res, next) => (sessionUser(req) ? readTraces(req, res, next) : next()));
  app.use(express.json({ limit: "100kb" }));
  // A write the session's cookie carries is taken from this console's own pages alone, and a body is read as
  // JSON: a page on another port of this host can send the cookie with a form (server/own-page.ts).
  app.use(readAKeysForm);
  app.use(onlyOwnWrites);
  // The kill switch on a page of this server's own, for a console whose files do not load (server/stop-page.ts).
  // Before the request log, which so names a press there as what it is.
  registerStopPage(app);

  // Request log for API calls: method, path, status, duration. No bodies.
  // The same duration feeds the health sample, so the average response time on
  // that screen is this server's own, measured here, rather than a constant.
  app.use((req, res, next) => {
    if (!req.path.startsWith("/api")) return next();
    const start = Date.now();
    res.on("finish", () => {
      const took = Date.now() - start;
      console.log(`${req.method} ${req.path} ${res.statusCode} ${took}ms`);
      health.recordResponseTime(took);
    });
    next();
  });

  // The stored connection settings, read once so both outward-facing clients
  // can answer synchronously. Not awaited: a database that is not ready yet
  // must not hold up the server, and until it answers the environment applies
  // -- which is what a fresh install has anyway.
  // And a yes to what the assistant is told, given for another endpoint or
  // model than the one that is set now, ends (server/assistant-switches.ts).
  void settings.load().then(endWhereTheEndpointChanged, () => undefined);

  // SAFETY: resolve the engine's address now and keep it warm in the DNS
  // cache, off the stop path, so a Stop's cold connection never runs a live
  // threadpool getaddrinfo behind a sign-in flood's scrypt jobs. Not awaited
  // -- like settings.load, it must not hold up the server, and the cache
  // falls back to a live lookup until it is primed.
  engine.warmUp();

  registerRoutes(app);

  // Installing this was the caller's job, and a caller who forgot got
  // Express's default: a stack trace, absolute paths and library internals in
  // an HTML body. It is now the default, and the two entry points that must
  // mount static or Vite middleware first opt out and install it themselves.
  if (!options.deferErrorHandler) {
    app.use(errorHandler);
  }

  return app;
}

/**
 * Central error handler. Validation errors are 400 with field detail; anything
 * else is logged server-side and returned as a generic 500 so driver messages
 * never leak to clients.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      message: "Validation failed",
      issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
    return;
  }

  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ message: "Request body too large" });
    return;
  }

  // The body parser's own message was echoed verbatim, which is the one place
  // an internal error string reached a client.
  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.parse.failed") {
    res.status(400).json({ message: "Malformed JSON body" });
    return;
  }

  // A store call the store did not answer in time, or at all, or failed for its disk or its file (store-client.ts). Said
  // as it is, in a plain sentence -- "the store did not answer in time; nothing was read" -- never as a fault of the server.
  const why = whyTheStoreFailed(err);
  if (why !== null) {
    console.error(`[store] ${(err as Error).message}`);
    const said = (err as { said?: unknown }).said;
    res.status(503).json({ message: typeof said === "string" ? said : `this server's store failed: ${why}` });
    return;
  }

  if (err && typeof err === "object" && "code" in err && String((err as { code?: string }).code).startsWith("SQLITE_CONSTRAINT")) {
    res.status(409).json({ message: "Conflicts with an existing record" });
    return;
  }

  const status = typeof (err as { status?: unknown })?.status === "number" ? (err as { status: number }).status : 500;
  if (status >= 500) {
    console.error(err);
    res.status(500).json({ message: "Internal server error" });
    return;
  }
  res.status(status).json({ message: (err as Error).message || "Request failed" });
};
