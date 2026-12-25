import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

/**
 * A real browser, for what only one can say: that the built console runs under
 * the policy it is served with. Chrome (or Chromium, or Edge) as the machine has
 * it, headless, spoken to over its debugging pipe; no package drives it.
 */

const PLACES = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ...[process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"]].filter((one) => one !== undefined).flatMap((dir) => [
    path.join(dir, "Google", "Chrome", "Application", "chrome.exe"), path.join(dir, "Microsoft", "Edge", "Application", "msedge.exe"),
  ]),
];

/** Where this machine has a browser; null when it has none. */
export function browserHere(): string | null {
  return PLACES.find((one) => one !== undefined && one !== "" && fs.existsSync(one)) ?? null;
}

type Params = Record<string, unknown>;
export interface BrowserEvent { method: string; params: Params }

export interface Page {
  send(method: string, params?: Params): Promise<Params>;
  /** Every event of the page since it was opened. */
  events: BrowserEvent[];
  /** The value of an expression in the page, awaited. */
  evaluate<T>(expression: string): Promise<T>;
  /** The value of an expression once it is truthy. */
  until<T>(expression: string, what: string, withinMs?: number): Promise<T>;
}

export interface Browser {
  page(): Promise<Page>;
  close(): Promise<void>;
}

export async function openBrowser(executable: string): Promise<Browser> {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "athena-browser-"));
  const child: ChildProcess = spawn(executable, [
    "--headless=new", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
    "--disable-background-networking", "--disable-component-update", "--disable-extensions", "--disable-sync", "--mute-audio",
    "--disable-dev-shm-usage", "--window-size=1400,1000", "--force-prefers-reduced-motion",
    // It reaches this machine and nothing else.
    "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
    // A container's root cannot use Chrome's own sandbox. Only this test's own page is ever opened.
    ...(process.platform === "linux" ? ["--no-sandbox"] : []),
    "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const to = child.stdio[3] as Writable;
  const from = child.stdio[4] as Readable;
  const waiting = new Map<number, { resolve: (value: Params) => void; reject: (cause: Error) => void }>();
  const pages = new Map<string, Page>();
  let last = 0;
  let ended: Error | null = null;
  const end = (cause: Error) => {
    ended ??= cause;
    for (const one of waiting.values()) one.reject(ended);
    waiting.clear();
  };
  child.once("error", end);
  child.once("exit", (code) => end(new Error(`the browser ended (${code})`)));
  to.on("error", end);

  const send = (method: string, params: Params = {}, sessionId?: string) => new Promise<Params>((resolve, reject) => {
    if (ended) { reject(ended); return; }
    const id = (last += 1);
    waiting.set(id, { resolve, reject });
    to.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
  });

  let rest = "";
  from.setEncoding("utf8");
  from.on("data", (chunk: string) => {
    const parts = (rest + chunk).split("\0");
    rest = parts.pop() ?? "";
    for (const part of parts) {
      const said = JSON.parse(part) as { id?: number; result?: Params; error?: { message: string }; method?: string; params?: Params; sessionId?: string };
      if (said.id !== undefined) {
        const asked = waiting.get(said.id);
        waiting.delete(said.id);
        if (said.error) asked?.reject(new Error(said.error.message));
        else asked?.resolve(said.result ?? {});
      } else if (said.sessionId !== undefined && said.method !== undefined) {
        pages.get(said.sessionId)?.events.push({ method: said.method, params: said.params ?? {} });
      }
    }
  });

  return {
    async page() {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = (await send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
      const page: Page = {
        events: [],
        send: (method, params) => send(method, params, sessionId),
        async evaluate<T>(expression: string) {
          const answer = (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId)) as
            { result: { value?: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } };
          if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
          return answer.result.value as T;
        },
        async until<T>(expression: string, what: string, withinMs = 30_000) {
          const by = Date.now() + withinMs;
          for (;;) {
            // A page being navigated away from has nothing to be asked.
            const value = await page.evaluate<T>(`(() => { const found = (${expression}); return found instanceof Node ? true : found; })()`).catch(() => undefined);
            if (value) return value;
            if (Date.now() > by) {
              const shown = await page.evaluate<string>("(document.querySelector('main') ?? document.body)?.innerText?.slice(0, 1500) ?? ''").catch(() => "");
              throw new Error(`${what}: not within ${withinMs / 1000} s. The page shows: ${shown}`);
            }
            await new Promise((r) => setTimeout(r, 50));
          }
        },
      };
      pages.set(sessionId, page);
      await Promise.all(["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"].map((one) => page.send(one)));
      return page;
    },
    async close() {
      const gone = new Promise<void>((done) => { if (child.exitCode !== null || child.signalCode !== null) done(); else child.once("exit", () => done()); });
      await send("Browser.close").catch(() => undefined);
      const forced = setTimeout(() => child.kill("SIGKILL"), 5_000);
      await gone;
      clearTimeout(forced);
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
  };
}
