/**
 * What this console holds of one client, what deleting the client takes, and what stays:
 * counted by the store, and said in the same words before (client/src/pages/DeletionManagement.tsx),
 * after, and in the answer of the delete (server/routes.ts DELETE /api/clients/:id).
 */

/** Rows that go with a client, by kind. */
export interface ClientHoldings {
  findings: number;
  /** One for each run that looked for a finding, and whether it saw it. */
  sightings: number;
  /** The verdict of each retest. */
  checks: number;
  /** The run of each retest, watched until it ended. */
  retests: number;
  tests: number;
  /** What Athena-Backend recorded of a scan, as read from it. */
  collections: number;
  sites: number;
  documents: number;
}

/** GET /api/clients/:id/holdings. */
export interface ClientHoldingsAnswer {
  goes: ClientHoldings;
  /** Lines of the activity log about the client and what goes with it. They stay. */
  activityLines: number;
  backendEngagementId: number | null;
  /** Its scans and retests that may still be running: nothing is deleted until each has ended. */
  running: { scans: number; retests: number };
}

/** What a delete answers it did. */
export interface ClientRemoved {
  success: true;
  removed: ClientHoldings;
  activityLines: number;
  backendEngagementId: number | null;
  /** The delete is done and its line in the activity log could not be written. */
  notRecorded?: true;
  /** The stops of its runs that nobody has answered, in words: they go on being sent. */
  stillOwed?: string;
}

/** Rows whose client, finding or test is no longer on record: left by deletes that did not take them. */
export type LeftBehind = Pick<ClientHoldings, "findings" | "sightings" | "checks" | "retests" | "collections">;

const KINDS: ReadonlyArray<[keyof ClientHoldings, one: string, many: string]> = [
  ["findings", "finding", "findings"],
  ["sightings", "record of a run that looked for a finding", "records of runs that looked for a finding"],
  ["checks", "retest verdict", "retest verdicts"],
  ["retests", "record of a retest's run", "records of retests' runs"],
  ["tests", "scan or test", "scans and tests"],
  ["collections", "copy of a scan's record at Athena-Backend", "copies of scans' records at Athena-Backend"],
  ["sites", "site", "sites"],
  ["documents", "document", "documents"],
];

/** Each kind there is any of, with its count: "12 findings". */
export function countsOf(rows: Partial<ClientHoldings>): string[] {
  return KINDS.flatMap(([kind, one, many]) => {
    const n = rows[kind] ?? 0;
    return n === 0 ? [] : [`${n} ${n === 1 ? one : many}`];
  });
}

export const totalOf = (rows: Partial<ClientHoldings>): number => KINDS.reduce((sum, [kind]) => sum + (rows[kind] ?? 0), 0);

/** What a client's delete leaves, and why. Nothing is promised of a store this console does not write. */
export function staysOf({ activityLines, backendEngagementId }: Pick<ClientHoldingsAnswer, "activityLines" | "backendEngagementId">): Array<[what: string, why: string]> {
  return [
    [`${activityLines === 0 ? "The activity log" : `${activityLines} ${activityLines === 1 ? "line" : "lines"} of the activity log`}`,
      "It shows who did what and when, each Stop among it, with the names and addresses it was written with."],
    ["Every stop in force, and every one still owed", "They belong to a deployment, not to a client, and go on being sent."],
    ...(backendEngagementId === null ? [] : [[`Engagement ${backendEngagementId} at Athena-Backend`,
      "It is marked completed, which ends what it allowed, and is not deleted: it shows what was allowed."] as [string, string]]),
    ["The records of Athena-Backend, the scan engine and Achilles", "They keep their own of each scan, finding and report. This console asks none of them to remove any."],
    ["Copies of this console's database, such as a backup", "This console does not know of them."],
  ];
}
