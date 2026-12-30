/**
 * Whether a retest may be sent: what Athena-Backend asks of a scan's launch, asked of a retest
 * before it goes to the engine (server/routes.ts POST /api/tests/:testId/retest).
 *
 * A retest sends real requests to a customer's system. The client's engagement at
 * Athena-Backend is the record of what the customer authorised, so it is read, now and as the
 * signed-in person: it is running, its testing window is open, and its scope names every host
 * the retest goes to (athena-backend pentest/views.py authorise_target). Anything else -- none
 * linked, one not shown to this person, no answer, an answer that cannot be read -- is a
 * refusal: nothing is sent, and the sentence says which it was and what to do. A retest that is
 * authorised goes under that engagement's own number, as a scan's launch does, so one call at the
 * engine stops both.
 *
 * NEVER WIDER THAN THE BACKEND. The engagement's answer carries its status, its window's two
 * ends and its hosts, and no word of its own on "open now" or "covers this host". So the two are
 * read off those fields in the narrowest way: both ends are there and now is between them, and
 * the host itself is on the list. The backend lets an entry cover its subdomains too, by a rule
 * of its own (Engagement.covers) that is not written here a second time: such a host is refused
 * until it is named, which a scan's launch from here does.
 *
 * SAFETY: only a retest waits for this read, for `readMs` at most. No stop asks it, waits for it
 * or shares anything with it; the route asks after the kill switch again once it is done.
 */
import * as backendScans from "./backend-scans";
import { ControlPlaneRefused, ControlPlaneSignInRequired } from "./control-plane";
import { ReadTooLate, readWithin } from "./read-deadline";
import { gateOf, setOfRetest } from "./scan-permissions";

/** Why a retest is not sent, as the page is answered. */
export interface RetestRefusal {
  status: number;
  body: { error: string; reason: string; backendStatus?: number; code?: string; renewTestingWindow?: true };
}

/** What the question comes to: a refusal, or the reference the retest is sent to the engine under. */
export type RetestAnswerOfAuthority = { refused: RetestRefusal } | { engagementRef: string };

/** A host as it is compared: its case and a closing dot aside. */
const named = (host: string) => host.trim().toLowerCase().replace(/\.$/, "");

const refusal = (status: number, reason: string, why: string, act: string, more: Partial<RetestRefusal["body"]> = {}): { refused: RetestRefusal } =>
  ({ refused: { status, body: { error: `Not started: ${why}. Nothing was sent. ${act}`, reason, ...more } } });

const unread = (why: string): { refused: RetestRefusal } =>
  refusal(503, "backend_unavailable", `whether this testing is authorised could not be read from Athena-Backend (${why.replace(/\.$/, "")})`, "Retest it again once it answers.");

async function ask(client: { name: string; backendEngagementId: number | null }, hosts: string[], testType: string): Promise<RetestAnswerOfAuthority> {
  if (client.backendEngagementId === null) {
    return refusal(409, "engagement_not_linked", `${client.name} is linked to no engagement at Athena-Backend, so nothing there authorises testing its systems`,
      "Start a scan of this client first: that makes its engagement.");
  }
  const at = client.backendEngagementId, it = `ngagement #${at}`;
  let engagement: backendScans.BackendEngagement;
  try {
    engagement = await readWithin(retestAuthority.readMs, () => backendScans.getEngagement(at));
  } catch (cause) {
    if (cause instanceof ReadTooLate) return unread(`no answer came in ${cause.ms / 1000} s`);
    if (cause instanceof ControlPlaneSignInRequired) {
      return refusal(503, cause.code, `whether this testing is authorised is read from Athena-Backend with your sign-in there (${cause.message.replace(/\.$/, "")})`,
        "Sign in to Athena-Backend again, then retest it.", { code: cause.code });
    }
    if (cause instanceof ControlPlaneRefused) {
      return refusal(cause.status, "backend_refused", `Athena-Backend does not show you e${it}, so whether it authorises this testing is not known here (${cause.message.replace(/\.$/, "")})`,
        "Ask whoever holds that engagement, or an administrator there.", { backendStatus: cause.status });
    }
    // Any other answer that is no engagement: not reached, a failure there, or nothing this console can read.
    if (cause instanceof Error) return unread(cause.message);
    throw cause;
  }
  const [start, end] = [engagement.testingWindowStart, engagement.testingWindowEnd];
  if (engagement.id !== at) return unread("it answered with another engagement");
  if (engagement.status === "") return unread("it did not say whether the engagement is running");
  if (engagement.status !== "running") {
    return refusal(409, "engagement_not_running", `E${it} is ${engagement.status} at Athena-Backend, so testing is not authorised`, "Set it to running there first.");
  }
  const outside = (why: string) => refusal(409, "outside_testing_window", why, "Renew the testing window in the client's settings.", { renewTestingWindow: true });
  if (start === null || end === null) return outside(`E${it} has no testing window, so no time is authorised`);
  const [from, to, now] = [Date.parse(start), Date.parse(end), Date.now()];
  if (Number.isNaN(from) || Number.isNaN(to)) return unread("its testing window is no time this console can read");
  if (now < from || now > to) return outside(`the testing window of e${it} is not open now (it runs from ${start} to ${end})`);
  const scope = new Set(engagement.scopeHosts.map(named));
  // One label names no host the backend authorises, on the list or not.
  const beyond = Array.from(new Set(hosts.map(named))).filter((host) => !scope.has(host) || !host.includes("."));
  if (beyond.length > 0) {
    const [is, them] = beyond.length === 1 ? ["is", "it"] : ["are", "them"];
    return refusal(409, "host_not_in_scope", `${beyond.join(", ")} ${is} not named in the scope of e${it} at Athena-Backend`, `Start a scan of ${them} first, or add ${them} to the scope there.`);
  }
  // Whether this kind of testing may start at all: the permission a scan's launch is asked there.
  const kind = await gateOf(testType, null, true);
  if (!kind.goes) return { refused: { status: kind.status, body: kind.body } };
  // As Athena-Backend names it to the engine when it launches a scan (pentest/views.py, str(engagement.pk)):
  // the engine stops the runs of one engagement by this text, so a scan's and a retest's are the same.
  return { engagementRef: String(at) };
}

/**
 * The question, how long its read may take, headers and body together, and what the retest may do, signed there right before it
 * goes (`permit`). One object, so that a test can shorten or answer it.
 */
export const retestAuthority = { readMs: 5_000, ask, permit: setOfRetest };
