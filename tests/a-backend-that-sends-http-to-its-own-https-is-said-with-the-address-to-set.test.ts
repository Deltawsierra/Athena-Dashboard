import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";

/**
 * A backend configured by its http address that sends its callers to its own https
 * has its stops taken there, with their credentials (server/same-address.ts). A
 * person's reads are not: fetch holds their sign-in back from an address with
 * another scheme, so every page of theirs failed, and nothing said why.
 *
 * The backend's health is read as this server starts (server/backend-health.ts), so
 * that is where it is seen: said in one line of the log, with the address to set,
 * and on every page with the backend's health.
 */

const NAME = "backend.athena.test";
const real = http.request;
let front: http.Server;
let location: string;
let status = 308;
let warned: ReturnType<typeof vi.spyOn>;
let health: typeof import("../server/backend-health");
const secure = vi.fn();

beforeEach(async () => {
  status = 308;
  front = http.createServer((req, res) => {
    if (location === "") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ status: "ok", message: "alive" })); return; }
    res.writeHead(status, { Location: `${location}${req.url}` });
    res.end();
  });
  await new Promise<void>((ready) => front.listen(0, "127.0.0.1", ready));
  const { port } = front.address() as AddressInfo;
  // http://NAME, on the port a test may not listen on, is `front`; nothing here may ask its https.
  type Call = (url: URL, options: http.RequestOptions, answered: (res: http.IncomingMessage) => void) => http.ClientRequest;
  const viaFront: Call = (url, options, answered) => real(new URL(url.pathname, `http://127.0.0.1:${port}`), { ...options, lookup: undefined }, answered);
  vi.spyOn(http, "request").mockImplementation(viaFront as never);
  vi.spyOn(https, "request").mockImplementation(secure as never);
  warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.resetModules();
  health = await import("../server/backend-health");
});
afterEach(async () => {
  health._resetBackendHealthForTests();
  vi.restoreAllMocks();
  secure.mockReset();
  delete process.env.ATHENA_FAILSAFE_URL;
  front.closeAllConnections();
  await new Promise<void>((done) => front.close(() => done()));
});

const lines = () => warned.mock.calls.map((call) => String(call[0])).filter((line) => line.includes("ATHENA_FAILSAFE_URL"));
async function started(url: string) {
  process.env.ATHENA_FAILSAFE_URL = url;
  health.startBackendHealthPolling();
  await vi.waitFor(() => expect(health.currentView().readAt).not.toBeNull());
}

describe("a backend at an http address that sends its callers to its own https", () => {
  it.each([301, 302, 307, 308])("(%s) is said as the server starts, once, with the address to set; and with the backend's health", async (answered) => {
    status = answered;
    location = `https://${NAME}`;
    await started(`http://${NAME}/athena/`);
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toContain(`set ATHENA_FAILSAFE_URL to https://${NAME}/athena`);
    expect(lines()[0]).toMatch(/what people read there as themselves fails; stops are taken there/);
    expect(health.currentView()).toMatchObject({ state: expect.not.stringMatching(/^ok$/), reasons: expect.arrayContaining([expect.stringContaining(`https://${NAME}/athena`)]) });
    health.stopBackendHealthPolling();
    await started(`http://${NAME}/athena/`);
    await new Promise((later) => setTimeout(later, 50));
    expect(lines(), "said once, not at every read").toHaveLength(1);
    expect(secure, "the address it names is asked nothing").not.toHaveBeenCalled();
  });

  it.each([
    ["another host", "https://other.athena.test"],
    ["another port of its own", `https://${NAME}:8443`],
    ["itself", `http://${NAME}/again`],
  ])("one that points to %s is not told that: no address is named to set", async (_what, to) => {
    location = to;
    await started(`http://${NAME}`);
    expect(lines()).toEqual([]);
  });

  it("nothing is said of one that answers", async () => {
    location = "";
    await started(`http://${NAME}`);
    expect(lines()).toEqual([]);
    expect(health.currentView().backendStatus).toBe("ok");
  });
});
