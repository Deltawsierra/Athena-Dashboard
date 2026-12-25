/**
 * A document's type, as the forms offer it and as a record may spell it.
 *
 * The forms save a slug ("report", "test-results"); a row from elsewhere, a
 * seeded one among them, may say "Report" or "Test Results". They are one type,
 * so a screen that counts or filters by type goes by `documentTypeKey` and says
 * it by `documentTypeLabel`. The record itself is never rewritten.
 */
export const DOCUMENT_TYPES = [
  { value: "report", label: "Report" },
  { value: "contract", label: "Contract" },
  { value: "invoice", label: "Invoice" },
  { value: "test-results", label: "Test Results" },
  { value: "other", label: "Other" },
] as const;

/** What two spellings of one type share: neither their case, nor a hyphen or underscore for a space. */
export function documentTypeKey(type: string): string {
  return type.trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

/** The forms' word for a type, or the type as it is recorded where they have none. */
export function documentTypeLabel(type: string): string {
  const key = documentTypeKey(type);
  return DOCUMENT_TYPES.find((one) => documentTypeKey(one.value) === key)?.label ?? type;
}

/** The types some documents have, each once, in the order they first come: how a filter or a count names them. */
export function documentTypesOf(documents: ReadonlyArray<{ documentType: string }>): Array<{ key: string; label: string; count: number }> {
  const types = new Map<string, { key: string; label: string; count: number }>();
  for (const { documentType } of documents) {
    const key = documentTypeKey(documentType);
    const held = types.get(key);
    if (held) held.count += 1;
    else types.set(key, { key, label: documentTypeLabel(documentType), count: 1 });
  }
  return Array.from(types.values());
}

/**
 * What an edit form offers for a document recorded with this type: the types
 * above, the recorded one in its own spelling, added where they do not have it.
 * A select handed a value it has no option for shows nothing and gives the form
 * its first option, so a save of anything else would change the type.
 */
export function documentTypeOptions(recorded: string): Array<{ value: string; label: string }> {
  const key = documentTypeKey(recorded);
  const options = DOCUMENT_TYPES.map((one) => (documentTypeKey(one.value) === key ? { ...one, value: recorded } : { ...one }));
  return options.some((one) => one.value === recorded) ? options : [...options, { value: recorded, label: recorded }];
}
