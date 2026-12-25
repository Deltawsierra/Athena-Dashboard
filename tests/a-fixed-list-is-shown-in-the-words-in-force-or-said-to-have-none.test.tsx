// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";

import Authority from "@/pages/Authority";
import { queryClient } from "@/lib/queryClient";
import { mountAuthority, recorded } from "./helpers/assurance-records";

/**
 * The two lists with fixed words, drawn from what Athena-Backend answered while nobody had set
 * their words (lists.json) and with words given for the recording (words.json). Where none are
 * set the page says so and draws no draft; where they are, their version is named.
 */
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals(); });
const mount = (deployment: string, of: (purpose: string) => unknown) => mountAuthority(Authority as never, "lists", deployment, (_method, url) => {
  const purpose = /fixed-lists\?purpose=([a-z_]+)$/.exec(url)?.[1];
  return purpose === undefined ? undefined : [200, of(purpose)];
});

describe("the fixed lists of a deployment", () => {
  it("while no words are set, say that none are in force, and show no draft of any", async () => {
    const lists = recorded("lists");
    mount(lists.deployment, (purpose) => lists.body(purpose));
    for (const purpose of ["checklist", "fraud_follow_through"]) {
      const section = await screen.findByTestId(`fixed-lists-${purpose}`);
      expect((await within(section).findByTestId("list-words-not-set")).textContent).toBe("No words are in force: the words of this list are not set, so none can be fixed yet.");
      expect(within(section).getByTestId("fixed-lists-none").textContent).toBe("No list of this kind is made for this deployment.");
      expect(section.querySelector("li, button")).toBeNull();
      expect(section.textContent).not.toMatch(/draft|version/i);
    }
  });

  it("with words set, name their version and draw each list's items as answered: yes, no, and not checked, which is neither", async () => {
    const words = recorded("words");
    const last = words.exchanges.filter((one) => one.method === "GET" && one.path.endsWith("?purpose=checklist")).at(-1)!;
    const served = JSON.parse(last.body), row = served.fixed_lists[0];
    mount(words.deployment, (purpose) => (purpose === "checklist" ? served : { ...served, fixed_lists: [], fixed_list_count: 0 }));
    const section = await screen.findByTestId("fixed-lists-checklist");
    expect((await within(section).findByTestId("list-words")).dataset.version).toBe("example-1");
    const card = within(section).getByTestId("fixed-list");
    expect(within(card).getAllByTestId("fixed-list-item").map((one) => one.dataset.answer)).toEqual(row.reading.items.map((one: { answer: string }) => one.answer));
    expect(within(card).getByTestId("fixed-list-reads").textContent).toBe(`${row.reading.reads}.`);
    expect(card.textContent).not.toMatch(/PASS|FAIL|NOT_RUN|AUDIT_INCOMPLETE/);
    expect(within(await screen.findByTestId("fixed-lists-fraud_follow_through")).queryByTestId("list-words")).toBeNull();
  });

  it("one that cannot be read is said to be, and an answer that is no list is not read as none", async () => {
    const words = recorded("words"), served = words.body("not-answered");
    mount(words.deployment, (purpose) => (purpose === "checklist"
      ? { ...served, fixed_lists: [{ ...served.fixed_lists[0], reading: { readable: false, items: null, reads: "this list cannot be read: it is not as it was fixed" } }] } : { oops: true }));
    const card = await screen.findByTestId("fixed-list");
    expect(within(card).getByTestId("fixed-list-reads").textContent).toBe("this list cannot be read: it is not as it was fixed.");
    expect(within(card).queryAllByTestId("fixed-list-item")).toEqual([]);
    expect(await within(await screen.findByTestId("fixed-lists-fraud_follow_through")).findByTestId("records-unreadable")).toBeTruthy();
  });
});
