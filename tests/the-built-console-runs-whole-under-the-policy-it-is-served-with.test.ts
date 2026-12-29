import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { build } from "vite";

import viteConfig from "../vite.config";
import { makeApp } from "./helpers";
import { browserHere, openBrowser, type Browser, type Page } from "./helpers/browser";
import { controlPlaneStandIn, type ControlPlaneStandIn } from "./helpers/control-plane-stand-in";
import { hybridBackendStandIn, type HybridBackendStandIn } from "./helpers/hybrid-backend-stand-in";
import { TEST_ADMIN_PASSWORD } from "./test-admin";

/**
 * The console served to a browser says what its page may load and run
 * (server/built-client.ts): its own scripts, its own styles, its own answers,
 * and nothing else. Whether the page needs more is not to be read off the
 * source -- a library adds a style of its own when a menu opens -- so the client
 * is built here as `npm run build:client` builds it, served as production serves
 * it, and every page of it opened in a real browser, which reports each thing
 * the policy refused.
 *
 * SAFETY: no stop may depend on any of it. The API answers carry no policy; and
 * a scan's Stop, the kill switch and a failsafe pause are pressed here under the
 * policy, and again with everything the policy could refuse on the page refused.
 */

const TOKEN = "c".repeat(64);
/** Every page a signed-in administrator can open (client/src/App.tsx), and one that is none. */
const PAGES = [
  "/dashboard", "/stops", "/link-sign-in", "/athena", "/clients", "/tests", "/documents", "/pentest", "/findings", "/assurance", "/authority", "/engagements",
  "/economics", "/compliance", "/classify-cve", "/ai-health", "/audit-logs", "/rule-map", "/ai-chat", "/classifiers", "/evidence", "/settings",
  "/admin", "/ai-control", "/deletion", "/failsafe", "/no-such-page",
];

const executable = browserHere();
if (executable === null && process.env.CI) throw new Error("no browser was found to open the console in (CHROME_PATH names one)");

