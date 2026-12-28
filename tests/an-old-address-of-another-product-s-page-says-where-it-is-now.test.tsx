// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { AppRoutes } from "@/App";
import { getQueryFn } from "@/lib/queryClient";
import { plainHttps } from "@shared/other-consoles";

vi.mock("@/components/three/AmbientField", () => ({ default: () => null }));

/**
 * What stood here and is in another product's own console now: every old address answers with one plain
 * page that names the console, links there where the operator set a plain https address, and says so where
 * none is set. The way to the stops of that product is on it, whatever was read.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function open(path: string, consoles: unknown) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    asked.push(url);
    return consoles === null ? new Promise(() => undefined) : new Response(JSON.stringify(consoles), { headers: { "Content-Type": "application/json" } });
  }));
  const { hook, searchHook } = memoryLocation({ path });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: getQueryFn({ on401: "throw" }) } } })}>
      <Router hook={hook} searchHook={searchHook}><AppRoutes admin={false} /></Router>
    </QueryClientProvider>,
  );
  return asked;
}

const OLD = [
  ...["/replicas", "/replicas/new", "/replicas/saved/0123456789abcdef0123456789abcdef", "/replicas/companies/0123456789abcdef0123456789abcdef"].map((path) => [path, "minotaur", "Minotaur's own console"]), // pragma: allowlist secret
  ...["/authority/exercises", "/authority/reapprovals"].map((path) => [path, "achilles", "Achilles' own console"]),
];

it("every old address names the console, links to it where one is set, and asks for nothing else", async () => {
  for (const [path, product, name] of OLD) {
    const asked = open(path, { minotaur: "https://minotaur.example.test/", achilles: "https://achilles.example.test/" });
    expect(screen.getByRole("heading", { level: 1 }).textContent, path).toBe(`This is in ${name} now`);
    await waitFor(() => expect(screen.getByTestId("link-other-console").getAttribute("href"), path).toBe(`https://${product}.example.test/`));
    expect(screen.getByTestId("link-moved-stops").getAttribute("href")).toBe("/stops");
    expect(asked, path).toEqual(["/api/other-consoles"]);
    cleanup();
  }
});

it("draws no link to an address that is none, or is no plain https address, and has the stops before anything was read", async () => {
  for (const address of [null, "http://minotaur.example.test/", "javascript:alert(1)", "https://user:word@minotaur.example.test/", 7]) { // pragma: allowlist secret
    expect(plainHttps(address), String(address)).toBeNull();
    open("/replicas", { minotaur: address, achilles: null });
    await waitFor(() => expect(screen.getByTestId("other-console-address").textContent).toContain("ATHENA_MINOTAUR_CONSOLE_URL"));
    expect(screen.queryByTestId("link-other-console")).toBeNull();
    cleanup();
  }
  open("/replicas", null);
  expect(screen.getByTestId("link-moved-stops")).toBeTruthy();
});
