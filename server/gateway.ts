/**
 * Athena-Backend's gateway, as this console reads it and turns its blocking off.
 *
 *   GET  /api/assurance/gateway        -> GET  /api/audit/gateway/        whether it blocks, why,
 *                                         since when, who signed and until when, as served
 *   POST /api/assurance/gateway/watch  -> POST /api/audit/gateway/watch/  blocking off
 *
 * TURNING IT OFF IS A STOP. One administrator's press sends it: at once, with the failsafe
 * service token where one is configured, waiting on no sign-in, on no read and on no reading of
 * how the gateway stands (server/control-plane.ts `call`, `stop`). Nothing is asked first and
 * nothing can refuse it here but who presses it. It is authorised from the session in memory
 * (server/auth.ts isStopFromTheRequest).
 *
 * TURNING IT ON IS NOT HERE. Two people sign a record with keys of their own, and this console
 * holds neither key, so there is nothing in it that turns blocking on.
 */
import type { Request, Response } from "express";
import { bodyOf } from "./answer-body";
import { asyncHandler } from "./auth";
import { ControlPlaneUnanswered, ControlPlaneUnavailable, call } from "./control-plane";
import { relay } from "./economics";
import { withoutServiceToken } from "./failsafe-service-token";

/** How the gateway stands (registered in server/routes.ts, behind its guards and its read deadline). */
export const gatewayHandler = asyncHandler((req, res) => relay(req, res, "how the gateway stands", () => ({ path: "/api/audit/gateway/", download: null })));

/** More than the backend says of an off, and all that is read of an answer to one. */
const MOST_BYTES = 64 * 1024;

const objectOf = (raw: string): Record<string, unknown> => {
  try {
    const said = JSON.parse(raw) as unknown;
    return said !== null && typeof said === "object" && !Array.isArray(said) ? (said as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value.slice(0, 1_000) : null);

/**
 * Turn blocking off, and say what the backend said of it:
 *   200 `off`: recorded, so every process of the backend follows within about a second;
 *   503 `owed`: off in the process that answered, not yet in the others, and written again;
 *   503 or 502 `not_known`: no answer came, or one that does not say it is off;
 *   the backend's own status, `refused`: it is not off.
 */
export const gatewayWatchHandler = asyncHandler(async (_req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  let answer: globalThis.Response;
  try {
    answer = await call("/api/audit/gateway/watch/", { method: "POST", body: "{}", stop: true });
  } catch (cause) {
    if (!(cause instanceof ControlPlaneUnavailable)) throw cause;
    const unanswered = cause instanceof ControlPlaneUnanswered;
    res.status(503).json({ state: unanswered ? "not_known" : "refused", error: cause.message });
    return;
  }
  const said = objectOf(withoutServiceToken(await bodyOf(answer, MOST_BYTES).then((one) => one.text, () => "")));
  if (answer.ok) {
    if (said.in_force === true) res.json({ state: "off", detail: text(said.detail) });
    else res.status(502).json({ state: "not_known", error: `Athena-Backend answered HTTP ${answer.status} and did not say that blocking is off` });
    return;
  }
  if (answer.status === 503 && said.in_force_here === true) {
    res.status(503).json({ state: "owed", error: text(said.detail) ?? "Off in the process that answered, and not yet in the others." });
    return;
  }
  const status = answer.status >= 400 && answer.status < 600 && answer.status !== 401 ? answer.status : 502;
  res.status(status).json({ state: "refused", error: `Athena-Backend answered HTTP ${answer.status}${text(said.detail) !== null ? `: ${text(said.detail)}` : ""}` });
});
