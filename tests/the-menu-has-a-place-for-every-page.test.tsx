// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import AppShell from "@/components/AppShell";
import { GROUPS as EXPOSURE_GROUPS, VIEWS } from "@/lib/exposure";
import { GROUPS, MOST_AT_ONCE, PINNED, placeOf, placesFor } from "@/lib/menu";

/**
 * The rules of the menu (client/src/lib/menu.ts): the stops first and never folded away, at most seven
 * entries of a group and at most seven tabs at once, and a place for every page that has an address.
 */
// The search scrolls its chosen entry into view and measures its list; jsdom does neither.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
HTMLElement.prototype.scrollIntoView ??= () => undefined;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function shell(path: string, isAdmin = true) {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Router hook={location.hook} searchHook={location.searchHook}><AppShell onLogout={() => undefined} isAdmin={isAdmin} username="someone"><div /></AppShell></Router>
    </QueryClientProvider>,
  );
  return location;
}
const openGroups = () => screen.getAllByRole("button", { expanded: true }).filter((one) => one.getAttribute("aria-controls") !== null).map((one) => one.textContent);

it("no group and no strip of tabs shows more than seven at once, and no page stands in two places", () => {
  for (const group of GROUPS) {
    expect(group.entries.length, group.label).toBeLessThanOrEqual(MOST_AT_ONCE);
    for (const entry of group.entries) expect((entry.tabs ?? []).length, entry.label).toBeLessThanOrEqual(MOST_AT_ONCE);
  }
  for (const group of EXPOSURE_GROUPS) expect(VIEWS.filter((one) => one.group === group).length, group).toBeLessThanOrEqual(MOST_AT_ONCE);
  const paths = placesFor(true).map(({ tab }) => tab.path);
  expect(paths.filter((one, index) => paths.indexOf(one) !== index)).toEqual([]);
  expect(PINNED[0].path).toBe("/stops");
});

it("every route of the app is in the menu, for whoever has the route, and nothing else is", () => {
  const source = readFileSync(join(import.meta.dirname, "..", "client", "src", "App.tsx"), "utf8");
  const routes = Array.from(source.matchAll(/(\{admin && )?<Route path="([^"]+)"/g), (one) => ({ path: one[2].replace(/\/:.*$/, ""), admin: one[1] !== undefined }));
  // The sign-in and the root lead elsewhere, linking a sign-in is in the account menu, and the rest answers for pages that left.
  const outside = ["/", "/login", "/link-sign-in", "/replicas/*?", "/authority/exercises", "/authority/reapprovals"];
  const wanted = routes.filter(({ path }) => !outside.includes(path));
  expect(wanted.length).toBeGreaterThan(20);
  for (const { path, admin } of wanted) expect([path, placeOf(path)?.entry.admin === true], path).toEqual([path, admin]);
  for (const { tab } of placesFor(true)) expect(wanted.some(({ path }) => tab.path === path || tab.path.startsWith(`${path}/`)), tab.path).toBe(true);
  expect(placeOf("/authority")?.tab.path).toBe("/authority/workflows");
  expect([placeOf("/kept")?.group?.key, placeOf("/kept/people")?.group?.key, placeOf("/clients/c1")?.entry.path]).toEqual(["administration", "operation", "/clients"]);
  // We check a system and come back later: no group says that we stay and watch.
  expect(placeOf("/alerts")?.group?.label).toBe("After release");
});

it("the rail has the stops first on every page, opens one group at a time, and keeps the deployment in hand", () => {
  shell("/authority/repairs?deployment=dep-1");
  expect(within(screen.getByTestId("nav-pinned")).getAllByRole("link").map((one) => one.getAttribute("href"))).toEqual(["/stops", "/failsafe", "/ai-control", "/dashboard"]);
  expect(openGroups()).toEqual(["Fix what was found"]);
  expect(screen.getByTestId("nav-repair-plans").getAttribute("aria-current")).toBe("page");
  expect(screen.getByTestId("nav-open-tasks").getAttribute("href")).toBe("/authority/records?deployment=dep-1");
  expect(screen.getByTestId("text-where-this-is").textContent).toBe("Fix what was found / Repair plans");
  fireEvent.click(screen.getByRole("button", { name: "After an incident" }));
  expect(openGroups()).toEqual(["After an incident"]);
  cleanup();
  shell("/dashboard", false);
  expect(openGroups()).toEqual(["Check before release"]);
  expect(screen.queryByTestId("nav-failsafe")).toBeNull();
  expect(screen.queryByTestId("nav-settings")).toBeNull();
});

it("the search finds a page by the name it had before, from the keyboard alone, and no administrator's page for others", async () => {
  const { history } = shell("/dashboard", false) as unknown as { history: string[] };
  /** Ctrl K; the search is loaded when it is first asked for, and the stop beside it is never covered or taken away. */
  const opened = async () => {
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const field = (await screen.findByTestId("input-global-search")) as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect(screen.getByTestId("link-top-stops").closest("[aria-hidden], [inert]")).toBeNull();
    return field;
  };
  let field = await opened();
  expect(within(screen.getByRole("listbox")).getAllByRole("option")[0].textContent).toContain("Stop something");
  fireEvent.change(field, { target: { value: "release gate" } });
  expect(within(screen.getByRole("listbox")).getAllByRole("option")[0].textContent).toContain("Release decision");
  fireEvent.keyDown(field, { key: "Enter" });
  expect(history.at(-1)).toBe("/authority/release");
  field = await opened();
  fireEvent.change(field, { target: { value: "deletion" } });
  expect(screen.getByTestId("text-no-page-found").textContent).toContain("finds pages, not clients");
});

it("a narrow window has the same menu behind a button, the stops first in it", () => {
  shell("/tests");
  fireEvent.click(screen.getByTestId("button-menu"));
  const panel = within(screen.getByTestId("narrow-menu"));
  expect(panel.getAllByRole("link")[0].getAttribute("href")).toBe("/stops");
  expect(panel.getByRole("button", { name: "Show an auditor" })).toBeTruthy();
  expect(panel.getByTestId("input-menu-search")).toBeTruthy();
});
