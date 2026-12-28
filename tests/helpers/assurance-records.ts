/**
 * The assurance-record fixtures: what Athena-Backend's own routes answered, SYNTHETIC,
 * recorded over HTTP by tests/fixtures/assurance-records/record.py from its commit 5315f11.
 * A test reads its uuids, digests and figures from the files, never from its own expectations.
 */
import fs from "node:fs";
import path from "node:path";
import { vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createElement } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { getQueryFn, queryClient as appQueryClient } from "@/lib/queryClient";
import type { Exchange } from "./economics-fixtures";

export interface Recorded { deployment: string; exchanges: Exchange[]; named: (name: string) => Exchange; body: (name: string) => any }

export function recorded(file: "runs" | "criteria" | "lists" | "words" | "figures"): Recorded {
  const held = JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "fixtures", "assurance-records", "ab-5315f11", `${file}.json`), "utf8")) as { deployment: string; exchanges: Exchange[] };
  const named = (name: string) => {
    const one = held.exchanges.find((exchange) => exchange.name === name);
    if (one === undefined) throw new Error(`no exchange named ${name}`);
    return one;
  };
  return { ...held, named, body: (name) => JSON.parse(named(name).body) };
}

export type Answered = [status: number, body: unknown] | "never";

/** The Authority page over a server that answers a request so; every request it made. */
export function mountAuthority(Page: (props: { params: { screen: string } }) => JSX.Element, screen: string, deployment: string,
  answer: (method: string, url: string, body: unknown) => Answered | undefined, { role = "admin" }: { role?: string } = {}) {
  const asked: string[] = [];
  const signals: Array<AbortSignal | undefined> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    asked.push(`${method} ${url}`);
    signals.push(init?.signal ?? undefined);
    const fixed: Record<string, unknown> = {
      "/api/auth/check": { authenticated: true, user: { id: "u1", username: "alex", role } },
      "/api/assurance/status": { configured: true, reachable: true, authorized: true, url: "http://backend", detail: "" },
      "/api/assurance/deployments": [{ uuid: deployment, name: "Example payments agent", environment: "production", decision: null, decisionLabel: "" }],
    };
    const said = answer(method, String(url), init?.body === undefined ? undefined : JSON.parse(String(init.body))) ?? (Object.hasOwn(fixed, String(url)) ? [200, fixed[String(url)]] as Answered : [503, { error: "not served here" }] as Answered);
    if (said === "never") return new Promise<Response>((_, reject) => { init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))); });
    return new Response(typeof said[1] === "string" ? said[1] : JSON.stringify(said[1]), { status: said[0], headers: { "Content-Type": "application/json" } });
  }));
  const client = new QueryClient({ defaultOptions: { ...appQueryClient.getDefaultOptions(), queries: { ...appQueryClient.getDefaultOptions().queries, queryFn: getQueryFn({ on401: "throw" }) } } });
  const location = memoryLocation({ path: `/authority/${screen}?deployment=${deployment}`, record: true });
  const [path_, search] = [location.hook, location.searchHook];
  const view = render(createElement(QueryClientProvider, { client }, createElement(Router, { hook: path_, searchHook: search } as never, createElement(Page, { params: { screen } }))));
  return { ...view, asked, signals };
}
