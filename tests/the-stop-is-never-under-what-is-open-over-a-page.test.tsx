// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import AppShell from "@/components/AppShell";

/**
 * SAFETY: the stop in the corner of the bar works while the search or the menu is open, and neither is still over the
 * page of the stops afterwards. It is a link that waits for no answer. What is laid over a page begins under the bar,
 * and no part of the console starts a view transition: while one runs, a browser takes no press.
 */
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
HTMLElement.prototype.scrollIntoView ??= () => undefined;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function shell(path: string) {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
  const location = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Router hook={location.hook} searchHook={location.searchHook}><AppShell onLogout={() => undefined} isAdmin username="someone"><div /></AppShell></Router>
    </QueryClientProvider>,
  );
  const stop = () => { const link = screen.getByTestId("link-top-stops"); fireEvent.pointerDown(link); fireEvent.click(link); };
  return { stop, history: (location as unknown as { history: string[] }).history };
}

it.each(["/dashboard", "/stops"])("pressed over the open search on %s, it leads to the stops and the search is gone", async (path) => {
  const { stop, history } = shell(path);
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  await screen.findByTestId("palette");
  stop();
  expect(history.at(-1)).toBe("/stops");
  await waitFor(() => expect(screen.queryByTestId("palette")).toBeNull());
  expect(document.querySelector(".veil")).toBeNull();
});

it("pressed over the open menu of a narrow window, it leads to the stops and the menu is gone", async () => {
  const { stop, history } = shell("/stops");
  fireEvent.click(screen.getByTestId("button-menu"));
  expect(screen.getByTestId("narrow-menu")).toBeTruthy();
  stop();
  expect(history.at(-1)).toBe("/stops");
  await waitFor(() => expect(screen.queryByTestId("narrow-menu")).toBeNull());
});

it("pressed while the account menu with its switch is open, it leads to the stops", async () => {
  const { stop, history } = shell("/dashboard");
  fireEvent.keyDown(screen.getByTestId("button-account"), { key: "Enter" });
  await screen.findByTestId("voice-switch");
  stop();
  expect(history.at(-1)).toBe("/stops");
});

it("whatever is laid over a page begins under the bar, and nothing starts a view transition", () => {
  const src = join(import.meta.dirname, "..", "client", "src"), read = (file: string) => readFileSync(join(src, file), "utf8");
  const house = read("styles/house.css"), rule = (name: string) => house.slice(house.indexOf(`\n${name} {`)).split("}")[0];
  for (const name of [".veil", ".palette", ".drawer"]) expect(rule(name), name).toMatch(/(?:inset|top): (?:calc\()?var\(--bar\)/);
  for (const file of ["components/ui/dialog.tsx", "components/ui/alert-dialog.tsx"]) {
    expect(read(file), file).toContain("fixed inset-0 top-[var(--bar)]");
    expect(read(file), file).toContain("<StopFromDialog />");
  }
  expect(rule(".stop")).toMatch(/background|isolation/);
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((one) => /\.(tsx?|css)$/.test(one) && !/settings/i.test(one));
  expect(files.length).toBeGreaterThan(100);
  for (const file of files) expect(read(file).includes("startViewTransition(") || read(file).includes("::view-transition"), file).toBe(false);
});
