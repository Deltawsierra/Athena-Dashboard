/**
 * The dashboard's way to what a scan may do (athena-backend assurance/scan_permissions/api.py), as the signed-in person:
 *
 *   GET /api/assurance/scan-permissions/                         the defaults, and which scans and systems differ
 *   GET /api/assurance/scan-permissions/history/                 every change
 *   PUT /api/assurance/scan-permissions/defaults/<id>/           the next default
 *   GET /api/assurance/scan-permissions/scans/<uuid>/            the panel of one scan
 *   PUT /api/assurance/scan-permissions/scans/<uuid>/<id>/       its own setting
 *   PUT /api/assurance/scan-permissions/systems/<uuid>/<id>/     a system's own setting
 *   PUT /api/assurance/scan-permissions/customers/<uuid>/<id>/   a customer's own setting of what the assistant may read
 *
 * ATHENA-BACKEND DECIDES who may change what, by the person's own account there, and asks each permission again at the
 * moment of use. Nothing is decided here but one thing: a retest goes from this console straight to the engine, so its
 * kind is asked here before it goes (`gateOf`), and Athena-Backend signs what it may do (`setOfRetest`). A retest that
 * cannot be asked about is not sent.
 *
 * WHAT THE ENGINE HOLDS of a running scan is read from the engine beside the panel (`withTheEngine`): only it can say
 * since when an off is in force. Where it does not answer in two seconds the panel says so and shows the rest.
 *
 * THE OLD SWITCHES. The AI Control page switched the two kinds of start, in this console's own store. Until a default
 * is stored at the backend, an old switch that is off still holds its kind off, and is shown so. The first change on
 * the page stores the old off there first, so that the history says it, and from then on the backend's row counts alone.
 *
 * THE ASSISTANT'S TWO are among them. A yes to one is for the endpoint and model the page showed, which only this console
 * knows, so server/assistant-kept.ts puts its own yes and no beside the backend's.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. No file a stop goes through imports this one.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import { AI_SYSTEMS, DEFAULT_ACTIVE_SYSTEMS, systemOfScan } from "@shared/ai-systems";
import { SIGN_IN_PERMISSION, START_PERMISSION, engineHoldsSchema, historySchema, pageSchema, panelSchema, type PageAnswer, type ScanPanel } from "@shared/scan-permissions";
import * as assistant from "./assistant";
import * as engine from "./engine";
import { changeKept, ownName, sayYes, takeOver, withOwn } from "./assistant-kept";
import { ASSISTANT_SWITCHES, sentenceOf } from "./assistant-switches";
import { UUID } from "./assurance-records";
import { actor, asyncHandler } from "./auth";
import { ControlPlaneSignInRequired, ControlPlaneUnanswered, ControlPlaneUnavailable, isConfigured } from "./control-plane";
import { NotServed, ROOT, Refused, sent } from "./permissions-relay";
import { storage } from "./storage-unified";

const HISTORY = "/api/assurance/scan-permissions/history/";
const MOVED = "As it was switched on the AI Control page";

/** The old switches that are off, as permissions. Pressed, the kill switch empties the list itself: that is no setting. */
async function heldByOldSwitches(): Promise<Set<string>> {
  const control = await storage.getAIControlSettings();
  if (!control || control.killSwitchEnabled) return new Set();
  const active = control.activeSystems ?? [];
  return new Set(AI_SYSTEMS.filter((one) => !active.includes(one.id)).map((one) => START_PERMISSION[one.id]));
}

async function page(): Promise<z.infer<typeof pageSchema>> {
  const [read, held] = await Promise.all([sent(ROOT, pageSchema), heldByOldSwitches()]);
  const at = assistant.endpoint();
  return {
    ...read,
    permissions: await Promise.all(read.permissions.map(async (one) => {
      if (ownName(one.id) !== null) return withOwn(one, sentenceOf(one.id, at), at);
      return !one.stored && held.has(one.id) ? { ...one, on: false, held_by_old_switch: true } : one;
    })),
  };
}

export type Gate = { goes: true } | { goes: false; status: number; body: { error: string; reason: string } };

/**
 * Whether a start of this type may go, where `oldOff` is what the AI Control page's own switch answers. It is read
 * here only where that is off, to learn whether the backend's row has replaced it, and for a retest's own question
 * (`retest`, asked by server/retest-authority.ts): a scan's launch is asked at the backend itself.
 */
