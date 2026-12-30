/**
 * Where a finding falls in two published lists, as Athena-Backend serves it
 * (assurance/standards.py, `FindingSerializer.standards`) and the console draws it.
 *
 * The lists, their titles and the rule that assigns an item are the backend's. The console
 * chooses no item. A code never travels without its edition, a tag nobody checked says so,
 * and "fits none of these" (the list has no item for it) is another answer than "not mapped
 * yet" (somebody still has to choose).
 */

/** What a finding reads in one list. `not_known` is also a word this console does not know. */
export type StandardReading = "mapped" | "fits_none" | "not_mapped_yet" | "not_known";

export interface StandardTag {
  /** The item's code with its edition, as in "ASI01 (2026)". */
  label: string;
  id: string;
  title: string;
  /** Whether a named person has held this against the list. */
  checked: boolean;
}

export interface FindingStandard {
  family: string;
  /** The list's own title, or null where the backend could not read it. */
  title: string | null;
  edition: string | null;
  draft: boolean;
  reads: StandardReading;
  /** The backend's reason for the reading, or null from a backend that gives none. */
  why: string | null;
  tags: StandardTag[];
}

/** `lists` is null when what was served could not be read. */
export interface FindingStandards { says: string; lists: FindingStandard[] | null }

export const BY_A_RULE = "assigned by a rule, not checked by a person";
export const CHECKED = "checked by a person against the list";
export const NOT_SERVED = "This server does not say yet where a finding falls in a published list. That comes with a newer version of Athena-Backend.";

export const READING_WORDS: Record<Exclude<StandardReading, "mapped">, string> = {
  fits_none: "Fits none of these",
  not_mapped_yet: "Not mapped yet",
  not_known: "Not known",
};
