/**
 * Why a console was signed out, when the server ended its session itself: said by
 * the 401 its next request gets and by GET /api/auth/check (server/session-cap.ts),
 * and on the sign-in page (pages/Login.tsx).
 */
export interface SignedOut {
  /** The whole sentence, for a person. */
  message: string;
  /** When, ISO. */
  at: string;
}

/** What an answer says of it; null when it says nothing that can be read. */
export function signedOutFrom(answer: unknown): SignedOut | null {
  const said = answer !== null && typeof answer === "object" ? (answer as { signedOut?: unknown }).signedOut : null;
  if (said === null || typeof said !== "object") return null;
  const { message, at } = said as Record<string, unknown>;
  return typeof message === "string" && message !== "" && typeof at === "string" ? { message, at } : null;
}
