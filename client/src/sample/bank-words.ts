/** Words made up for a demonstration. None is from a real list, and no paper named here exists. */
import type { BankWords } from "@shared/bank-words";

const NO_MEANING = "Our paper spells this out and gives no meaning.";

export const BANK_WORDS_SAMPLE: BankWords = {
  state: "on",
  whatThisIs: "A draft. These words are made up for a demonstration.",
  files: [{
    file: "sample-1.json",
    sha256: "0000000000000000000000000000000000000000000000000000000000000000",
    sector: "banking",
    version: 1,
    madeOn: "2026-01-15",
    words: [
      { term: "Cut-off time", short: null, meaning: "The hour after which a payment is booked the next day.", says: "The hour after which a payment is booked the next day.", wordsAre: "ours", sources: [] },
      { term: "Know your customer", short: "KYC", meaning: null, says: NO_MEANING, wordsAre: "ours", sources: [] },
      { term: "Settlement", short: null, meaning: "The moment money has really moved.", says: "The moment money has really moved.", wordsAre: "ours",
        sources: [{ title: "A sample paper that was read", publisher: "An example body", published: "2026-01-15", address: "https://example.org/opened", place: "Section 2" }] },
    ],
    publications: [
      {
        id: "sample-opened", title: "A sample paper that was read", publisher: "An example body", published: "2026-01-15",
        addresses: ["https://example.org/opened"], opened: true, readOn: "2026-01-16", edition: null, publisherSays: null, notHeld: [],
      },
      {
        id: "sample-unopened", title: "A sample paper not read yet", publisher: "An example body", published: "2026-01",
        addresses: ["https://example.org/unopened"], opened: false, readOn: null, edition: null, publisherSays: null, notHeld: ["Its edition.", "Everything else it says."],
      },
    ],
  }],
};
