/** What Athena-Backend serves of a trade's words, made up for a test. */
const paper = (id: string, read_as: string, not_held: string[]) => ({
  id, title: `Paper ${id}`, publisher: "An example body", published: "2026-03", addresses: [`https://example.org/${id}`], read_as, not_held,
});

export function servedWords() {
  return {
    what_this_is: "A draft. These are our own working words.",
    words_are: ["ours"],
    files: [{
      file: "banking-1.json", sha256: "ab".repeat(32), sector: "banking", version: 1, made_on: "2026-12-25",
      words: [
        { term: "Fourth party", short: null, meaning: "A supplier's own dependency.", says: "A supplier's own dependency." },
        { term: "Model risk management", short: "MRM", meaning: null, says: "Our paper gives none." },
      ],
      publications: [paper("unopened", "named_in_our_paper", ["Its edition."]), paper("opened", "page", [])],
    }],
  };
}
