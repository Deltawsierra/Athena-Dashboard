import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { Express } from "express";
import request from "supertest";
import ts from "typescript";

import { makeApp, TEST_ADMIN_PASSWORD } from "./helpers";
import { controlPlaneStandIn, type ControlPlaneStandIn } from "./helpers/control-plane-stand-in";

/**
 * A GET is asked for by a link, an image or a page left open, and no guard asks where it came
 * from (server/own-page.ts asks it of the writes). So no GET may write: not to the store, not at
 * the engine and not at Athena-Backend. Those that do are named, each with why; none writes
 * anything the caller says. Held by the code of every GET handler, whichever branch it takes, and by
 * asking them all of a server that has one of everything, with each write watched.
 */
const ALLOWED: Record<string, { writes: string[]; why: string }> = {
  "/api/scans/:testId": { writes: ["createActivityLog", "updateTestWith"], why: "files what the engine or the backend answered of this scan's own run into its own row, once" },
  "/api/tests": { writes: ["createActivityLog", "updateTestWith"], why: "has the runs its rows call running looked for at the engine, and files the end of one that is over as that scan's own read does" },
  "/api/assurance/rule-map/export": { writes: ["createActivityLog"], why: "records which administrator took an export, before it is handed over" },
  "/api/auth/oidc/start": { writes: ["createActivityLog"], why: "records a sign-in that could not begin: one line for each reason in ten minutes" },
  "/api/auth/oidc/callback": {
    writes: ["createActivityLog", "linkProviderIdentity", "noteProviderSeen"],
    why: "an identity provider sends the browser back with a GET: it takes only the attempt this browser began, once, and links only for the session that asked",
  },
  "/api/auth/saml/start": { writes: ["createActivityLog"], why: "records a sign-in that could not begin: one line for each reason in ten minutes" },
  "/api/ai-control": { writes: ["updateAIControlSettings"], why: "makes the settings' one row, as the defaults have it, where there is none yet" },
};
/** The store's methods that only read, by their first word; any other is taken for a write. */
const READS = /^(get|peek|list|count|find|validate|has|is|search|read|check|health|constructor)/;

const ROOT = path.resolve(__dirname, "..");
const routes = ts.createSourceFile("routes.ts", fs.readFileSync(path.join(ROOT, "server/routes.ts"), "utf8"), ts.ScriptTarget.Latest, true);

/** The function a name stands for where it is used: the nearest one declared around it, as the language has it. */
function functionNamed(used: ts.Identifier): ts.Node | null {
  for (let around: ts.Node | undefined = used.parent; around !== undefined; around = around.parent) {
    if (!ts.isBlock(around) && !ts.isSourceFile(around)) continue;
    for (const one of around.statements) {
      if (ts.isFunctionDeclaration(one) && one.name?.text === used.text) return one;
      if (!ts.isVariableStatement(one)) continue;
      const named = one.declarationList.declarations.find((declared) => ts.isIdentifier(declared.name) && declared.name.text === used.text);
      if (named !== undefined) {
        // A function, or one a wrapper is given; an object made with some of its own is not one.
        const is = named.initializer;
        return is !== undefined && (ts.isArrowFunction(is) || ts.isFunctionExpression(is) || (ts.isCallExpression(is) && is.arguments.some((one) => ts.isArrowFunction(one) || ts.isFunctionExpression(one)))) ? is : null;
      }
    }
  }
  return null;
}

