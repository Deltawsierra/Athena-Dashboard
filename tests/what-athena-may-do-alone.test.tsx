// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Alerts from "@/pages/Alerts";
import { ACTING_ALONE_SAMPLE, ACTING_CASES_SAMPLE } from "@/sample/acting-alone";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/** The page "What Athena may do alone" (client/src/components/alerts/ActingAlone.tsx). */
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const AT = "/api/engine/acting-alone";
const read = (answer: unknown): Answered => [200, { answer, readAt: "2026-12-28T10:00:00.000Z" }];
const page = (report: unknown, sent: unknown[] = [], role = "admin") => mountAuthority(Alerts as never, "acting-alone", "x", (method, url, body) => {
  if (method === "POST") return sent.push([url, body]), [201, { recorded: true, answer: { because: "Said by the engine." } }];
  if (url === AT) return report as Answered;
  return url.startsWith(`${AT}/cases`) ? read(ACTING_CASES_SAMPLE) : undefined;
}, { role });
const standing = async () => (await screen.findByTestId("acting-headline")).dataset.standing;

describe("what Athena may do alone", () => {
  it("running beside never reads as taken", async () => {
    page(read(ACTING_ALONE_SAMPLE));
    expect(await standing()).toBe("beside");
    expect(screen.getByTestId("acting-headline").textContent).toContain("Athena decides as before. The steps only run beside it.");
    expect(document.body.textContent).not.toMatch(/The steps decide\./);
    expect(within(screen.getAllByTestId("kind-card")[2]).getByTestId("rungs").textContent).toContain("cannot be taken back, so there is no such step");
  });

  it("a record that cannot be read is not drawn as fine, whatever state was read last", async () => {
    for (const state of ["nothing", "beside", "taken", "not known"]) {
      page(read({ ...ACTING_ALONE_SAMPLE, state, record_readable: false, says: "The record cannot be read, so every kind only looks." }));
      expect(await standing(), state).toBe("not_known");
      expect(screen.getByTestId("acting-headline").textContent).toContain("so every kind only looks");
      cleanup();
    }
  });

  it("whoever asked that the steps decide gets no yes; somebody else reads what stops before agreeing", async () => {
    const wish = { id: 7, kind: "the ladder", from: "beside", to: "taken", state: "waiting", at: "2026-12-28T09:00:00+00:00", because: "ready", from_then_on: ["Slow a sender down: stands on 0, so it will only look and slow nobody."] };
    page(read({ ...ACTING_ALONE_SAMPLE, waiting: [{ ...wish, by: "Alex" }] }));
    await screen.findByTestId("acting-waiting");
    await screen.findByText(/so somebody else agrees to it/);
    expect(screen.queryByTestId("button-second-yes")).toBeNull();
    cleanup();
    const sent: unknown[] = [];
    page(read({ ...ACTING_ALONE_SAMPLE, waiting: [{ ...wish, by: "b.other" }] }), sent);
    const yes = await screen.findByTestId("button-second-yes");
    expect(screen.getByTestId("from-then-on").compareDocumentPosition(yes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(yes);
    await waitFor(() => expect(sent).toEqual([[`${AT}/waiting/7`, { agrees: true }]]));
    cleanup();
    page(read({ ...ACTING_ALONE_SAMPLE, waiting: [{ ...wish, by: "b.other", from_then_on: undefined }] }));
    await screen.findByTestId("acting-waiting");
    expect(screen.queryByTestId("button-second-yes")).toBeNull();
  });

  it("a step down is one press, and is sent even when the report cannot be read", async () => {
    const sent: unknown[] = [];
    page([503, { error: "The engine could not be reached.", code: "engine_no_answer" }], sent);
    await screen.findByText("Not known: the record of the steps cannot be read.");
    fireEvent.click(await screen.findByTestId("down-hold_address"));
    await waitFor(() => expect(sent).toEqual([[`${AT}/down`, { kind: "hold_address" }]]));
  });

  it("a judgement by key needs a reason first, and a member only reads", async () => {
    const sent: unknown[] = [];
    page(read(ACTING_ALONE_SAMPLE), sent);
    const first = (await screen.findAllByTestId("case"))[0];
    fireEvent.keyDown(first, { key: "r" });
    expect(sent).toEqual([]);
    fireEvent.change(screen.getByTestId("case-why"), { target: { value: "our own monitor" } });
    fireEvent.keyDown(first, { key: "w" });
    await waitFor(() => expect(sent).toEqual([[`${AT}/cases/11/judge`, { was: "wrong", because: "our own monitor" }]]));
    cleanup();
    page(read(ACTING_ALONE_SAMPLE), [], "user");
    await screen.findAllByTestId("case");
    await waitFor(() => expect(screen.queryByTestId("down-hold_address")).toBeNull());
    expect(screen.queryByTestId("judge-right")).toBeNull();
  });

  it("an older engine is one plain sentence", async () => {
    page([502, { error: "x", code: "engine_not_served" }]);
    expect((await screen.findByTestId("older-engine")).textContent).toBe("This engine has no ladder yet: a newer version of Athena does.");
    expect(screen.queryByTestId("acting-headline")).toBeNull();
    expect(screen.queryByTestId("down-alone")).toBeNull();
  });
});
