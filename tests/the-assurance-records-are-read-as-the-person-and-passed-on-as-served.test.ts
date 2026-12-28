import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import request from "supertest";

import { makeApp, signIn, signInToBackend } from "./helpers";
import { economicsStandIn, type EconomicsStandIn } from "./helpers/economics-stand-in";
import { recorded } from "./helpers/assurance-records";

/**
 * The console's routes over Athena-Backend's assurance records (server/assurance-records.ts),
 * against a stand-in that answers what the backend itself answered (helpers/assurance-records.ts):
 *   - each read goes as the signed-in person, with the filters the route takes and no other,
 *     and its answer comes back byte for byte;
 *   - a request the backend would refuse is refused here, and nothing is asked;
 *   - a deployment the person cannot see is said not to be served, never read as empty.
 */

const RUNS = recorded("runs");
const RUNS_AT = `/api/assurance/deployments/${RUNS.deployment}/measured-runs`;
const MEASURES_AT = `/api/assurance/deployments/${RUNS.deployment}/outcome-measures`;
const MEASURES = fs.readFileSync(path.join(__dirname, "fixtures", "assurance-records", "outcome-measures.json"), "utf8");
const ENV = ["ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));

let backend: EconomicsStandIn;
let admin: ReturnType<typeof request.agent>;
let app: Awaited<ReturnType<typeof makeApp>>;
const asked = () => backend.seen.filter((one) => /measured-runs|fixed-lists|outcome-measures/.test(one.path));

beforeAll(async () => {
  backend = await economicsStandIn([
    ...RUNS.exchanges,
    { name: "outcome-measures", method: "GET", path: `${MEASURES_AT}/`, status: 200, content_type: "application/json", body: MEASURES } as (typeof RUNS.exchanges)[number],
  ]);
  Object.assign(process.env, { ATHENA_FAILSAFE_URL: backend.url, ATHENA_FAILSAFE_USER: "svc-dashboard", ATHENA_FAILSAFE_PASSWORD: "stand-in-only" }); // pragma: allowlist secret
  app = await makeApp();
  admin = await signIn(app);
  await signInToBackend(admin);
});
beforeEach(() => { backend.seen.length = 0; });
afterAll(async () => {
  await backend.close();
  for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
});

describe("what a deployment's runs measured", () => {
  it("is passed on byte for byte, read as the person, uncached", async () => {
    for (const [query, name] of [["", "page"], ["?offset=4", "page-from-four"], ["?family=another-family", "family-with-none"]] as const) {
      const res = await admin.get(`${RUNS_AT}${query}`);
      expect(res.status, res.text).toBe(200);
      expect(res.text, name).toBe(RUNS.named(name).body);
      expect([res.headers["cache-control"], res.headers["x-content-type-options"]]).toEqual(["no-store", "nosniff"]);
    }
    expect(asked().map((one) => `${one.method} ${one.path}${one.query}`)).toEqual(["", "?offset=4", "?family=another-family"].map((query) => `GET ${RUNS_AT}/${query}`));
    for (const one of asked()) expect(one.bearer).toMatch(/^access-/);
  });

  it("a filter the backend does not take is never passed on, and one it would refuse is refused here", async () => {
    expect((await admin.get(`${RUNS_AT}?tenant=all&deployment=x`)).status).toBe(200);
    expect(asked().map((one) => one.query)).toEqual([""]);
    backend.seen.length = 0;
    for (const query of ["offset=-1", "offset=1.5", "offset=100001", "offset=", "offset=1&offset=2", "family=Not%20One", "family=a&family=b", "family="]) {
      const res = await admin.get(`${RUNS_AT}?${query}`);
      expect([res.status, res.body.code], query).toEqual([400, "field_malformed"]);
    }
    for (const id of [RUNS.deployment.toUpperCase(), "not-a-uuid", "..%2F..%2Fusers"]) {
      expect((await admin.get(`/api/assurance/deployments/${id}/measured-runs`)).status, id).toBe(400);
    }
    expect(asked()).toEqual([]);
  });

  it("a deployment the person cannot see, and a backend without the route, are each said not to be served", async () => {
    const theirs = RUNS.named("not-theirs");
    expect(theirs.status).toBe(404);
    const res = await admin.get(theirs.path.replace(/\/$/, ""));
    expect([res.status, res.body.code]).toEqual([404, "not_served"]);
    expect(res.body.error).toContain("not served");
    const none = await admin.get("/api/assurance/deployments/00000000-0000-4000-8000-000000000009/measured-runs");
    expect([none.status, none.body.code]).toEqual([404, "not_served"]);
    expect(none.body.error).toContain("no such route at this backend version");
  });

  it("until when each kind arrived is asked for the same way, with no filter, and a backend without the route says so", async () => {
    // This stand-in was recorded from a backend that has no such route yet.
    const at = `/api/assurance/deployments/${RUNS.deployment}/watched`;
    const seen = () => backend.seen.filter((one) => one.path.includes("/watched"));
    const none = await admin.get(`${at}?tenant=all`);
    expect([none.status, none.body.code]).toEqual([404, "not_served"]);
    expect(seen().map((one) => `${one.method} ${one.path}${one.query}`)).toEqual([`GET ${at}/`]);
    expect(seen()[0].bearer).toMatch(/^access-/);
    expect((await admin.get("/api/assurance/deployments/not-a-uuid/watched")).status).toBe(400);
    expect((await request(app).get(at)).status).toBe(401);
    expect(seen()).toHaveLength(1);
  });

  it("other tools' reports and one report's lines are asked for with their own filters alone, and nothing else is passed on", async () => {
    const at = `/api/assurance/deployments/${RUNS.deployment}/outside-reports`, one = `${at}/${RUNS.deployment}`;
    const seen = () => backend.seen.filter((each) => each.path.includes("/outside-reports")).map((each) => `${each.method} ${each.path}${each.query}`);
    for (const query of ["?offset=20&standing=confirmed", ""]) expect((await admin.get(`${at}${query}`)).body.code).toBe("not_served");
    expect((await admin.get(`${one}?standing=not_examined&claim=found&offset=50&deployment=x`)).body.code).toBe("not_served");
    expect(seen()).toEqual([`GET ${at}/?offset=20`, `GET ${at}/`, `GET ${one}/?standing=not_examined&claim=found&offset=50`]);
    for (const wrong of [`${at}?offset=-1`, `${one}?standing=a&standing=b`, `${one}?claim=Not%20One`, `${at}/not-a-uuid`, `${at}/..%2F..%2Fusers`]) expect((await admin.get(wrong)).status, wrong).toBe(400);
    expect(seen()).toHaveLength(3);
  });

  it("needs a sign-in to this console", async () => {
    expect((await request(app).get(RUNS_AT)).status).toBe(401);
    expect(asked()).toEqual([]);
  });

  it("no run is written from here", async () => {
    for (const method of ["post", "put", "patch", "delete"] as const) expect((await admin[method](RUNS_AT).send({ inputs: {} })).status, method).toBe(404);
    expect(asked()).toEqual([]);
  });
});

describe("a deployment's times and wrong alarms", () => {
  it("are passed on byte for byte, read as the person, for the window named and no other filter", async () => {
    const res = await admin.get(`${MEASURES_AT}?from=2026-10-01&to=2026-11-01&tenant=all`);
    expect([res.status, res.text]).toEqual([200, MEASURES]);
    expect([res.headers["cache-control"], res.headers["x-content-type-options"]]).toEqual(["no-store", "nosniff"]);
    expect(asked().map((one) => `${one.path}${one.query}`)).toEqual([`${MEASURES_AT}/?from=2026-10-01&to=2026-11-01`]);
    expect(asked()[0].bearer).toMatch(/^access-/);
  });

  it("a window that is not two days is refused here, and nothing is asked or written", async () => {
    for (const query of ["from=yesterday", "from=2026-1-1", "to=2026-10-01T00:00:00Z", "from=2026-10-01&from=2026-10-02", "to="]) {
      expect((await admin.get(`${MEASURES_AT}?${query}`)).status, query).toBe(400);
    }
    for (const method of ["post", "put", "patch", "delete"] as const) expect((await admin[method](MEASURES_AT).send({})).status, method).toBe(404);
    expect((await request(app).get(MEASURES_AT)).status).toBe(401);
    expect(asked()).toEqual([]);
  });
});
