/**
 * GET /api/since-last-visit: what is new since the reader was last here, counted from this console's own findings and
 * scans by the rules of shared/since-last-visit.ts.
 *
 * THE LAST VISIT is the newest line of the activity log under this person's account from before the present sign-in: a
 * sign-in, a sign-out, or something they did. Reading leaves no line, so who only read was last here, as far as the
 * record goes, when they signed in. What an API key of theirs did stands under their account as well. A line a retest's
 * watch wrote for them later is not a visit.
 *
 * NOTHING IS SHOWN when there is no such line, when it is not older than a day, and when the session does not say when
 * it began. When one of the records cannot be read the answer is an error and no count: a total over the clients that
 * happened to be read would be wrong and look right.
 *
 * WHO SEES WHAT: it stands behind the same guard as GET /api/findings and GET /api/tests, and counts the clients those
 * lists have a page for. It names one person at most: the owner of the most serious repair that was confirmed, by the
 * name GET /api/findings gives the same reader (`inWhoseHands`). It writes nothing, asks no other product, and no Stop reads it.
 */
import type { RequestHandler } from "express";

import { severityOf } from "./findings-summary";
import type { IStorage } from "./storage";
import type { Finding } from "@shared/schema";
import { FINDING_NEWS, endNotDated, isFindingNews, isScanNews, type FindingNews, type InWhoseHands, type OfClient, type ScanNews, type SinceLastVisit } from "@shared/since-last-visit";

export const AWAY_MS = 24 * 60 * 60 * 1000;

type Read = Pick<IStorage, "getLastVisitLine" | "getAllClients" | "getFindingsByClient" | "getAllTests" | "getAllUsers" | "getActivityLogsByEntity" | "getChecks">;

const HOUR_MS = 60 * 60 * 1000;
/** When the finding was found, or last came back: it was open from then on. */
const openFrom = (one: Finding): number => new Date(one.reopenedAt ?? one.firstSeenAt).getTime();

/**
 * In whose hands the most serious confirmed repair was: critical or high, and among equals the one open longest, that
 * has an owner with a name who is not the reader, and did not come back since.
 *
 * NULL WHEREVER IT CANNOT BE TOLD, so that nobody gets the credit of somebody else: when the last change recorded before
 * the repair was confirmed names another owner or there is none, when somebody changed anything about the finding after
 * it, when a check had closed it before in the same stretch, and when one of these records cannot be read.
 */
async function inWhoseHands(storage: Read, confirmed: Finding[], readerId: string, since: Date): Promise<InWhoseHands | null> {
  const serious = confirmed.filter((one) => ["critical", "high"].includes(severityOf(one.severity)) && !isFindingNews("back", one, since)
    && one.ownerId !== null && one.ownerId !== readerId);
  if (serious.length === 0) return null;
  try {
    const nameOf = new Map((await storage.getAllUsers()).map((one) => [one.id, one.username.trim()]));
    const repairedAt = (one: Finding) => new Date(one.fixedAt!).getTime();
    const [first] = serious.filter((one) => nameOf.get(one.ownerId!)).sort((a, b) =>
      Number(severityOf(b.severity) === "critical") - Number(severityOf(a.severity) === "critical") || (repairedAt(b) - openFrom(b)) - (repairedAt(a) - openFrom(a)));
    if (first === undefined) return null;
    const at = repairedAt(first), from = openFrom(first);
    // Newest first. Each change by a person (PATCH /api/findings/:id) holds the owner it left.
    const changes = (await storage.getActivityLogsByEntity("finding", first.id)).filter((one) => one.action === "updated");
    if (changes.length === 0 || changes[0].timestamp.getTime() >= at || (changes[0].details as { ownerId?: unknown } | null)?.ownerId !== first.ownerId) return null;
    const closedBefore = (await storage.getChecks(first.id)).filter((one) => one.verdict === "closed" && one.checkedAt.getTime() >= from).length > 1;
    if (closedBefore || !(at >= from)) return null;
    return { title: first.message?.trim() || first.type.replace(/[_-]+/g, " "), name: nameOf.get(first.ownerId!)!, openHours: Math.floor((at - from) / HOUR_MS) };
  } catch (cause) {
    console.error("[since-last-visit] in whose hands a repair was could not be read, so nobody is named:", cause instanceof Error ? cause.message : String(cause));
    return null;
  }
}

export async function sinceLastVisit(storage: Read, userId: string | undefined, signedInAt: number | undefined): Promise<SinceLastVisit> {
  if (userId === undefined || signedInAt === undefined) return { show: false };
  const last = await storage.getLastVisitLine(userId, new Date(signedInAt));
  if (last === undefined || signedInAt - last.timestamp.getTime() <= AWAY_MS) return { show: false };
  const since = last.timestamp;

  const [clients, tests] = await Promise.all([storage.getAllClients(), storage.getAllTests()]);
  const perClient = await Promise.all(clients.map(async (client) => ({ client, rows: await storage.getFindingsByClient(client.id) })));
  const of = (which: FindingNews): OfClient[] => perClient
    .map(({ client, rows }) => ({ clientId: client.id, clientName: client.name, count: rows.filter((one) => isFindingNews(which, one, since)).length }))
    .filter((one) => one.count > 0)
    .sort((a, b) => b.count - a.count || a.clientName.localeCompare(b.clientName));
  const severities = perClient.flatMap(({ rows }) => rows.filter((one) => isFindingNews("new", one, since)).map((one) => severityOf(one.severity)));
  const rated = (severity: string) => severities.filter((one) => one === severity).length;
  const scans = (which: ScanNews) => tests.filter((one) => isScanNews(which, one, since)).length;
  return {
    show: true,
    since: since.toISOString(),
    findings: Object.fromEntries(FINDING_NEWS.map((which) => [which, of(which)])) as Record<FindingNews, OfClient[]>,
    newBySeverity: { critical: rated("critical"), high: rated("high"), unrated: rated("unrated") },
    scans: { ended: scans("ended"), amiss: scans("amiss"), unknown: scans("unknown"), notDated: tests.filter((one) => endNotDated(one, since)).length },
    hands: await inWhoseHands(storage, perClient.flatMap(({ rows }) => rows.filter((one) => isFindingNews("confirmed", one, since))), userId, since),
  };
}

export const sinceLastVisitHandler = (storage: Read): RequestHandler => async (req, res) => {
  try {
    res.json(await sinceLastVisit(storage, req.session?.userId, req.session?.signedInAt));
  } catch (cause) {
    console.error("[since-last-visit] a record could not be read, so nothing is counted:", cause instanceof Error ? cause.message : String(cause));
    res.status(500).json({ message: "What is new since your last visit could not be read." });
  }
};
