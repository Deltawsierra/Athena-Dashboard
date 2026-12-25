// @vitest-environment jsdom
/**
 * The account menu offers Settings only to an admin, as the rail does.
 *
 * The route is registered for admins alone (App.tsx AppRoutes), and the rail
 * draws its item for them alone; the account menu drew the link for everyone,
 * and for anyone else it opened the not-found page. Sign out is there for both.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import AppShell from "@/components/AppShell";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
});
afterEach(cleanup);

function openAccountMenu(isAdmin: boolean) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false, staleTime: Infinity, gcTime: Infinity,
        queryFn: async ({ queryKey }) => { throw new Error(`source failed: ${JSON.stringify(queryKey)}`); },
      },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <AppShell onLogout={() => {}} isAdmin={isAdmin} username="sam"><div /></AppShell>
    </QueryClientProvider>,
  );
  fireEvent.keyDown(screen.getByTestId("button-account"), { key: "Enter" });
  return screen.getByRole("menu");
}

describe("the account menu", () => {
  it("has no Settings item for a person who is not an admin, and still signs them out", () => {
    const menu = openAccountMenu(false);
    expect(within(menu).queryByText("Settings")).toBeNull();
    expect(menu.querySelector('a[href="/settings"]')).toBeNull();
    expect(within(menu).getByTestId("button-logout")).toBeTruthy();
  });

  it("links an admin to Settings", () => {
    const menu = openAccountMenu(true);
    expect(within(menu).getByText("Settings")).toBeTruthy();
    expect(menu.querySelector('a[href="/settings"]')).toBeTruthy();
    expect(within(menu).getByTestId("button-logout")).toBeTruthy();
  });
});
