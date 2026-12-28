// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Authority from "@/pages/Authority";
import held from "./fixtures/back-to-service.json";
import plans from "./fixtures/repair-plan-and-stages.json";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/**
 * An incident's way back to service and the retests that are owed, as the pages draw what
 * Athena-Backend itself answered (fixtures/back-to-service.json): one sentence at the top that never says
 * more than the answer, an accepted gate that is never drawn as an open one, a step out of turn that
 * stays shown, and an owed retest with what changed, who does it and by which day.
 */
const D = held.recoveries.deployment, ONE = held.recoveries.recoveries[0], FINDING = ONE.finding;
const AT = `/api/assurance/deployments/${D}/recoveries`, OWED = `/api/assurance/deployments/${D}/result-parts`;
const incident = (change: (one: any) => void = () => {}) => { const page = structuredClone(held.recoveries) as any; change(page.recoveries[0]); return page; };
const OLDER: Answered = [404, { error: "not served: Athena-Backend answered 404 (no such document, or no such route at this backend version)", code: "not_served" }];
const mount = (served: Answered, { owed = [200, held["result-parts"]] as Answered, written }: { owed?: Answered; written?: (url: string, body: any) => Answered } = {}) =>
  mountAuthority(Authority as never, "back", `${D}&finding=${FINDING}`, (method, url, body) => (method === "POST" ? written?.(url, body) : url.startsWith(AT) ? served : url.startsWith(OWED) ? owed : undefined));
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** The same incident before service was called back, with gate 2 neither open nor accepted. */
const notYet = (one: any) => {
  one.gates[1].accepted = null; one.gates[1].passes = false; one.accepted_count = 0; one.headline = "Service is not back. 7 of 8 gates are open.";
  one.between_here_and_service = ["gate 2, preservation, is not known: nobody can say whether its memory was copied"];
  one.service = { reads: "not known", because: "nobody has said so", owner: null, word: null };
};

describe("the way back to service", () => {
  it("says first whether service is back, and an accepted gate stays what it reads", async () => {
    mount([200, incident()]);
    expect((await screen.findByTestId("way-says")).textContent).toBe("Service is back.");
    expect(screen.getByTestId("headline").textContent).toBe(ONE.headline);
    const gates = screen.getAllByTestId("gate");
    expect(gates).toHaveLength(8);
    expect(within(gates[1]).getByTestId("gate-reads").textContent).toBe("not known");
    expect(within(gates[1]).getByTestId("gate-accepted").dataset.tone).not.toBe("positive");
    expect(within(gates[1]).getByTestId("accepted-by").textContent).toContain("C. Example until Jan 11, 2027");
    expect(gates[0].textContent).toContain("the minutes of the incident call");
    expect(screen.getByTestId("question-remote_control").textContent).toMatch(/not trusted yet[\s\S]*D\. Example/);
    expect(screen.getByTestId("out-of-turn").textContent).toContain("Change every key it held was not done yet");
  });

  it("says what is missing, and an answer that does not hold together is not known, never may", async () => {
    mount([200, incident(notYet)]);
    expect((await screen.findByTestId("way")).dataset.way).toBe("not_yet");
    expect(screen.getByTestId("way-missing").textContent).toContain("Gate 2, preservation, is not known");
    cleanup();
    const waiting = (one: any) => { one.service.reads = "not known"; };
    mount([200, incident(waiting)]);
    expect((await screen.findByTestId("way-says")).textContent).toBe("Service may be called back.");
    cleanup();
    for (const broken of [(one: any) => { one.gates.pop(); }, (one: any) => { one.between_here_and_service = null; }, (one: any) => { one.gates[1].accepted = null; }, (one: any) => { one.open_count = 8; }]) {
      mount([200, incident((one) => { waiting(one); broken(one); })]);
      expect((await screen.findByTestId("way")).dataset.way, String(broken)).toBe("not_known");
      cleanup();
    }
    mount([200, incident((one) => { one.headline = "Recovered: service is back."; })]);
    expect((await screen.findByTestId("headline")).textContent).not.toContain("Recovered");
    cleanup();
    mount(OLDER, { owed: OLDER });
    expect((await screen.findByTestId("not-kept-yet")).textContent).toContain("Not known");
    expect((await screen.findByTestId("owed-not-kept")).textContent).toContain("Not known");
  });

  it("a gate is accepted with a reason and an end, and a word that opens names the word it was read against", async () => {
    const sent: Array<[string, any]> = [];
    mount([200, incident(notYet)], { written: (url, body) => { sent.push([url, body]); return url.endsWith("/acts") ? [409, { error: "x", code: "agreed_by_the_writer", backendStatus: 409, said: "x" }] : [201, { recorded: true, number: null }]; } });
    fireEvent.click(await screen.findByTestId("form-accept-preservation-toggle"));
    fireEvent.click(screen.getByTestId("button-accept"));
    expect(sent).toEqual([]);
    const day = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    fireEvent.change(screen.getByTestId("accept-why"), { target: { value: "The gateway's log shows every write." } });
    fireEvent.change(screen.getByTestId("accept-until"), { target: { value: day } });
    fireEvent.click(screen.getByTestId("button-accept"));
    expect((await screen.findByTestId("accept-said")).textContent).toContain("whoever recorded the word on this gate does not accept it");
    expect(sent[0]).toEqual([`${AT}/${FINDING}/acts`, { act: "accept_gate", subject: "preservation", why: "The gateway's log shows every write.", until: `${day}T23:59:59Z` }]);
    fireEvent.click(screen.getByTestId("form-word-scope-toggle"));
    fireEvent.change(screen.getByTestId("word-says"), { target: { value: "open" } });
    fireEvent.change(screen.getByTestId("word-why"), { target: { value: "Looked again." } });
    fireEvent.click(screen.getByTestId("button-word"));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual([AT, { finding: FINDING, part: "scope", says: "open", why: "Looked again.", supersedes: ONE.gates[2].word.digest, document: null, rests_on: null, owner: null }]);
  });
});

