// @vitest-environment jsdom
/**
 * The page of a bank's own words (client/src/pages/BankWords.tsx): it says on top that it is
 * our draft, says where a word has no meaning, and keeps the papers not read apart.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import BankWordsPage from "@/pages/BankWords";
import type { BankWords } from "@shared/bank-words";
import { bankWordsOf } from "../server/bank-words";
import { servedWords } from "./helpers/bank-words";

afterEach(cleanup);

function show(answer: BankWords) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, queryFn: async () => answer } } });
  return render(<QueryClientProvider client={client}><BankWordsPage /></QueryClientProvider>);
}

describe("a bank's own words", () => {
  it("is our draft, says whose words and from where, and which paper is not read", async () => {
    show(bankWordsOf(servedWords()));
    expect((await screen.findByTestId("bank-words-notice")).textContent).toContain("no publisher's definition");
    expect(screen.getAllByTestId("bank-word")[1].textContent).toContain("Our paper gives no meaning.");
    const sourced = screen.getAllByTestId("bank-word")[0];
    // Said once for all, and at the word itself only where it is somebody else's.
    expect(screen.getByTestId("whose-words").textContent).toContain('our own words unless it says "Quoted"');
    expect(sourced.textContent).not.toContain("Quoted");
    expect(sourced.querySelector("a")!.getAttribute("href")).toBe("https://example.org/guide");
    fireEvent.change(screen.getByTestId("word-search"), { target: { value: "mrm" } });
    expect(screen.getAllByTestId("bank-word")).toHaveLength(1);
    expect(screen.getByTestId("word-count").textContent).toBe("1 of 2 words");
    expect(screen.getByTestId("paper-unopened").textContent).toContain("Not read by us yet");
    expect(screen.getByTestId("paper-unopened").textContent).toContain("Its edition.");
    expect(screen.getByTestId("paper-opened").textContent).toContain("Read by us on December 30, 2026");
    const link = screen.getByTestId("paper-opened").querySelector("a")!;
    expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual(["https://example.org/opened", "_blank"]);
  });

  it("an older backend is one sentence and no list", async () => {
    show({ state: "not_shown", detail: "Not served yet." });
    expect((await screen.findByTestId("bank-words-not-shown")).textContent).toBe("Not served yet.");
    expect(screen.queryByTestId("bank-word")).toBeNull();
  });
});
