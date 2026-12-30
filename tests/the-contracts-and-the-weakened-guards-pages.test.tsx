// @vitest-environment jsdom
/**
 * The pages of the customers' contracts and of the weakened guards: who made a change has no button for it, nobody is told
 * that a message goes out, a taking back is one press and says that it stops nothing, and an older backend is said.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

import { queryClient } from "@/lib/queryClient";
import CustomerContracts from "@/pages/CustomerContracts";
import WeakenedGuards, { WeakenedOnTheFirstPage } from "@/pages/WeakenedGuards";
import { CONTRACTS_SAMPLE, WEAKENED_SAMPLE } from "@/sample/contracts";

let served: unknown, answer: { status: number; body: unknown };
let sent: { url: string; body: unknown }[] = [];
beforeEach(() => {
  sent = [];
  queryClient.clear();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return new Response(JSON.stringify(url.includes("/api/tests") ? [] : served), { status: 200 });
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const show = (what: JSX.Element) => render(<QueryClientProvider client={queryClient}>{what}</QueryClientProvider>);

describe("the weakened guards", () => {
  const [one] = WEAKENED_SAMPLE.waiting;

  it("are closed by somebody else, and whoever did it has no button", async () => {
    served = { ...WEAKENED_SAMPLE, waiting: [one, { ...one, id: "mine:1", yours: true }], not_told: [{ said: "The kill switch was let go", detail: "", at: one.at, by: "admin-1" }] };
    answer = { status: 200, body: { ...WEAKENED_SAMPLE, waiting: [] } };
    show(<WeakenedGuards />);
    expect((await screen.findByTestId("weakened-intro")).textContent).toContain("Nobody is sent a message");
    expect(screen.queryByTestId("seen-mine:1")).toBeNull();
    expect(screen.getByTestId("weakened-not-told").textContent).toContain("The kill switch was let go");
    fireEvent.click(screen.getByTestId(`seen-${one.id}`));
    await screen.findByTestId("weakened-none");
    expect(sent[0].body).toEqual({ id: one.id });
  });

  it("stand on the first page with their days, and nothing stands there for none", async () => {
    served = WEAKENED_SAMPLE;
    show(<WeakenedOnTheFirstPage />);
    expect((await screen.findByTestId("overview-weakened")).textContent).toContain("1 weakened guard waits for a second person. “Email the report” was turned on for every scan, for 3 days.");
    cleanup();
    queryClient.setQueryData(["/api/assurance/weakened-guards"], { ...WEAKENED_SAMPLE, waiting: [] });
    show(<WeakenedOnTheFirstPage />);
    expect(screen.queryByTestId("overview-weakened")).toBeNull();
  });
});

describe("the customers' contracts", () => {
  it("say what is allowed, and a taking back is one press that names what still runs", async () => {
    const page = { ...CONTRACTS_SAMPLE, words: { boxes: { no_mark: "Send requests without our mark" }, ways: { by_call: "By phone" } }, you: { may_enter: true, may_take_back: true } };
    served = { served: true, ...page };
    answer = { status: 200, body: { taken_back: { uuid: "u", digest: "sha256:0", customer: "northwind", everything: true, boxes: [], operations: [], hosts: [], way: "Not noted", words: "", signed: false, at: "2026-12-30T10:00:00Z", by: "admin-1" }, still_running: [{ uuid: "s", target: "https://shop.northwind.example/" }], page } };
    show(<CustomerContracts />);
    expect((await screen.findByTestId("box-wrong_passwords")).textContent).toContain("Yes");
    const press = screen.getByTestId("take-back-now");
    expect(press).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByTestId("take-back-customer"), { target: { value: "northwind" } });
    fireEvent.click(screen.getByTestId("take-back-everything"));
    fireEvent.click(screen.getByTestId("take-back-also-stop"));
    fireEvent.click(press);
    await waitFor(() => expect(screen.getByTestId("taken-back-now").textContent).toContain("https://shop.northwind.example/"));
    expect(screen.getByTestId("taken-back-now").textContent).toContain("Stop them");
    expect(sent).toEqual([{ url: expect.stringContaining("/api/assurance/contracts/take-back"), body: { customer: "northwind", everything: true } }]);
  });

  it("say plainly that an older backend keeps none", async () => {
    served = { served: false };
    show(<CustomerContracts />);
    expect((await screen.findByTestId("contracts-not-served")).textContent).toContain("It comes with a newer version");
  });
});