export async function gateOf(testType: string, oldOff: { error: string; reason: string } | null, retest: boolean): Promise<Gate> {
  const old: Gate = oldOff === null ? { goes: true } : { goes: false, status: 409, body: oldOff };
  if (!isConfigured() || (oldOff === null && !retest)) return old;
  try {
    const kind = START_PERMISSION[systemOfScan(testType)];
    const one = (await sent(ROOT, pageSchema)).permissions.find((each) => each.id === kind);
    if (one === undefined || !one.stored) return old;
    if (one.on || !retest) return { goes: true };
    return {
      goes: false, status: 409,
      body: { error: `${one.title} is off on the Permissions page, so this retest was not started.`, reason: "permission_off" },
    };
  } catch (cause) {
    if (cause instanceof NotServed) return old;
    if (!(cause instanceof Refused || cause instanceof ControlPlaneUnavailable)) throw cause;
    if (!old.goes) return old;
    return {
      goes: false, status: 409,
      body: {
        error: `Whether this kind of test may start could not be read (${cause.message}), so nothing was sent. Tests that run go on, and Stop works.`,
        reason: "permissions_not_read",
      },
    };
  }
}

/** Whether Athena-Backend knows a scan that signs in: an older one would drop the sign-in and start the scan without it. */
export async function signsIn(): Promise<boolean> {
  try {
    return (await sent(ROOT, pageSchema)).permissions.some((one) => one.id === SIGN_IN_PERMISSION);
  } catch (cause) {
    if (cause instanceof NotServed) return false;
    throw cause;
  }
}

const signedSet = z.object({ launch_id: z.string().min(16), permissions: z.record(z.string(), z.unknown()) });
export type RetestSet = z.infer<typeof signedSet>;
/** Or none, said in so many words: the engine takes no set yet, and a plain retest goes without. */
const retestSet = signedSet.or(z.object({ launch_id: z.null(), permissions: z.null() }));

/**
 * What a retest may do, signed by Athena-Backend for this one ask of the engine; null at a backend from before it signs
 * any and where the engine takes none yet: there a retest goes as it did. Each set is good once, so a retest that is asked for again asks here again.
 */
export async function setOfRetest(of: { url: string; engagementId: number; scan: string | null; testType: string; signIn?: { why: string } }): Promise<RetestSet | null | { refused: { status: number; body: { error: string; reason: string } } }> {
  if (!isConfigured()) return null;
  try {
    const set = await sent("/api/pentest/retests/permissions/", retestSet, { url: of.url, engagement_id: of.engagementId, test_type: of.testType, ...(of.scan ? { scan: of.scan } : {}), ...(of.signIn ? { sign_in: { on: true, why: of.signIn.why } } : {}) }, "POST");
    return set.launch_id === null ? null : set;
  } catch (cause) {
    if (cause instanceof Refused && cause.status === 404 && cause.code === null) return null;
    if (cause instanceof Refused) return { refused: { status: cause.status, body: { error: cause.message, reason: cause.code ?? "backend_refused" } } };
    if (!(cause instanceof ControlPlaneUnavailable)) throw cause;
    return { refused: { status: 503, body: { error: `What this retest may do could not be signed (${cause.message}), so nothing was sent. Tests that run go on, and Stop works.`, reason: "permissions_not_read" } } };
  }
}

async function withTheEngine(panel: ScanPanel): Promise<ScanPanel> {
  const run = panel.scan.engine_run_id;
  if (panel.signed === null || run === null || !engine.isConfigured()) return panel;
  try {
    const held = await engine.permissionsOfRun(run);
    if (held === null) return panel;
    const read = engineHoldsSchema.safeParse(held);
    return { ...panel, engine: read.success ? read.data : { unread: true } };
  } catch (cause) {
    if (!(cause instanceof engine.EngineUnavailable)) throw cause;
    return { ...panel, engine: { unread: true } };
  }
}

/** One page or one write, answered in the relay's words. server/weakened-guards.ts and server/customer-contracts.ts answer so too. */
export function answered(work: (req: Request) => Promise<unknown>, writes = false) {
  return asyncHandler(async (req: Request, res: Response) => {
    try {
      res.json(await work(req));
    } catch (cause) {
      if (cause instanceof NotServed) {
        if (!writes) return void res.json({ served: false } satisfies PageAnswer);
        return void res.status(409).json({ error: cause.message, code: "not_served" });
      }
      if (cause instanceof Refused) return void res.status(cause.status).json({ error: cause.message, code: cause.code });
      if (cause instanceof ControlPlaneSignInRequired) return void res.status(503).json({ error: cause.message, code: cause.code });
      if (writes && cause instanceof ControlPlaneUnanswered) {
        return void res.status(502).json({ error: "Whether this was stored is not known: Athena-Backend did not answer. Look at it again.", code: "not_known" });
      }
      if (cause instanceof ControlPlaneUnavailable) return void res.status(503).json({ error: cause.message, code: "backend_unavailable" });
      throw cause;
    }
  });
}

