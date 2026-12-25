// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import http from "node:http";
import type { AddressInfo } from "node:net";

import Failsafe, { failsafeStateKey } from "@/pages/Failsafe";
import { makeApp, signIn } from "./helpers";

/**
 * An engine can hold itself and take no work while its governor reads "running":
 * at start-up, until the stops in force are back and the control plane has
 * answered; and for a terminate it can no longer apply. The control plane passes
 * that on beside the state (`engine_hold`: held, not held, or not said, with the
 * engine's own reason for each condition it waits for).
 *
 * The console read the state alone and showed such an engine as running. It shows
 * the hold first, with the reasons, wherever it shows the state; and where the
 * engine does not say -- it could not be asked, or the control plane is one from
 * before the field -- it says so, and never shows "running" as if it were free.
 * It is shown and nothing else: no control of the console turns on it.
 */

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const NOT_SAID = "The engine does not say whether it is holding.";
const WAITING = [
  { condition: "stops_in_force", why: "the stops in force are not back yet" },
  { condition: "control_plane", why: "the control plane has not answered since start-up" },
];

function mount(state: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity,
    queryFn: async ({ queryKey }) => { throw new Error(`unseeded ${JSON.stringify(queryKey)}`); } } } });
  client.setQueryData(["/api/failsafe/status"], { configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" });
  client.setQueryData(failsafeStateKey("athena-1"), {
    engineId: "athena-1", engineState: "running", engineStateAvailable: true, awaitingSignatures: [], ready: [], recent: [], ...state,
  });
  client.setQueryData(["/api/failsafe/audit"], []);
  return render(<QueryClientProvider client={client}><Failsafe /></QueryClientProvider>);
}
const governor = () => screen.getByText("Engine governor").parentElement!;
const text = () => governor().textContent ?? "";
/** Every control of the console, and whether it can be pressed. */
const controls = () => Array.from(document.querySelectorAll("button"), (one) => `${one.dataset.testid ?? one.textContent}: ${one.disabled}`);

describe("the engine's governor on the failsafe console", () => {
  it("held: said first, with every reason, and the state beside it is not called running freely", () => {
    mount({ engineHold: { said: "held", waiting: WAITING } });
    expect(text()).toMatch(/^Engine governorHeld/);
    expect(text()).toContain("The engine holds itself and takes no work, whatever its state reads.");
    for (const { condition, why } of WAITING) expect(text()).toContain(`${condition}: ${why}`);
    expect(text().indexOf("running")).toBeGreaterThan(text().indexOf(WAITING[1].why));
    expect(text()).toContain("Its state reads running.");
    expect(governor().querySelector("[data-tone=passed]"), "nothing green").toBeNull();
  });

  it("held, and its state not reported: held all the same", () => {
    mount({ engineState: null, engineStateAvailable: false, engineHold: { said: "held", waiting: [] } });
    expect(text()).toMatch(/^Engine governorHeld/);
    expect(text()).toContain("It gave no reason.");
    expect(text()).toContain("Its state is not reported.");
  });

  it("not held, said in full: the state alone, as it was", () => {
    mount({ engineHold: { said: "not_held", waiting: [] } });
    expect(text()).toBe("Engine governorrunning");
    expect(governor().querySelector("[data-tone=passed]")).not.toBeNull();
  });

  it.each([
    ["the control plane says the engine does not say", { said: "not_said", waiting: [] }],
    ["an older control plane sends nothing of it", undefined],
    ["what was sent could not be read", { said: "perhaps" }],
  ])("%s: said so beside the state, which is not shown as running freely", (_what, engineHold) => {
    mount({ engineHold });
    expect(text()).toContain(NOT_SAID);
    expect(text()).toContain("running");
    expect(governor().querySelector("[data-tone=passed]"), "nothing green").toBeNull();
  });

  it("a reading past its bound is not current, and what was last read of the hold is said with it", () => {
    mount({ readAt: new Date(Date.now() - 45_000).toISOString(), engineHold: { said: "held", waiting: WAITING } });
    expect(text()).toMatch(/^Engine governorNot current/);
    expect(screen.getByTestId("text-governor-last").textContent).toMatch(/^last read as held, its state running; not current/);
  });

  it("changes no control: each can be pressed, or not, exactly as with an engine that is not held", () => {
    mount({ engineHold: { said: "not_held", waiting: [] } });
    const free = controls();
    for (const stop of ["pause", "stand_down", "terminate"]) expect(free).toContain(`button-draft-${stop}: false`);
    cleanup();
    for (const engineHold of [{ said: "held", waiting: WAITING }, { said: "not_said", waiting: [] }, undefined]) {
      mount({ engineHold });
      expect(controls()).toEqual(free);
      cleanup();
    }
  });
});

describe("the hold as this server passes it on", () => {
  /** What the control plane sends for `engine_hold`. */
  let sent: { engine_hold?: unknown } = {};
  let admin: Awaited<ReturnType<typeof signIn>>;
  let server: http.Server;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify((req.url ?? "").startsWith("/api/token/") ? { access: "t", refresh: "r" }
        : { engine_id: "athena-1", engine_state: "running", engine_state_available: true, awaiting_signatures: [], ready: [], recent: [], ...sent }));
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ATHENA_FAILSAFE_USER = "svc";
    process.env.ATHENA_FAILSAFE_PASSWORD = "svc"; // pragma: allowlist secret
    vi.resetModules();
    admin = await signIn(await makeApp());
    return async () => {
      for (const name of ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"]) delete process.env[name];
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    };
  }, 60_000);
  const served = async (engine_hold?: unknown) => {
    sent = engine_hold === undefined ? {} : { engine_hold };
    const res = await admin.get("/api/failsafe/state?engineId=athena-1");
    expect(res.status).toBe(200);
    expect(res.body.engineState, "the state is passed on as it was").toBe("running");
    return res.body.engineHold as unknown;
  };

  it("held, with each condition and its reason; not held; not said", async () => {
    expect(await served({ said: "held", waiting: { stops_in_force: "not back yet", control_plane: "no answer yet" } })).toEqual({
      said: "held", waiting: [{ condition: "stops_in_force", why: "not back yet" }, { condition: "control_plane", why: "no answer yet" }],
    });
    expect(await served({ said: "not_held", waiting: {} })).toEqual({ said: "not_held", waiting: [] });
    expect(await served({ said: "not_said", waiting: {} })).toEqual({ said: "not_said", waiting: [] });
  });

  it("an older control plane's answer, without it, is passed on as it was: nothing is made up", async () => {
    expect(await served()).toBeUndefined();
  });

  it.each([
    ["nothing readable", 7], ["null", null], ["a list", ["held"]], ["a word this console does not know", { said: "free", waiting: {} }],
    ["not held, and no word of what it waits for", { said: "not_held" }], ["not held, and a list where the conditions go", { said: "not_held", waiting: ["x"] }],
  ])("%s is not said, never not held", async (_what, raw) => {
    expect(await served(raw)).toEqual({ said: "not_said", waiting: [] });
  });

  it("a condition still waited for is a hold whatever else is said, and what cannot be read of it is said as that", async () => {
    expect(await served({ said: "not_held", waiting: { control_plane: 7 } })).toEqual({ said: "held", waiting: [{ condition: "control_plane", why: null }] });
    expect(await served({ said: "held", waiting: "x" })).toEqual({ said: "held", waiting: [] });
  });

  it("is bounded: a long reason is cut and said to be, and so is a long list", async () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`c${i}`, "w".repeat(2_000)]));
    const got = (await served({ said: "held", waiting: many })) as { waiting: Array<{ condition: string; why: string }>; more?: number };
    expect(got.waiting).toHaveLength(21);
    expect(got.waiting[0].why.length).toBeLessThan(560);
    expect(got.waiting[0].why).toMatch(/… \(2000 characters\)$/);
    expect(got.more).toBe(19);
  });
});
