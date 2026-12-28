// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Alerts from "@/pages/Alerts";
import Authority from "@/pages/Authority";
import { mountAuthority, type Answered } from "./helpers/assurance-records";
import held from "./fixtures/own-incidents-and-alerts.json";

/**
 * Incidents in our own products and who was behind one (client/src/components/own), what a route does without an
 * answer, and the pages about alerts (client/src/components/alerts). The answers are those of a real run of
 * Athena-Backend and Athena-Engine, with made-up names.
 */
const D = held.deployment, OF = `/api/assurance/deployments/${D}`, OWN = held.own.incidents[0].incident;
type Answer = (method: string, url: string, body: unknown) => Answered | undefined;
const authority = (at: string, answer: Answer, role = "admin") => mountAuthority(Authority as never, at, D, answer, { role });
const alerts = (at: string, answer: Answer, role = "admin") => mountAuthority(Alerts as never, at, "x", answer, { role });
const read = (answer: unknown): Answered => [200, { answer, readAt: "2026-12-28T10:00:00.000Z" }];
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("an incident in our own products", () => {
  it("draws eight stages, each by itself, and a stage that was not served as not known; evidence is asked for, never filled in", async () => {
    const own = structuredClone(held.own), sent: unknown[] = [];
    own.incidents[0].stages.splice(6, 1);
    authority("own", (method, url, body) => (method === "POST" ? (sent.push([url, body]), [201, { recorded: true }]) : url.startsWith(`${OF}/own-incidents`) ? [200, own] : undefined));
    await screen.findByTestId("own-incident");
    const reads = Object.fromEntries(["suspected", "seen", "attempted", "done", "stopped", "contained", "checked", "back_in_service"].map((one) => [one, screen.getByTestId(`stage-${one}`).dataset.reads]));
    expect(reads).toEqual({ suspected: "yes", seen: "yes", attempted: "yes", done: "not known", stopped: "yes", contained: "not known", checked: "not known", back_in_service: "not known" });
    expect(screen.getByTestId("reports").textContent).toMatch(/1 of 3 came, 1 did not, 1 not known\. What did not report does not say that nothing happened/);
    fireEvent.click(screen.getByTestId("say-contained-toggle"));
    fireEvent.change(screen.getByTestId("stage-says"), { target: { value: "reached" } });
    for (const [field, value] of [["what", "Its key was changed."], ["evidence", "the list of keys"], ["observed", "2026-12-28T10:00:00"]]) fireEvent.change(screen.getByTestId(`stage-${field}`), { target: { value } });
    fireEvent.click(screen.getByTestId("button-stage"));
    expect(screen.getByRole("alert").textContent).toMatch(/whether it came from a cache/);
    fireEvent.change(screen.getByTestId("stage-cache"), { target: { value: "no" } });
    fireEvent.click(screen.getByTestId("button-stage"));
    await waitFor(() => expect(sent).toHaveLength(1));
    const seen = new Date("2026-12-28T10:00:00").toISOString().replace("Z", "000Z");
    expect(sent[0]).toEqual([`${OF}/own-incidents`, { incident: OWN, part: "contained", says: "reached", why: "", supersedes: null, document: { what: "Its key was changed.", at: null, evidence: [{ what: "the list of keys", operation: `own-incident:${OWN}:contained`, generation: 4, observed_at: seen, from_cache: false }] } }]);
  });

  it("shows the name of a person only under the yes of somebody else that has not ended", async () => {
    const until = new Date(Date.now() + 86_400_000).toISOString(), over = new Date(Date.now() - 1_000).toISOString();
    for (const [yes, shown] of [[null, false], [{ by: "m.adler", at: over, until, why: "x" }, false], [{ by: "k.berg", at: over, until: over, why: "x" }, false], [{ by: "k.berg", at: over, until, why: "x" }, true]] as const) {
      const answer = structuredClone(held.attributions) as { incidents: Array<{ steps: Array<Record<string, unknown>>; yes_to_naming_a_person: unknown }> };
      Object.assign(answer.incidents[0].steps[4], { reads: "named", value: "Example Person", because: "", word: { digest: "sha256:x", version: 1, says: "named", by: "m.adler", at: over } });
      answer.incidents[0].yes_to_naming_a_person = yes;
      const { asked } = authority("own", (_, url) => (url.startsWith(`${OF}/own-incidents`) ? [200, held.own] : url === `${OF}/attributions?own_incident=${OWN}` ? [200, answer] : undefined));
      fireEvent.click(await screen.findByTestId("behind-toggle"));
      const person = await screen.findByTestId("behind-person");
      expect([document.body.textContent!.includes("Example Person"), within(person).queryByTestId("name-held") === null]).toEqual([shown, shown]);
      expect(screen.getByTestId("behind-address").textContent).toContain("198.51.100.24");
      expect(asked.filter((one) => one.includes("attributions"))).toHaveLength(1);
      cleanup();
    }
  });

  it("a delay nobody measured is not known, a stop always passes, and a connection nobody looked at is said to be that", async () => {
    const routes = structuredClone(held.routes) as Record<string, unknown>;
    authority("unanswered", (_, url) => (url === "/api/assurance/gateway/routes" ? [200, { ...routes, added_delay_last_hour: { requests: 0, middle_rests_on: 0, middle_ms: null, worst_ms: null, reads: "not measured" } }] : undefined), "user");
    expect((await screen.findByTestId("added-delay")).textContent).toMatch(/is not known: not measured/);
    expect(screen.getByTestId("always-pass").textContent).toMatch(/A stop always passes/);
    expect(screen.queryByTestId("route-change-toggle")).toBeNull();
    cleanup();
    authority("connections", (_, url) => (url === `${OF}/connections` ? [200, held.connections] : undefined));
    expect((await screen.findByTestId("connections-says")).textContent).toBe("2 of 3 listed connections were not looked at. The coverage of this deployment stays incomplete.");
  });
});

