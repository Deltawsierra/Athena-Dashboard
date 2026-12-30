/**
 * The rule map: which records could be evidence for a part of a published rule, for
 * administrators, read from Athena-Backend as the signed-in person.
 *
 *   GET /api/assurance/rule-map/                          (athena-backend assurance/rule_map_api.py)
 *   GET /api/assurance/rule-map/export/?output=pdf|json
 *
 * This is the ONE file that knows the paths and their field names; everything leaves here
 * in the console's shape (shared/rule-map.ts).
 *
 * A MAP IS SHOWN WHOLE OR NOT AT ALL. A row that says less than the backend sent could
 * drop the sentence that says what a record leaves out. So one field that cannot be read
 * makes the whole answer unavailable, and the page says that.
 *
 * Reads only, under the read deadline every assurance read is under (server/routes.ts
 * boundedRelayRead on /api/assurance). An export that was handed over is written to the
 * activity log: who took it, which map, and the state of each rule. No stop, pause,
 * stand-down, terminate or revoke goes through this file or waits on it.
 */
import type { Request, Response } from "express";

import { tooLargeWords } from "./answer-body";
import { asyncHandler } from "./auth";
import { body, call, ControlPlaneRefused, ControlPlaneSignInRequired, ControlPlaneUnavailable, jsonOf } from "./control-plane";
import {
  RULE_KINDS, RULE_MAP_NOT_SERVED, RULE_MAP_OUTPUTS, RULE_STATES,
  type ComingChange, type MappedPeriod, type MappedRow, type MappedRule, type RuleMap, type RuleKind, type RuleMapOutput, type RuleState,
} from "@shared/rule-map";

// Written out whole, so a reader (and tests/the-service-token-rides-on-every-stop-and-on-nothing-else.test.ts) sees each path as sent.
const MAP_PATH = "/api/assurance/rule-map/";
const exportPath = (output: RuleMapOutput) => {
  const query = `?output=${output}`;
  return `/api/assurance/rule-map/export/${query}`;
};

/** The longest export passed on: the backend's own bound on a map is 1 MiB, and a PDF of it is a few times that. */
export const RULE_MAP_EXPORT_MAX_BYTES = 8 * 1024 * 1024;

type Fields = Record<string, unknown>;

/** The backend does not route the map: an older one. */
class RuleMapNotServed extends ControlPlaneUnavailable {}

const unread = (field: string) =>
  new ControlPlaneUnavailable(`the Athena control plane answered a rule map whose ${field} could not be read, so none of it is shown`);

function object(value: unknown, field: string): Fields {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw unread(field);
  return value as Fields;
}
function text(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") throw unread(field);
  return value;
}
const textOrNull = (value: unknown, field: string) => (value === null ? null : text(value, field));
/** A field an older backend does not serve: absent is null, and what is served is read as any other. */
const textIfServed = (value: unknown, field: string) => (value === undefined ? null : textOrNull(value, field));
function kindOf(value: unknown, field: string): RuleKind | null {
  if (value === undefined || value === null) return null;
  const found = RULE_KINDS.find((one) => one === value);
  if (found === undefined) throw unread(field);
  return found;
}
function flag(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw unread(field);
  return value;
}
function list<T>(value: unknown, field: string, each: (one: unknown, field: string) => T): T[] {
  if (!Array.isArray(value)) throw unread(field);
  return value.map((one, index) => each(one, `${field}[${index}]`));
}
function stateOf(value: unknown, field: string): RuleState {
  const found = RULE_STATES.find((one) => one === value);
  if (found === undefined) throw unread(field);
  return found;
}

function coming(value: unknown, field: string): ComingChange {
  const one = object(value, field);
  return {
    kind: text(one.kind, `${field}.kind`), of: text(one.of, `${field}.of`), what: text(one.what, `${field}.what`),
    address: text(one.address, `${field}.address`), date: textOrNull(one.date, `${field}.date`),
  };
}

