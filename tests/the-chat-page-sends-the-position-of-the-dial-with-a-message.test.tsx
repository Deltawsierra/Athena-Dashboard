// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { chooseVoice } from "@/lib/athenaVoice";
import AIChat from "@/pages/AIChat";

/** The assistant's page (pages/AIChat.tsx) sends the position that holds for the reader; plain where it could not be read. */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function sent(voice: object | null): Promise<unknown> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, queryFn: async () => { throw new Error("not served"); } } } });
  client.setQueryData(["/api/auth/check"], { authenticated: true, user: { id: "u", username: "u", role: "admin" } });
  client.setQueryData(["/api/chat"], []);
  if (voice !== null) client.setQueryData(["/api/athena-voice"], voice);
  const posts: unknown[] = [];
  vi.stubGlobal("fetch", async (_to: string, init?: RequestInit) => {
    posts.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ message: {}, reply: null }), { status: 201 });
  });
  render(<QueryClientProvider client={client}><AIChat /></QueryClientProvider>);
  fireEvent.change(screen.getByTestId("input-message"), { target: { value: "What is open?" } });
  fireEvent.click(screen.getByTestId("button-send"));
  await waitFor(() => expect(posts.length).toBeGreaterThan(0));
  cleanup();
  return posts[0];
}

it("sends the reader's choice, and plain where an administrator said so or it could not be read", async () => {
  chooseVoice("u", "trace");
  expect(await sent({ allowed: true, because: null, changed: null })).toEqual({ message: "What is open?", voice: "trace" });
  expect(await sent({ allowed: false, because: null, changed: null })).toEqual({ message: "What is open?", voice: "plain" });
  expect(await sent(null)).toEqual({ message: "What is open?", voice: "plain" });
});
