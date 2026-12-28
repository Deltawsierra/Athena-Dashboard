import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { TRANSFER_SENTENCES } from "@shared/replicas";

/**
 * A stand-in of the replica service (minotaur-backend replicas/routes.py): its routes, its four
 * roles and its shapes, with a form of three questions and one sample. Its answers about a replica
 * carry the referee's side as well, which the real ones never do, so a test sees that the console's
 * relay lets none of it through.
 */

export const KEYS = { read: "stand-in-key-that-reads", build: "stand-in-key-that-builds", stop: "stand-in-key-that-stops", referee: "stand-in-key-of-the-referee" };
export const REPLICA_ENV = {
  ATHENA_REPLICA_READ_KEY: KEYS.read, ATHENA_REPLICA_BUILD_KEY: KEYS.build, ATHENA_REPLICA_STOP_KEY: KEYS.stop, ATHENA_REPLICA_REFEREE_KEY: KEYS.referee,
};
/** What the service answered to one text, one wish and one form (tests/fixtures/replica-prompt.json). */
export const PROMPT = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "replica-prompt.json"), "utf8")) as Record<"read" | "wish" | "plan", any>;
/** What the service answered about a company, two days, papers and yardsticks (tests/fixtures/replica-around.json). */
export const AROUND = JSON.parse(readFileSync(join(import.meta.dirname, "..", "fixtures", "replica-around.json"), "utf8")) as Record<string, any>;
export const COMPANY = AROUND.company.id as string;
export const DAY = "00112233445566778899aabbccddeeff";
/** A word that stands in the answer key alone. */
export const PLANTED = "a-planted-place-for-the-referee-alone";
export const BUILT = "0123456789abcdef0123456789abcdef";
/** A job that is a model's reading of a person's words. */
export const READ_BY_A_MODEL = "fedcba9876543210fedcba9876543210";

const QUESTIONS = {
  how_much: ["a little", "a lot", "everything"], rules: [], tables: {},
  questions: [
    { number: 1, id: "software_type", text: "What type of software is it?", kind: "choice", any: true, values: [{ id: "bank_portal", label: "Bank portal" }, { id: "website", label: "Website" }] },
    { number: 3, id: "database", text: "Does it have a database?", kind: "yes_no", any: true, follow_ups: [
      { number: 3, id: "database_size", text: "How large is the database?", kind: "choice", any: true, only_if: { question: "database", in: [true] }, values: [{ id: "small", label: "Small" }] },
    ] },
    { number: 25, id: "exposure", text: "Who can reach it?", kind: "choice", any: true, values: [{ id: "internal_only", label: "Internal only" }, { id: "internet", label: "Anybody" }] },
  ],
};
const said = (words: string) => ({ implementation: words, functional: "verified for named tasks", infrastructure: "emulated" });
const LIKENESS = {
  software: { name: "shop-python", what: "The order pages of a lamp shop" }, changed: "changed on purpose in 1 place", form: [], transfer: [...TRANSFER_SENTENCES],
  parts: Object.fromEntries(Object.entries({ files: "reconstructed", packages: "unknown", start: "supplied" }).map(([part, word]) =>
    [part, { words: said(word), reasons: { implementation: `why ${part} is ${word}`, functional: "each task was carried out", infrastructure: "a sealed place" }, tasks: ["sign in"] }])),
};

export interface ReplicaStandIn {
  url: string;
  seen: Array<{ method: string; path: string; key: string | undefined; body: unknown }>;
  /** Take every request but a stop, and answer none. */
  hold: boolean;
  /** The version of the programs: another one makes another plan of the same form. */
  version: number;
  /** An older service: it has none of the prompt box's routes. */
  older: boolean;
  /** Whether the copy is a blind one. A day on it ends when `dayOver` is set. */
  blind: boolean;
  dayOver: boolean;
  /** Whose key the console holds: the house's, or a tenant's, who is given no yardstick. */
  house: boolean;
  /** How many requests are held now. */
  holding: () => number;
  close: () => Promise<void>;
}

