// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";

import Authority from "@/pages/Authority";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/**
 * The Gateway screen (client/src/components/authority/GatewayMode.tsx):
 *   - one press turns blocking off, asks nothing first, and is there and sends while the page
 *     is still reading, when the reading failed and when the gateway is said to be watching;
 *   - what came of a press is said as it is: off, off in part, refused, or not known;
 *   - blocking that nobody by name turned on says so, and what was not served is never read as
 *     "watching".
 */
const READ = "/api/assurance/gateway", OFF = "/api/assurance/gateway/watch";
const BLOCKING = {
  mode: "ENFORCING", blocks: true, why: "in_force", detail: "Blocking: two people signed for it.", types: ["path_traversal", "sql_injection"],
  approved_by: ["dana", "eli"], ends_at: "2027-01-20T00:00:00Z", changes_recorded: 1,
  changes: [{ at: "2026-12-21T00:00:00Z", before: "SHADOW", mode: "ENFORCING", why: "in_force", said: "Two people signed a record", by: null, signed_by: ["dana", "eli"] }],
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const mount = (read: Answered, off: Answered = [200, { state: "off", detail: null }], role = "admin") =>
  mountAuthority(Authority as never, "gateway", "", (_method, url) => (url === OFF ? off : url === READ ? read : undefined), { role });
const pressed = (view: ReturnType<typeof mount>) => view.asked.filter((one) => one === `POST ${OFF}`).length;

describe("one press", () => {
  it.each<[string, Answered]>([
    ["is still being read", "never"], ["could not be read", [503, { error: "down" }]], ["was answered with nothing in it", [200, {}]],
    ["is said to be watching", [200, { ...BLOCKING, mode: "SHADOW", blocks: false }]], ["is blocking", [200, BLOCKING]],
  ])("sends the off at once where the gateway %s, and asks nothing first", async (_what, read) => {
    const view = mount(read);
    const button = await screen.findByTestId("button-gateway-off");
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(button);
    expect(pressed(view)).toBe(1);
    expect((await screen.findByTestId("gateway-off-said")).textContent).toContain("Off: the gateway only watches");
  });

  it("goes again while the last is unanswered", async () => {
    const view = mount([200, BLOCKING], "never");
    const button = await screen.findByTestId("button-gateway-off");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(pressed(view)).toBe(2);
    expect(screen.getByTestId("gateway-off-sent").textContent).toContain("Sent 2 times: the backend has not answered yet");
  });

  it.each<[Answered, string]>([
    [[503, { state: "owed", error: "In force in the process that answered, and NOT YET in the others." }], "Off in part"],
    [[503, { state: "not_known", error: "no answer" }], "Whether blocking is off is not known"],
    [[403, { message: "Administrator access required" }], "Not turned off: Administrator access required"],
    [[200, { state: "something" }], "Not turned off"],
  ])("answered %j is never said to be off", async (off, words) => {
    mount([200, BLOCKING], off);
    fireEvent.click(await screen.findByTestId("button-gateway-off"));
    const said = (await screen.findByTestId("gateway-off-said")).textContent!;
    expect(said).toContain(words);
    expect(said).not.toContain("Off: the gateway only watches");
  });
});

describe("how it stands", () => {
  it("says what it may refuse, who signed, until when, and the last changes", async () => {
    mount([200, BLOCKING]);
    expect((await screen.findByTestId("gateway-mode")).textContent).toBe("blocking");
    expect(screen.getByTestId("gateway-signed").textContent).toBe("dana and eli");
    expect(screen.getByTestId("gateway-section").textContent).toContain("path traversal, SQL injection");
    expect(screen.getByTestId("gateway-changes").textContent).toContain("blocking. Two people signed a record, by dana and eli.");
  });

  it("blocking that nobody by name turned on says so", async () => {
    mount([200, { ...BLOCKING, approved_by: [], types: null, ends_at: null, detail: "Blocking by a setting. No named person approved it." }]);
    expect((await screen.findByTestId("gateway-nobody")).textContent).toBe("nobody by name: a setting did");
    expect(screen.getByTestId("gateway-no-list").textContent).toContain("there is no list");
  });

  it("an answer that is not one is not known, never watching", async () => {
    mount([200, { blocks: false }]);
    expect((await screen.findByTestId("gateway-unreadable")).textContent).toContain("not known here");
    expect(screen.queryByTestId("gateway-mode")).toBeNull();
  });

  it("nothing on the page turns blocking on", async () => {
    const view = mount([200, { ...BLOCKING, mode: "SHADOW", blocks: false }]);
    await screen.findByTestId("gateway-mode");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(view.asked.every((one) => one.startsWith("GET "))).toBe(true);
  });
});
