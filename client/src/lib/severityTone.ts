/**
 * The classes a severity is drawn in, one set for every screen. "unrated" is a result
 * with no severity on record: muted, never the colour of "info", which says "not a risk".
 *
 * Each class is written whole, so the build finds it (tailwind.config.ts `content`) and
 * tests/coloured-text-reads-on-every-ground-it-is-drawn-on.test.ts measures its contrast,
 * on its own tint where it has one.
 */
import type { Rating } from "@shared/latest-scans";

export type SeverityLevel = Rating | "unrated";

/** Text in a severity's colour, on a panel. */
export const SEVERITY_TEXT: Record<SeverityLevel, string> = {
  critical: "text-sev-critical",
  high: "text-sev-high",
  medium: "text-sev-medium",
  low: "text-sev-low",
  info: "text-sev-info",
  unrated: "text-muted-foreground",
};

/** A pill, or a badge: its border, its tint and its text. */
export const SEVERITY_PILL: Record<SeverityLevel, string> = {
  critical: "border-sev-critical/40 bg-sev-critical/10 text-sev-critical",
  high: "border-sev-high/40 bg-sev-high/10 text-sev-high",
  medium: "border-sev-medium/40 bg-sev-medium/10 text-sev-medium",
  low: "border-sev-low/40 bg-sev-low/10 text-sev-low",
  info: "border-sev-info/40 bg-sev-info/10 text-sev-info",
  unrated: "border-muted-foreground/40 bg-muted-foreground/10 text-muted-foreground",
};

/** The dot inside a pill. */
export const SEVERITY_DOT: Record<SeverityLevel, string> = {
  critical: "bg-sev-critical",
  high: "bg-sev-high",
  medium: "bg-sev-medium",
  low: "bg-sev-low",
  info: "bg-sev-info",
  unrated: "bg-muted-foreground",
};

/** The border of a row about one result. */
export const SEVERITY_EDGE: Record<SeverityLevel, string> = {
  critical: "border-sev-critical/35",
  high: "border-sev-high/35",
  medium: "border-sev-medium/35",
  low: "border-sev-low/35",
  info: "border-sev-info/35",
  unrated: "border-muted-foreground/35",
};
