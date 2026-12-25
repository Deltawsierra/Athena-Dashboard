// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import Documents from "@/pages/Documents";
import { queryClient } from "@/lib/queryClient";
import { makeApp, signIn } from "./helpers";

/**
 * The Documents page built its create body as an InsertDocument, the table's
 * insert type, which carries `createdBy`, and sent `createdBy: null`. The route
 * refuses any body that names attribution, rightly: who filed a document is
 * recorded from the signed-in session. So every create from the page answered
 * 400 and no document could be filed there.
 *
 * The page now builds the route's own schema type (CreateDocument, shared),
 * which has no `createdBy`. This captures the body the page actually sends,
 * then sends exactly that to the real route.
 */
beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= class {
    observe() {} unobserve() {} disconnect() {} takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
  window.HTMLElement.prototype.scrollIntoView ??= () => {};
  window.HTMLElement.prototype.hasPointerCapture ??= () => false;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); queryClient.clear(); });

describe("the Documents page's own create body", () => {
  it("is what the create route accepts: it names no attribution, and the server records who filed it", async () => {
    const app = await makeApp();
    const agent = await signIn(app);
    const me = (await agent.get("/api/auth/check")).body.user as { id: string };
    const client = (await agent.post("/api/clients").send({ name: "Filed From The Page", company: "Filed", email: "filed@example.test" })).body;

    // The page, against a stubbed API that records what it sends.
    const sent: unknown[] = [];
    const reads: Record<string, unknown> = {
      "/api/documents": [], "/api/clients": [client],
      "/api/sample-data": { clients: 0, sites: 0, tests: 0, documents: 0, findings: 0 },
      "/api/auth/check": { authenticated: true, user: null },
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "POST") {
        sent.push(JSON.parse(String(init?.body)));
        return new Response("{}", { status: 201, headers: { "Content-Type": "application/json" } });
      }
      const body = reads[String(url).split("?")[0]];
      return new Response(JSON.stringify(body ?? null), { status: body === undefined ? 404 : 200, headers: { "Content-Type": "application/json" } });
    }));
    render(<QueryClientProvider client={queryClient}><Documents /></QueryClientProvider>);
    fireEvent.click(await screen.findByTestId("button-create-document"));
    const form = (await screen.findByTestId("button-save")).closest("form") as HTMLFormElement;
    const select = (name: string) => form.querySelector(`select[name="${name}"]`) as HTMLSelectElement;
    await waitFor(() => expect(select("clientId").querySelector(`option[value="${client.id}"]`)).toBeTruthy());
    fireEvent.change(select("clientId"), { target: { value: client.id } });
    fireEvent.change(select("documentType"), { target: { value: "report" } });
    fireEvent.change(screen.getByTestId("input-title"), { target: { value: "Quarterly report" } });
    fireEvent.submit(form);
    await waitFor(() => expect(sent).toHaveLength(1));

    const body = sent[0] as Record<string, unknown>;
    expect(body).toMatchObject({ clientId: client.id, title: "Quarterly report", documentType: "report", description: null, fileUrl: null });

    // Exactly that body, to the real route.
    const created = await agent.post("/api/documents").send(body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.createdBy).toBe(me.id);
    // And a body that does name attribution is still refused.
    expect((await agent.post("/api/documents").send({ ...body, createdBy: null })).status).toBe(400);
  }, 30_000);
});
