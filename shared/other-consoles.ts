/**
 * Where the pages of the two other products are, for the page that answers their old addresses here
 * (server/other-consoles.ts, client/src/pages/MovedOut.tsx).
 */
export interface OtherConsoles {
  /** An https address that the operator set, or null where none is. */
  minotaur: string | null;
  achilles: string | null;
}

/** `address` as a link this console will draw: a plain https address, or null. */
export function plainHttps(address: unknown): string | null {
  if (typeof address !== "string") return null;
  try {
    const url = new URL(address);
    return url.protocol === "https:" && url.username === "" && url.password === "" ? url.href : null;
  } catch {
    return null;
  }
}
