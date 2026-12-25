// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";

import Classifiers from "@/pages/Classifiers";

/**
 * The Classifiers page drew New Classifier, Edit and Delete for every signed-in
 * person. The server now takes those three from an administrator alone
 * (tests/only-an-administrator-changes-a-classifier-record.test.ts), so the
 * page offers them to an administrator alone. The records themselves are drawn
 * for everyone; while it is not known who is signed in, no action is offered.
 */

beforeAll(() => {
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});
afterEach(cleanup);

const ONE = {
  id: "k1", name: "Phishing detector", type: "threat", accuracy: 91, status: "active", trainingDataSize: 0,
  lastTrainedAt: null, createdAt: "2026-10-01T00:00:00.000Z", description: null,
};

function mount(session: unknown, records: unknown[] = [ONE]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity, queryFn: () => new Promise(() => {}) } } });
  client.setQueryData(["/api/classifiers"], records);
  if (session !== undefined) client.setQueryData(["/api/auth/check"], session);
  render(<QueryClientProvider client={client}><Classifiers /></QueryClientProvider>);
}

const actions = () => ["button-create-classifier", "button-edit-k1", "button-delete-k1"].filter((id) => screen.queryByTestId(id) !== null);
const person = (role: string) => ({ authenticated: true, user: { id: "u1", username: "someone", role } });

describe("the Classifiers page", () => {
  it("offers an administrator create, edit and delete", () => {
    mount(person("admin"));
    expect(actions()).toEqual(["button-create-classifier", "button-edit-k1", "button-delete-k1"]);
  });

  it.each([
    ["a member", person("user")],
    ["a session with no account", { authenticated: false, user: null }],
    ["a session not read yet", undefined],
  ])("offers %s none of the three, and still draws the record", (_who, session) => {
    mount(session);
    expect(actions()).toEqual([]);
    expect(screen.getByTestId("text-accuracy-k1").textContent).toBe("91%");
  });

  it("asks only an administrator to create the first record", () => {
    mount(person("user"), []);
    expect(document.body.textContent).toMatch(/No classifiers yet/);
    expect(document.body.textContent).not.toMatch(/Create one to get started/);
    cleanup();
    mount(person("admin"), []);
    expect(document.body.textContent).toMatch(/Create one to get started/);
  });
});
