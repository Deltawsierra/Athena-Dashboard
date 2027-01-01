/**
 * What stands beside the OWASP list for LLM applications where both its editions are shown: that
 * the two count differently, and, of the edition read from a published map, which finding types
 * have no item there and why. "Not known" (the map does not name the type) is another answer than
 * "fits none" (the list has no item for it).
 *
 * It draws what was served, asks nothing, and says nowhere that a list is met.
 */
import { EDITIONS_DIFFER } from "@shared/finding-standards";

export function TwoEditions() {
  return <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground" data-testid="text-two-editions">{EDITIONS_DIFFER}</p>;
}

interface Framework {
  assigned?: string | null;
  withoutAnItem?: { findingType: string; reads: string; why: string | null }[];
}

export function WithoutAnItem({ framework }: { framework: Framework }) {
  const rows = framework.withoutAnItem ?? [];
  // One line for each answer with its reason: many types of a web site share one.
  const lines = new Map<string, { said: string; types: string[] }>();
  for (const row of rows) {
    const said = row.why === null ? row.reads : `${row.reads}, ${row.why}`;
    const held = lines.get(said) ?? { said, types: [] };
    held.types.push(row.findingType);
    lines.set(said, held);
  }
  if (!framework.assigned && lines.size === 0) return null;
  return (
    <div className="mt-2 space-y-1 text-[11px] text-muted-foreground" data-testid="framework-without-an-item">
      {framework.assigned && <p>Each item here is {framework.assigned}.</p>}
      {lines.size > 0 && (
        <ul className="space-y-0.5">
          {Array.from(lines.values()).map(({ said, types }) => (
            <li key={said}><span className="text-foreground">{types.join(", ")}</span>: {said}.</li>
          ))}
        </ul>
      )}
    </div>
  );
}
