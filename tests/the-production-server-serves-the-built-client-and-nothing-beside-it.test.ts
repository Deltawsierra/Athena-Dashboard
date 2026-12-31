import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn, type ChildProcess } from "child_process";
import express from "express";
import request from "supertest";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { build } from "esbuild";
import { aFreePort } from "./helpers/a-free-port";
import { TEST_ADMIN_PASSWORD } from "./test-admin";

/**
 * What the production server serves from disk (server/index-electron.ts
 * serveStatic, the server `npm start` and the desktop app run).
 *
 * The bundle lives in dist/ beside the store worker's, the built client in
 * dist/public. A file of the client is served as itself; any other path that is
 * not the API's is the app's to route, and answers its page; an API path never
 * answers a page; and nothing beside dist/public is reachable. Booted here as
 * `npm start` boots it: the bundle built as `npm run build` builds it, in a
 * process of its own, beside a client build of two small files.
 */

const ROOT = path.resolve(__dirname, "..");
const PAGE = '<!doctype html><title>the built page</title><meta property="csp-nonce" nonce="STYLE_NONCE">';
/** The page as served: its nonce written in. */
const SERVED = /^<!doctype html><title>the built page<\/title><meta property="csp-nonce" nonce="([A-Za-z0-9+/=]{24,})">$/;
const SCRIPT = "/* the built script */";

const made: string[] = [];
let server: ChildProcess | null = null;
let port = 0;
let said = "";

/** The path is sent as written: fetch would tidy `..` away before the server saw it. */
function get(where: string): Promise<{ status: number; type: string; policy: string | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: where, agent: false }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (piece: string) => { body += piece; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: String(res.headers["content-type"] ?? ""), policy: res.headers["content-security-policy"] as string | undefined, body }));
    }).on("error", reject);
  });
}

beforeAll(async () => {
  const { options } = createRequire(__filename)(path.join(ROOT, "build-electron-server.cjs")) as { options: Record<string, unknown> };
  // Under node_modules, so the bundles find better-sqlite3 there, as dist/ does.
  const out = fs.mkdtempSync(path.join(ROOT, "node_modules", ".athena-static-"));
  made.push(out);
  await build({ ...options, absWorkingDir: ROOT, logLevel: "silent", entryPoints: ["server/index-electron.ts"], outfile: path.join(out, "server-electron.cjs") });
  await build({ ...options, absWorkingDir: ROOT, logLevel: "silent", entryPoints: ["server/store-worker-main.ts"], outfile: path.join(out, "store-worker.cjs") });
  fs.mkdirSync(path.join(out, "public", "assets"), { recursive: true });
  fs.writeFileSync(path.join(out, "public", "index.html"), PAGE);
  fs.writeFileSync(path.join(out, "public", "assets", "app.js"), SCRIPT);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "athena-static-"));
  made.push(data);
  port = await aFreePort();
  server = spawn(process.execPath, [path.join(out, "server-electron.cjs")], {
    cwd: data,
    env: {
      PATH: process.env.PATH, HOME: data, NODE_ENV: "production", PORT: String(port), HOST: "127.0.0.1",
      ATHENA_DB_PATH: path.join(data, "athena.db"),
      // The session secret every test runs with (tests/setup.ts).
      SESSION_SECRET: process.env.SESSION_SECRET,
      ATHENA_INITIAL_ADMIN_PASSWORD: TEST_ADMIN_PASSWORD,
    },
  });
  server.stdout?.on("data", (piece) => { said += String(piece); });
  server.stderr?.on("data", (piece) => { said += String(piece); });
  const started = server;
  await vi.waitFor(async () => {
    const health = await get("/health").catch((cause: Error) => {
      throw new Error(`${cause.message}; the server ${started.exitCode === null ? "is running" : `ended with ${started.exitCode}`} and said: ${said.slice(-2000)}`);
    });
    expect(health.status, said.slice(-2000)).toBe(200);
  }, { timeout: 60_000, interval: 200 });
}, 120_000);