function rule(value: unknown, field: string): MappedRule {
  const one = object(value, field);
  return {
    id: text(one.id, `${field}.id`),
    name: text(one.name, `${field}.name`),
    kind: kindOf(one.kind, `${field}.kind`),
    kindSays: textIfServed(one.kind_says, `${field}.kind_says`),
    binds: textIfServed(one.binds, `${field}.binds`),
    addresses: list(one.addresses, `${field}.addresses`, text),
    version: text(one.version, `${field}.version`),
    inForceSince: text(one.in_force_since, `${field}.in_force_since`),
    lastReadOn: text(one.last_read_on, `${field}.last_read_on`),
    readAgainBy: text(one.read_again_by, `${field}.read_again_by`),
    state: stateOf(one.state, `${field}.state`),
    why: text(one.why, `${field}.why`),
    coming: list(one.coming, `${field}.coming`, coming),
    noEvidence: textOrNull(one.no_evidence, `${field}.no_evidence`),
  };
}

function row(value: unknown, field: string): MappedRow {
  const one = object(value, field);
  const nothingOfOurs = flag(one.nothing_of_ours, `${field}.nothing_of_ours`);
  const records = list(one.records, `${field}.records`, (held, at) => {
    const record = object(held, at);
    return { what: text(record.what, `${at}.what`), howToGetIt: text(record.how_to_get_it, `${at}.how_to_get_it`) };
  });
  const notShown = list(one.not_shown, `${field}.not_shown`, text);
  // The backend holds these two itself. A row that breaks one would read better than it is.
  if (nothingOfOurs !== (records.length === 0)) throw unread(`${field}.nothing_of_ours`);
  if (records.length > 0 && notShown.length === 0) throw unread(`${field}.not_shown`);
  return {
    rule: text(one.rule, `${field}.rule`), number: text(one.number, `${field}.number`), asks: text(one.asks, `${field}.asks`),
    title: textIfServed(one.title, `${field}.title`), readAtSource: textIfServed(one.read_at_source, `${field}.read_at_source`),
    nothingOfOurs, records, notShown, customerDoes: text(one.customer_does, `${field}.customer_does`),
  };
}

function period(value: unknown, field: string): MappedPeriod {
  const one = object(value, field);
  return {
    rule: text(one.rule, `${field}.rule`), number: text(one.number, `${field}.number`),
    theRuleSays: text(one.the_rule_says, `${field}.the_rule_says`), weKeep: text(one.we_keep, `${field}.we_keep`),
  };
}

/** The backend's answer in the console's shape. One that cannot be read whole throws. */
export function ruleMapOf(raw: unknown): RuleMap {
  const read = object(raw, "answer");
  if (!flag(read.switched_on, "switched_on")) return { state: "off", detail: text(read.detail, "detail") };
  if (read.unreadable !== undefined) {
    const why = object(read.unreadable, "unreadable");
    return { state: "unreadable", code: text(why.code, "unreadable.code"), detail: text(why.detail, "unreadable.detail") };
  }
  if (typeof read.map_version !== "number") throw unread("map_version");
  return {
    state: "on",
    notice: text(read.notice, "notice"),
    mapVersion: read.map_version,
    digest: text(read.digest, "digest"),
    writtenOn: text(read.written_on, "written_on"),
    signed: flag(read.signed, "signed"),
    rules: list(read.rules, "rules", rule),
    rows: list(read.rows, "rows", row),
    periods: list(read.periods, "periods", period),
  };
}

/** The backend's sentence in a JSON refusal, or null for an answer that is not its JSON: a path it does not route. */
function refusalWords(said: string): { code: string | null; words: string } | null {
  try {
    const parsed = object(JSON.parse(said), "refusal");
    return typeof parsed.detail === "string" ? { code: typeof parsed.code === "string" ? parsed.code : null, words: parsed.detail } : null;
  } catch {
    return null;
  }
}

