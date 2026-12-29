/**
 * From where a scan or a retest looked, as the engine says it (athena-engine `looked_from`), and what a retest found
 * over each address family by itself (`by_family`).
 *
 * The words are the engine's and nothing here decides one. A family that is not named, or a word this console does
 * not know, reads "not known": never "looked at", and never "gone".
 */
export const FAMILIES = [["ipv4", "IPv4"], ["ipv6", "IPv6"]] as const;
const LOOKS = ["looked at", "not looked at", "not known"], ANSWERS = ["not reported again", "still there", "not known", "not looked at"];

export interface LookedFrom {
  /** For each family: "looked at", "not looked at" or "not known". */
  families: Array<{ family: string; reads: string }>;
  /** The region it looked from; null where nobody wrote it down. */
  region: string | null;
  because: string[];
}
export interface FamilyAnswer { family: string; reads: string }

const objectOf = (value: unknown): Record<string, unknown> | null => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const known = (words: string[], word: unknown): string => (typeof word === "string" && words.includes(word) ? word : "not known");

export function lookedFrom(raw: unknown): LookedFrom | null {
  const read = objectOf(raw);
  if (read === null) return null;
  const said = objectOf(read.address_families), because = Array.isArray(read.because) ? read.because : [read.because];
  return {
    families: FAMILIES.map(([key, family]) => ({ family, reads: known(LOOKS, said?.[key]) })),
    region: typeof read.region === "string" && read.region.trim() !== "" ? read.region : null,
    because: because.filter((one): one is string => typeof one === "string" && one.trim() !== ""),
  };
}

export function familyAnswers(raw: unknown): FamilyAnswer[] | null {
  const read = objectOf(raw);
  if (read === null) return null;
  const answers = FAMILIES.flatMap(([key, family]) => (Object.hasOwn(read, key) ? [{ family, reads: known(ANSWERS, objectOf(read[key])?.reads) }] : []));
  return answers.length === 0 ? null : answers;
}

const SAYS: Record<string, (family: string) => string> = {
  "not reported again": (family) => `gone over ${family}`,
  "still there": (family) => `still there over ${family}`,
  "not looked at": (family) => `not looked at over ${family}`,
  "not known": (family) => `not known over ${family}`,
};
/** "Gone over IPv4, still there over IPv6". */
export function familySentence(answers: FamilyAnswer[]): string {
  const words = answers.map(({ family, reads }) => SAYS[reads](family)).join(", ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}