afterAll(async () => {
  if (server !== null && server.exitCode === null) {
    const gone = new Promise((done) => server!.once("exit", done));
    server.kill("SIGKILL");
    await gone;
  }
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("the production server", () => {
  it("serves a file of the built client as itself", async () => {
    const script = await get("/assets/app.js");
    expect(script).toMatchObject({ status: 200, body: SCRIPT });
    expect(script.type).toMatch(/javascript/);
  });

  it.each(["/", "/index.html", "/tests", "/assurance/some-deployment?tab=claims", "/assets/gone.js"])("answers %s, a path of the app's own, with its page and the page's policy", async (where) => {
    const page = await get(where);
    expect(page.status).toBe(200);
    expect(page.type).toMatch(/text\/html/);
    const nonce = SERVED.exec(page.body)?.[1];
    expect(nonce, page.body).toBeTruthy();
    expect(page.policy).toContain(`style-src 'self' 'nonce-${nonce}'`);
    expect(page.policy).toContain("default-src 'none'; script-src 'self'");
  });

  it.each(["/api/clients", "/api/no-such-route", "//api/clients", "/%61pi/clients"])("never answers %s, an API path, with a page", async (where) => {
    const answered = await get(where);
    expect(answered.status).toBeGreaterThanOrEqual(400);
    expect(answered.type).toMatch(/application\/json/);
    expect(answered.policy, "no policy goes on an API answer").toBeUndefined();
    expect(answered.body).not.toContain("the built page");
  });

  it.each(["/../server-electron.cjs", "/..%2fserver-electron.cjs", "/assets/..%2f..%2fstore-worker.cjs", "/%2e%2e/store-worker.cjs"])(
    "serves nothing beside the client's directory: %s", async (where) => {
      // The bundles are there to be found, one directory up.
      expect(fs.existsSync(path.join(made[0], "server-electron.cjs"))).toBe(true);
      const answered = await get(where);
      expect(answered.body.length, "a page or a refusal, never a bundle").toBeLessThan(5_000);
      expect(answered.body).not.toMatch(/require\(/);
    },
  );
});

/**
 * The server run from source in production (server/index.ts, server/vite.ts
 * serveStatic) looked for the client in server/public, where no build writes,
 * so it never started: "Could not find the build directory", with the build in
 * dist/public. It serves the folder the build's own configuration names now.
 */
describe("the server run from source in production", () => {
  it("serves the folder the client build writes, which the bundled server serves too", async () => {
    const { BUILT_CLIENT } = await import("../server/vite");
    const { resolveConfig } = await import("vite");
    // As `npm run build:client` reads it, by Vite itself.
    const build = await resolveConfig({ configFile: path.join(ROOT, "vite.config.ts"), logLevel: "silent" }, "build", "production");
    expect(BUILT_CLIENT).toBe(path.resolve(build.root, build.build.outDir));
    // The bundled server serves `public` beside itself (server/index-electron.ts).
    const bundle = /entryPoints: \['server\/index-electron\.ts'\], outfile: '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, "build-electron-server.cjs"), "utf8"))![1];
    expect(path.join(ROOT, path.dirname(bundle), "public")).toBe(BUILT_CLIENT);
  });

  it("serves a build's files as themselves, and its page for any other path", async () => {
    const { serveStatic } = await import("../server/vite");
    const app = express();
    serveStatic(app, path.join(made[0], "public"));
    expect((await request(app).get("/assets/app.js")).text).toBe(SCRIPT);
    const page = await request(app).get("/tests");
    expect(page.text).toMatch(SERVED);
    expect(page.headers["content-security-policy"]).toContain(SERVED.exec(page.text)![1]);
  });

  it("with ATHENA_CONTENT_POLICY=report-only, the page's policy is reported on and holds nothing back", async () => {
    process.env.ATHENA_CONTENT_POLICY = "report-only";
    try {
      const { serveStatic } = await import("../server/vite");
      const app = express();
      serveStatic(app, path.join(made[0], "public"));
      const page = await request(app).get("/");
      expect(page.headers["content-security-policy"]).toBeUndefined();
      expect(page.headers["content-security-policy-report-only"]).toContain("default-src 'none'; script-src 'self'");
    } finally {
      delete process.env.ATHENA_CONTENT_POLICY;
    }
  });

  it("does not start without a client build, and names the folder it looked in", async () => {
    const { serveStatic } = await import("../server/vite");
    const nowhere = path.join(made[0], "never-built");
    expect(() => serveStatic(express(), nowhere)).toThrow(`Could not find the build directory: ${nowhere}`);
  });
});
