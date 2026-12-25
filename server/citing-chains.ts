/**
 * Which recorded chains cite one observed effect: the one read of it, and every word of
 * its wire.
 *
 *   GET /api/assurance/deployments/<uuid>/chain-outcomes/<outcome_id>/citing-chains/
 *       (athena-backend assurance/authority_chain_records.py `citing_chains`)
 *
 * The newest hundred chains that cite the effect, each as the chain list serves it, with
 * the whole counts beside them, and whether the deployment holds an observed effect
 * under that id at all. This is the ONE file that knows the path and its field names;
 * everything leaves here in the console's shape (shared/citing-chains.ts).
 *
 * NOT READ IS NEVER NONE. An answer with no list of chains, one about another effect, and
 * a read that failed are unavailable, with the backend's words. A backend that does not
 * route the read answers its own page, which is not JSON: said as CITING_CHAINS_NOT_SERVED.
 * Its JSON 404 (a `detail`) is another thing: a deployment it does not show this person.
 *
 * A read only, as the signed-in person, under the read deadline every assurance read is
 * under (server/routes.ts boundedRelayRead on /api/assurance), one request per call.
 * Nothing here writes, queues or asks again, and no stop, pause, stand-down, terminate or
 * revoke goes through this file or waits on it.
 */
import type { Request, Response } from "express";

import { asyncHandler } from "./auth";
import { body, call, ControlPlaneRefused, ControlPlaneSignInRequired, ControlPlaneUnavailable, jsonOf } from "./control-plane";
import { refusalOf } from "./reach-history";
import { rowsOf, withUnreadable, type UnreadableRows } from "@shared/unreadable-rows";
import {
  CITING_CHAINS_NOT_SERVED, DEPLOYMENT_NOT_FOUND, INVALID_OUTCOME, OUTCOME_ID, type CitingChain, type CitingChains,
} from "@shared/citing-chains";

// Written out whole, so a reader (and tests/the-service-token-rides-on-every-stop-and-on-nothing-else.test.ts) sees the path as sent.
const backendPath = (uuid: string, outcome: string) =>
  `/api/assurance/deployments/${encodeURIComponent(uuid)}/chain-outcomes/${encodeURIComponent(outcome)}/citing-chains/`;

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const flag = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const object = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** The backend does not route this read. */
class CitingChainsNotServed extends ControlPlaneUnavailable {}
/** The backend shows this person no such deployment: its own JSON 404, with its words. */
class DeploymentNotShown extends ControlPlaneUnavailable {}
/** The backend refused the read as asked (its 400), with its words and its code. */
class CitingChainsRefused extends ControlPlaneUnavailable {
  constructor(words: string, readonly backendCode: string | null) {
    super(`Athena-Backend refused this read: ${words}`);
  }
}

/** The answer about `outcome`, in the console's shape; an answer that is not one, or is about another effect, throws. */
export function citingChainsOf(raw: Record<string, unknown>, outcome: string): CitingChains {
  if (raw.effect_outcome_id !== outcome) {
    throw new ControlPlaneUnavailable("the Athena control plane answered the chains of another effect than the one asked about");
  }
  if (raw.chains === undefined || raw.chains === null) {
    throw new ControlPlaneUnavailable("the Athena control plane answered the chains that cite an effect with no list of chains");
  }
  const unreadable: UnreadableRows = {};
  const chains = rowsOf(raw.chains, unreadable, "chains").map((row): CitingChain => {
    if (row.effect_outcome_id !== outcome) {
      throw new ControlPlaneUnavailable("the Athena control plane answered a chain that does not cite the effect asked about among those that do");
    }
    return {
      uuid: text(row.uuid) ?? "",
      workflow: text(row.workflow) ?? "",
      effect: text(row.effect) ?? "",
      verdict: text(row.verdict) ?? "",
      standing: flag(row.standing),
      recordedAt: text(row.recorded_at),
    };
  });
  return {
    effectOutcomeId: outcome,
    effectRecorded: flag(raw.effect_recorded),
    matchingCount: count(raw.matching_count),
    standingCount: count(raw.standing_count),
    returned: count(raw.returned),
    truncated: flag(raw.truncated),
    pageSize: count(raw.page_size),
    chains,
    ...withUnreadable(unreadable),
  };
}

/** The backend's sentence in a JSON 404, or null for a 404 that is not the backend's own JSON: a path it does not route. */
function notFoundWords(said: string): string | null {
  try {
    return text(object(JSON.parse(said))?.detail);
  } catch {
    return null;
  }
}

export async function citingChains(uuid: string, outcome: string): Promise<CitingChains> {
  const response = await call(backendPath(uuid, outcome));
  if (!response.ok) {
    const said = await body(response);
    if (response.status === 404) {
      const words = notFoundWords(said);
      if (words === null) throw new CitingChainsNotServed("Athena-Backend does not serve this read yet.");
      throw new DeploymentNotShown(`Athena-Backend shows you no such deployment: ${words}`);
    }
    if (response.status === 400) {
      const { words, backendCode } = refusalOf(said);
      throw new CitingChainsRefused(words, backendCode);
    }
    const message = `the Athena control plane answered ${response.status}: ${said}`;
    if (response.status === 403) throw new ControlPlaneRefused(message, 403);
    // A 401 the person's renewed token still drew: their backend sign-in ended (as server/assurance.ts reads it).
    if (response.status === 401) {
      throw new ControlPlaneSignInRequired(`${message} (Athena-Backend no longer takes your sign-in: sign in to it again)`);
    }
    throw new ControlPlaneUnavailable(message);
  }
  const read = object(await jsonOf(response, "the chains that cite an effect"));
  if (!read) throw new ControlPlaneUnavailable("the Athena control plane returned a body that was not a JSON object");
  return citingChainsOf(read, outcome);
}

/**
 * This console's route for it (registered in server/routes.ts beside the chain outcomes).
 * An id that is not an outcome's, and any parameter, is refused here: neither is read as
 * "none", and nothing is sent. `assuranceUnavailable` is the assurance routes' own answer
 * to a refused or failed read.
 */
export function citingChainsHandler(assuranceUnavailable: (res: Response, cause: unknown) => boolean) {
  return asyncHandler(async (req: Request, res: Response) => {
    const refuse = (status: number, code: string, error: string) => { res.status(status).json({ error, code }); };
    const parameters = Object.keys(req.query).length;
    if (parameters > 0) {
      return refuse(400, "unknown_parameter", `this read takes no parameter: ${parameters} ${parameters === 1 ? "was" : "were"} sent`);
    }
    if (!OUTCOME_ID.test(req.params.outcome)) {
      return refuse(400, INVALID_OUTCOME, "An observed effect's id is 32 lowercase hex digits, so no chain is read for this one.");
    }
    try {
      res.json(await citingChains(req.params.uuid, req.params.outcome));
    } catch (cause) {
      if (cause instanceof CitingChainsNotServed) return refuse(404, CITING_CHAINS_NOT_SERVED, cause.message);
      if (cause instanceof DeploymentNotShown) return refuse(404, DEPLOYMENT_NOT_FOUND, cause.message);
      if (cause instanceof CitingChainsRefused) {
        res.status(400).json({ error: cause.message, code: "backend_refused_parameter", backendCode: cause.backendCode });
        return;
      }
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  });
}
