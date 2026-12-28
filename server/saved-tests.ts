/**
 * The saved tests of the replicas: the relay to minotaur-backend
 * minotaur_backend/replicas/saved_routes.py. server/replicas.ts mounts it and lends it the
 * address, the keys, the limits and the refusals; nothing here opens a connection of its own.
 *
 *   GET  /api/replicas/saved, /<id>, /<id>/results, /<id>/compare       everybody signed in
 *   GET  /api/replicas/saved/<id>/page, /<id>/file                      who may build
 *   POST /api/replicas/saved, /bring-in, /<id>/versions, /copy, /aside, /run, /results
 *                                                                       who may build
 *   DELETE /api/replicas/saved/<id>                                     an administrator, with the keeper's key
 *
 * NO STOP IS HERE. A run of a saved test is a job like every other: it is ended by the replicas'
 * own two stops, which are mounted before these routes and wait for none of them.
 *
 * WHO. The words, the form, the weakness and the steps of a test go to who may build alone, as they
 * do where a replica is asked for, and so does the page for a client, which names the weakness.
 * Deleting takes a key of its own (ATHENA_REPLICA_KEEPER_KEY); without one nobody deletes here.
 *
 * BLIND. What the service holds back stays held back. The digest of the referee's papers, which
 * the service gives with a result, is taken out here: a guess could be held against it.
 *
 * WHAT IT REFUSES: an id that is none; a query it does not know is not sent on. A service without
 * these routes is said to be an older one. WHAT IT DOES NOT DO: it stores no test and no result,
 * and writes no name, no note and no words of a test to the log.
 */
import type { Express, Request, RequestHandler } from "express";

import { currentReadSignal } from "./read-deadline";
import { REPLICA_ID } from "@shared/replicas";

type Document = Record<string, unknown>;
interface Asked { method: "GET" | "POST" | "DELETE"; path: string; body?: unknown; signal?: AbortSignal }

/** What server/replicas.ts lends. */
export interface Relay<Service> {
  answered: (plan: (req: Request, from: Service) => Promise<unknown>, status?: number) => RequestHandler;
  ask: (from: Service, side: "read" | "build" | "keep", asked: Asked) => Promise<{ status: number; document: unknown }>;
  documentOf: (answer: { status: number; document: unknown }) => Document;
  /** Why the person who asks may not build; null when they may. */
  whyNotBuild: (req: Request) => Promise<string | null>;
  mayKeep: (from: Service) => boolean;
  noted: (req: Request, action: string, id: string | null, details: Document) => Promise<unknown>;
  refusal: (status: number, code: string, message: string) => Error;
}

const WRITE_DEADLINE_MS = 20_000;
/** The service's own words for a test that is not there. Any other 404 is a route it does not have. */
const NOT_THERE = "no saved test or result of that id";

const RUN = ["id", "kind", "state", "why", "asked_at", "began_at", "ended_at", "waits_behind", "step", "saved"] as const;
const ROW = ["id", "name", "for_whom", "label", "version", "at", "by", "changed_at", "aside_at", "results", "newest_result"] as const;
const TEST = ["id", "version", "name", "note", "for_whom", "label", "build", "test", "limits", "hidden", "digest", "can_be_built", "at", "by", "came", "aside", "versions", "results"] as const;
const RESULT = ["id", "version", "how", "by", "at", "began_at", "ended_at", "seconds", "ended", "state", "why", "product", "replica", "copy", "same_copy", "copy_said",
  "papers", "program", "counts", "run", "tested_on", "note"] as const;
const COMPARED = ["saved", "name", "base", "compared", "not_compared", "said", "transfer", "standing"] as const;
const PAGE = ["results", "sections", "text", "transfer", "standing"] as const;

const objectOf = (value: unknown): Document | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Document) : null;
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
function cutTo(value: unknown, fields: readonly string[]): Document {
  const held = objectOf(value) ?? {};
  return Object.fromEntries(fields.filter((name) => name in held).map((name) => [name, held[name]]));
}

/** A result as everybody may read it: of its papers the open side's digest alone. */
function resultOf(value: unknown): Document {
  const held = cutTo(value, RESULT);
  const papers = objectOf(held.papers);
  return { ...held, papers: papers && cutTo(papers, ["open"]) };
}

/** A job of a saved test with its result cut in the same way; every other job as it is. */
export const withOpenResult = (job: Document): Document =>
  job.kind === "saved test" && objectOf(job.result) !== null ? { ...job, result: resultOf(job.result) } : job;

