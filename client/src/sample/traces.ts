/** Made-up stores, in the shape Athena-Backend serves (GET deployments/<d>/trace-stores/). Drawn only in sample mode. */
const ASKS: Array<[string, string]> = [
  ["reads_everything", "Who can read everything in it?"],
  ["reads_and_has_not", "Who can read it and has not used it for 90 days?"],
  ["keys_shared", "Which keys are used by more than one?"],
  ["keys_old", "Which keys are older than 365 days?"],
  ["keys_without_an_end", "Which keys have no end?"],
  ["links_open_to_anybody", "Which links open without signing in?"],
  ["ai_reads_its_own_log", "Can the AI itself, or its key, read its own log?"],
  ["ai_deletes_its_own_log", "Can the AI itself, or its key, delete its own log?"],
  ["deletes_what_proves_their_own_acts", "Who can delete what shows what they did themselves?"],
  ["kept_longer_than_stated", "Is it kept longer than was stated?"],
  ["not_read_out", "Has nobody read out who can get in, or not for 90 days?"],
];
const APP = [{ kind: "service_key", id: "assistant in production (made up)" }];

const answers = (given: Record<string, object>, otherwise: object) =>
  ASKS.map(([question, asks]) => ({ question, asks, who: [], more: 0, true_for: null, reads: "not known", count: 0, not_known: 1, of: 1, all_listed: null, ...otherwise, ...given[question] }));

const listed = { true_for: "2026-12-15", not_known: 0, of: 2 };
const first = answers({
  reads_everything: { reads: "yes", count: 1, who: APP, says: "1 of 2 people, groups and service keys on the list. Whether all of them are on the list is not known." },
  ai_deletes_its_own_log: { reads: "yes", count: 1, of: 1, who: APP, says: "1 of 1 groups and service keys on the list." },
  links_open_to_anybody: { reads: "not known", not_known: 1, of: 1, says: "0 of 1 shared links on the list; of 1 it is not known." },
  kept_longer_than_stated: { reads: "yes", count: 1, of: 1, all_listed: true, true_for: null, says: "Kept: without an end. Stated: 90 days." },
  not_read_out: { reads: "no", of: 1, all_listed: true, true_for: null, says: "The list was read out on 2026-12-15, 13 days ago." },
}, { ...listed, says: "Whether all of them are on the list is not known." });
/** A list that left nothing open: every answer is yes or no. */
const full = answers({
  reads_everything: { reads: "yes", count: 5, of: 6, who: ["anna (made up)", "ben (made up)"].map((id) => ({ kind: "person", id })), more: 3, says: "5 of 6 people, groups and service keys on the list." },
  reads_and_has_not: { reads: "yes", count: 1, of: 6, who: [{ kind: "person", id: "ben (made up)" }], says: "1 of 6 people, groups and service keys on the list." },
  keys_without_an_end: { reads: "yes", count: 1, who: APP, says: "1 of 2 service keys on the list." },
}, { reads: "no", not_known: 0, of: 2, all_listed: true, true_for: "2026-12-20", says: "0 of 2 on the list." });
const second = answers({
  not_read_out: { reads: "yes", count: 1, not_known: 0, all_listed: true, says: "Nobody has read out who can get in." },
}, { says: "Nobody has read out who can get in." });

const together = ASKS.map(([question, asks], at) => {
  const each = [["help-desk", full[at]], ["support-traces", first[at]], ["order-table", second[at]]] as const;
  const named = (word: string) => each.filter(([, one]) => one.reads === word).map(([store]) => store);
  const yes = named("yes"), no = named("no"), unknown = named("not known");
  return {
    question, asks, reads: yes.length > 0 ? "yes" : unknown.length > 0 ? "not known" : "no",
    count: each.reduce((sum, [, one]) => sum + one.count, 0), not_known: each.reduce((sum, [, one]) => sum + one.not_known, 0),
    of: each.reduce((sum, [, one]) => sum + one.of, 0), yes_in: yes, not_known_in: unknown, oldest_list: "2026-12-15",
    says: `Yes for ${yes.length} of 3 stores, no for ${no.length}, not known for ${unknown.length}. Of 1 more the AI is built with, nothing was handed in.`,
  };
});

const word = { digest: `sha256:${"0".repeat(64)}`, version: 1, why: null, by: "a made-up person", at: "2026-12-16T09:00:00+00:00", says: "The customer's own list. It was not checked here." };
const notKnown = { secrets: { reads: "not known", says: "The list names no place under which found secrets are on record." } };

export const TRACE_STORES_SAMPLE = {
  questions: together,
  stores: [
    {
      store: "help-desk", because: null, answers: full, word, listed: { person: 3, group: 1, service_key: 2, link: 0 },
      said: { product: "langsmith", logs: "the help desk assistant", read_out: { on: "2026-12-20", by: "p-2", whole: { person: true, group: true, service_key: true, link: true } } },
      beside: { ...notKnown, versions: { reads: "not known", says: "It is in none of the lists of parts on record, so its version and its advisories are not known.", parts: [] } },
    },
    {
      store: "support-traces", because: null, answers: first, word, listed: { person: 1, group: 0, service_key: 1, link: 1 },
      said: { product: "langfuse", logs: "the support assistant", read_out: { on: "2026-12-15", by: "p-7", whole: { person: null, group: null, service_key: true, link: null } } },
      beside: { ...notKnown, versions: { reads: "on record", says: "This is the part that talks to the store. Its version says nothing of the store's own.", parts: [{ place: "agent host", product: "Langfuse", version: "2.0.0", version_basis: "installed", answer: "not_looked", reason: "waiting", advisories: [] }] } },
    },
    {
      store: "order-table", because: null, answers: second, word, listed: { person: 0, group: 0, service_key: 0, link: 0 },
      said: { product: "own_database", logs: "the order agent", read_out: null },
      beside: { ...notKnown, versions: { reads: "not known", says: "No part of an AI is known here by that product, so its version and its advisories are not known.", parts: [] } },
    },
  ],
  without_a_list: ["Phoenix"],
  does_not_show: [
    "It does not show that anybody did read the store, only who can.",
    "It does not show that the list is complete. Where it says that every one is on it, that is the customer's word.",
    "It does not show who is in a group. A group counts once, whoever is in it.",
    "It is true for the day the list was read out, and says nothing of what changed since.",
  ],
};
