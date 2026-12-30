// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";

import Kept from "@/pages/Kept";
import { KEPT_FOR_ALL_REFUSED } from "@shared/engine-lists";
import { KEPT, LISTS } from "./helpers/engine-lists";
import { mountAuthority, type Answered } from "./helpers/assurance-records";

/**
 * The pages of the engine's own lists (client/src/components/kept): what is kept and until when, and what
 * a change does; the confirmations that lead back first; and AI routes, people and assistants, where what
 * nobody knows is never drawn as zero, and a notice never shows what was found.
 */
const mount = (screenOf: string, answer: (method: string, url: string, body: unknown) => Answered | undefined, role = "admin") => mountAuthority(Kept as never, screenOf, "x", answer, { role });
const served = (answer: unknown): Answered => [200, { answer, readAt: "2026-12-28T10:00:00.000Z" }];
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("what is kept", () => {
  it("says the rule, who chose it, its end and what was not written; a shorter end says what it reaches", async () => {
    const sent: unknown[] = [];
    mount("", (method, url, body) => (method === "POST" ? (sent.push([url, body]), [201, { recorded: true }] as Answered) : url === "/api/engine/kept" ? served(KEPT) : undefined));
    const [routes, gateway] = await screen.findAllByTestId("kept-kind");
    expect(routes.textContent).toMatch(/Count only[\s\S]*Nobody chose[\s\S]*365 days after it was written/);
    expect(gateway.textContent).toMatch(/Shorten, without the name of the model or the tool[\s\S]*J\. Weber, on Dec 28, 2026[\s\S]*ends on Mar 28, 2027/);
    expect(within(gateway).getByTestId("kept-not-written").textContent).toBe("41");
    fireEvent.click(await within(gateway).findByTestId("kept-change-toggle"));
    expect(screen.queryByTestId("kept-shorter")).toBeNull();
    fireEvent.change(screen.getByTestId("kept-days"), { target: { value: "30" } });
    expect(screen.getByTestId("kept-shorter").textContent).toMatch(/shorter than the 90 days of today\. 7 days after you choose it, it reaches older records too/);
    fireEvent.click(screen.getByTestId("button-kept"));
    await waitFor(() => expect(sent).toEqual([["/api/engine/kept", { kind: "gateway_records", rule: "shorten", days: 30 }]]));
  });

  it("the days of files that were handed in say that they hold for every customer, and a refusal says whose key can change them", async () => {
    const waiting = { ...KEPT.kinds[1], kind: "files_waiting", label: "Files handed in that wait for a decision", rule: "keep", days: 90, may_be: ["keep"], shorten_leaves_out: null };
    mount("", (method, url) => (method === "POST" ? [409, { error: KEPT_FOR_ALL_REFUSED, code: "engine_refused" }] : url === "/api/engine/kept" ? served({ ...KEPT, kinds: [waiting] }) : undefined));
    const [files] = await screen.findAllByTestId("kept-kind");
    expect(within(files).getByTestId("kept-for-all").textContent).toContain("Only somebody whose key belongs to no single customer can change it.");
    fireEvent.click(await within(files).findByTestId("kept-change-toggle"));
    fireEvent.change(screen.getByTestId("kept-days"), { target: { value: "30" } });
    expect(screen.getByTestId("kept-shorter").textContent).toContain("the bytes of those past the new end are then removed");
    fireEvent.click(screen.getByTestId("button-kept"));
    expect((await within(files).findByTestId("engine-said")).textContent).toContain("only somebody whose key belongs to no single customer can change it");
  });

  it("a list that could not be read is not known, never empty; only an administrator is offered a change", async () => {
    mount("", (_, url) => (url === "/api/engine/kept" ? [502, { error: "x", code: "engine_not_served" }] : undefined));
    expect((await screen.findByTestId("engine-unread")).textContent).toBe("Not known: this engine cannot say what is kept yet. A newer version does.");
    cleanup();
    mount("", (_, url) => (url === "/api/engine/kept" ? served(KEPT) : undefined), "operator");
    await screen.findAllByTestId("kept-kind");
    expect(screen.queryByTestId("kept-change-toggle")).toBeNull();
  });
});

describe("the engine's other lists", () => {
  it("a confirmation that leads back stands first, and one nobody can place is not known", async () => {
    mount("confirmations", (_, url) => (url === "/api/engine/value-sources" ? served(LISTS["value-sources"]) : undefined));
    const all = await screen.findAllByTestId("confirmation-request");
    expect(all.map((one) => one.dataset.reads)).toEqual(["leads back to whoever asked", "not known", "stands apart from the request"]);
    expect(screen.getByTestId("confirmations-count").textContent).toBe("1 of 3 requests has a confirmation that leads back to whoever asked.");
  });

  it("a stage without a record reads not known, and no log read is not no route", async () => {
    mount("routes", (_, url) => (url === "/api/engine/ai-routes" ? served(LISTS["ai-routes"]) : undefined));
    expect((await screen.findAllByTestId("stage")).map((one) => within(one).getAllByText(/./)[1].textContent)).toEqual(["12 times", "3 times", "not known", "not known"]);
    cleanup();
    mount("routes", (_, url) => (url === "/api/engine/ai-routes" ? served({ routes: [], logs_read: 0 }) : undefined));
    expect((await screen.findByTestId("routes-count")).textContent).toContain("Not known");
  });

  it("a notice shows its kind and its place and never what was found, whatever the answer holds; it is taken up in the person's name", async () => {
    const list = structuredClone(LISTS["exposed-persons"]) as any, sent: unknown[] = [];
    Object.assign(list.notices[0], { found: "12 Elm Street", text: "12 Elm Street", kind: "home_address" });
    mount("people", (method, url, body) => (method === "POST" ? (sent.push([url, body]), [201, { recorded: true }] as Answered) : url === "/api/engine/exposed-persons" ? served(list) : undefined));
    const notice = (await screen.findAllByTestId("notice"))[0];
    expect(notice.textContent).toMatch(/Where somebody lives[\s\S]*Found in: helpdesk-export/);
    expect(document.body.textContent).not.toContain("Elm Street");
    expect(screen.getByTestId("notices-owner").textContent).toContain("Nobody is named");
    fireEvent.click(within(notice).getByTestId("button-take-up"));
    await waitFor(() => expect(sent).toEqual([["/api/engine/exposed-persons/7/taken-up", {}]]));
  });

  it("what an assistant does without asking and what was not read are said on its computer", async () => {
    mount("assistants", (_, url) => (url === "/api/engine/assistant-reach" ? served(LISTS["assistant-reach"]) : undefined));
    const one = await screen.findByTestId("computer");
    expect(within(one).getByTestId("without-asking").textContent).toContain("every tool of files");
    expect(within(one).getByTestId("not-read").textContent).toContain("it is not valid JSON");
    cleanup();
    mount("assistants", (_, url) => (url === "/api/engine/assistant-reach" ? served({ computers: [], computers_handed_in: 0, with_automatic_approval: 0 }) : undefined));
    expect((await screen.findByTestId("computers-count")).textContent).toContain("is not known");
  });
});
