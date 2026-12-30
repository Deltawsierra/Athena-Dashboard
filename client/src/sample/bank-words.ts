/** Words made up for a demonstration. None is from a real list, and no paper named here exists. */
import type { BankWords } from "@shared/bank-words";

const NO_MEANING = "Our paper spells this out and gives no meaning.";

export const BANK_WORDS_SAMPLE: BankWords = {
  state: "on",
  whatThisIs: "A draft. These words are made up for a demonstration.",
  wordsAre: ["ours"],
  files: [{
    file: "sample-1.json",
    sha256: "0000000000000000000000000000000000000000000000000000000000000000",
    sector: "banking",
    version: 1,
    madeOn: "2026-01-15",
    words: [
      { term: "Cut-off time", short: null, meaning: "The hour after which a payment is booked the next day.", says: "The hour after which a payment is booked the next day." },
      { term: "Know your customer", short: "KYC", meaning: null, says: NO_MEANING },
      { term: "Settlement", short: null, meaning: "The moment money has really moved.", says: "The moment money has really moved." },
    ],
    publications: [
      {
        id: "sample-opened", title: "A sample paper that was opened", publisher: "An example body", published: "2026-01-15",
        addresses: ["https://example.org/opened"], opened: true, notHeld: [],
      },
      {
        id: "sample-unopened", title: "A sample paper that nobody opened", publisher: "An example body", published: "2026-01",
        addresses: ["https://example.org/unopened"], opened: false, notHeld: ["Its edition.", "Everything else it says."],
      },
    ],
  }],
};