export function registerSavedTestRoutes<Service>(app: Express, relay: Relay<Service>): void {
  const { answered, refusal } = relay;

  const older = () => refusal(501, "older_service", "The replica service of this console is an older version that keeps no saved tests. Nothing was saved or changed.");
  const said = async (from: Service, side: "read" | "build" | "keep", asked: Asked): Promise<Document> => {
    const answer = await relay.ask(from, side, asked);
    if (answer.status === 405 || (answer.status === 404 && objectOf(answer.document)?.error !== NOT_THERE)) throw older();
    return relay.documentOf(answer);
  };
  const testOf = (req: Request): string => {
    if (!REPLICA_ID.test(req.params.id)) throw refusal(404, "no_such_test", "There is no saved test of that name.");
    return req.params.id;
  };
  const builder = async (req: Request): Promise<void> => {
    const why = await relay.whyNotBuild(req);
    if (why !== null) throw refusal(403, "may_not_build", `${why} Nothing was sent.`);
  };
  /** The parts of the query that the service's route knows, and no other. */
  const query = (req: Request, names: readonly string[]): string => {
    const kept = new URLSearchParams();
    for (const name of names) {
      const value = req.query[name];
      if (typeof value === "string" && value !== "") kept.set(name, value);
    }
    return kept.size === 0 ? "" : `?${kept.toString()}`;
  };
  const read = (from: Service, path: string, side: "read" | "build" = "read") => said(from, side, { method: "GET", path, signal: currentReadSignal() });

  /** A test as the person who asks may read it, and whether that person may delete it. */
  const shown = async (req: Request, from: Service, document: Document): Promise<Document> => {
    const test = cutTo(document, TEST);
    const whyNotDelete = req.currentUser?.role !== "admin" ? "Deleting a saved test takes an administrator of this console."
      : relay.mayKeep(from) ? null : "This console has no key that deletes saved tests.";
    const withheld = (await relay.whyNotBuild(req)) !== null;
    return {
      ...test,
      ...(withheld ? { build: cutTo(test.build, ["sample", "blind"]), test: { ...objectOf(test.test), steps: null }, digest: null } : {}),
      withheld, why_not_delete: whyNotDelete,
    };
  };
  const compared = (document: Document): Document => ({ ...cutTo(document, COMPARED), results: listOf(document.results).map(resultOf) });

  /** A write by somebody who may build, and its line in the log once the service took it. */
  const write = (path: (req: Request) => string, action: string, then: (req: Request, from: Service, document: Document) => unknown, status = 200) =>
    answered(async (req, from) => {
      const where = path(req);
      await builder(req);
      const document = await said(from, "build", { method: "POST", path: where, body: objectOf(req.body) ?? {}, signal: AbortSignal.timeout(WRITE_DEADLINE_MS) });
      await relay.noted(req, action, typeof document.id === "string" ? document.id : null, { by: req.currentUser?.username, saved: req.params.id });
      return then(req, from, document);
    }, status);
  const of = (rest: string) => (req: Request) => `/replicas/saved/${testOf(req)}${rest}`;

  app.get("/api/replicas/saved", answered(async (req, from) => {
    const list = await read(from, `/replicas/saved${query(req, ["name", "for_whom", "aside", "sort", "limit"])}`);
    return { count: list.count, there_are: list.there_are, saved: listOf(list.saved).map((one) => cutTo(one, ROW)) };
  }));
  app.post("/api/replicas/saved", write(() => "/replicas/saved", "saved_test_kept", shown, 201));
  app.post("/api/replicas/saved/bring-in", write(() => "/replicas/saved/bring-in", "saved_test_brought_in", shown, 201));

  app.get("/api/replicas/saved/:id", answered(async (req, from) => shown(req, from, await read(from, `${of("")(req)}${query(req, ["version"])}`))));
  app.get("/api/replicas/saved/:id/results", answered(async (req, from) => {
    const held = await read(from, `${of("/results")(req)}${query(req, ["limit"])}`);
    return { count: held.count, there_are: held.there_are, results: listOf(held.results).map(resultOf) };
  }));
  app.get("/api/replicas/saved/:id/compare", answered(async (req, from) => compared(await read(from, `${of("/compare")(req)}${query(req, ["results"])}`))));
  app.get("/api/replicas/saved/:id/page", answered(async (req, from) => {
    const where = of("/page")(req);
    await builder(req);
    return cutTo(await read(from, `${where}${query(req, ["results"])}`), PAGE);
  }));
  app.get("/api/replicas/saved/:id/file", answered(async (req, from) => {
    const where = of("/file")(req);
    await builder(req);
    return cutTo(await read(from, `${where}${query(req, ["version"])}`, "build"), ["schema", "digest", "test"]);
  }));

  app.post("/api/replicas/saved/:id/versions", write(of("/versions"), "saved_test_changed", shown, 201));
  app.post("/api/replicas/saved/:id/copy", write(of("/copy"), "saved_test_copied", shown, 201));
  app.post("/api/replicas/saved/:id/aside", write(of("/aside"), "saved_test_put_aside", shown));
  app.post("/api/replicas/saved/:id/results", write(of("/results"), "saved_test_result_by_hand", (_req, _from, result) => resultOf(result), 201));
  // Its line has the name that a build's has: the list of replicas reads from it who pressed.
  app.post("/api/replicas/saved/:id/run", write(of("/run"), "replica_asked_for", (_req, _from, job) => cutTo(job, RUN), 202));

  app.delete("/api/replicas/saved/:id", answered(async (req, from) => {
    const path = of("")(req);
    if (req.currentUser?.role !== "admin") throw refusal(403, "may_not_delete", "Deleting a saved test takes an administrator of this console. Nothing was sent.");
    const gone = await said(from, "keep", { method: "DELETE", path, body: { why: objectOf(req.body)?.why }, signal: AbortSignal.timeout(WRITE_DEADLINE_MS) });
    await relay.noted(req, "saved_test_deleted", testOf(req), { by: req.currentUser?.username, results: gone.results });
    return cutTo(gone, ["id", "at", "versions", "results", "deleted", "replicas_left"]);
  }));
}
