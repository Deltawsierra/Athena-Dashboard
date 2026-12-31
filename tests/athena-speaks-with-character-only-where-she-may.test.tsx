// @vitest-environment jsdom
/**
 * Athena's wordings (shared/athena-words.ts) and what picks one (client/src/lib/athenaVoice.ts): she greets only when
 * every number is known and nothing serious stands open, and an administrator's plain wins over what a person chose.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { chooseVoice, useAthenaWords, voiceOf } from "@/lib/athenaVoice";
import { WORDS, wordsOf, type AtTheStart, type Place } from "@shared/athena-words";
import { lintMicrocopy } from "@shared/persona-lint";

const KNOWN: AtTheStart = { hour: 9, systems: 7, needPerson: 2, unread: 0, unchecked: 0, nothingStopped: true, noneCritical: true };
const PLAIN = "Your AI assurance program at a glance: 7 deployments, the last 24 hours.";
const greet = (more: Partial<AtTheStart> = {}) => wordsOf("full", WORDS.greeting, { ...KNOWN, ...more });

it("greets with the numbers it has, and plainly where one is missing, a stop is in force or a critical finding is open", () => {
  expect(greet()).toBe("Good morning. 7 deployments on record. 2 need a person. I would start there.");
  expect(greet({ hour: 14, needPerson: 0, unread: 1, unchecked: 3 })).toBe("Good afternoon. 7 deployments on record. None of them is waiting for a person. One could not be read. 3 clients have no completed check yet.");
  for (const missing of ["needPerson", "unread", "unchecked"] as const) expect(greet({ [missing]: null }), missing).toBe(PLAIN);
  expect(greet({ systems: null })).toBe("Your AI assurance program at a glance.");
  expect(greet({ nothingStopped: false })).toBe(PLAIN);
  expect(greet({ noneCritical: false })).toBe(PLAIN);
  // A trace: the same numbers, and no "I".
  expect(wordsOf("trace", WORDS.greeting, KNOWN)).toBe("Good morning. 7 deployments on record. 2 need a person.");
  expect(wordsOf("trace", WORDS.greeting, { ...KNOWN, unread: null })).toBe(PLAIN);
});

it("has no wording with character that the word rules refuse, as it is put together", () => {
  const places = Object.entries(WORDS).flatMap(([name, one]) => ("head" in one ? [[name, one.head], [name, one.line]] : [[name, one]]) as [string, Place<unknown[]>][]);
  expect(places.length).toBeGreaterThanOrEqual(18);
  for (const [name, one] of places) {
    const numbers = name === "greeting" ? [{ ...KNOWN, needPerson: 1, unread: 2, unchecked: 1 }] : name === "noMessageYet" ? [true] : name === "inWhoseHands" ? [{ title: "A finding", name: "the-owner", openHours: 80 }] : [12];
    const said = wordsOf("full", one, ...numbers), less = wordsOf("trace", one, ...numbers), figures = (words: string) => words.match(/\d+/g) ?? [];
    expect(said, `${name} has a wording of its own`).not.toBe(wordsOf("plain", one, ...numbers));
    for (const words of [said, less]) expect(lintMicrocopy(words), words).toEqual([]);
    // The facts are the same: a trace that is no plain wording has each figure of the full one.
    if (less !== wordsOf("plain", one, ...numbers)) expect(figures(less), name).toEqual(figures(said));
    expect(less, "a trace says no I").not.toMatch(/\bI\b/);
    // The sweep over what Athena is said to do looks for her name; here she says "I".
    expect(said).not.toMatch(/\bI (?:\w+ )?(?:block|catch|check|cover|defend|detect|ensure|find|fix|guarantee|guard|keep|monitor|prevent|protect|prove|secure|stop|verify|watch)\b/);
  }
});

const Probe = () => <p data-testid="said">{useAthenaWords()(WORDS.testCreated)}</p>;
function mount(answer: unknown) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async ({ queryKey }) => {
    if (queryKey[0] === "/api/auth/check") return { authenticated: true, user: { id: "p1" } };
    if (answer instanceof Error) throw answer;
    return answer;
  } } } });
  render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
  return client;
}
const said = () => screen.getByTestId("said").textContent;
beforeEach(() => { act(() => { chooseVoice("p1", "full"); }); });
afterEach(cleanup);

it("begins with full character, and is plain once this person chose so", async () => {
  expect(voiceOf("somebody new")).toBe("full");
  mount({ allowed: true, because: null, changed: null });
  await waitFor(() => expect(said()).toBe("On record."));
  act(() => { chooseVoice("p1", "trace"); });
  expect([voiceOf("p1"), said()]).toEqual(["trace", "On record."]);
  act(() => { chooseVoice("p1", "plain"); });
  expect(said()).toBe("Test created successfully");
  expect(voiceOf("somebody new")).toBe("full");
});

it.each([["an administrator set plain", { allowed: false, because: "It was turned off.", changed: null }], ["it could not be read", new Error("no answer")]])("is plain for everybody when %s", async (_why, answer) => {
  const client = mount(answer);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(said()).toBe("Test created successfully");
});
