// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, cleanup } from "@testing-library/react";

import AppShell from "@/components/AppShell";

/**
 * The header bell carried a lit "unread" dot on every screen, for every user, in
 * every build. No notifications query exists and the button did nothing, so nothing
 * in the data produced that claim. First the dot went, and now the bell: a button
 * that does nothing is not drawn. While nothing records notifications, no part of
 * the bar speaks of any.
 */

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

function mount() {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        gcTime: Infinity,
        queryFn: async ({ queryKey }) => {
          throw new Error(`source failed: ${JSON.stringify(queryKey)}`);
        },
      },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <AppShell onLogout={() => {}} isAdmin username="admin"><div /></AppShell>
    </QueryClientProvider>,
  );
}

describe("the header notification bell", () => {
  it("shows no unread indicator nothing backs (sample mode off)", () => {
    mount();
    expect(screen.queryByTestId("button-notifications")).toBeNull();
    expect(screen.queryByRole("button", { name: /notification|unread/i })).toBeNull();
  });

  it("shows none in sample mode either", () => {
    vi.stubEnv("VITE_MYTHOS_SAMPLE_MODE", "1");
    mount();
    expect(screen.queryByRole("button", { name: /notification|unread/i })).toBeNull();
  });
});