export async function replicaStandIn(): Promise<ReplicaStandIn> {
  const held = new Set<http.ServerResponse>();
  let walks = 0;
  const pack = "# Proof pack, in the words of the stand-in\n";
  // As the service gives them, and with what it never gives to everybody.
  const theDay = () => ({ ...(standIn.blind ? AROUND.day_blind : AROUND.day_open).day, day: DAY, replica: BUILT, ...(standIn.blind ? { counts: AROUND.day_open.day.counts, record: PLANTED } : {}) });
  const theCompany = () => ({ ...AROUND.company, walks, open: { ...AROUND.company.open, way: PLANTED }, way: PLANTED });
  let state = "running";
  let reads = 0;
  const job = () => ({
    id: BUILT, kind: "build", replica: BUILT, sample: "shop-python", blind: false, state, why: null, by: "the console's key", asked_at: "2026-01-02T03:04:05+00:00",
    began_at: "2026-01-02T03:04:05+00:00", ended_at: state === "running" ? null : "2026-01-02T03:04:06+00:00",
    // Never in a real answer.
    key: PLANTED, record: { places: [PLANTED] },
  });
  const open = () => ({
    ...job(), built_on: state === "sealed" ? "2026-01-02" : null, key_opened: false, likeness: state === "sealed" ? LIKENESS : null,
    accounts: state === "sealed" ? [{ login: "ada", phrase: "brass lantern on the hill" }] : [], tasks: [], papers: null, repairs: [], tapes: [], last_sheet: null, ...(standIn.older ? {} : { days: standIn.dayOver ? [theDay()] : [] }),
  });
  const planOf = (form: unknown, seed: number) =>
    ({ ...PROMPT.plan, form, seed, digest: `sha256:${createHash("sha256").update(JSON.stringify([form, seed, standIn.version])).digest("hex")}` });
  const answer = (method: string, path: string, body: Record<string, any>): [string[], number, unknown] => {
    const reader = [KEYS.read, KEYS.build, KEYS.stop, KEYS.referee];
    if (method === "POST" && path === "/replicas/stop-all") return [[KEYS.stop, KEYS.build], 200, { count: 1, jobs: [{ ...job(), state: "stopping" }] }];
    if (method === "POST" && path === `/replicas/${BUILT}/stop`) return [[KEYS.stop, KEYS.build], 200, { id: BUILT, jobs: [{ ...job(), state: "stopping" }] }];
    if (method === "POST" && path === `/replicas/${BUILT}/key`) return [[KEYS.referee], 200, { replica: BUILT, key: { name: PLANTED, file: "app.py" }, record: { places: [], seed: 7, proof: null } }];
    if (standIn.older && /companies|days|papers|yardsticks/.test(path)) return [reader, 404, { error: /[/](companies|yardsticks)([?]|$)/.test(path) ? "no replica or job of that id" : "not found" }];
    if (path === "/replicas/yardsticks") return [reader, 200, standIn.house ? AROUND.yardsticks : { ...AROUND.yardsticks, results: null, why: "the numbers are for the house alone until the owner says otherwise" }];
    if (method === "POST" && path === "/replicas/companies") return [[KEYS.build], 202, { ...AROUND.company, open: undefined, state: "running", result: null, waits_behind: null }];
    if (path.startsWith("/replicas/companies?")) return [reader, 200, { count: 1, there_are: 1, companies: [{ ...theCompany(), company: AROUND.company.open.company }] }];
    if (path === `/replicas/companies/${COMPANY}`) return [reader, 200, theCompany()];
    if (method === "POST" && path === `/replicas/companies/${COMPANY}/walk`) { walks += 1; return [[KEYS.build], 202, { ...AROUND.walk, state: "running", result: null }]; }
    if (method === "POST" && path === `/replicas/companies/${COMPANY}/key`) return [[KEYS.referee], 200, AROUND.company_key];
    if (path === `/replicas/jobs/${AROUND.walk.id}`) return [reader, 200, { ...AROUND.walk, result: { ...AROUND.walk.result, ended_by: PLANTED } }];
    if (method === "POST" && path === `/replicas/${BUILT}/days`) return [[KEYS.build], 202, { ...AROUND.day_runs.job, id: DAY, replica: BUILT, result: null }];
    if (path === `/replicas/${BUILT}/days/${DAY}`) return [reader, 200, { id: DAY, job: { ...AROUND.day_runs.job, id: DAY, replica: BUILT, ...(standIn.dayOver ? { state: "done", step: null, how_far: null } : {}) }, day: standIn.dayOver ? theDay() : null }];
    if (path.startsWith(`/replicas/${BUILT}/days/${DAY}/log?`)) return [reader, 200, AROUND.log];
    if (method === "POST" && path === `/replicas/${DAY}/stop`) return [[KEYS.stop, KEYS.build], 200, { id: DAY, jobs: [{ ...AROUND.day_runs.job, id: DAY, state: "stopping" }] }];
    if (path === `/replicas/${BUILT}/papers`) return [reader, 200, { ...AROUND.papers, replica: BUILT }];
    if (standIn.older && (method === "DELETE" || path.startsWith("/replicas/prompt/"))) return [reader, method === "DELETE" ? 405 : 404, { error: "not found" }];
    if (method === "POST" && path === "/replicas/prompt/read") return [[KEYS.build], 200, { reading: body.before ? PROMPT.wish : PROMPT.read, ai: body.ai ? { seat: "empty", why: "nobody sits at the seat for the AI" } : null }];
    if (method === "POST" && path === "/replicas/prompt/plan") return [[KEYS.build], 200, { plan: planOf(body.form, body.seed ?? 5), changed: [] }];
    if (method === "POST" && path === "/replicas/prompt/build") {
      return body.yes === planOf(body.form, body.seed).digest ? [[KEYS.build], 202, { ...job(), waits_behind: null, result: null }]
        : [[KEYS.build], 409, { error: "refused: that is no yes to this plan, and nothing was built. Read the plan as it is now, and say yes with its digest" }];
    }
    if (method === "POST" && path === "/replicas/outside") return [[KEYS.build], 200, { state: "waits for the machine of its own", why: "the machine of its own is not set up, so nothing was taken in and nothing was run", permission: body.permission }];
    if (method === "DELETE" && path === `/replicas/${BUILT}`) return [[KEYS.build], 200, { replica: BUILT, deleted: true, last_sheet: { copy: "removed: not there when looked at", kept: [] }, key: PLANTED }];
    if (method === "POST" && path === "/replicas/form/check") {
      const apart = body.form.answers.software_type === "bank_portal" && body.form.answers.exposure === "internal_only";
      return [[KEYS.build], 200, { open: [], unlikely_together: [], does_not_go_together: apart ? [{ rule: "r", questions: ["software_type", "exposure"], why: "A portal for customers or the public is not internal only." }] : [] }];
    }
    if (method === "POST" && path === "/replicas/form/scramble") {
      const answers = { ...body.form.answers, exposure: "internet" };
      return [[KEYS.build], 200, { number: "R1S-7-4F2K9Q-0M3XTB-C", form: { ...body.form, answers }, changed: [{ question: "exposure", before: body.form.answers.exposure ?? null, after: "internet" }] }];
    }
    if (method === "POST" && path === "/replicas") return [[KEYS.build], 202, { ...job(), waits_behind: null, result: null }];
    if (method === "POST" && path === `/replicas/${BUILT}/hit`) return [[KEYS.build], 200, { word: "not known", places: [], not_read: [] }];
    if (method === "POST" && path === `/replicas/${BUILT}/repairs`) return [[KEYS.build], 202, { ...job(), kind: "repair", result: null }];
    if (path === "/replicas/questions") return [reader, 200, QUESTIONS];
    if (path === "/replicas/samples") return [reader, 200, { samples: [{ name: "shop-python", what: "The order pages of a lamp shop", language: "python", needs: "Python", weaknesses: [{ id: "w1", name: "A customer sees another customer's order" }] }] }];
    if (path === "/replicas/map") return [reader, 200, { tests: 0, results: {}, values: {}, pairs_tested: 0, pairs_never_tested: 0, thinnest: [], never_together: [], lines_not_read: 0 }];
    if (path.startsWith("/replicas?")) return [reader, 200, { count: 1, there_are: 1, replicas: [open()] }];
    if (path === `/replicas/jobs/${READ_BY_A_MODEL}`) return [reader, 200, { ...job(), id: READ_BY_A_MODEL, kind: "asked", state: "done", result: { reading: PROMPT.read } }];
    if (path === `/replicas/jobs/${BUILT}`) return [reader, 200, { ...job(), waits_behind: null, result: null }];
    // The build ends after the page has read it twice.
    if (path === `/replicas/${BUILT}`) { reads += 1; if (reads > 2) state = "sealed"; return [reader, 200, open()]; }
    return [reader, 404, { error: "no replica or job of that id" }];
  };
  const server = http.createServer((req, res) => {
    let text = "";
    req.on("data", (part) => { text += part; });
    req.on("end", () => {
      const path = req.url ?? "";
      const key = req.headers["x-minotaur-key"] as string | undefined;
      const body = text === "" ? undefined : JSON.parse(text);
      standIn.seen.push({ method: req.method ?? "", path, key, body });
      if (standIn.hold && !path.endsWith("/stop") && path !== "/replicas/stop-all") {
        held.add(res);
        res.on("close", () => held.delete(res));
        return;
      }
      if (path === `/replicas/${BUILT}/papers/proof-pack.md` && !standIn.older) {
        res.writeHead(200, { "Content-Type": "text/markdown", "X-Content-Digest": `sha256:${createHash("sha256").update(pack).digest("hex")}` });
        res.end(standIn.version === 1 ? pack : `${pack}changed on its way`);
        return;
      }
      const [keys, status, document] = answer(req.method ?? "", path, body ?? {});
      res.writeHead(keys.includes(key ?? "") ? status : 403, { "Content-Type": "application/json" });
      res.end(JSON.stringify(keys.includes(key ?? "") ? document : { error: "'console' is a 'replica-reader'; this requires 'another role'" }));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const standIn: ReplicaStandIn = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen: [], hold: false, version: 1, older: false, blind: false, dayOver: false, house: false, holding: () => held.size,
    close: async () => { server.closeAllConnections(); await new Promise<void>((done) => server.close(() => done())); },
  };
  return standIn;
}
