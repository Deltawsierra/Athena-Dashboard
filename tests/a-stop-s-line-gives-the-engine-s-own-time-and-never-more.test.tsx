// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import StopReport, { type StopReportState } from "@/components/StopReport";
import { readStopAnswer, stopToast } from "@/lib/stopAnswer";

/**
 * A Stop's line keeps three clocks apart: when this page sent it, when this
 * console's server read the engine's answer, and when the ENGINE says it took
 * the stop into force, by its own clock (shared/stop-acceptance.ts). The line
 * said the engine's time was not served; the engine sends it, so it is said
 * now, as what it is: not when the run ended, its signature not checked here,
 * and never made up when the engine states none. A stop the engine has and does
 * not have in force yet is said as that, and its run may still be going.
 */
afterEach(cleanup);

const AT = "2026-12-20T09:00:00.123456+00:00";
const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { timeZoneName: "short" });
const ENGINE_TIME = `The engine says it took this stop into force at ${clock(Date.parse(AT))}, by its own clock. That is not when the run ended.`;
const NOT_IN_FORCE = "this engine does not hold the run and the registry write that stops it has not completed, so the stop is not in force yet";

const acceptance = (over: Record<string, unknown> = {}) =>
  ({ engineAcceptedAt: AT, signature: "signed", keyId: "boot-7f3a", attested: true, why: null, ...over });
const NONE = { engineAcceptedAt: null, signature: "not_sent", keyId: null, attested: null, why: null };

/** The engine's line for an answer, drawn as a screen draws it. */
function lineFor(body: Record<string, unknown>) {
  const report: StopReportState = {
    pressedAt: Date.now() - 3_000,
    answer: { at: Date.now() - 1_000, servedAt: Date.now() - 2_000, read: readStopAnswer(body, "run r1") },
  };
  render(<StopReport report={report} status="its record says running" readAt={Date.now() - 9_000} testId="stop" />);
  return { text: screen.getByTestId("stop-engine").textContent ?? "", state: screen.getByTestId("stop-engine").getAttribute("data-engine") };
}

describe("the engine's line of a Stop", () => {
  it.each([
    ["a time, signed", acceptance(), `${ENGINE_TIME} Signed by the engine (key boot-7f3a); the signature is not checked here.`],
    ["a time, signed by a key not attested", acceptance({ attested: false, why: "no evidence key is configured" }),
      `${ENGINE_TIME} Signed by the engine (key boot-7f3a); the signature is not checked here. The engine says this key is not attested: no evidence key is configured.`],
    ["a time, not signed", acceptance({ signature: "unavailable", keyId: null, attested: null, why: "no stop-acceptance key this boot" }),
      `${ENGINE_TIME} Not signed: no stop-acceptance key this boot.`],
    ["no such header", NONE, "The engine's answer states no time of its own."],
    ["nothing served of it", undefined, "The engine's answer states no time of its own."],
    ["a time that cannot be read", { ...NONE, timeUnreadable: true }, "The engine sent a time that could not be read."],
  ])("%s", (_what, said, sentence) => {
    const { text, state } = lineFor({ stopped: true, runId: "r1", ...(said === undefined ? {} : { acceptance: said }) });
    expect(state).toBe("accepted");
    expect(text).toMatch(/^The engine accepted the stop for run r1\./);
    expect(text).toContain(sentence);
    // The other clocks are still said, each as its own.
    expect(text).toMatch(/answer read by this console's server at .+; answer received here at /);
  });

  it("a run that was not running keeps its sentence, and no time is stated", () => {
    const why = "the run is not running, so no stop was taken into force";
    const { text, state } = lineFor({ stopped: false, alreadyFinished: true, runId: "r1", acceptance: { ...NONE, signature: "unavailable", why } });
    expect(state).toBe("already-finished");
    expect(text).toContain("had already ended; nothing was stopped.");
    expect(text).toContain(`The engine states no time: ${why}.`);
  });

  it("an answer not read stays unread and may still be running, with the time as what the headers said", () => {
    const body = { stopped: true, answerUnread: true, runId: "r1", acceptance: acceptance() };
    const { text, state } = lineFor(body);
    expect(state).toBe("answer-unread");
    expect(readStopAnswer(body, "run r1").mayStillBeRunning).toBe(true);
    expect(text).toContain(ENGINE_TIME);
    expect(text).not.toMatch(/accepted the stop/);
  });

  it("a stop not in force yet is said as that, once, and its run may still be going", () => {
    const body = {
      stopped: false, notInForce: true, mayStillBeRunning: true, runId: "r1",
      detail: `the engine has the stop and says it is not in force yet: ${NOT_IN_FORCE}`,
      acceptance: { ...NONE, signature: "unavailable", why: NOT_IN_FORCE },
    };
    const read = readStopAnswer(body, "run r1");
    expect(read).toMatchObject({ engine: "not-in-force", mayStillBeRunning: true });
    expect(stopToast(read).variant).toBe("destructive");
    const { text, state } = lineFor(body);
    expect(state).toBe("not-in-force");
    expect(text).toContain(`The engine has the stop for run r1 and says it is not in force yet: ${NOT_IN_FORCE}. The run may still be going.`);
    expect(text.split(NOT_IN_FORCE)).toHaveLength(2);
    expect(text).not.toMatch(/accepted/);
  });

  it("never changes what the run was last reported as", () => {
    lineFor({ stopped: true, runId: "r1", acceptance: acceptance() });
    expect(screen.getByTestId("stop-reported").textContent).toMatch(/^its record says running · read at .+, before the press$/);
  });
});
