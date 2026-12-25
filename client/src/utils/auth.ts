import type { PublicUser } from "@shared/schema";
import { signedOutFrom, type SignedOut } from "@shared/signed-out";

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
}

export async function checkAuth(): Promise<AuthState> {
  try {
    const res = await fetch(apiUrl("/api/auth/check"), { credentials: "include" });
    if (!res.ok) return { authenticated: false, user: null };
    const data = (await res.json()) as { authenticated?: boolean; user?: PublicUser };
    return { authenticated: Boolean(data.authenticated), user: data.user ?? null, signedOut: signedOutFrom(data) };
  } catch {
    // Server unreachable is treated as signed out rather than a crash.
    return { authenticated: false, user: null };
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
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ username, password }),
    signal,
  });

  if (!res.ok) {
    if (res.status === 401) throw new Error("Incorrect username or password.");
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

/**
 * Set a new password (POST /api/auth/change-password). The server's sentence
 * is the error when it refuses: wrong current password, or a new one that is
 * too short, unchanged, a legacy default or the username.
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<PublicUser> {
  const res = await fetch(apiUrl("/api/auth/change-password"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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
  await fetch(apiUrl("/api/auth/logout"), { method: "POST", credentials: "include" }).catch(() => undefined);
}

export function isAdmin(user: PublicUser | null): boolean {
  return user?.role === "admin";
}
