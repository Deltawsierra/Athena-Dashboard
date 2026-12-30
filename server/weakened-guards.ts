/**
 * Guards somebody weakened, until a second person has looked (athena-backend assurance/weakened/api.py), as the signed-in
 * person:
 *
 *   GET  /api/assurance/weakened-guards/        what waits, and the last that is over
 *   POST /api/assurance/weakened-guards/seen/   "I have seen this": Athena-Backend refuses it to whoever made the change
 *   POST /api/assurance/weakened-guards/        what a person did from here to a guard Athena-Backend does not hold itself
 *
 * WRITTEN AFTER, NEVER BEFORE. `noteWeakened` looks at a request once it has been answered with success, so no change
 * waits for the list, is refused by it or is slower for it: not a resume, and not a step down. What Athena-Backend did not
 * take is kept in this server's memory, shown on the page as not on the list yet, and sent again when the person who did
 * it opens the page. A restart forgets it; the audit log has the change itself.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Engaging the kill switch passes by unread.
 */
import { randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { z } from "zod";
import { WEAKENED_HERE, weakenedPageSchema, type NotTold, type WeakenedAct, type WeakenedAnswer } from "@shared/weakened-guards";
import { actor } from "./auth";
import { runAsPerson } from "./person-credential";
import { Refused, sent } from "./permissions-relay";
import { answered } from "./scan-permissions";
import { storage } from "./storage-unified";

const LIST = "/api/assurance/weakened-guards/";
const MOST_KEPT = 500;

interface Change { act: WeakenedAct; subject?: string; detail?: string }
interface Kept extends Required<Change> { change: string; at: string; userId: string | null; by: string }
let notTold: Kept[] = [];
/** For a test. */
export const forgetNotTold = () => { notTold = []; };

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const classifier = async (req: Request) => (await storage.getClassifier(req.params.id))?.name ?? "";

/** What each request does to a guard, by its body; null where it weakens none and puts none back. */
const WATCHED: Record<string, { does: (req: Request) => Change | null; names?: (req: Request) => Promise<string> }> = {
  "PATCH /api/ai-control": { does: (req) => (req.body?.killSwitchEnabled === false ? { act: "kill_switch_let_go" } : null) },
  "POST /api/engine/alert-policy": { does: (req) => ({ act: "alert_table_changed", subject: text(req.body?.kind), detail: text(req.body?.because) }) },
  "POST /api/engine/alert-policy/leave": { does: (req) => ({ act: "alert_table_left", detail: text(req.body?.because) }) },
  "POST /api/engine/acting-alone/down": { does: (req) => ({ act: "acting_alone_down", subject: text(req.body?.kind) }) },
  "POST /api/engine/acting-alone/leave": { does: (req) => ({ act: "acting_alone_left", detail: text(req.body?.because) }) },
  "POST /api/engine/acting-alone/risk": { does: (req) => ({ act: "acting_alone_risk", subject: text(req.body?.kind), detail: text(req.body?.remains) }) },
  "POST /api/engine/acting-alone/numbers": { does: (req) => ({ act: "acting_alone_numbers", subject: text(req.body?.kind), detail: text(req.body?.because) }) },
  "POST /api/engine/known-assistants": { does: (req) => ({ act: "assistant_known", subject: text(req.body?.name), detail: text(req.body?.name) }) },
  "POST /api/engine/known-assistants/remove": { does: (req) => ({ act: "assistant_unknown", subject: text(req.body?.name), detail: text(req.body?.name) }) },
  "PATCH /api/classifiers/:id": {
    does: (req) => (req.body?.status === undefined ? null : { act: req.body.status === "active" ? "detector_on" : "detector_off", subject: req.params.id }),
    names: classifier,
  },
  "DELETE /api/classifiers/:id": { does: (req) => ({ act: "detector_removed", subject: req.params.id }), names: classifier },
  "POST /api/users": { does: (req) => (req.body?.role === "admin" ? { act: "approver_added", subject: text(req.body?.username), detail: text(req.body?.username) } : null) },
  "PATCH /api/users/:id": {
    does: (req) => (req.body?.role === undefined ? null : { act: req.body.role === "admin" ? "approver_added" : "approver_removed", subject: req.params.id }),
    names: async (req) => (await storage.getUser(req.params.id))?.username ?? "",
  },
  "POST /api/emergency-accounts": { does: (req) => ({ act: "approver_added", subject: text(req.body?.holder), detail: `An emergency account for ${text(req.body?.holder)}` }) },
};
/** Every route watched, as [method, path]: server/routes.ts puts `noteWeakened` before each. */
export const WATCHED_ROUTES = Object.keys(WATCHED).map((one) => one.split(" ") as [string, string]);

async function tell(one: Kept): Promise<void> {
  try {
    await sent(LIST, z.object({ stored: z.literal(true) }), { change: one.change, act: one.act, subject: one.subject.slice(0, 80), detail: one.detail.slice(0, 300), at: one.at }, "POST");
    notTold = notTold.filter((other) => other !== one);
  } catch (cause) {
    console.warn(`[weakened guards] ${one.act} is not on Athena-Backend's list yet: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
}

/** Put before a route that can weaken a guard: it lets the request through at once and looks at it when it was answered. */
export const noteWeakened = (method: string, path: string): RequestHandler => (req, res, next) => {
  const watched = WATCHED[`${method} ${path}`], session = req.session?.userId ? req.sessionID : null;
  // A name is asked for now, beside the change: once something is removed it has none.
  const named = watched.names === undefined || watched.does(req) === null ? null : watched.names(req).catch(() => "");
  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode > 299) return;
    const change = watched.does(req);
    if (change === null) return;
    const { userId } = actor(req);
    void (async () => {
      const kept: Kept = { subject: "", detail: named === null ? "" : await named, ...change, change: randomUUID(), at: new Date().toISOString(), userId, by: req.currentUser?.username ?? "" };
      if (kept.by === "" && userId !== null) kept.by = await storage.getUser(userId).then((one) => one?.username ?? "", () => "");
      notTold = [...notTold, kept].slice(-MOST_KEPT);
      await runAsPerson(session, () => tell(kept));
    })().catch((cause: unknown) => console.error("[weakened guards] a change could not be noted:", cause));
  });
  next();
};

const shown = (one: Kept): NotTold => ({ said: WEAKENED_HERE[one.act], detail: one.detail, at: one.at, by: one.by });
async function page(): Promise<WeakenedAnswer> {
  const read = await sent(LIST, weakenedPageSchema);
  return { served: true, ...read, not_told: notTold.map(shown) };
}

export const weakenedHandler = answered(async (req) => {
  const { userId } = actor(req);
  // What this person did and the backend did not take: only they can tell it, as themselves.
  for (const one of notTold.filter((each) => each.userId !== null && each.userId === userId)) await tell(one);
  return page();
});
export const seenHandler = answered(async (req) => {
  const read = z.object({ id: z.string().min(1).max(80) }).strict().safeParse(req.body);
  if (!read.success) throw new Refused(400, "malformed", "Name one entry of the list.");
  await sent(`${LIST}seen/`, weakenedPageSchema, read.data, "POST");
  return page();
}, true);
