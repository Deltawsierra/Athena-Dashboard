/**
 * One request to Athena-Backend's permissions (athena-backend assurance/scan_permissions/api.py), as the signed-in
 * person, and what its answer means: read whole, refused in its own words, not served by an older version, or not known.
 * It decides nothing and keeps nothing. server/scan-permissions.ts and server/assistant-kept.ts go through it.
 *
 * SAFETY: none of these requests is a stop and none is on a stop's path.
 */
import { z } from "zod";
import { body, call, ControlPlaneSignInRequired, ControlPlaneUnavailable, jsonOf } from "./control-plane";

export const ROOT = "/api/assurance/scan-permissions/";
const WITHIN_MS = 5_000;
export const NOT_SERVED = "Athena-Backend does not serve permissions yet. They come with a newer version.";
const NOT_SERVED_YET = "Athena-Backend does not serve this yet. It comes with a newer version.";
/** The pages an older backend has not: a 404 of one of these says that, and of any other address that there is no such thing. */
const PAGES = new Set([ROOT, "/api/assurance/contracts/", "/api/assurance/contracts/engagements/", "/api/assurance/weakened-guards/"]);

type Said = { code?: unknown; detail?: unknown; reason?: unknown; error?: unknown };

export class NotServed extends Error {}
export class Refused extends Error {
  constructor(readonly status: number, readonly code: string | null, message: string) { super(message); }
}

export async function sent<T extends z.ZodTypeAny>(path: string, shape: T, change?: object, method: "PUT" | "POST" = "PUT"): Promise<z.infer<T>> {
  const response = await call(path, {
    timeoutMs: WITHIN_MS, ...(change === undefined ? {} : { method, body: JSON.stringify(change) }),
  });
  if (response.ok) {
    const read = shape.safeParse(await jsonOf(response, "what a scan may do"));
    if (!read.success) {
      throw new ControlPlaneUnavailable(`the Athena control plane's answer on what a scan may do could not be read (${read.error.issues[0]?.path.join(".") ?? "its shape"}), so none of it is shown`);
    }
    return read.data;
  }
  let said: Said | null = null;
  try {
    said = JSON.parse(await body(response)) as Said | null;
  } catch {
    said = null;
  }
  // The routes of a scan say `reason` and `error`, those of the permissions `code` and `detail`.
  const code = typeof said?.code === "string" ? said.code : typeof said?.reason === "string" ? said.reason : null;
  if (response.status === 404 && PAGES.has(path.split("?")[0])) throw new NotServed(path.startsWith(ROOT) ? NOT_SERVED : NOT_SERVED_YET);
  if (response.status === 401) throw new ControlPlaneSignInRequired("Athena-Backend no longer takes your sign-in: sign in to it again");
  const detail = typeof said?.detail === "string" ? said.detail : typeof said?.error === "string" ? said.error : `Athena-Backend answered ${response.status}`;
  // "not_stored": the backend says itself that nothing was written, which is not the same as not knowing.
  if (response.status < 500 || code === "not_stored") throw new Refused(response.status, code, detail);
  throw new ControlPlaneUnavailable(detail);
}