/** An engine whose runs go on until they are stopped. */
async function engineStandIn() {
  const stops: string[] = [];
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      const abort = /^\/api\/scans\/([^/]+)\/abort$/.exec(url);
      if (abort) stops.push(decodeURIComponent(abort[1]));
      const run = /^\/api\/scans\/([^/]+)$/.exec(url)?.[1];
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(abort ? { run_id: abort[1], state: "aborting" } : url === "/api/scans/active" ? { active: [] }
        : run ? { run_id: run, state: "running", done: false, result: {} } : { status: "ok" }));
    });
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return { stops, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

const made: string[] = [];
const servers: http.Server[] = [];
let engine: Awaited<ReturnType<typeof engineStandIn>>;
/** One backend to the console: the record and the assurance routes of the one stand-in, the failsafe routes of the other. */
let record: HybridBackendStandIn;
let plane: ControlPlaneStandIn;
let storage: (typeof import("../server/storage-unified"))["storage"];
let browser: Browser;
let page: Page;
let clientId = "";
/** The console as it is served; and as it would be if its page named no style the policy takes (an old page, a proxy that rewrote it). */
let base = "";
let bare = "";

async function served(directory: string): Promise<string> {
  const app = express();
  const { serveBuiltClient } = await import("../server/built-client");
  const console = await makeApp();
  app.use(console);
  serveBuiltClient(app, directory);
  const server = http.createServer(app);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe.skipIf(executable === null)("the built console, in a browser", () => {
  beforeAll(async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "athena-built-client-"));
    made.push(out);
    const mode = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    await build({ ...viteConfig, configFile: false, logLevel: "silent", mode: "production", build: { ...viteConfig.build, outDir: path.join(out, "public") } });
    process.env.NODE_ENV = mode;
    fs.cpSync(path.join(out, "public"), path.join(out, "bare"), { recursive: true });
    const index = path.join(out, "bare", "index.html");
    fs.writeFileSync(index, fs.readFileSync(index, "utf8").replace(/ nonce="[^"]*"/g, ""));

    engine = await engineStandIn();
    record = await hybridBackendStandIn({ engine: { url: engine.url, key: "backend-key" }, serviceToken: TOKEN, assurance: true });
    plane = await controlPlaneStandIn({ serviceToken: TOKEN });
    const backend = http.createServer((req, res) => {
      const to = req.url?.startsWith("/api/failsafe/") ? plane.url : record.url;
      req.pipe(http.request(`${to}${req.url}`, { method: req.method, headers: req.headers }, (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      }).on("error", () => res.destroy()));
    });
    await new Promise<void>((ready) => backend.listen(0, "127.0.0.1", ready));
    servers.push(backend);
    process.env.ATHENA_ENGINE_URL = engine.url;
    process.env.ATHENA_ENGINE_KEY = "dashboard-key";
    process.env.ATHENA_FAILSAFE_URL = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
    process.env.ATHENA_FAILSAFE_SERVICE_TOKEN = TOKEN;
    process.env.ATHENA_FAILSAFE_ENGINE_ID = "engine-1";
    base = await served(path.join(out, "public"));
    bare = await served(path.join(out, "bare"));
    storage = (await import("../server/storage-unified")).storage;
    clientId = (await storage.createClient({ name: "Drawn", company: "Drawn", email: "d@d.test" })).id;
    const found = (severity: string) => ({ type: "missing_security_header", severity, url: "https://k.example/", message: `a ${severity} finding` });
    await storage.createTest({
      clientId, testType: "penetration_test", status: "completed", vulnerabilitiesFound: 2, highCount: 1, lowCount: 1, severity: "high",
      findings: { runId: "run-done", target: "https://k.example/", results: [found("high"), found("low")] },
    });

    browser = await openBrowser(executable!);
    page = await browser.page();
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: "window.__refused = []; document.addEventListener('securitypolicyviolation', (one) => window.__refused.push(`${one.effectiveDirective} ${one.blockedURI} ${one.sample}`));",
    });
  }, 600_000);

  afterAll(async () => {
    await browser?.close();
    for (const server of servers) { server.closeAllConnections(); server.close(); }
    engine?.close();
    await record?.close();
    await plane?.close();
    for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
    for (const name of ["ATHENA_ENGINE_URL", "ATHENA_ENGINE_KEY", "ATHENA_FAILSAFE_URL", "ATHENA_FAILSAFE_SERVICE_TOKEN", "ATHENA_FAILSAFE_ENGINE_ID"]) delete process.env[name];
  }, 60_000);

  const refused = () => page.evaluate<string[]>("window.__refused");
  const pressed = (testId: string) => page.evaluate(`document.querySelector('[data-testid="${testId}"]').click()`);
  const shown = (testId: string, what = testId) => page.until(`(() => { const one = document.querySelector('[data-testid="${testId}"]'); return one && !one.disabled; })()`, what);

  async function open(at: string) {
    page.events.length = 0;
    await page.send("Page.navigate", { url: at });
    await page.until(`location.href.startsWith(${JSON.stringify(at)}) && document.readyState === "complete" && document.querySelector("h1, h2")`, `${at} is drawn`);
    // Until everything it asked for has come, for a quarter of a second.
    const count = (name: string) => page.events.filter((one) => one.method === `Network.${name}`).length;
    for (let quiet = 0, tries = 0; quiet < 5 && tries < 400; tries += 1) {
      quiet = count("requestWillBeSent") <= count("loadingFinished") + count("loadingFailed") ? quiet + 1 : 0;
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  /** Signed in by the form, as a person signs in. */
  async function signedIn(to: string) {
    await page.send("Network.clearBrowserCookies");
    await open(`${to}/`);
    await shown("input-username");
    for (const [testId, value] of [["input-username", "admin"], ["input-password", TEST_ADMIN_PASSWORD]]) {
      await page.evaluate(`document.querySelector('[data-testid="${testId}"]').focus()`);
      await page.send("Input.insertText", { text: value });
    }
    await pressed("button-signin");
    await page.until("!document.querySelector('[data-testid=\"button-signin\"]') && document.querySelector('nav, header')", "the console, signed in");
  }

  it("the page names what it may load and run, and the API's answers name nothing", async () => {
    const answer = await fetch(`${base}/`);
    const policy = answer.headers.get("content-security-policy") ?? "";
    const directives = new Map(policy.split(";").map((one) => { const [name, ...sources] = one.trim().split(/\s+/); return [name, sources.join(" ")]; }));
    expect(directives.get("default-src")).toBe("'none'");
    expect(directives.get("script-src"), "no script but the console's own files").toBe("'self'");
    expect(directives.get("font-src"), "no face but the console's own files").toBe("'self'");
    for (const name of ["base-uri", "form-action", "frame-ancestors"]) expect(directives.get(name), name).toBe("'none'");
    expect(policy).not.toMatch(/unsafe|https?:|\*/);

    const nonce = /'nonce-([^']+)'/.exec(directives.get("style-src") ?? "")?.[1] ?? "";
    expect(Buffer.from(nonce, "base64").length).toBeGreaterThanOrEqual(16);
    expect(await answer.text(), "the page is told it").toContain(`nonce="${nonce}"`);
    const again = (await fetch(`${base}/index.html`)).headers.get("content-security-policy") ?? "";
    expect(again, "every page has its own").toContain("'nonce-");
    expect(again).not.toContain(nonce);

    for (const where of ["/api/auth/me", "/api/tests", "/health"]) expect((await fetch(`${base}${where}`)).headers.get("content-security-policy"), where).toBeNull();
  });

  it("signs in, and is refused nothing on any page, nor on any menu, list or dialog opened there", async () => {
    await signedIn(base);
    expect(await refused(), "signing in").toEqual([]);
    const opened = new Set<string>();
    for (const where of PAGES) {
      await open(`${base}${where}`);
      expect(await refused(), where).toEqual([]);
      expect(await page.evaluate<number>("document.querySelectorAll('h1').length"), `${where} is drawn`).toBeGreaterThan(0);
      // The bar at the top is the same on every page: its menu is opened on the first.
      const popups = where === PAGES[0] ? "[role=combobox], [aria-haspopup]" : "main [role=combobox], main [aria-haspopup]";
      const many = await page.evaluate<number>(`document.querySelectorAll('${popups}').length`);
      for (let which = 0; which < many; which += 1) {
        await page.evaluate(`(() => {
          const one = document.querySelectorAll('${popups}')[${which}];
          if (!one || one.disabled) return;
          for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
            one.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
          }
        })()`);
        const role = await page.until<string>("document.querySelector('[role=listbox], [role=menu], [role=dialog], [role=alertdialog]')?.getAttribute('role')", "it opens", 2_000).catch(() => null);
        if (role !== null) opened.add(role);
        expect(await refused(), `${where}, its popup ${which + 1} of ${many} opened (${role})`).toEqual([]);
        for (let tries = 0; tries < 5; tries += 1) {
          await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
          await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
          const gone = await page.until("!document.querySelector('[role=listbox], [role=menu], [role=dialog], [role=alertdialog]')", "it closes", 1_000).catch(() => false);
          if (gone) break;
        }
      }
    }
    expect(Array.from(opened).sort(), "each kind was opened").toEqual(expect.arrayContaining(["dialog", "listbox", "menu"]));
  }, 600_000);

  /** The three stops, each pressed on its page; what each did is asked of the engine and the backend. */
  async function everyStop(at: string) {
    const running = async (runId: string) => (await storage.createTest({
      clientId, testType: "penetration_test", status: "running", findings: { runId, target: "https://k.example/", results: [] },
    })).id;
    const which = at === base ? "as-served" : "bare";
    const scan = await running(`run-${which}-stop`);
    await open(`${at}/athena?test=${scan}`);
    await shown("button-stop-scan");
    await pressed("button-stop-scan");
    await page.until("document.body.innerText.length > 0", "the page stands");
    await expect.poll(() => engine.stops, { timeout: 30_000 }).toContain(`run-${which}-stop`);

    const before = plane.seen.length;
    await open(`${at}/failsafe`);
    await shown("button-draft-pause");
    await pressed("button-draft-pause");
    await shown("button-confirm-draft");
    await pressed("button-confirm-draft");
    await expect.poll(() => plane.seen.slice(before).some((one) => one.method === "POST" && one.path === "/api/failsafe/commands/"), { timeout: 30_000 }).toBe(true);

    await running(`run-${which}-kill`);
    await open(`${at}/ai-control`);
    await shown("button-kill-switch");
    await pressed("button-kill-switch");
    await shown("button-confirm-kill-switch");
    await pressed("button-confirm-kill-switch");
    await expect.poll(() => engine.stops, { timeout: 30_000 }).toContain(`run-${which}-kill`);
    // Everything back on, for the pages after this one.
    await shown("button-reactivate");
    await pressed("button-reactivate");
    await shown("button-kill-switch");
  }

  it("a scan's Stop, a failsafe pause and the kill switch each go from their buttons", async () => {
    await signedIn(base);
    await everyStop(base);
    expect(await refused()).toEqual([]);
  }, 300_000);

  it("the stop in the corner leads to the stops and they go, with every picture, face and later file lost", async () => {
    await signedIn(base);
    await page.send("Network.setBlockedURLs", { urls: ["*.avif", "*.webp", "*.svg", "*.png", "*.woff2", "*.woff", "*Palette*", "*Chart*", "*chartText*"] });
    try {
      await open(`${base}/dashboard`);
      const [right, top, width, height, on] = await page.evaluate<[number, number, number, number, boolean]>(`(() => {
        const one = document.querySelector('[data-testid="link-top-stops"]'), at = one.getBoundingClientRect();
        const over = document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2);
        return [document.documentElement.clientWidth - at.right, at.top, at.width, at.height, one.contains(over)];
      })()`);
      expect([Math.round(right), Math.round(top), width, height, on]).toEqual([24, 12, 104, 40, true]);
      await pressed("link-top-stops");
      await shown("button-stop-every-scan");
      const run = (await storage.createTest({ clientId, testType: "penetration_test", status: "running", findings: { runId: "run-corner", target: "https://k.example/", results: [] } })).id;
      expect(run).toBeTruthy();
      await pressed("button-stop-every-scan");
      await expect.poll(() => engine.stops, { timeout: 30_000 }).toContain("run-corner");
    } finally { await page.send("Network.setBlockedURLs", { urls: [] }); }
  }, 300_000);

  it("and each goes all the same with everything refused that the policy could refuse", async () => {
    await signedIn(bare);
    await everyStop(bare);
    // The policy did refuse something here: a dialog's own style.
    await open(`${bare}/failsafe`);
    await shown("button-draft-pause");
    await pressed("button-draft-pause");
    await shown("button-confirm-draft");
    expect((await refused()).join()).toContain("style-src");
  }, 300_000);
});
