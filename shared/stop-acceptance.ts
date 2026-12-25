/**
 * What the engine says, in the headers of its answer to a run's stop, of when it
 * took that stop into force, and the words this console says it in.
 *
 * athena-engine engine/evidence/stop_acceptance.py sends four headers on the
 * answer to an abort:
 *
 *   X-Stop-Accepted-At             the instant, by the engine's own clock, read
 *                                  after the stop was in force in that engine;
 *                                  absent when it was not in force when the
 *                                  engine answered;
 *   X-Stop-Acceptance              `keyid=<id>; sig=<base64>; attested=yes|no`,
 *                                  a signature over the stop, the run and that
 *                                  instant, or the word `unavailable`;
 *   X-Stop-Acceptance-Unavailable  why it is `unavailable`;
 *   X-Stop-Acceptance-Unattested   why the key that signed is not attested.
 *
 * What none of them says: that the run has ended. Its work ends at its next
 * check, and only a later read of the run says it did.
 *
 * Nothing is made up here. A header not sent is said not to have been; one sent
 * twice, or in a shape this does not read, is said to be unreadable, and never
 * read as the time. The signature is not checked by this console, which holds no
 * key of the engine's to check it against, and the words say so.
 *
 * Display and record only: read from an answer already in hand. It throws
 * nothing, so nothing in a header can hold back, change or lose a stop's answer.
 */

export interface StopAcceptance {
  /** When the engine says it took the stop into force: its own clock, as sent. Null when it stated none that can be read. */
  engineAcceptedAt: string | null;
  /** A time was sent and could not be read as one. */
  timeUnreadable?: true;
  signature: "signed" | "unavailable" | "unreadable" | "not_sent";
  /** The key the signature names; null when there is none. */
  keyId: string | null;
  /** Whether the engine says that key is attested; null when it says nothing of one. */
  attested: boolean | null;
  /** The engine's words for why there is no signature or time, or why its key is not attested. */
  why: string | null;
}

const ACCEPTED_AT = "X-Stop-Accepted-At";
const ACCEPTANCE = "X-Stop-Acceptance";
const UNAVAILABLE_BECAUSE = "X-Stop-Acceptance-Unavailable";
const UNATTESTED_BECAUSE = "X-Stop-Acceptance-Unattested";

/** The most of the engine's reason that is carried. */
const WHY_MOST = 300;
/** RFC 3339 with its offset, as the engine writes it: a time with no offset is nobody's clock. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const SIGNED = /^keyid=([\x21-\x3a\x3c-\x7e]{1,128}); sig=[A-Za-z0-9+/]{1,1024}={0,2}; attested=(yes|no)$/;

/** Whether a text is an instant this reads: the shape above, and a real date. */
function isInstant(text: string): boolean {
  return INSTANT.test(text) && Number.isFinite(Date.parse(text));
}

/** The engine's words, on one line and bounded; null when there are none. */
function words(text: string | undefined): string | null {
  const said = Array.from(text ?? "", (char) => (char >= " " && char <= "~" ? char : "?")).join("").slice(0, WHY_MOST).trim();
  return said === "" ? null : said;
}

/** The headers of a stop's answer, read. `valuesOf` answers every value a header was sent with. */
export function readAcceptance(valuesOf: (header: string) => string[]): StopAcceptance {
  const times = valuesOf(ACCEPTED_AT);
  const time = times.length === 1 && isInstant(times[0].trim()) ? times[0].trim() : null;
  const said: StopAcceptance = {
    engineAcceptedAt: time,
    ...(times.length > 0 && time === null ? { timeUnreadable: true as const } : {}),
    signature: "not_sent", keyId: null, attested: null, why: null,
  };
  const signatures = valuesOf(ACCEPTANCE);
  if (signatures.length === 0) return said;
  if (signatures.length > 1) return { ...said, signature: "unreadable" };
  const value = signatures[0].trim();
  if (value === "unavailable") return { ...said, signature: "unavailable", why: words(valuesOf(UNAVAILABLE_BECAUSE)[0]) };
  const signed = SIGNED.exec(value);
  if (signed === null) return { ...said, signature: "unreadable" };
  const attested = signed[2] === "yes";
  return { ...said, signature: "signed", keyId: signed[1], attested, why: attested ? null : words(valuesOf(UNATTESTED_BECAUSE)[0]) };
}

/** Whether an answer carried none of it: an engine from before the headers, or a proxy that dropped them. Nothing is then served of it. */
export function saysNothing(acceptance: StopAcceptance): boolean {
  return acceptance.engineAcceptedAt === null && !acceptance.timeUnreadable && acceptance.signature === "not_sent";
}