/** The error a refused read is, by its status and the backend's words. */
async function refused(response: globalThis.Response): Promise<{ error: ControlPlaneUnavailable; code: string | null }> {
  const said = await body(response);
  const read = refusalWords(said);
  if (response.status === 404 && read === null) {
    return { error: new RuleMapNotServed("Athena-Backend does not serve the rule map yet. It comes with a newer version."), code: null };
  }
  const message = `the Athena control plane answered ${response.status}: ${read?.words ?? said}`;
  if (response.status === 403) return { error: new ControlPlaneRefused(message, 403), code: null };
  if (response.status === 401) {
    return { error: new ControlPlaneSignInRequired(`${message} (Athena-Backend no longer takes your sign-in: sign in to it again)`), code: null };
  }
  return { error: new ControlPlaneUnavailable(read?.words ?? message), code: read?.code ?? null };
}

export async function ruleMap(): Promise<RuleMap> {
  const response = await call(MAP_PATH);
  if (!response.ok) throw (await refused(response)).error;
  return ruleMapOf(await jsonOf(response, "the rule map"));
}

type Unavailable = (res: Response, cause: unknown) => boolean;

/** This console's read of the map (registered in server/routes.ts, administrators only). */
export function ruleMapHandler(assuranceUnavailable: Unavailable) {
  return asyncHandler(async (_req: Request, res: Response) => {
    try {
      res.json(await ruleMap());
    } catch (cause) {
      if (cause instanceof RuleMapNotServed) return void res.status(404).json({ error: cause.message, code: RULE_MAP_NOT_SERVED });
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  });
}

/**
 * This console's export of the map. The backend's bytes, held until all of them are in, so
 * a cut-off document is never handed over as a whole one. `record` writes the activity log
 * row before a byte is sent: a document nobody could write down is not handed out.
 */
export function ruleMapExportHandler(assuranceUnavailable: Unavailable, record: (req: Request, details: Fields) => Promise<unknown>) {
  return asyncHandler(async (req: Request, res: Response) => {
    const asked = req.query.output;
    const output = RULE_MAP_OUTPUTS.find((one) => one === asked);
    if (output === undefined) {
      return void res.status(400).json({ error: `output is one of ${RULE_MAP_OUTPUTS.join(", ")}, named once`, code: "output_unknown" });
    }
    try {
      const response = await call(exportPath(output), { headers: { Accept: "*/*" } });
      if (!response.ok) {
        const { error, code } = await refused(response);
        if (code !== null) return void res.status(response.status === 503 ? 503 : 409).json({ error: error.message, code });
        throw error;
      }
      const read = await bytesWithin(response);
      if (read === null) throw new ControlPlaneUnavailable(tooLargeWords("the Athena control plane", "the rule map's export", RULE_MAP_EXPORT_MAX_BYTES));
      // What the document says, for the log: the version and the state of each rule.
      const map = await ruleMap();
      if (map.state !== "on") {
        return void res.status(409).json({ error: map.detail, code: map.state === "off" ? "rule_map_off" : "rule_map_unreadable" });
      }
      await record(req, {
        output, mapVersion: map.mapVersion, digest: map.digest,
        rules: map.rules.map((one) => ({ id: one.id, state: one.state })),
      });
      const draft = map.rules.some((one) => one.state !== "read_by_counsel");
      res.setHeader("Content-Type", output === "pdf" ? "application/pdf" : "application/json");
      res.setHeader("Content-Disposition", `attachment; filename="${draft ? "DRAFT-" : ""}evidence-beside-the-rules-v${map.mapVersion}.${output}"`);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.status(200).end(read);
    } catch (cause) {
      if (res.headersSent) throw cause;
      if (cause instanceof RuleMapNotServed) return void res.status(404).json({ error: cause.message, code: RULE_MAP_NOT_SERVED });
      if (assuranceUnavailable(res, cause)) return;
      throw cause;
    }
  });
}

/** The answer's bytes, all of them, or null once they pass RULE_MAP_EXPORT_MAX_BYTES (the read is cancelled there). */
async function bytesWithin(response: globalThis.Response): Promise<Buffer | null> {
  if (response.body === null) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    size += value.byteLength;
    if (size > RULE_MAP_EXPORT_MAX_BYTES) {
      void reader.cancel().catch(() => undefined);
      return null;
    }
    parts.push(value);
  }
}
