import fs from "node:fs";
import http, { type IncomingMessage, type RequestListener, type ServerResponse } from "node:http";
import type { Socket } from "node:net";

/**
 * The connections this server holds open at once, and which one gives way when
 * there is no room for another.
 *
 * A new caller always comes in. When it is one too many, an earlier connection
 * is closed for it, in this order, the oldest of each kind first:
 *
 *   1. one with no whole request under way;
 *   2. one whose request comes from nobody this server knows (no signed-in
 *      session, no live API key);
 *   3. one of a known caller, unless what it asks may be a stop.
 *
 * A known caller's request that may be a stop never gives way. Which it is, is
 * read from the request's first lines, before its body is in: anything that asks
 * for a change, and the failsafe's own pages, which a second operator stops from.
 */

/** Files kept for everything but callers: the database, the engine, the control plane. */
const FILES_KEPT = 512;
const MOST = 4_096;
const FEWEST = 64;
/** A request's first lines are in by then, and all of it by the second; read every two seconds. */
const HEAD_MS = 10_000;
const REQUEST_MS = 30_000;
const LOOK_EVERY_MS = 2_000;
const SAID_EVERY_MS = 60_000;

/** The files this process may have open, where the system says (Linux); elsewhere `MOST` is far below them. */
function filesAllowed(): number {
  try {
    const line = /^Max open files\s+(\d+)/m.exec(fs.readFileSync("/proc/self/limits", "utf8"));
    return line ? Number(line[1]) : Infinity;
  } catch {
    return Infinity;
  }
}

interface Open { socket: Socket; asking: number; known: boolean; stops: number; kind: number }

class OpenConnections {
  /** By kind, in the order they give way. A `Set` keeps the order they came in. */
  private readonly kinds = [new Set<Open>(), new Set<Open>(), new Set<Open>(), new Set<Open>()];
  private closedForOthers = 0;
  private saidAt = -Infinity;

  constructor(private readonly most: number) {}

  opened(socket: Socket): void {
    const one: Open = { socket, asking: 0, known: false, stops: 0, kind: 0 };
    this.kinds[0].add(one);
    held.set(socket, { one, by: this });
    socket.once("close", () => this.kinds[one.kind].delete(one));
    if (this.kinds.reduce((sum, kind) => sum + kind.size, 0) > this.most) this.makeRoom(one);
  }

  /** `one` as it is now: under its kind, as the newest of it when that changed. */
  place(one: Open): void {
    const kind = one.known ? (one.stops > 0 ? 3 : 2) : one.asking > 0 ? 1 : 0;
    // A connection already closed for another is under no kind, and stays so.
    if (kind === one.kind || !this.kinds[one.kind].delete(one)) return;
    one.kind = kind;
    this.kinds[kind].add(one);
  }

  private makeRoom(newest: Open): void {
    for (const kind of this.kinds.slice(0, 3)) {
      const oldest: Open | undefined = kind.values().next().value;
      if (!oldest || oldest === newest) continue;
      kind.delete(oldest);
      oldest.socket.destroy();
      this.closedForOthers += 1;
      this.say();
      return;
    }
  }

  private say(): void {
    const now = performance.now();
    if (now - this.saidAt < SAID_EVERY_MS) return;
    this.saidAt = now;
    console.warn(
      `[server] ${this.most} connections are open, the most this server holds: ${this.closedForOthers} closed so far to let a new caller in, the ones that asked nothing first`,
    );
  }
}

const held = new WeakMap<Socket, { one: Open; by: OpenConnections }>();

function mayBeAStop(method = "", url = ""): boolean {
  return (method !== "GET" && method !== "HEAD") || /^\/+api\/failsafe(\/|$)/i.test(url);
}

/** Say that this request comes from somebody signed in, or with a live API key: its connection keeps its place before strangers'. */
export function callerIsKnown(req: IncomingMessage, res: ServerResponse): void {
  const its = held.get(req.socket);
  if (!its) return;
  const { one, by } = its;
  one.known = true;
  if (mayBeAStop(req.method, (req as { originalUrl?: string }).originalUrl ?? req.url)) {
    one.stops += 1;
    res.once("close", () => { one.stops -= 1; by.place(one); });
  }
  by.place(one);
}

/** The console's server over `app`: a new caller always comes in, and nobody holds a place by sending slowly. */
export function consoleServer(app: RequestListener, most = Math.max(FEWEST, Math.min(MOST, filesAllowed() - FILES_KEPT))): http.Server {
  const server = http.createServer({ connectionsCheckingInterval: LOOK_EVERY_MS }, app);
  server.headersTimeout = HEAD_MS;
  server.requestTimeout = REQUEST_MS;
  const open = new OpenConnections(most);
  server.on("connection", (socket) => open.opened(socket));
  server.prependListener("request", (req, res) => {
    const its = held.get(req.socket);
    if (!its) return;
    its.one.asking += 1;
    res.once("close", () => { its.one.asking -= 1; open.place(its.one); });
    open.place(its.one);
  });
  return server;
}
