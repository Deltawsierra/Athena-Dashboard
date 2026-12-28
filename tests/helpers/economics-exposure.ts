/**
 * What Athena-Backend's economics routes answer for one made-up deployment, recorded from the real
 * routes (tests/fixtures/economics-exposure.json), by the address this console asks at.
 */
import fs from "node:fs";
import path from "node:path";

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const held = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "fixtures", "economics-exposure.json"), "utf8")) as Doc;

export const DEPLOYMENT: string = held.deployment, SCENARIO: string = held.scenario, SIMULATION: string = held.simulation;
export const REPORT: Doc = held.report, SCENARIOS: Doc = held.scenarios, UNREAD: Doc = held.unread, REFUSALS: Doc = held.refusals;
/** The reads of server/economics-stated.ts, each with its document. */
export const ANSWERS: Record<string, Doc> = held.answers;
export const AT = `/api/assurance/deployments/${DEPLOYMENT}/economics`;
export const DESK = "/api/assurance/economics/reading";
/** What this console's server says where the backend has no such route (server/economics.ts `refusal`). */
export const NO_ROUTE = { error: "not served: Athena-Backend answered 404 for this (no such document, or no such route at this backend version)", code: "not_served", upstream_status: 404 };
