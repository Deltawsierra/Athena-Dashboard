/**
 * Whether Athena may speak with character on this console's pages (shared/athena-words.ts), for everybody at once:
 *
 *   GET  /api/athena-voice   how it stands, and who changed it last; anyone signed in
 *   POST /api/athena-voice   an administrator, `allowed` and `why`
 *
 * It is kept as a permission of this console (server/permissions.ts), read the other way round from the assistant's: here
 * a NO is what counts. No row means that each person chooses in their own browser; a no means plain for everybody; a
 * later yes ends the no and switches nothing on for anybody. A store that cannot be read counts as a no.
 *
 * The chat assistant speaks in the same position (`voiceFor`): the page sends the reader's choice with the message, and
 * the no is asked here, so no page can send its way past it.
 *
 * SAFETY: no Stop reads, awaits or passes through this, and no word of a Stop is chosen by it.
 */
import { voiceSent, type Voice, type VoiceAnswer } from "@shared/athena-words";
import { actor, asyncHandler } from "./auth";
import { ATHENA_WITH_CHARACTER, EVERYWHERE, readPermission, setPermission } from "./permissions";
import { storage } from "./storage-unified";

const WHY_MOST = 500;

export async function voiceStands(): Promise<VoiceAnswer> {
  const { no, because, last } = await readPermission(ATHENA_WITH_CHARACTER, EVERYWHERE, null);
  const by = last?.changedBy ? await storage.getUser(last.changedBy).then((one) => one?.username, () => undefined) : undefined;
  // Off here before it could be written: the last row is then an older yes, and says nothing of this.
  const told = last === null || (no && last.allowed) ? null : last;
  return {
    allowed: !no,
    because: no ? because : null,
    changed: told === null ? null : { by: by ?? "an account that is gone", at: told.at.toISOString(), why: told.because },
  };
}

/** The position that holds for one message: what its page sent, where it is one of the three words and nobody said no. */
export async function voiceFor(sent: unknown): Promise<Voice> {
  const voice = voiceSent(sent);
  return voice === "plain" || (await readPermission(ATHENA_WITH_CHARACTER, EVERYWHERE, null)).no ? "plain" : voice;
}

export const voiceHandler = asyncHandler(async (_req, res) => void res.json(await voiceStands()));

/** Behind requireAdmin. */
export const setVoiceHandler = asyncHandler(async (req, res) => {
  const { allowed, why } = (req.body ?? {}) as { allowed?: unknown; why?: unknown };
  if (typeof allowed !== "boolean") return void res.status(400).json({ error: "Say whether it is allowed: true or false. Nothing was changed." });
  const because = typeof why === "string" && why.trim() !== "" ? why.trim().slice(0, WHY_MOST) : null;
  if (allowed && because === null) return void res.status(400).json({ error: "Say why, in one line. Nothing was changed." });
  try {
    await setPermission(ATHENA_WITH_CHARACTER, EVERYWHERE, { on: allowed, by: actor(req).userId, because });
  } catch (cause) {
    console.error("[voice] a change could not be written:", cause instanceof Error ? cause.message : cause);
    return void res.status(500).json({
      error: allowed ? "It could not be written down, so nothing was changed." : "It is plain for everybody now. That could not be written down, so it may end when this dashboard starts anew. Press again.",
    });
  }
  await storage.createActivityLog({ action: allowed ? "athena_character_on" : "athena_character_off", entityType: "console", entityId: null, details: because === null ? null : { why: because }, ...actor(req) });
  res.json(await voiceStands());
});
