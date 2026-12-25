/**
 * The dashboard's read-through to Athena-Backend's assurance records (athena-backend
 * assurance/records/api.py): what a deployment's runs measured, and the lists fixed
 * before they are answered.
 *
 *   GET /api/assurance/deployments/<d>/measured-runs[?family=&offset=]
 *       -> GET .../deployments/<d>/measured-runs/   the runs, the newest first, 20 a page,
 *          each with the metric set its counts make (mythos.metric-set/v1)
 *   GET /api/assurance/deployments/<d>/outcome-measures[?from=&to=]
 *       -> GET .../deployments/<d>/outcome-measures/   time to find, time to answer and wrong
 *          alarms, each with its count, and "not known" where nothing was measured
 *
 * READ AS SERVED. An answer goes to the browser as the backend's bytes, by the economics
 * views' relay (server/economics.ts `relay`): 200 and JSON or none of it, as the signed-in
 * person, uncached, its refusals said. This server makes no figure of a run, adds up
 * nothing and reads none of it; the page reads it (client/src/lib/assuranceRecords.ts).
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each read is under the
 * read deadline laid on every `/api/assurance` read (server/routes.ts), holds no lock and
 * takes nothing a stop needs. No file a stop goes through imports this one
 * (tests/a-stop-goes-while-the-assurance-records-never-answer.test.ts).
 */
import type { Request } from "express";
import { asyncHandler } from "./auth";
import { Refused, relay } from "./economics";

/** A deployment's id as the backend's route takes one: a uuid, lowercase. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A case family's name, a list's key and an item's id (athena-backend fixed_lists.py NAME). */
const NAME = /^[a-z0-9][a-z0-9_.-]{0,63}$/;
/** The largest offset the backend takes here (api.py MAX_OFFSET). */
const MOST_OFFSET = 100_000;

/** The deployment a request names, or Refused. */
function deployment(req: Request): string {
  if (!UUID.test(req.params.uuid)) throw new Refused("a deployment is one uuid, lowercase");
  return req.params.uuid;
}

/** The query the backend is asked with: each filter it takes, once and in its form, or Refused. Anything else in the request is dropped, never passed on. */
function filtersOf(req: Request, filters: Record<string, RegExp>): string {
  const asked = new URLSearchParams();
  for (const [name, form] of Object.entries({ ...filters, offset: /^[0-9]{1,6}$/ })) {
    const value = req.query[name];
    if (value === undefined) continue;
    if (typeof value !== "string" || !form.test(value) || (name === "offset" && Number(value) > MOST_OFFSET)) {
      throw new Refused(name === "offset" ? `offset is a whole number from 0 to ${MOST_OFFSET}, named once` : `${name} is one name, of a-z, 0-9, dot, dash and underscore`);
    }
    asked.set(name, value);
  }
  const search = asked.toString();
  return search === "" ? "" : `?${search}`;
}

/** What a deployment's runs measured, a page at a time (registered in server/routes.ts, behind its guards and its read deadline). */
export const measuredRunsHandler = asyncHandler((req, res) =>
  relay(req, res, "what the deployment's runs measured", () => {
    const query = filtersOf(req, { family: NAME });
    return { path: `/api/assurance/deployments/${deployment(req)}/measured-runs/${query}`, download: null };
  }));

/** A day, as the backend takes one for an end of a window (api.py `_day`); whether it is a real one is the backend's to say. */
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/** Time to find, time to answer and wrong alarms, for the findings first recorded from one day up to another; the backend's own last 90 days where none is named. */
export const outcomeMeasuresHandler = asyncHandler((req, res) =>
  relay(req, res, "this deployment's times and wrong alarms", () => {
    const asked = new URLSearchParams();
    for (const name of ["from", "to"]) {
      const value = req.query[name];
      if (value === undefined) continue;
      if (typeof value !== "string" || !DAY.test(value)) throw new Refused(`${name} is one day, YYYY-MM-DD`);
      asked.set(name, value);
    }
    const query = asked.size === 0 ? "" : `?${asked}`;
    return { path: `/api/assurance/deployments/${deployment(req)}/outcome-measures/${query}`, download: null };
  }));