/** A run's states once its stop is in force: its work is to end at its next check, or has ended. */
const STOPPING = new Set<unknown>(["aborting", "aborted"]);

/**
 * Whether the engine has the stop and it is not in force yet: the process that
 * answered does not hold the run, and the registry write that stops it has not
 * completed, so the run goes on. Read as Athena-Backend reads the same answer
 * (ai_engine/services/cyberengine_client.py `_stop_is_in_force`):
 *
 *   - an instant stated says it is in force;
 *   - `recorded: false` with a reason for stating none says it is not, whatever
 *     `state` reads; with no such reason (an engine from before the headers),
 *     `state` says: `aborting` for a run it holds, null for one it does not;
 *   - and the engine's own words "not in force" say it is not, for an answer
 *     whose body was not read (`body` null) too.
 */
export function saysNotInForce(acceptance: StopAcceptance, body: Record<string, unknown> | null): boolean {
  if (acceptance.engineAcceptedAt !== null) return false;
  if (acceptance.signature === "unavailable" && /\bnot in force\b/i.test(acceptance.why ?? "")) return true;
  if (body === null || body.recorded !== false) return false;
  return acceptance.signature === "unavailable" || !STOPPING.has(body.state);
}

/** What is said of a stop the engine has and does not have in force yet, before the engine's reason. */
const NOT_IN_FORCE_YET = "the engine has the stop and says it is not in force yet";
const NOT_SAID_IN_FORCE = "the engine has the stop and does not say it is in force, so it is read as not in force yet";

/** A stop not in force yet, as a clause this server says in a sentence of its own, with the engine's reason. */
export function notInForceDetail(why: string | null): string {
  const said = words(why ?? undefined);
  return said === null ? NOT_SAID_IN_FORCE : `${NOT_IN_FORCE_YET}: ${said.replace(/\.$/, "")}`;
}

/** The same, of `what` ("run 0a1b"), from the clause as this server served it. */
export function notInForceSentence(detail: unknown, what: string): string {
  const said = typeof detail === "string" && detail.startsWith("the engine has the stop and ") ? detail : NOT_SAID_IN_FORCE;
  return `${said.replace("the engine has the stop", `The engine has the stop for ${what}`)}. The run may still be going.`;
}

/** An acceptance as this server served it, read back on the page; null when there is none it can read. */
export function acceptanceServed(value: unknown): StopAcceptance | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const signature = raw.signature;
  if (signature !== "signed" && signature !== "unavailable" && signature !== "unreadable" && signature !== "not_sent") return null;
  const time = typeof raw.engineAcceptedAt === "string" && isInstant(raw.engineAcceptedAt) ? raw.engineAcceptedAt : null;
  return {
    engineAcceptedAt: time,
    ...(raw.timeUnreadable === true || (time === null && typeof raw.engineAcceptedAt === "string") ? { timeUnreadable: true as const } : {}),
    signature,
    keyId: typeof raw.keyId === "string" ? raw.keyId : null,
    attested: typeof raw.attested === "boolean" ? raw.attested : null,
    why: typeof raw.why === "string" ? words(raw.why) : null,
  };
}

const because = (why: string | null): string => (why === null ? "" : `: ${why.replace(/\.$/, "")}`);

/**
 * What the engine says of when it took a stop into force, in sentences. `clock`
 * writes an instant as the screen writes every other. Null (nothing served by
 * this console's server) and headers not sent read alike: no time is stated.
 */
export function acceptanceSentence(acceptance: StopAcceptance | null, clock: (at: number) => string): string {
  if (acceptance?.timeUnreadable) return "The engine sent a time that could not be read.";
  if (acceptance === null || (acceptance.engineAcceptedAt === null && acceptance.why === null)) {
    return "The engine's answer states no time of its own.";
  }
  if (acceptance.engineAcceptedAt === null) return `The engine states no time${because(acceptance.why)}.`;
  const taken = `The engine says it took this stop into force at ${clock(Date.parse(acceptance.engineAcceptedAt))}, by its own clock. ` +
    "That is not when the run ended.";
  switch (acceptance.signature) {
    case "signed":
      return `${taken} Signed by the engine (key ${acceptance.keyId}); the signature is not checked here.` +
        (acceptance.attested === false ? ` The engine says this key is not attested${because(acceptance.why)}.` : "");
    case "unavailable":
      return `${taken} Not signed${because(acceptance.why)}.`;
    case "unreadable":
      return `${taken} The signature sent with it could not be read.`;
    case "not_sent":
      return `${taken} No signature was sent with it.`;
  }
}
