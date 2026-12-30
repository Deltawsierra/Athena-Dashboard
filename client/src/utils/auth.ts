import type { PublicUser } from "@shared/schema";
import { signedOutFrom, type SignedOut } from "@shared/signed-out";
import { OWN_PAGE } from "@shared/own-page";

/**
 * Session-based authentication.
 *
 * The server owns the session and the browser holds an httpOnly cookie it
 * cannot read, so there is no token in localStorage for a caller to forge.
 * Every question about identity goes to the server.
 */

// The page and the API are served from the same origin, in development
// and in the packaged app alike, so requests are relative.
const API_BASE = "";

function apiUrl(path: string): string {
  return path.startsWith("http") ? path : `${API_BASE}${path}`;
}

export interface AuthState {
  authenticated: boolean;
  user: PublicUser | null;
  /** Why this browser is not signed in, when the server ended its session itself. */
  signedOut?: SignedOut | null;
  /**
   * Why whether anybody is signed in is not known: the check failed, or was not answered in
   * CHECK_MS. Absent where the server said. It is not "nobody is signed in": what must not wait
   * on knowing -- the kill switch -- is offered then (App.tsx).
   */
  unread?: string;
  /** An emergency session (server/emergency.ts): whose code it is. It has no user, and sends stops only. */
  emergency?: { holder: string };
  /** A session opened through the identity provider that holds only its stops now, and why (server/auth.ts whyStopsOnly). */
  stopsOnly?: "old" | "refused" | "silent";
  /** That provider is a SAML one: signing in again begins there. */
  through?: "saml";
}

/** The longest the session's check is waited for before the page goes on without it. */
export const CHECK_MS = 5_000;

export async function checkAuth(): Promise<AuthState> {
  const cut = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new Error(`this server did not answer in ${CHECK_MS / 1000} s`)); cut.abort(); }, CHECK_MS);
  });
  try {
    const res = await Promise.race([fetch(apiUrl("/api/auth/check"), { credentials: "include", signal: cut.signal }), late]);
    // 401 is the server's own word that nobody is signed in.
    if (!res.ok) return { authenticated: false, user: null, ...(res.status === 401 ? {} : { unread: `this server answered HTTP ${res.status}` }) };
    const data = (await Promise.race([res.json(), late])) as { authenticated?: boolean; user?: PublicUser; emergency?: { holder?: unknown }; stopsOnly?: unknown; through?: unknown };
    const holder = data.emergency?.holder;
    const why = (["old", "refused", "silent"] as const).find((one) => one === data.stopsOnly);
    return {
      authenticated: Boolean(data.authenticated), user: data.user ?? null, signedOut: signedOutFrom(data),
      ...(typeof holder === "string" ? { emergency: { holder } } : {}),
      ...(why !== undefined ? { stopsOnly: why } : {}),
      ...(data.through === "saml" ? { through: "saml" as const } : {}),
    };
  } catch (cause) {
    // Server unreachable is treated as signed out rather than a crash, and said to be unread.
    return { authenticated: false, user: null, unread: cause instanceof Error ? cause.message : String(cause) };
  } finally {
    clearTimeout(timer);
  }
}

/** A sign-in that is slowed (server/sign-in-pace.ts): the server's words, and when it is sent again. */
export interface SlowedSignIn {
  message: string;
  seconds: number;
}

/**
 * Sign in. One the server says to send again later is, by itself, when it said:
 * `slowed` is told each time, and `signal` gives it up.
 */
export async function login(
  username: string, password: string, { slowed, signal }: { slowed?: (wait: SlowedSignIn) => void; signal?: AbortSignal } = {},
): Promise<PublicUser> {
  const res = await fetch(apiUrl("/api/auth/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json", [OWN_PAGE]: "1" },
    credentials: "include",
    body: JSON.stringify({ username, password }),
    signal,
  });

  if (!res.ok) {
    if (res.status === 401) throw new Error("Incorrect user name or password.");
    const body = await res.json().catch(() => null);
    const seconds = res.status === 429 && body !== null && typeof body === "object" ? (body as { tryAgainInSeconds?: unknown }).tryAgainInSeconds : null;
    if (typeof seconds === "number" && seconds > 0 && seconds <= 600) {
      slowed?.({ message: typeof body.message === "string" ? body.message : "The next answer takes longer.", seconds });
      await new Promise<void>((again, giveUp) => {
        const timer = setTimeout(again, seconds * 1_000);
        signal?.addEventListener("abort", () => { clearTimeout(timer); giveUp(new DOMException("given up", "AbortError")); }, { once: true });
      });
      return login(username, password, { slowed, signal });
    }
    throw new Error(
      body && typeof body.message === "string" ? body.message : "Sign in failed. Please try again.",
    );
  }

  const data = (await res.json()) as { user: PublicUser };
  return data.user;
}

/** Sign in with an emergency code: a session that sends stops and nothing else. Whose code it is, or the server's own sentence. */
export async function emergencySignIn(code: string, drill: boolean): Promise<{ holder: string }> {
  const res = await fetch(apiUrl("/api/auth/emergency"), {
    method: "POST",
    headers: { "Content-Type": "application/json", [OWN_PAGE]: "1" },
    credentials: "include",
    body: JSON.stringify({ code, drill }),
  });
  const body = (await res.json().catch(() => null)) as { emergency?: { holder?: unknown }; message?: unknown } | null;
  if (!res.ok || typeof body?.emergency?.holder !== "string") {
    throw new Error(typeof body?.message === "string" ? body.message : `The code was not taken (status ${res.status}). Send it again.`);
  }
  return { holder: body.emergency.holder };
}

/**
 * Set a new password (POST /api/auth/change-password). The server's sentence
 * is the error when it refuses: wrong current password, or a new one that is
 * too short, unchanged, a legacy default or the username.
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<PublicUser> {
  const res = await fetch(apiUrl("/api/auth/change-password"), {
    method: "POST",
    headers: { "Content-Type": "application/json", [OWN_PAGE]: "1" },
    credentials: "include",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const body = (await res.json().catch(() => null)) as { user?: PublicUser; message?: unknown; error?: unknown } | null;
  if (!res.ok || !body?.user) {
    const said = typeof body?.message === "string" ? body.message : typeof body?.error === "string" ? body.error : null;
    throw new Error(said ?? `The password was not changed (status ${res.status}).`);
  }
  return body.user;
}

/** Whether the account must set a new password before anything else. */
export function mustChangePassword(user: PublicUser | null): boolean {
  return user?.mustChangePassword === true;
}

export async function logout(): Promise<void> {
  // Clearing local state matters more than the network result, so failures here
  // are deliberately ignored.
  await fetch(apiUrl("/api/auth/logout"), { method: "POST", credentials: "include", headers: { [OWN_PAGE]: "1" } }).catch(() => undefined);
}

export function isAdmin(user: PublicUser | null): boolean {
  return user?.role === "admin";
}