describe("alerts", () => {
  it("say in one sentence whether a text match can refuse somebody today, and that a change past the row waits for another key", async () => {
    const word = held.policy.table[0];
    for (const [policy, today] of [[held.policy, "no"], [{ ...held.policy, taken: false }, "yes"], [{ ...held.policy, table: [{ ...word, may: ["note", "hold_address"] }] }, "not_known"], [{ ...held.policy, taken: null }, "not_known"]] as const) {
      alerts("", (_, url) => (url === "/api/engine/alert-policy" ? read(policy) : undefined));
      expect((await screen.findByTestId("text-match-today")).dataset.today).toBe(today);
      cleanup();
    }
    const sent: unknown[] = [];
    alerts("", (method, url, body) => (method === "POST" ? (sent.push([url, body]), [201, { recorded: true }]) : url === "/api/engine/alert-policy" ? read(held.policy) : undefined));
    expect((await screen.findByTestId("policy-waiting")).textContent).toMatch(/for at most 1,800 seconds[\s\S]*It is not in force[\s\S]*another key/);
    fireEvent.click((await screen.findAllByTestId("policy-change-toggle"))[0]);
    fireEvent.change(screen.getByTestId("policy-seconds"), { target: { value: "120" } });
    expect(screen.queryByTestId("policy-past")).toBeNull();
    fireEvent.change(screen.getByTestId("policy-seconds"), { target: { value: "900" } });
    fireEvent.change(screen.getByTestId("policy-because"), { target: { value: "It came back." } });
    expect(screen.getByTestId("policy-past").textContent).toMatch(/second person/);
    fireEvent.submit(screen.getByTestId("policy-form"));
    await waitFor(() => expect(sent).toEqual([["/api/engine/alert-policy", { kind: "count_over_time", may: ["note", "slow_down", "hold_address"], seconds: 900, because: "It came back." }]]));
  });

  it("a finding comes with its options and no press for one; a repair nobody tried again is not known, never held", async () => {
    let made: unknown = held.finding;
    alerts("finding", (method) => (method === "POST" ? read(made) : undefined));
    for (const [field, value] of [["finding", "Commands in the import form"], ["service", "the shop"]]) fireEvent.change(await screen.findByTestId(`finding-${field}`), { target: { value } });
    fireEvent.click(screen.getByTestId("button-ask"));
    const options = await screen.findByTestId("options");
    expect(within(options).getAllByTestId("option")).toHaveLength(held.finding.answer.proposal.options.length);
    expect(within(options).queryByRole("button")).toBeNull();
    expect(within(screen.getByTestId("how-far")).getAllByRole("listitem").map((one) => one.dataset.state)).toEqual(["not known", "shown", "shown", "none recorded"]);
    cleanup();
    for (const [answer, says] of [[held.held, /It kept the attack out/], [held.untried, /Whether it was any good is not known/]] as const) {
      made = answer;
      alerts("repair", (method) => (method === "POST" ? read(made) : undefined));
      for (const [field, value] of [["name", "x"], ["at", "2026-12-27T20:00"], ["path", "/import"], ["before", "a"], ["after", "b"]]) fireEvent.change(await screen.findByTestId(`repair-${field}`), { target: { value } });
      fireEvent.click(screen.getByTestId("button-ask"));
      expect((await screen.findByTestId("repair-verdict")).textContent).toMatch(says);
      cleanup();
    }
  });
});
