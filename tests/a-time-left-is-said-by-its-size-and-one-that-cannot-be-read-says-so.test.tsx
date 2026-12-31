// @vitest-environment jsdom
/**
 * A time left, and an age, are said by their size: to the second under two hours, in days
 * and hours up to two days, and past that in days with the date. The Failsafe console said
 * a command had "37878316m 19s left". One that has passed says so, and one that cannot be
 * read says that: a command whose expiry could not be read said nothing at all, and an
 * activity whose time could not be read was drawn "Invalid Date".
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { windowLine } from "@/components/BackendEngagementBlock";
import { ageWords, readingAgeOf, readingAgeWords } from "@/components/ReadingAge";
import { WINDOW_ENDED, WINDOW_NOT_RECORDED, WINDOW_UNREADABLE } from "@/lib/backendRecordCopy";
import { TIME_UNREADABLE, momentWords, spanWords, timeLeft } from "@/lib/timeWords";
import { windowReading } from "@/pages/Engagements";
import Failsafe, { failsafeStateKey } from "@/pages/Failsafe";

const NOW = Date.UTC(2026, 11, 25, 12, 0, 0), S = 1_000, M = 60 * S, H = 60 * M, D = 24 * H;
const at = (ms: number) => new Date(NOW + ms).toISOString();
const local = (ms: number) => new Date(NOW + ms).toLocaleString(undefined, { timeZoneName: "short" });

describe("a time left", () => {
  it("is to the second up to two hours, in days and hours up to two days, and in days with its date past that", () => {
    expect([19 * S, 60 * S, 75 * M + 10 * S, 2 * H].map((ms) => timeLeft(at(ms), NOW))).toEqual(["19s left", "1m 0s left", "75m 10s left", "120m 0s left"]);
    expect([2 * H + S, 5 * H + 59 * M, D, D + H, D + 4 * H, 2 * D].map((ms) => timeLeft(at(ms), NOW))).toEqual(["2 h left", "5 h left", "1 day left", "1 day 1 h left", "1 day 4 h left", "2 days left"]);
    expect(timeLeft(at(2 * D + H), NOW)).toBe(`2 days left, until ${local(2 * D + H)}`);
    expect(timeLeft("2099-01-01T00:00:00Z", NOW)).toBe(`26304 days left, until ${new Date("2099-01-01T00:00:00Z").toLocaleString(undefined, { timeZoneName: "short" })}`);
  });

  it("is never more than is left, and one that has passed says so", () => {
    expect(spanWords(3 * D - S)).toBe("2 days");
    for (const ms of [0, -S, -400 * D]) expect(timeLeft(at(ms), NOW), String(ms)).toBe("expired");
  });

  it("that cannot be read says that, and so does a moment", () => {
    for (const value of ["", "tomorrow", null, undefined, {}]) {
      expect(timeLeft(value, NOW), String(value)).toBe("its expiry could not be read");
      expect(momentWords(value), String(value)).toBe(TIME_UNREADABLE);
    }
    expect(momentWords(at(0))).toBe(local(0));
  });
});

describe("a reading's age", () => {
  it("past two days is in days, and its clock names the day once it is another day's", () => {
    expect([4 * S, 3 * M, 2 * H, 23 * H, D + 4 * H, 3 * D + 5 * H].map(ageWords)).toEqual(["4 s", "3 min", "2 h", "23 h", "1 day 4 h", "3 days"]);
    const words = (age: number) => readingAgeWords(at(-age), readingAgeOf(at(-age), NOW, M), M);
    expect(words(3 * D)).toBe(`not current: read ${local(-3 * D)}, 3 days ago, past the 1 min a reading is shown as current`);
    expect(words(3 * M)).toContain(`read ${new Date(NOW - 3 * M).toLocaleTimeString(undefined, { timeZoneName: "short" })}, 3 min ago`);
  });
});

describe("an engagement's testing window", () => {
  it("says what remains by its size, with its date past two days, never a day where minutes are left", () => {
    expect(windowReading(at(12 * D + H), NOW)).toEqual({ text: `12 days remaining, until ${local(12 * D + H)}`, ended: false });
    expect(windowReading(at(D + 4 * H), NOW).text).toBe("1 day 4 h remaining");
    expect(windowReading(at(5 * M), NOW).text).toBe("5m 0s remaining");
    expect(windowReading(at(-S), NOW)).toEqual({ text: WINDOW_ENDED, ended: true });
  });

  it("whose end cannot be read is not one that was not recorded", () => {
    expect(windowReading("soon", NOW)).toEqual({ text: WINDOW_UNREADABLE, ended: false });
    expect(windowReading(null, NOW)).toEqual({ text: WINDOW_NOT_RECORDED, ended: false });
  });

  it("on a client's card says a date it cannot read as that, and one not given as not given", () => {
    const day = (ms: number) => new Date(NOW + ms).toLocaleDateString();
    expect(windowLine(at(0), at(90 * D))).toBe(`Testing window ${day(0)} → ${day(90 * D)}`);
    expect(windowLine("soon", at(D))).toBe(`Testing window a date that could not be read → ${day(D)}`);
    expect(windowLine(null, at(D))).toBe(`Testing window ? → ${day(D)}`);
    expect(windowLine(null, undefined)).toBeNull();
  });
});

describe("the Failsafe console", () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    globalThis.IntersectionObserver ??= class {
      observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
    } as unknown as typeof IntersectionObserver;
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("says a command's time left by its size, one it cannot read as that, and an activity's time it cannot read as that", async () => {
    const command = (uuid: string, expiresAt: string) => ({
      uuid, action: "stand_down", engineId: "athena-1", status: "awaiting_signatures", nonce: "n", reason: "r", issuedAt: "2026-12-25T10:00:00Z", signers: [], requiredSignatures: 2,
      expiresAt, createdAt: null, updatedAt: null,
    });
    const seed: Array<[readonly unknown[], unknown]> = [
      [["/api/auth/check"], { authenticated: true, user: null }],
      [["/api/failsafe/status"], { configured: true, reachable: true, authorized: true, url: "http://cp", detail: "", defaultEngineId: "athena-1" }],
      [failsafeStateKey("athena-1"), { engineId: "athena-1", engineState: "running", engineStateAvailable: true, ready: [], recent: [], awaitingSignatures: [command("far", "2099-01-01T00:00:00Z"), command("odd", "")] }],
      [["/api/failsafe/audit"], [{ uuid: "a1", timestamp: "", event: "command_drafted", commandUuid: "far", actor: "alex", detail: {} }]],
    ];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, queryFn: async ({ queryKey }) => { throw new Error(`not seeded ${JSON.stringify(queryKey)}`); } } } });
    for (const [key, value] of seed) client.setQueryData(key, value);
    const { hook, searchHook } = memoryLocation({ path: "/failsafe" });
    render(<QueryClientProvider client={client}><Router hook={hook} searchHook={searchHook}><Failsafe /></Router></QueryClientProvider>);
    const page = document.body.textContent ?? "";
    expect(await screen.findByText(/days left, until/)).toBeTruthy();
    expect(page).toContain("0/2 signed · its expiry could not be read");
    expect(page).not.toMatch(/\d{4,}m |Invalid Date/);
    expect(page).toContain(TIME_UNREADABLE);
  });
});