/** The store's writes a piece of routes.ts can reach, through the functions of that file it calls or names. */
function storeWrites(from: ts.Node, seen = new Set<ts.Node>()): Set<string> {
  const found = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAccessExpression(node) && node.expression.getText() === "storage" && !READS.test(node.name.text)) found.add(node.name.text);
    if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) && !(ts.isPropertyAssignment(node.parent) && node.parent.name === node)) {
      const stands = functionNamed(node);
      if (stands !== null && !seen.has(stands)) {
        seen.add(stands);
        storeWrites(stands, seen).forEach((one) => found.add(one));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(from);
  return found;
}

/** Each GET route of a file, with the writes its handlers reach. */
function getsOf(file: ts.SourceFile): Array<{ at: string; writes: string[] }> {
  const gets: Array<{ at: string; writes: string[] }> = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && /^app\.(get|all)$/.test(node.expression.getText())) {
      const [at, ...handlers] = node.arguments;
      if (at !== undefined && ts.isStringLiteralLike(at) && handlers.length > 0) {
        gets.push({ at: at.text, writes: Array.from(new Set(handlers.flatMap((one) => Array.from(storeWrites(one))))).sort() });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return gets;
}

describe("the code of every GET", () => {
  it("reaches no write of the store, but for those named, and each of those still does", () => {
    const gets = getsOf(routes);
    expect(gets.length).toBeGreaterThan(90);
    const writing = Object.fromEntries(gets.filter((one) => one.writes.length > 0).map(({ at, writes }) => [at, writes]));
    expect(writing).toEqual(Object.fromEntries(Object.entries(ALLOWED).map(([at, { writes }]) => [at, writes])));
  });

  it("the rule sees a write behind a branch, behind another function, and under a name nobody has used yet", () => {
    const planted = ts.createSourceFile("planted.ts", `
      const seen = async (id: string) => { if (id) await storage.touchRow(id); };
      function far(id: string) { return seen(id); }
      app.get("/a", async (req, res) => { if (req.query.x) await storage.deleteClient("1"); res.json(await storage.getClient("1")); });
      app.get("/b", handler(async (req) => far(req.params.id)));
      app.get("/c", async (_req, res) => res.json(await storage.listClients()));
      app.post("/d", async () => storage.createClient({}));`, ts.ScriptTarget.Latest, true);
    expect(getsOf(planted)).toEqual([{ at: "/a", writes: ["deleteClient"] }, { at: "/b", writes: ["touchRow"] }, { at: "/c", writes: [] }]);
  });
});

describe("every GET, asked for", () => {
  const ENV = ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_USER", "ATHENA_FAILSAFE_PASSWORD"] as const;
  const saved = Object.fromEntries(ENV.map((key) => [key, process.env[key]]));
  let engine: http.Server;
  let plane: ControlPlaneStandIn;
  let app: Express;
  const asked: string[] = [];

  beforeAll(async () => {
    engine = http.createServer((req, res) => {
      asked.push(`${req.method} ${req.url}`);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(req.url === "/api/scans/active" ? { active: [] } : { status: "ok" }));
    });
    await new Promise<void>((ready) => engine.listen(0, "127.0.0.1", ready));
    plane = await controlPlaneStandIn();
    Object.assign(process.env, {
      ATHENA_ENGINE_URL: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, ATHENA_ENGINE_KEY: "ce_op_test", // pragma: allowlist secret
      ATHENA_FAILSAFE_URL: plane.url, ATHENA_FAILSAFE_USER: "svc-failsafe", ATHENA_FAILSAFE_PASSWORD: "svc-password", // pragma: allowlist secret
    });
    vi.resetModules();
    app = await makeApp();
  }, 60_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await plane.close();
    await new Promise<void>((done) => { engine.closeAllConnections(); engine.close(() => done()); });
    for (const key of ENV) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  });

  it("writes nothing to the store, the engine or Athena-Backend", async () => {
    const admin = request.agent(app);
    await admin.post("/api/auth/login").send({ username: "admin", password: TEST_ADMIN_PASSWORD });
    const made = async (at: string, body: object) => {
      const res = await admin.post(at).send(body);
      expect(res.status, `${at} ${JSON.stringify(res.body)}`).toBe(201);
      return res.body.id as string;
    };
    const client = await made("/api/clients", { name: "one", company: "one", email: "one@example.invalid" });
    const site = await made("/api/sites", { clientId: client, url: "https://one.example", name: "one" });
    const test = await made("/api/tests", { clientId: client, siteId: site, testType: "web" });
    const document = await made("/api/documents", { clientId: client, title: "one", documentType: "report" });
    const me = (await admin.get("/api/auth/check")).body.user.id as string;

    const { storage } = await import("../server/storage-unified");
    const store = storage as unknown as Record<string, (...args: unknown[]) => unknown>;
    const names = new Set<string>();
    for (let at: object | null = storage as object; at !== null && at !== Object.prototype; at = Object.getPrototypeOf(at)) Object.getOwnPropertyNames(at).forEach((one) => names.add(one));
    const watched = Array.from(names).filter((one) => !READS.test(one) && typeof store[one] === "function");
    expect(watched).toEqual(expect.arrayContaining(["createClient", "updateTestWith", "deleteUser", "revokeApiKey", "createActivityLog"]));
    const written: string[] = [];
    let now = "";
    for (const one of watched) {
      const real = store[one].bind(storage);
      store[one] = (...args: unknown[]) => { written.push(`${now}: ${one}`); return real(...args); };
    }

    const table = (app as unknown as { _router: { stack: Array<{ route?: { path: string | string[]; methods: Record<string, boolean> } }> } })._router.stack;
    const gets = table.flatMap(({ route }) => (route?.methods.get ? [route.path].flat().filter((at) => at.startsWith("/api") || at === "/health") : []));
    expect(gets.length).toBeGreaterThan(90);
    const from = plane.seen.length, engineFrom = asked.length;
    const idOf = (route: string) => (route.includes("/clients/") ? client : route.includes("/sites/") ? site : /\/(tests|scans)\//.test(route) ? test : route.includes("/documents/") ? document
      : route.includes("/users/") ? me : "11111111-2222-4333-8444-555555555555");
    let answered = 0;
    for (const route of gets) {
      now = route;
      const res = await admin.get(route.replace(/:[A-Za-z]+/g, idOf(route))).buffer(true).timeout({ response: 20_000, deadline: 30_000 });
      if (res.status === 200) answered += 1;
    }
    const allowed = Object.entries(ALLOWED).flatMap(([at, { writes }]) => writes.map((write) => `${at}: ${write}`));
    expect(written.filter((one) => !allowed.includes(one))).toEqual([]);
    expect(plane.seen.slice(from).filter((one) => one.method !== "GET" && !one.path.startsWith("/api/token/")).map((one) => `${one.method} ${one.path}`)).toEqual([]);
    expect(asked.slice(engineFrom).filter((one) => !one.startsWith("GET "))).toEqual([]);
    expect(answered, "how many answered what they were asked for").toBeGreaterThan(40);

    // The watch sees a write that is made: the client's own route, last.
    now = "a write";
    await made("/api/clients", { name: "two", company: "two", email: "two@example.invalid" });
    expect(written).toEqual(expect.arrayContaining(["a write: createClient", "a write: createActivityLog"]));
  }, 180_000);
});
