/**
 * The Stops that go with "everything taken back": the ordinary Stop of each of the customer's running tests, on the
 * route a person's press takes (POST /api/scans/:testId/abort), so with the same record and sent again by this console's
 * server where nobody answers.
 *
 * SAFETY. No Stop waits for the taking back. They go when its answer is in, whatever it says, and after
 * STOPS_GO_WITHIN.ms where it is not. Each goes by itself: one that hangs or fails holds up no other. Which tests run is
 * known from the backend's answer, and without one from what this page has in hand. A test nobody could name here is
 * never said to be stopped.
 */
import { apiFetch, queryClient } from "@/lib/queryClient";
import { failsafeOnly, unfinishedRunOf } from "@/lib/engineRuns";
import { readStopAnswer } from "@/lib/stopAnswer";
import type { CustomerContract, TakenAnswer } from "@shared/customer-contracts";
import { backendScanIdOf } from "@shared/engine-record";
import type { Test } from "@shared/schema";

/** How long the answer to the taking back may take before the Stops go without it. Tests shorten it. */
export const STOPS_GO_WITHIN = { ms: 3_000 };

export type Became = "asked" | "stopped" | "owed" | "not_known";
/** One test, and what became of its Stop. `id` is this console's own of the test, null where it has none of it. */
export interface StopRow { key: string; id: string | null; target: string; became: Became; says: string }

const targetOf = (test: Test): string => {
  const target = (test.findings as { target?: unknown } | null)?.target;
  return typeof target === "string" ? target : "a test with no address on record";
};
const mayRun = (test: Test) => unfinishedRunOf(test) !== null || failsafeOnly(test);

/** Whether a contract's list names the host of `target`: a name names itself, "*.name" what is under it. */
export function namesHost(hosts: string[], target: string): boolean {
  let host: string;
  try { host = new URL(target).hostname.toLowerCase().replace(/\.$/, ""); } catch { return false; }
  return hosts.some((one) => (one.startsWith("*.") ? host.endsWith(one.slice(1)) : host === one));
}

const row = (test: Test): StopRow => ({ key: backendScanIdOf(test.findings) ?? test.id, id: test.id, target: targetOf(test), became: "asked", says: "The Stop is sent. Nobody has answered yet." });

/** What runs against the customer's systems as far as this page knows by itself; null where it cannot know. */
export function runningAsInHand(customer: string, contracts: CustomerContract[], tests: Test[] | undefined): StopRow[] | null {
  const of = contracts.filter((one) => one.customer.toLowerCase() === customer.trim().toLowerCase());
  if (tests === undefined || of.length === 0) return null;
  const hosts = of.flatMap((one) => [...one.hosts, ...one.added.flatMap((more) => more.hosts)]);
  return tests.filter((test) => mayRun(test) && namesHost(hosts, targetOf(test))).map(row);
}

/** The tests the backend named, each with this console's own id of it. The list is read again only for one not in hand. */
export async function namedByTheAnswer(running: NonNullable<TakenAnswer["still_running"]>, onKnown: (rows: StopRow[]) => void): Promise<void> {
  const find = (tests: Test[] | undefined) => (uuid: string) => tests?.find((one) => backendScanIdOf(one.findings) === uuid);
  const held = find(queryClient.getQueryData<Test[]>(["/api/tests"]));
  const missing = running.filter((one) => held(one.uuid) === undefined);
  onKnown(running.flatMap((one) => { const test = held(one.uuid); return test === undefined ? [] : [{ ...row(test), target: one.target }]; }));
  if (missing.length === 0) return;
  let read: Test[] | undefined;
  try { read = await queryClient.fetchQuery<Test[]>({ queryKey: ["/api/tests"], staleTime: 0, retry: false }); } catch { read = undefined; }
  const now = find(read);
  onKnown(missing.map((one) => {
    const test = now(one.uuid);
    return test !== undefined ? { ...row(test), target: one.target }
      : { key: one.uuid, id: null, target: one.target, became: "not_known", says: "This console does not have this test, so it sent no Stop for it." };
  }));
}

/** Press one Stop, as a person does on the test. Never throws. */
export async function pressStop(testId: string): Promise<Pick<StopRow, "became" | "says">> {
  try {
    const answer = await apiFetch("POST", `/api/scans/${testId}/abort`, undefined);
    const body = (await answer.json().catch(() => null)) as Record<string, unknown> | null;
    const again = body?.sentAgain === true;
    if (answer.ok) {
      const read = readStopAnswer(body, "this test");
      const became = again || read.engine === "not-in-force" ? "owed" : read.engine === "accepted" || read.engine === "already-finished" ? "stopped" : "not_known";
      return { became, says: read.sentence };
    }
    const why = typeof body?.error === "string" ? body.error : `This console's server answered ${answer.status}`;
    return { became: again ? "owed" : "not_known", says: again || why.endsWith(".") ? why : `${why}.` };
  } catch (cause) {
    return { became: "not_known", says: `This console's server did not answer the Stop (${cause instanceof Error ? cause.message : String(cause)}).` };
  }
}
