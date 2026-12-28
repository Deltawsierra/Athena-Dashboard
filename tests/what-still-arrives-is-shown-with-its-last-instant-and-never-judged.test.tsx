// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";

import Authority from "@/pages/Authority";
import { SAMPLE_LABEL } from "@/sample";
import { WATCHED_SAMPLE } from "@/sample/assurance-records";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/**
 * The page of what still arrives (client/src/components/authority/Watched.tsx): each kind of
 * record with its last instant, the engines first, because a stop sent through Athena-Backend
 * reaches one only when it asks. Never arrived, cannot be told, left out and not readable each
 * have their own words; an old instant is shown and is called neither late nor good; and a
 * list this console does not know yet is said to be there, never read as none.
 */

const DEPLOYMENT = "0a0a0a0a-0000-4000-8000-00000000000a";
const LIST = `/api/assurance/deployments/${DEPLOYMENT}/watched`;
const served = (over: Record<string, unknown> = {}) => ({ ...(structuredClone(WATCHED_SAMPLE) as Record<string, any>), deployment: DEPLOYMENT, ...over });
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const mount = (answer: Answered) => mountAuthority(Authority as never, "watched", DEPLOYMENT, (_method, url) => (url === LIST ? answer : undefined));
const kind = async (name: string) => (await screen.findAllByTestId("kind")).find((one) => one.dataset.kind === name)!;

describe("what still arrives", () => {
  it("each kind stands with its last instant and what it is about; the engines come first, with what a stop depends on", async () => {
    mount([200, served()]);
    const signIn = await kind("sign_in");
    expect(signIn.textContent).toContain("Who signed in, and as whom");
    expect(signIn.textContent).toContain("2026-01-06T17:20:00+00:00 (5 days");
    expect(signIn.textContent).toContain("It is about2026-01-06T17:19:58+00:00");
    expect(signIn.textContent).toContain("Records40");
    const engines = screen.getByTestId("engine-listens");
    expect(engines.textContent).toContain("Engines that ever asked3");
    expect(engines.textContent).toContain("Silent the longest, since2026-01-11T21:14:05+00:00 (11 h");
    expect(engines.textContent).toContain("If one has stopped asking, stop it on its own machine.");
    expect(engines.compareDocumentPosition(signIn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("nobody-said").textContent).toBe("Nobody has written down which kinds have to arrive, or how often, so nothing here is called complete or missing.");
    expect(screen.getByTestId("quiet").textContent).toContain("nothing happened, or nobody was looking");
    expect(screen.getByTestId("typed").textContent).toContain("2 entered by hand: outcomes a person entered by hand");
    // Old, and called neither late nor good.
    expect(within(signIn).getByTestId("standing").dataset.tone).toBe("info");
    expect(screen.getByTestId("watched-section").textContent).not.toMatch(/\blate\b|overdue|healthy|\bOK\b|%/i);
    expect(screen.getByTestId("watched-section").querySelector('[data-tone="positive"]')).toBeNull();
  });

  it("never arrived, cannot be told and a word this console does not know are three things, each said", async () => {
    const answer = served();
    answer.kinds[1] = { ...answer.kinds[1], standing: "cannot_be_told", records: null, last_arrived_at: null, last_about: null, why: "its records could not be read (OperationalError)" };
    answer.kinds[0].last_arrived_at = "one day in March";
    answer.kinds.push({ kind: "new", says: "a new kind", standing: "constructor", records: 1, last_arrived_at: null, last_about: null, why: "" }, "not a row");
    answer.engine_listens = { ...answer.engine_listens, standing: "cannot_be_told", engines: null, last_asked_at: null, longest_silent_since: null, why: "this service keeps no record of when an engine last asked for its commands" };
    mount([200, answer]);
    const words = async (name: string) => within(await kind(name)).getByTestId("standing").textContent;
    expect([await words("retest"), await words("sign_in"), await words("new")]).toEqual(["none ever arrived", "cannot be told", "not recognised here: constructor"]);
    expect(within(await kind("sign_in")).getByTestId("why").textContent).toBe("Its records could not be read (OperationalError).");
    expect(screen.getByTestId("engine-listens").textContent).toContain("This service keeps no record of when an engine last asked for its commands.");
    expect(screen.getByTestId("engine-listens").textContent).not.toContain("Engines that ever asked");
    expect((await kind("gate_decision")).textContent).toContain("The last one arrivedone day in MarchIt is about");
    expect(screen.getByTestId("unreadable-rows").textContent).toContain("1 row could not be read");
  });

  it("the engines left out for this person are said to be, and a list of what has to arrive is never read as none", async () => {
    mount([200, served({ engine_listens: null, engine_listens_left_out: "shown to an admin or an analyst only", expected: { gate_decision: "PT1H" }, typed_outcomes: null })]);
    expect((await screen.findByTestId("engines-left-out")).textContent).toBe("Whether the engines still ask Athena-Backend for their commands is shown to an admin or an analyst only.");
    expect(screen.getByTestId("nobody-said").textContent).toContain("which this version of the console does not read");
    expect(screen.getByTestId("typed").textContent).toBe("How many outcomes a person entered by hand could not be read.");
  });

  it("not served, not readable and another deployment's answer are each said, and draw no row", async () => {
    mount([404, { error: "not served: Athena-Backend answered 404 for until when each kind of record arrived (no such document, or no such route at this backend version)", code: "not_served" }]);
    expect((await screen.findByTestId("not-kept-yet")).textContent).toContain("does not say yet until when each kind of record arrived");
    cleanup();
    mount([200, { detail: "x" }]);
    expect((await screen.findByTestId("records-unreadable")).textContent).toContain("until when anything arrived is not known here");
    cleanup();
    mount([200, served({ deployment: "0b0b0b0b-0000-4000-8000-00000000000b" })]);
    expect((await screen.findByTestId("other-deployment")).textContent).toContain("about another deployment");
    expect(screen.queryAllByTestId("kind")).toEqual([]);
  });

  it("a sample build draws the sample, marked, and asks nothing", async () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    const view = mount([500, {}]);
    expect((await screen.findByTestId("watched-section")).textContent).toContain(SAMPLE_LABEL);
    expect(view.asked.filter((one) => one.includes("/watched"))).toEqual([]);
  });
});