describe("a retest that is owed", () => {
  it("says which part changed, who does it and by which day, and stands under the plans of repairs too", async () => {
    const parts = structuredClone(held["result-parts"]) as any;
    parts.retests_owed.push({ ...parts.retests_owed[0], ref: FINDING, owner: null, due_on: null, late: null, says: "nobody" });
    const tries = plans["repair-tries"] as any, run = tries.repair_tries[0], before = { ...structuredClone(run), evidence: FINDING, attack: { ...run.attack, reads: "still works" }, recorded_at: "2026-12-01T00:00:00+00:00" };
    const sent: unknown[] = [];
    mountAuthority(Authority as never, "repairs", `${D}&finding=${FINDING}`, (method, url, body) => (method === "POST" ? (sent.push([url, body]), [201, { recorded: true }] as Answered) : url.startsWith(OWED) ? [200, parts]
      : url.includes("/repair-plans") ? [200, { ...plans["repair-plans"], deployment: D }] : url.includes("/repair-tries") ? [200, { ...tries, deployment: D, repair_tries: [run, before], repair_try_count: 2, returned: 2 }] : undefined));
    expect((await screen.findByTestId("owed-count")).textContent).toBe("2 retests are owed: 1 of 2 with nobody named, 0 of 2 late.");
    const [one, two] = screen.getAllByTestId("owed");
    expect(within(one).getByTestId("owed-because").textContent).toContain("parser report-parser was 2.3 and is 2.4");
    expect(within(one).getByTestId("owed-who").textContent).toBe("D. Example does it by Jan 2, 2027.");
    expect(within(two).getByTestId("owed-who").textContent).toBe("Nobody is named to do it.");
    fireEvent.click(within(two).getByTestId("owner-toggle"));
    fireEvent.change(screen.getByTestId("owner-person"), { target: { value: "4" } });
    fireEvent.change(screen.getByTestId("owner-due"), { target: { value: "2099-01-05" } });
    fireEvent.click(screen.getByTestId("button-owner"));
    await waitFor(() => expect(sent).toEqual([[`${OWED}/owners`, { owed: "result", ref: FINDING, owner: "user:4", due_on: "2099-01-05", why: null }]]));
    // A repair tried again: each run beside the other, the oldest first, on the page of its plan.
    fireEvent.click(await screen.findByTestId("every-try-toggle"));
    const attack = within(await screen.findByTestId("side-by-side")).getAllByRole("row")[1];
    expect(within(attack).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["still works", run.attack.reads]);
  });
});
