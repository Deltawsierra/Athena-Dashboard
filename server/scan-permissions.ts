/**
 * The dashboard's way to what a scan may do (athena-backend assurance/scan_permissions/api.py), as the signed-in person:
 *
 *   GET /api/assurance/scan-permissions/                         the defaults, and which scans and systems differ
 *   GET /api/assurance/scan-permissions/history/                 every change
 *   PUT /api/assurance/scan-permissions/defaults/<id>/           the next default
 *   GET /api/assurance/scan-permissions/scans/<uuid>/            the panel of one scan
 *   PUT /api/assurance/scan-permissions/scans/<uuid>/<id>/       its own setting
 *   PUT /api/assurance/scan-permissions/systems/<uuid>/<id>/     a system's own setting
 *
 * ATHENA-BACKEND DECIDES who may change what, by the person's own account there, and asks each permission again at the
 * moment of use. Nothing is decided here but one thing: a retest goes from this console straight to the engine, so its
 * kind is asked here before it goes (`gateOf`). A retest that cannot be asked about is not sent.
 *
 * THE OLD SWITCHES. The AI Control page switched the two kinds of start, in this console's own store. Until a default
 * is stored at the backend, an old switch that is off still holds its kind off, and is shown so. The first change on
 * the page stores the old off there first, so that the history says it, and from then on the backend's row counts alone.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. No file a stop goes through imports this one.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import { AI_SYSTEMS, DEFAULT_ACTIVE_SYSTEMS, systemOfScan } from "@shared/ai-systems";
import { START_PERMISSION, historySchema, pageSchema, panelSchema, type PageAnswer } from "@shared/scan-permissions";
import { UUID } from "./assurance-records";
import { asyncHandler } from "./auth";
import { body, call, ControlPlaneSignInRequired, ControlPlaneUnanswered, ControlPlaneUnavailable, isConfigured, jsonOf } from "./control-plane";
import { storage } from "./storage-unified";

const ROOT = "/api/assurance/scan-permissions/";
const HISTORY = "/api/assurance/scan-permissions/history/";
const WITHIN_MS = 5_000;
const MOVED = "As it was switched on the AI Control page";
const NOT_SERVED = "Athena-Backend does not serve permissions yet. They come with a newer version.";

class NotServed extends Error {}
class Refused extends Error {
  constructor(readonly status: number, readonly code: string | null, message: string) { super(message); }
}

async function sent<T extends z.ZodTypeAny>(path: string, shape: T, change?: object): Promise<z.infer<T>> {
  const response = await call(path, {
    timeoutMs: WITHIN_MS, ...(change === undefined ? {} : { method: "PUT", body: JSON.stringify(change) }),
  });
  if (response.ok) {
    const read = shape.safeParse(await jsonOf(response, "what a scan may do"));
    if (!read.success) {
      throw new ControlPlaneUnavailable(`the Athena control plane's answer on what a scan may do could not be read (${read.error.issues[0]?.path.join(".") ?? "its shape"}), so none of it is shown`);
    }
    return read.data;
  }
  let said: { code?: unknown; detail?: unknown } | null = null;
  try {
    said = JSON.parse(await body(response)) as { code?: unknown; detail?: unknown } | null;
  } catch {
    said = null;
  }
  const code = typeof said?.code === "string" ? said.code : null;
  if (response.status === 404 && path === ROOT) throw new NotServed(NOT_SERVED);
  if (response.status === 401) throw new ControlPlaneSignInRequired("Athena-Backend no longer takes your sign-in: sign in to it again");
  const detail = typeof said?.detail === "string" ? said.detail : `Athena-Backend answered ${response.status}`;
  if (response.status < 500) throw new Refused(response.status, code, detail);
  throw new ControlPlaneUnavailable(detail);
}

/** The old switches that are off, as permissions. Pressed, the kill switch empties the list itself: that is no setting. */
async function heldByOldSwitches(): Promise<Set<string>> {
  const control = await storage.getAIControlSettings();
  if (!control || control.killSwitchEnabled) return new Set();
  const active = control.activeSystems ?? [];
  return new Set(AI_SYSTEMS.filter((one) => !active.includes(one.id)).map((one) => START_PERMISSION[one.id]));
}

async function page(): Promise<z.infer<typeof pageSchema>> {
  const [read, held] = await Promise.all([sent(ROOT, pageSchema), heldByOldSwitches()]);
  return {
    ...read,
    permissions: read.permissions.map((one) => (!one.stored && held.has(one.id) ? { ...one, on: false, held_by_old_switch: true } : one)),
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

function answered(work: (req: Request) => Promise<unknown>, writes = false) {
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
  return sent(asked.size > 0 ? `${HISTORY}?${asked}` : HISTORY, historySchema);
});

export const defaultHandler = answered(async (req) => {
  const id = named(req.params.permission);
  const asked = change(req, {
    version, on: z.boolean().optional(), locked: z.boolean().optional(), who_may: z.string().max(16).optional(), why, end_own: z.boolean().optional(),
  });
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

export const scanHandler = answered((req) => sent(`/api/assurance/scan-permissions/scans/${uuidOf(req.params.uuid)}/`, panelSchema));
export const scanSettingHandler = answered(
  (req) => sent(`/api/assurance/scan-permissions/scans/${uuidOf(req.params.uuid)}/${named(req.params.permission)}/`, panelSchema, change(req, setting)), true);
export const systemSettingHandler = answered(async (req) => {
  await sent(`/api/assurance/scan-permissions/systems/${uuidOf(req.params.uuid)}/${named(req.params.permission)}/`, pageSchema, change(req, setting));
  return { served: true, ...(await page()) };
}, true);
