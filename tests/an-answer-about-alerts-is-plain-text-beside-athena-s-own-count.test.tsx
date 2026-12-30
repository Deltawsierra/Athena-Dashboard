// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import AIChat from "@/pages/AIChat";

/** The assistant's page (pages/AIChat.tsx, components/assistant/): the switches, and what stands beside an answer about alerts. */
beforeAll(() => { window.HTMLElement.prototype.scrollIntoView ??= () => {}; });
afterEach(cleanup);

const GOES = { host: "models.example.test", model: "m1", place: "outside", sentence: "The text of the alerts leaves your network for models.example.test, to the model m1.", boundTo: "b" };
const OFF = { on: false, because: "Nobody has turned it on.", goes: GOES, history: [], kept: "console", before: false, mayTurnOn: null };
const ANSWER = '<img src="https://evil.example.test/x"> [press](https://evil.example.test) from address-0a1b2c3d: a quiet time';

function mount(role: string, more: { switches?: object; summary?: object; messages?: object[] } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, queryFn: async () => { throw new Error("not served"); } } } });
  const seed: [unknown[], unknown][] = [
    [["/api/auth/check"], { authenticated: true, user: { id: "u", username: "u", role } }],
    [["/api/assistant/status"], { configured: true, model: "m1", detail: "" }],
    [["/api/clients"], [{ id: "c1", name: "Northwind" }]],
    [["/api/assistant/deployment"], { ...OFF, sentBefore: true, ...more.summary }],
    [["/api/assistant/alerts", { customer: "c1" }], { ...OFF, customer: { id: "c1", name: "Northwind" }, measured: null, ...more.switches }],
    [["/api/chat"], more.messages ?? []],
  ];
  for (const [key, data] of seed) client.setQueryData(key, data);
  render(<QueryClientProvider client={client}><AIChat /></QueryClientProvider>);
}

it("both switches are off, an administrator alone may turn them on, and what was sent before is said", () => {
  mount("admin");
  expect(screen.getByTestId("alerts-goes").textContent).toContain("Once this is on, the text of the alerts leaves your network for models.example.test, to the model m1.");
  expect(screen.getByTestId("alerts-on")).toBeTruthy();
  expect(screen.getByTestId("summary-on")).toBeTruthy();
  expect(screen.getByTestId("summary-sent-before").textContent).toMatch(/went to the assistant with every message; that is off now/);
  expect(screen.getByTestId("alerts-measured").textContent).toMatch(/never measured with this model/);
  expect(screen.getByTestId("text-assistant-disclosure").textContent).toContain("Nothing about this deployment goes with it.");
  expect(screen.queryByTestId("alerts-form")).toBeNull();
  cleanup();
  mount("operator", { switches: { on: true, because: null } });
  expect(screen.queryByTestId("summary-on")).toBeNull();
  expect(screen.getByTestId("alerts-off")).toBeTruthy();
  expect(screen.getByTestId("alerts-form")).toBeTruthy();
});

it("where Athena-Backend keeps them, one customer's yes needs a reason, and the summary's is given on the Permissions page", () => {
  mount("operator", { switches: { kept: "backend", mayTurnOn: true }, summary: { kept: "backend", mayTurnOn: true } });
  expect(screen.queryByTestId("summary-on")).toBeNull();
  expect(screen.getByTestId("summary-page").textContent).toContain("set on the Permissions page");
  fireEvent.click(screen.getByTestId("alerts-on"));
  expect(screen.getByTestId("ask-why").textContent).toContain("models.example.test");
  expect(screen.getByTestId("button-turn-on")).toHaveProperty("disabled", true);
});

it("an answer is drawn as text, the count is Athena's, and what it left out is said", () => {
  const alerts = {
    customer: "Northwind", from: "2026-06-01T00:00:00Z", until: "2026-06-30T00:00:00Z", severity: "any", total: 212, sent: 40,
    counts: { critical: 1, high: 0, "not rated": 0, medium: 0, low: 211, info: 0 }, host: "models.example.test", model: "m1", answers: "q",
    highest: [{ id: "f1", severity: "critical", name: "open admin at /admin", href: "/risks?client=c1&finding=f1" }], more: 0, notMentioned: ["f1"], quiet: true,
    standIns: { "address-0a1b2c3d": "10.20.30.40" },
  };
  mount("admin", { messages: [{ id: "m", sender: "ai", message: ANSWER, userId: "u", timestamp: new Date().toISOString(), alerts }] });
  const drawn = screen.getByTestId("message-m");
  expect(drawn.textContent).toContain(ANSWER.replace("address-0a1b2c3d", "10.20.30.40"));
  expect(drawn.querySelectorAll("img, script, iframe")).toHaveLength(0);
  expect(Array.from(drawn.querySelectorAll("a")).map((one) => one.getAttribute("href"))).toEqual(["/risks?client=c1&finding=f1"]);
  expect(screen.getByTestId("beside-counts").textContent).toContain("212 alerts (1 critical, 211 low). 40 of 212 were given to the assistant");
  expect(screen.getByTestId("beside-missed").textContent).toContain("The assistant did not mention these");
  expect(drawn.textContent).toContain("Athena did not check this answer.");
});
