// @vitest-environment jsdom
/**
 * A pill that carries Athena-Backend's verdict on a scan is coloured by the
 * verdict word the backend served, never by the fact that a verdict arrived.
 *
 * Every collected verdict used to be drawn in the tone of a completed run
 * (green): "Requires remediation" and "Not recommended for production" stood
 * in a green pill on both scan pages (BackendRecordPanel) and on the Tests
 * screen, and green beside a verdict reads as approval.
 *
 *   - NEEDS_REMEDIATION and BLOCKED are never green, on either screen;
 *   - READY_RESTRICTED is not drawn as READY is;
 *   - a verdict word this dashboard does not know (a new one, another
 *     spelling, none at all) is neutral, never green by default;
 *   - the words in the pill stay the backend's, verbatim.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import BackendRecordPanel from "@/components/BackendRecordPanel";
import { backendVerdictTone } from "@/lib/backendVerdictTone";
import { recordPill } from "@/lib/backendRecordCopy";
import { recordSourcePill } from "@/pages/Tests";
import type { BackendRecordView } from "@shared/backend-record";

afterEach(() => cleanup());

/** The four verdict words Athena-Backend serves, with its labels (pentest/models.py). */
const SERVED: Array<[verdict: string, label: string]> = [
  ["READY", "Ready for deployment"],
  ["READY_RESTRICTED", "Ready with restrictions"],
  ["NEEDS_REMEDIATION", "Requires remediation"],
  ["BLOCKED", "Not recommended for production"],
];
/** The tones StatusPill draws in green (client/src/components/mythos/atoms.tsx). */
const GREEN_TONES = new Set(["complete", "approved", "passed"]);

const collected = (verdict: string | null, verdictLabel: string | null, status = "completed"): BackendRecordView => ({
  scanId: "scan-1", engagementId: null, collected: true, watch: "collected", status, verdict, verdictLabel, detail: "",
  collectedAt: null, pdfUrl: null, engagement: null, engineRunId: null, differsFromDirect: null, mirror: null,
  lastAnswer: null, lastReadAt: null, lastReadError: null,
});

/** The panel's pill as it is drawn: its tone, its class and its words. */
function panelPill(view: BackendRecordView): { tone: string | null; className: string; text: string } {
  render(<BackendRecordPanel backend={view} target={null} />);
  const pill = screen.getByTestId("pill-backend-record").firstElementChild as HTMLElement;
  const drawn = { tone: pill.getAttribute("data-tone"), className: pill.className, text: pill.textContent ?? "" };
  cleanup();
  return drawn;
}

describe("the tone of a backend verdict follows the word the backend served", () => {
  it("each of the four served words has a tone of its own, and only READY is green", () => {
    const tones = SERVED.map(([verdict]) => backendVerdictTone(verdict));
    expect(tones).toEqual(["complete", "review", "attention", "critical"]);
    expect(new Set(tones).size).toBe(4);
    expect(tones.filter((tone) => GREEN_TONES.has(tone))).toEqual(["complete"]);
  });

  it("a word this dashboard does not know is neutral, never green by default", () => {
    for (const unknown of ["APPROVED", "needs_remediation", "Ready", " READY", "READY ", "", "toString", "constructor", null, undefined, 3, {}, ["READY"]]) {
      expect(backendVerdictTone(unknown), JSON.stringify(unknown)).toBe("neutral");
    }
  });
});

describe("the scan pages' backend record panel", () => {
  it("draws Requires remediation and Not recommended for production in a pill that is not green", () => {
    for (const [verdict, label] of SERVED.slice(2)) {
      const pill = panelPill(collected(verdict, label));
      expect(pill.text, verdict).toBe(label);
      expect(GREEN_TONES.has(pill.tone ?? ""), `${verdict} drawn in tone ${pill.tone}`).toBe(false);
      expect(pill.className, verdict).not.toMatch(/emerald/);
    }
    expect(panelPill(collected("NEEDS_REMEDIATION", "Requires remediation")).tone).toBe("attention");
    expect(panelPill(collected("BLOCKED", "Not recommended for production")).tone).toBe("critical");
  });

  it("does not draw Ready with restrictions as it draws Ready for deployment", () => {
    const ready = panelPill(collected("READY", "Ready for deployment"));
    const restricted = panelPill(collected("READY_RESTRICTED", "Ready with restrictions"));
    expect(ready.tone).toBe("complete");
    expect(restricted.tone).toBe("review");
    expect(restricted.className).not.toMatch(/emerald/);
  });

  it("keeps the backend's words verbatim, and is neutral for a verdict word it does not know or a label with no word", () => {
    const unknown = panelPill(collected("CONDITIONAL", "Conditional on review"));
    expect(unknown).toMatchObject({ tone: "neutral", text: "Conditional on review" });
    expect(unknown.className).not.toMatch(/emerald/);
    expect(panelPill(collected(null, "Ready for deployment"))).toMatchObject({ tone: "neutral", text: "Ready for deployment" });
    expect(panelPill(collected("BLOCKED", null))).toMatchObject({ tone: "critical", text: "BLOCKED" });
  });

  it("control: a run that did not finish, and a record not collected, are drawn as they were", () => {
    expect(panelPill(collected(null, null, "stopped"))).toMatchObject({ tone: "neutral", text: "stopped" });
    expect(panelPill({ ...collected(null, null), collected: false, watch: "running", status: "pending" })).toMatchObject({ tone: "progress", text: "collecting" });
    expect(panelPill({ ...collected(null, null), collected: null, watch: null, status: null })).toMatchObject({ tone: "neutral", text: "not asked yet" });
  });
});

describe("the Tests screen's record pill", () => {
  const row = (backend: unknown) => ({ findings: { backendScanId: "scan-1", backend } });

  it("is never green for a verdict that asks for remediation or stands against production", () => {
    for (const [verdict, label] of SERVED.slice(2)) {
      const pill = recordSourcePill(row({ status: "completed", verdict, verdictLabel: label }));
      expect(pill?.text, verdict).toBe(recordPill(label));
      expect(GREEN_TONES.has(pill?.tone ?? ""), `${verdict} drawn in tone ${pill?.tone}`).toBe(false);
    }
  });

  it("takes the same tone as the panel for each served word, and neutral for one not known", () => {
    for (const [verdict, label] of SERVED) {
      expect(recordSourcePill(row({ status: "completed", verdict, verdictLabel: label }))?.tone, verdict).toBe(backendVerdictTone(verdict));
    }
    expect(recordSourcePill(row({ status: "completed", verdict: "CONDITIONAL", verdictLabel: "Conditional on review" }))?.tone).toBe("neutral");
    expect(recordSourcePill(row({ status: "stopped", verdict: null, verdictLabel: null }))).toMatchObject({ tone: "neutral", text: recordPill("stopped") });
    expect(recordSourcePill(row(undefined))).toMatchObject({ tone: "progress", source: "backend" });
  });
});
