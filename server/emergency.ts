/**
 * The emergency accounts: a named person's way to the stops on a day nobody can
 * sign in the ordinary way.
 *
 * Signing in with a password reads the store; signing in through an identity provider
 * needs the provider. Neither may stand between a person and a stop. An emergency
 * account needs neither: one long generated code, checked against hashes this process
 * holds in memory.
 *
 * Why it is not the easy way in:
 *
 *   - It sends stops and nothing else. Its session carries no account (userId), so
 *     every guard that reads one refuses it, and only what is decided from memory --
 *     the stops (auth.ts sessionUser) -- is authorised. It cannot lift a stop, start
 *     anything, read a finding, approve, mint a key or change an account.
 *   - It is no user: a table of its own, so it is never promoted, assigned work, or
 *     counted as a second person.
 *   - The code is 256 bits from the system's random source, never chosen by a person,
 *     so it is not guessed, and needs no lockout that would keep its holder out. It
 *     is stored as its SHA-256, as an API key is (api-keys.ts), and checking one costs
 *     one hash: a flood of wrong ones fills no queue a stop or a sign-in waits in.
 *   - It is loud. A use is said on every signed-in screen until an administrator
 *     acknowledges it, in the log, and in the activity record.
 *
 * SAFETY: nothing on a stop's path here reads the store. The accounts are learnt as
 * the server starts, again until the first read answers, and then once a minute, in
 * the background; a read that fails leaves what is known. A record that cannot be
 * written is said in the log, kept, and tried again: it refuses no sign-in and no stop.
 */
import crypto from "crypto";
import type { Request } from "express";
import "express-session";
import type { EmergencyAccount } from "@shared/schema";
import type { EmergencyNotice } from "@shared/emergency";
import { storage } from "./storage-unified";

declare module "express-session" {
  interface SessionData {
    /** An emergency session: whose account, and until when it is held without a request. It has no userId. */
    emergency?: { id: string; holder: string; until: number };
  }
}

/** What every code starts with, so one found somewhere is known for what it is. */
export const EMERGENCY_CODE_PREFIX = "emergency-";

/** Tests shorten these. */
export const EMERGENCY_TIMING = {
  /** How long an emergency session is held with no request from it. An open page asks often, so it never lapses under one. */
  sessionMs: 4 * 60 * 60 * 1000,
  /** How often the accounts are read again: one withdrawn on another dashboard of the same store is refused here after this. */
  learnEveryMs: 60_000,
  /** How soon a first read that failed is made again. */
  learnAgainMs: 5_000,
  /** How soon a record that could not be written is tried again. */
  recordAgainMs: 5_000,
  /** Refused codes are said once, then counted for this long: a flood of them writes a line, not a flood. */
  refusedEveryMs: 10 * 60 * 1000,
};

/** The most records kept waiting for the store; past it the oldest is dropped, already said in the log. */
const MOST_RECORDS_WAITING = 200;

/** A fresh code. */
export function generateEmergencyCode(): string {
  return EMERGENCY_CODE_PREFIX + crypto.randomBytes(32).toString("base64url");
}

/** What is stored of a code. */
export function hashEmergencyCode(code: string): string {
  return crypto.createHash("sha256").update(code, "utf8").digest("hex");
}

/** Every live account, by its id; and which account a code's hash is. Memory only. */
const accounts = new Map<string, EmergencyAccount>();
const byHash = new Map<string, string>();
/** Accounts withdrawn here: a read of the store begun before one was withdrawn never brings it back. */
const withdrawn = new Set<string>();
let learnt = false;

/** Whether the accounts have been read since this process started: until then an unknown code is not known to be wrong. */
export function emergencyAccountsKnown(): boolean {
  return learnt;
}

/** Remember an account as it is now: live, or withdrawn (then forgotten, and its sessions with it). */
export function noteEmergencyAccount(account: EmergencyAccount): void {
  if (account.revokedAt != null) withdrawn.add(account.id);
  if (withdrawn.has(account.id)) {
    forgetEmergencyAccount(account.id);
    return;
  }
  // A use this process saw is not taken back by a record written before it.
  const known = accounts.get(account.id);
  const kept = known?.lastUsedAt != null && (account.lastUsedAt == null || account.lastUsedAt < known.lastUsedAt)
    ? { ...account, lastUsedAt: known.lastUsedAt, lastUsedFrom: known.lastUsedFrom, lastUseWasDrill: known.lastUseWasDrill,
      acknowledgedAt: known.acknowledgedAt, acknowledgedBy: known.acknowledgedBy, lastDrillAt: known.lastDrillAt }
    : account;
  accounts.set(account.id, kept);
  byHash.set(account.codeHash, account.id);
}

/** Forget an account: its code and every session of it hold nothing from now on. */
export function forgetEmergencyAccount(id: string): void {
  accounts.delete(id);
  for (const [hash, one] of Array.from(byHash.entries())) if (one === id) byHash.delete(hash);
}

/** Read every account from the store. Never throws: whether it could. */
export async function learnEmergencyAccounts(): Promise<boolean> {
  try {
    const all = await storage.getAllEmergencyAccounts();
    const live = new Set(all.filter((one) => one.revokedAt == null).map((one) => one.id));
    for (const id of Array.from(accounts.keys())) if (!live.has(id)) forgetEmergencyAccount(id);
    for (const one of all) noteEmergencyAccount(one);
    learnt = true;
    return true;
  } catch (cause) {
    if (!learnt) {
      console.error(`[emergency] the emergency accounts could not be read, so no emergency code is known here yet: ${
        cause instanceof Error ? cause.message : String(cause)}. It is tried again.`);
    }
    return false;
  }
}

