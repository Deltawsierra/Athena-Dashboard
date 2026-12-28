import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import net, { type AddressInfo } from "node:net";

import { callerIsKnown, consoleServer } from "../server/served-connections";
import { killSwitch, LIVE_RUN, signIn, start, stops } from "./helpers/the-built-server";

/**
 * SAFETY: a stop needs a connection. The console holds a bounded number of them, a new
 * caller always comes in, and the connection closed for it is never one that carries a
 * known caller's stop (server/served-connections.ts).
 */
interface Caller { socket: net.Socket; said: () => string; gone: () => boolean }
const callers: Caller[] = [];

/** A connection that sends `first` and nothing more, unless told to. */
async function call(port: number, first = ""): Promise<Caller> {
  const socket = net.connect(port, "127.0.0.1");
  let said = "", gone = false;
  socket.setEncoding("utf8").on("data", (piece: string) => { said += piece; });
  socket.on("error", () => undefined).on("close", () => { gone = true; });
  const one = { socket, said: () => said, gone: () => gone };
  callers.push(one);
  await new Promise<void>((done) => socket.once("connect", () => done()).once("close", () => done()));
  if (first) socket.write(first);
  return one;
}
const crowd = (port: number, many: number, first?: string) => Promise.all(Array.from({ length: many }, () => call(port, first)));

let served: Server | undefined;
afterEach(() => {
  for (const { socket } of callers.splice(0)) socket.destroy();
  served?.closeAllConnections();
  served?.close();
  served = undefined;
});

describe("the console's server with room for four connections", () => {
  /** Whoever says `X-Known` is known; a path that ends in /wait is never answered. */
  async function four(): Promise<number> {
    served = consoleServer((req, res) => {
      if (req.headers["x-known"]) callerIsKnown(req, res);
      if (!req.url?.endsWith("/wait")) res.end("answered");
    }, 4);
    await new Promise<void>((ready) => served!.listen(0, "127.0.0.1", ready));
    return (served.address() as AddressInfo).port;
  }
  const head = (line: string, known = false) => `${line} HTTP/1.1\r\nHost: x\r\n${known ? "X-Known: 1\r\n" : ""}\r\n`;

  it("closes the one that asked nothing first, then a stranger's request, then a known caller's read", async () => {
    const port = await four();
    const read = await call(port, head("GET /wait", true));
    const stranger = await call(port, head("GET /wait"));
    const silent = await call(port);
    const stop = await call(port, head("POST /wait", true));
    // The four are in, and what three of them ask is known.
    await vi.waitFor(async () => expect(await new Promise((done) => served!.getConnections((_, open) => done(open)))).toBe(4));
    await new Promise((done) => setTimeout(done, 200));
    for (const next of [silent, stranger, read]) {
      expect(next.gone()).toBe(false);
      const newcomer = await call(port, head("POST /wait", true));
      await vi.waitFor(() => expect(next.gone()).toBe(true));
      expect(newcomer.gone()).toBe(false);
    }
    // Every one left may be a stop: none of them is closed, and the next caller comes in all the same.
    const last = await call(port, head("GET /page"));
    await vi.waitFor(() => expect(last.said()).toContain("answered"));
    expect(stop.gone()).toBe(false);
    expect(callers.filter((one) => one.gone())).toHaveLength(3);
  });

  it("closes nobody while there is room", async () => {
    const port = await four();
    const all = await crowd(port, 4, head("GET /page"));
    await vi.waitFor(() => { for (const one of all) expect(one.said()).toContain("answered"); });
    expect(all.some((one) => one.gone())).toBe(false);
  });
});

// `ulimit` sets how many files the server may have, and /proc says it: Linux.
describe.skipIf(process.platform !== "linux")("the built console with few files and a crowd that never signs in", () => {
  const few = () => start(["ignore", "ignore", "ignore"], { under: (node, server) => ["sh", "-c", 'ulimit -n 300; exec "$0" "$1"', node, server] });

  it("answers a stop, a page and a sign-in beside more silent callers than it has files", async () => {
    const server = await few();
    const cookie = await signIn(server);
    await crowd(server.port, 400);
    await crowd(server.port, 400, "GET /api/scans HTTP/1.1\r\nHost: x\r\nX-Slow: ");
    expect((await killSwitch(server, cookie)).status).toBe(200);
    expect((await server.ask("GET", "/health")).status).toBe(200);
    expect(await signIn(server)).toContain("athena.sid=");
  });

  it("keeps the connection of a signed-in stop whose body is still coming, whatever strangers send", async () => {
    const server = await few();
    const cookie = await signIn(server);
    await killSwitch(server, cookie);
    stops.length = 0;
    const body = JSON.stringify({ killSwitchEnabled: true });
    const stop = await call(server.port, `PATCH /api/ai-control HTTP/1.1\r\nHost: x\r\nCookie: ${cookie}\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n`);
    const page = await call(server.port, `GET /health HTTP/1.1\r\nHost: x\r\nCookie: ${cookie}\r\n\r\n`);
    await vi.waitFor(() => expect(page.said()).toContain("200 OK"));
    await crowd(server.port, 400);
    await crowd(server.port, 400, "POST /api/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 90\r\n\r\n{");
    expect(stop.gone()).toBe(false);
    stop.socket.write(body);
    await vi.waitFor(() => expect(stop.said()).toContain("200 OK"), { timeout: 15_000 });
    await vi.waitFor(() => expect(stops).toContain(LIVE_RUN), { timeout: 15_000 });
  });

  it("lets a caller go that sends nothing, or half a request's first lines, for ten seconds", async () => {
    const server = await few();
    const slow = [await call(server.port), await call(server.port, "GET /health HTTP/1.1\r\nHost: x\r\nX-Slow: ")];
    await new Promise((done) => setTimeout(done, 5_000));
    expect(slow.map((one) => one.gone())).toEqual([false, false]);
    await vi.waitFor(() => expect(slow.map((one) => one.gone())).toEqual([true, true]), { timeout: 15_000, interval: 250 });
  }, 30_000);
});
