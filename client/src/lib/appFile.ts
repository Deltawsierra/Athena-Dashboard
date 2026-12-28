/**
 * A file this app serves, saved inside the app with the person's own session.
 *
 * The desktop app opens no window and hands no URL to the system browser
 * (electron-main.cjs). So a file of the app's own -- the backend report relayed
 * at /api/scans/:id/backend-pdf, a document stored as a path on this origin --
 * is read here, on the app's origin, with the session cookie, and saved from a
 * Blob. The system browser used to get these, with no session, and answered
 * the report's relay with a 401.
 *
 * Only a path on this app's own origin is such a file. A URL to anywhere else,
 * stored in the app's data, is text with a copy button (components/StoredUrl.tsx,
 * components/TargetUrl.tsx), never a one-click open.
 *
 * Every file the app saves from a Blob URL -- these, the CSV of the findings on
 * screen (lib/csvFile.ts), and the JSON the pages build (the AI-BOM's export, the
 * assurance receipt's view, the incident pack, the signed Financial Exposure
 * Receipt) -- has that URL revoked here, by
 * revokeBlobUrlLater, and nowhere else.
 */
import { throwIfResNotOk } from "@/lib/queryClient";
import { withoutTrailing } from "@shared/trim";

/**
 * The path of `stored` when it names a file on this app's own origin -- a path
 * from the root ("/documents/q3.pdf") or an absolute http(s) URL whose origin is
 * this one -- and null for anything else: another origin, a protocol-relative or
 * backslashed path that resolves to another host, another scheme, or no URL at all.
 */
export function appFilePath(stored: string, origin: string = window.location.origin): string | null {
  let absolute: URL | null = null;
  try {
    absolute = new URL(stored);
  } catch {
    absolute = null;
  }
  if (absolute !== null) {
    if (absolute.protocol !== "http:" && absolute.protocol !== "https:") return null;
    return absolute.origin === origin ? `${absolute.pathname}${absolute.search}` : null;
  }
  if (!stored.startsWith("/")) return null;
  let resolved: URL;
  try {
    resolved = new URL(stored, origin);
  } catch {
    return null;
  }
  return resolved.origin === origin ? `${resolved.pathname}${resolved.search}` : null;
}

/** The file name a path ends in ("q3.pdf"), or `fallback` when it ends in none. */
export function fileNameOf(path: string, fallback: string): string {
  const last = path.split("?")[0].split("/").pop() ?? "";
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    name = last;
  }
  return /\.[A-Za-z0-9]{1,8}$/.test(name) ? name : fallback;
}

/** The longest file name a save is given: long enough to read, short of every file system's limit. */
export const FILE_NAME_MAX = 120;

/** White space or a dot: what Windows drops from the end of a file name. */
const blankOrDot = (character: string): boolean => /[\s.]/.test(character);

/**
 * A name a saved file may be given, from text that may have come from a target,
 * an engine or a finding (a deployment's name, a finding's id, a document's
 * title): a name, never a path, never a hidden or reordered one, never a
 * formula a spreadsheet would run when the file is opened from a listing.
 *
 *   - control characters, and characters that hide or reorder text (the
 *     right-to-left override, zero-width marks), are removed: "\u202Egnp.exe"
 *     would otherwise save as a name that reads "exe.png";
 *   - path separators and the characters no Windows file name may hold
 *     (< > : " / \ | ? *) become "_", so a name is never a path;
 *   - a leading dot, dash, space, or formula character (= + - @) is removed,
 *     so the name is neither hidden nor read as a formula or an option;
 *   - trailing dots and spaces are removed (Windows drops them), runs of white
 *     space become one space, and a reserved device name (CON, NUL, COM1...)
 *     is prefixed "_";
 *   - longer than FILE_NAME_MAX, it is cut, keeping its extension.
 *
 * Nothing left: `fallback`, cleaned the same way.
 */
export function safeFileName(name: string, fallback = "download"): string {
  let clean = String(name)
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\ufff9-\ufffb]/g, "")
    // A valid pair is matched first and kept; a surrogate left over is alone, and removed.
    // (No lookbehind and no u flag: an older Safari parses neither, and the build targets below ES6.)
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (found) => (found.length === 2 ? found : ""))
    .replace(/[<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^[\s.\-=+@]+/, "");
  clean = withoutTrailing(clean, blankOrDot);
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(clean)) clean = `_${clean}`;
  if (clean.length > FILE_NAME_MAX) {
    const dot = clean.lastIndexOf(".");
    const extension = dot > 0 && clean.length - dot <= 9 ? clean.slice(dot) : "";
    clean = withoutTrailing(clean.slice(0, FILE_NAME_MAX - extension.length), blankOrDot) + extension;
  }
  if (clean === "") return fallback === "download" ? "download" : safeFileName(fallback, "download");
  return clean;
}

/** How long a saved file's Blob URL is kept before it is revoked: long enough for the download to have read it. */
export const BLOB_URL_KEPT_MS = 60_000;

/**
 * Revoke a saved file's Blob URL BLOB_URL_KEPT_MS from now, never now. The
 * download a link's click starts reads the Blob URL after the click returns,
 * and in Chromium (so in the desktop app) a URL revoked at once can leave the
 * save failed or empty. Each in-app download revokes its Blob URL through this.
 */
export function revokeBlobUrlLater(url: string): void {
  setTimeout(() => URL.revokeObjectURL(url), BLOB_URL_KEPT_MS);
}

/** Save a Blob as `fileName`, cleaned (safeFileName). Throws where the browser refuses it. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    // Never put on the page: a detached link's click starts the download in Chromium.
    const link = document.createElement("a");
    link.href = url;
    link.download = safeFileName(fileName);
    link.click();
  } finally {
    // Later, not now: the download the click starts reads the Blob URL after
    // this returns, and a URL revoked at once can leave the save failed or empty.
    revokeBlobUrlLater(url);
  }
}

/**
 * Read `path` from this app's origin with the session's cookie and save it as
 * `fileName`. A refusal is thrown with the server's sentence (a 401 also sends
 * the person to sign in, as every read does). An answer that is the app's own
 * page, not a file, is refused: the server answers a path it has no file at
 * with the page itself, and saving that as "q3.pdf" would be a file that is not one.
 */
export async function saveAppFile(path: string, fileName: string): Promise<void> {
  const response = await fetch(path, { credentials: "include" });
  await throwIfResNotOk(response);
  if (/^text\/html\b/i.test(response.headers.get("Content-Type") ?? "")) {
    throw new Error("This app holds no file at that address.");
  }
  saveBlob(await response.blob(), fileName);
}

/**
 * The same for a page to print that Athena-Backend made: it is `text/html`, and is a file only where
 * the server says so (an attachment, server/economics.ts `relayPage`). The app's own page never is.
 */
export async function savePage(path: string, name: string): Promise<void> {
  const response = await fetch(path, { credentials: "include" });
  await throwIfResNotOk(response);
  if (!/^attachment\b/i.test(response.headers.get("Content-Disposition") ?? "")) throw new Error("This app holds no file at that address.");
  saveBlob(await response.blob(), `${name}.html`);
}