let learning: ReturnType<typeof setTimeout> | null = null;

/** Learn the accounts now and keep them learnt, in the background. */
export function keepEmergencyAccountsLearnt(): void {
  if (learning !== null) clearTimeout(learning);
  void learnEmergencyAccounts().then((read) => {
    learning = setTimeout(keepEmergencyAccountsLearnt, read || learnt ? EMERGENCY_TIMING.learnEveryMs : EMERGENCY_TIMING.learnAgainMs);
    learning.unref?.();
  });
}

/** The live account a code opens, or null. From memory; one hash. */
export function emergencyAccountFor(code: string): EmergencyAccount | null {
  if (!code.startsWith(EMERGENCY_CODE_PREFIX)) return null;
  const id = byHash.get(hashEmergencyCode(code));
  return (id !== undefined && accounts.get(id)) || null;
}

/** How the records name an emergency session: never the id of a user. */
export function emergencyActor(holder: string): string {
  return `emergency:${holder}`;
}

/**
 * The emergency session behind a request, or null: none, its account withdrawn, or no
 * request from it for `sessionMs`. A request keeps it (a page left open asks every few
 * seconds). From memory, never from a read.
 */
export function emergencySession(req: Request): { id: string; holder: string; actor: string } | null {
  const held = req.session?.emergency;
  if (!held) return null;
  const now = Date.now();
  if (!accounts.has(held.id) || held.until <= now) return null;
  if (held.until - now < EMERGENCY_TIMING.sessionMs - 60_000) held.until = now + EMERGENCY_TIMING.sessionMs;
  return { id: held.id, holder: held.holder, actor: emergencyActor(held.holder) };
}

/** Records the store has not taken yet, oldest first. */
const waiting: Array<{ what: string; write: () => Promise<unknown> }> = [];
let flushing = false;

/** Write a record in the background, again until the store takes it. What it says has been said in the log already. */
export function recordUntilTaken(what: string, write: () => Promise<unknown>): void {
  if (waiting.length >= MOST_RECORDS_WAITING) waiting.shift();
  waiting.push({ what, write });
  if (!flushing) void flush();
}

async function flush(): Promise<void> {
  flushing = true;
  while (waiting.length > 0) {
    const next = waiting[0];
    try {
      await next.write();
      if (waiting[0] === next) waiting.shift();
    } catch (cause) {
      console.error(`[emergency] ${next.what} is not in the record yet, and is written again shortly: ${
        cause instanceof Error ? cause.message : String(cause)}`);
      setTimeout(() => void flush(), EMERGENCY_TIMING.recordAgainMs).unref?.();
      return;
    }
  }
  flushing = false;
}

/** An account was used: said in the log now, on every screen from now on, and recorded behind it. */
export function emergencyUsed(account: EmergencyAccount, from: string | null, drill: boolean): void {
  const at = new Date();
  const use = { lastUsedAt: at, lastUsedFrom: from, lastUseWasDrill: drill, ...(drill ? { lastDrillAt: at } : {}) };
  accounts.set(account.id, { ...account, ...use, acknowledgedAt: null, acknowledgedBy: null });
  console.error(`[emergency] SIGNED IN WITH AN EMERGENCY CODE: ${JSON.stringify(account.holder)} from ${from ?? "an address not known"} at ${
    at.toISOString()}${drill ? " (a drill)" : ""}. It sends stops and nothing else.`);
  recordUntilTaken("an emergency sign-in", async () => {
    await storage.noteEmergencyUse(account.id, use);
    await storage.createActivityLog({
      action: "emergency_login", entityType: "emergency_account", entityId: account.id,
      userId: emergencyActor(account.holder), ipAddress: from, details: { holder: account.holder, drill, at: at.toISOString() },
    });
  });
}

/** Codes refused since the last line about them. */
let refused = { since: 0, unsaid: 0 };

/** A code that opens nothing was presented: the first is said and recorded, the rest counted into the next line. */
export function emergencyRefused(from: string | null): void {
  const now = Date.now();
  if (now - refused.since < EMERGENCY_TIMING.refusedEveryMs) {
    refused.unsaid += 1;
    return;
  }
  const before = refused.unsaid;
  refused = { since: now, unsaid: 0 };
  console.error(`[emergency] a code that opens no emergency account was refused, from ${from ?? "an address not known"}` +
    `${before > 0 ? `; ${before} more were refused since the line before this one` : ""}`);
  recordUntilTaken("a refused emergency code", () => storage.createActivityLog({
    action: "emergency_refused", entityType: "emergency_account", entityId: null, userId: null, ipAddress: from,
    details: { refusedSinceTheLastRecord: before },
  }));
}

/** Every use nobody has acknowledged, newest first, as every signed-in screen says it. */
export function emergencyNotices(): EmergencyNotice[] {
  return Array.from(accounts.values())
    .filter((one) => one.lastUsedAt != null && one.acknowledgedAt == null)
    .sort((a, b) => b.lastUsedAt!.getTime() - a.lastUsedAt!.getTime())
    .map((one) => ({
      id: one.id, holder: one.holder, at: one.lastUsedAt!.toISOString(), from: one.lastUsedFrom, drill: one.lastUseWasDrill === true,
    }));
}

/** Test seam: forget everything this process knows. */
export function _resetEmergencyForTests(): void {
  accounts.clear();
  byHash.clear();
  withdrawn.clear();
  waiting.length = 0;
  flushing = false;
  if (learning !== null) clearTimeout(learning);
  learning = null;
  learnt = false;
  refused = { since: 0, unsaid: 0 };
}