const named = (value: string): string => {
  if (!/^[a-z_]{1,40}$/.test(value)) throw new Refused(400, "malformed", "There is no such permission.");
  return value;
};
const uuidOf = (value: string): string => {
  if (!UUID.test(value)) throw new Refused(400, "malformed", "It is named by one uuid, lowercase.");
  return value;
};
const change = <T extends z.ZodRawShape>(req: Request, shape: T): z.infer<z.ZodObject<T, "strict">> => {
  const read = z.object(shape).strict().safeParse(req.body);
  if (!read.success) throw new Refused(400, "malformed", "This change could not be read.");
  return read.data as z.infer<z.ZodObject<T, "strict">>;
};
const why = z.string().max(500).optional();
const version = z.number().int().min(0);
const setting = { on: z.boolean().nullable(), version, why };

export const pageHandler = answered(async () => ({ served: true, ...(await page()) }) satisfies PageAnswer);

export const historyHandler = answered(async (req) => {
  const asked = new URLSearchParams();
  if (typeof req.query.permission === "string") asked.set("permission", named(req.query.permission));
  if (typeof req.query.offset === "string" && /^\d{1,6}$/.test(req.query.offset)) asked.set("offset", req.query.offset);
  const read = await sent(asked.size > 0 ? `${HISTORY}?${asked}` : HISTORY, historySchema);
  const names = new Map((await storage.getAllClients()).map((one) => [one.id, one.name]));
  return { ...read, changes: read.changes.map((one) => (one.of === "customer" ? { ...one, name: names.get(one.ref ?? "") } : one)) };
});

export const defaultHandler = answered(async (req) => {
  const id = named(req.params.permission);
  const asked = change(req, {
    version, on: z.boolean().optional(), locked: z.boolean().optional(), who_may: z.string().max(16).optional(), why, end_own: z.boolean().optional(),
    bound_to: z.string().max(100).optional(),
  });
  const own = ownName(id);
  if (own !== null) {
    const { bound_to, ...rest } = asked, at = assistant.endpoint(), { userId } = actor(req);
    if (asked.on === true) {
      if (at === null) throw new Refused(409, "no_assistant", "No assistant is set, so there is nothing to turn on.");
      if (at.to.boundTo !== bound_to) throw new Refused(409, "endpoint_changed", "The endpoint or the model changed since this page was read. Nothing was turned on. Read where the text goes, and press again.");
      await sayYes(own, null, at, { why: asked.why ?? "", by: userId, version: asked.version });
    } else {
      await changeKept(own, null, at, userId, rest);
    }
    await storage.createActivityLog({ action: `${own}_changed`, entityType: "assistant", entityId: null, details: { on: asked.on ?? null, locked: asked.locked ?? null }, ...actor(req) });
    return { served: true, ...(await page()) };
  }
  const path = `/api/assurance/scan-permissions/defaults/${id}/`;
  if (asked.version === 0 && (await heldByOldSwitches()).has(id)) {
    // What the old switch held is stored first. Where the second does not come through, it is off, as it was.
    await sent(path, pageSchema, { version: 0, on: false, why: MOVED });
    const { version: _was, ...rest } = asked;
    if (rest.on === false && rest.locked === undefined && rest.who_may === undefined) return { served: true, ...(await page()) };
    await sent(path, pageSchema, { ...rest, version: 1 });
  } else {
    await sent(path, pageSchema, asked);
  }
  return { served: true, ...(await page()) };
}, true);

export const scanHandler = answered(async (req) => withTheEngine(await sent(`/api/assurance/scan-permissions/scans/${uuidOf(req.params.uuid)}/`, panelSchema)));
export const scanSettingHandler = answered(
  async (req) => withTheEngine(await sent(`/api/assurance/scan-permissions/scans/${uuidOf(req.params.uuid)}/${named(req.params.permission)}/`, panelSchema, change(req, setting))), true);
/** Back to normal, or off, for one customer. A yes is given beside where the text goes, on the assistant's page. */
export const customerSettingHandler = answered(async (req) => {
  const own = ownName(named(req.params.permission));
  if (own === null) throw new Refused(409, "not_per_customer", "This is not set for one customer.");
  await changeKept(own, uuidOf(req.params.uuid), assistant.endpoint(), actor(req).userId, change(req, { ...setting, on: z.literal(false).nullable() }));
  return { served: true, ...(await page()) };
}, true);

/** What the assistant's switches held before the backend kept them, stored there once. */
export const takeOverHandler = answered(async () => {
  for (const { permission } of ASSISTANT_SWITCHES) await takeOver(permission, assistant.endpoint());
  return { served: true, ...(await page()) };
}, true);

export const systemSettingHandler = answered(async (req) => {
  await sent(`/api/assurance/scan-permissions/systems/${uuidOf(req.params.uuid)}/${named(req.params.permission)}/`, pageSchema, change(req, setting));
  return { served: true, ...(await page()) };
}, true);
