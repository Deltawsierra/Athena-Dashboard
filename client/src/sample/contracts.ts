/** The register of contracts and the weakened guards in sample mode: made up, in the shapes Athena-Backend serves. */
import type { ContractsPage } from "@shared/customer-contracts";
import type { WeakenedAnswer } from "@shared/weakened-guards";

const box = (id: string, title: string, now: string, given = now !== "No") => ({ id, title, given, now, agreed: now, taken_back_at: null });

export const CONTRACTS_SAMPLE: ContractsPage = {
  contracts: [{
    uuid: "00000000-0000-4000-8000-00000000c001", digest: `sha256:${"1a".repeat(32)}`, customer: "northwind", state: "in_force", says: "In force",
    from: "2026-10-01T00:00:00Z", until: "2027-09-30T00:00:00Z", hosts: ["shop.northwind.example", "*.api.northwind.example"], added: [], hosts_taken_back: [],
    operations: { athena: ["pentest"] }, operations_taken_back: [],
    boxes: [
      box("wrong_passwords", "Try wrong passwords", "Yes"), box("no_mark", "Send requests without our mark", "No"), box("real_tools", "Name the agent's real tools", "No"),
      box("own_secrets", "Use the customer's own instructions and secrets", "No"), box("learning", "Learn from what the tests show", "Patterns only, nothing of the customer's own content"),
    ],
    contract: { digest: `sha256:${"2b".repeat(32)}`, signed_on: "2026-09-24", signed_by: "The managing director" },
    proof: "Two of our people vouch for it with their own keys", read_by: "reader-1", checked_by: "checker-1", urgent_contact: "security desk",
    recorded: { at: "2026-09-25T09:00:00Z", by: "admin-1" },
  }],
  taken_back: [], cannot: null, words: { boxes: {}, ways: {} }, you: { may_enter: false, may_take_back: false },
};

export const WEAKENED_SAMPLE: Extract<WeakenedAnswer, { served: true }> = {
  served: true, not_told: [], over: [], over_in_all: 0, began: "2026-12-01T00:00:00Z",
  waiting: [{
    id: "sample:1", said: "“Email the report” was turned on for every scan", detail: "", why: "The customer asked for it", at: "2026-12-20T10:00:00Z", days: 3,
    by: ["admin-1"], by_said: "", page: "/permissions", needs: 1, yours: false, seen: [], seen_by_you: false, put_back: null,
  }],
};
