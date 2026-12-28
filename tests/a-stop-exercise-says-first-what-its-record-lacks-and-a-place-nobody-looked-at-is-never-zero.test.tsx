// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";

import Authority from "@/pages/Authority";
import { STOP_EXERCISES_SAMPLE } from "@/sample/repairs";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/**
 * The page of stop exercises (client/src/components/authority/StopExercises.tsx) over what the
 * engine keeps: an incomplete record says so first, a place nobody looked at reads that and never a
 * zero, a signature is the engine's word, and each way the records are not in hand has its own words.
 */
const LIST = "/api/action-gate/stop-exercises", { list, record } = STOP_EXERCISES_SAMPLE as { list: any; record: any };
const ONE = `${LIST}/${list.exercises[0].id}`, READ_AT = "2026-01-12T09:00:00.000Z";
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mount = (served: Answered, one: unknown = record, role = "admin") => mountAuthority(Authority as never, "exercises", "", (_method, url) =>
  (url === LIST ? served : url === ONE ? [200, { answer: one, readAt: READ_AT }] : undefined), { role });
const open = async () => { fireEvent.click(await screen.findByTestId("exercise-record-toggle")); };

describe("the stop exercises", () => {
  it("a record is read when it is opened, says first what it lacks, and a place nobody looked at is not a zero", async () => {
    const view = mount([200, { answer: list, readAt: READ_AT }]);
    await screen.findByTestId("exercise-row");
    expect(view.asked.filter((one) => one.includes("action-gate"))).toEqual([`GET ${LIST}`]);
    await open();
    const shown = await screen.findByTestId("exercise");
    expect(shown.firstElementChild!.textContent).toBe("This record is incomplete.Example queue was not looked at after the cutoff.");
    const place = (name: string) => screen.getAllByTestId("place").find((one) => one.dataset.place === name)!.textContent;
    expect(place("example queue")).toBe("example queuenot looked at");
    expect(place("this engine")).toContain("0 sent, looked until");
    expect(place("example inbox")).toContain("1 arrived, says sample-reader, who looked from");
    expect(screen.getByTestId("exercise-signed").textContent).toBe("The engine says it signed this record. This console did not check the signature.");
    // Read only: nothing on the page sends anything.
    expect(view.asked.filter((one) => !one.startsWith("GET "))).toEqual([]);
  });

  it("a record that calls itself complete and names what it lacks is not complete, and one in another form is not drawn", async () => {
    mount([200, { answer: list, readAt: READ_AT }], { ...record, exercise: { ...record.exercise, complete: true } });
    await open();
    expect((await screen.findByTestId("exercise-complete")).textContent).toContain("Whether this record is complete is not known.");
    cleanup();
    mount([200, { answer: list, readAt: READ_AT }], { exercise: { ...record.exercise, schema: "achilles.stop-exercise/2" } });
    await open();
    expect((await screen.findByTestId("exercise-unreadable")).textContent).toContain("achilles.stop-exercise/2");
  });

  it("no gate, an older gate and an empty list are three things, and a reader asks for nothing", async () => {
    for (const [code, words] of [["action_gate_not_configured", "No action gate is set"], ["action_gate_list_not_served", "does not keep records of stop exercises yet"]]) {
      mount([502, { error: "x", code }]);
      expect((await screen.findByTestId("exercises-unread")).textContent).toContain(words);
      cleanup();
    }
    mount([200, { answer: { exercises: [] }, readAt: READ_AT }]);
    expect((await screen.findByTestId("exercises-none")).textContent).toContain("does not say whether the engine could read what it kept before");
    cleanup();
    const view = mount([200, { answer: list, readAt: READ_AT }], record, "user");
    await screen.findByTestId("exercises-admin-only");
    expect(view.asked.some((one) => one.includes("action-gate"))).toBe(false);
  });
});
