/**
 * A bank's own words in the console's shape: each word of the trade with the meaning our
 * paper gives it, and the trade's publications with what nobody opened.
 *
 * The shared core holds them and Athena-Backend serves them (assurance/words_api.py). The
 * console draws them and adds nothing: no meaning is filled in, and no word is said to be
 * a publisher's.
 */

/** The words, or one plain sentence for why none is shown. */
export type BankWords = { state: "not_shown"; detail: string } | { state: "on"; whatThisIs: string; files: WordFile[] };

/** Where something beside a meaning was read. `published` is null where the source gives no day. */
export interface Source { title: string; publisher: string; published: string | null; address: string; place: string }

export interface BankWord {
  term: string;
  short: string | null;
  meaning: string | null;
  says: string;
  /** Whose words the meaning is in. */
  wordsAre: "ours" | "quoted";
  sources: Source[];
}

export interface Publication {
  id: string;
  title: string;
  publisher: string;
  published: string;
  addresses: string[];
  /** False where the file only names the paper: we have not read it. */
  opened: boolean;
  /** The day it was read, where the file says. */
  readOn: string | null;
  edition: string | null;
  /** What the publisher says of the paper's own standing. */
  publisherSays: string | null;
  notHeld: string[];
}

export interface WordFile {
  file: string;
  sha256: string;
  sector: string;
  version: number;
  madeOn: string;
  words: BankWord[];
  publications: Publication[];
}
