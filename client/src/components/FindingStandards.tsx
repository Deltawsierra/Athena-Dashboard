/**
 * Where one finding falls in three published lists, and how many of a deployment's findings
 * fall under each item (shared/finding-standards.ts).
 *
 * Every item is drawn with its title and its edition, and with who assigned it: a rule,
 * until a person has checked it. "Fits none of these" and "Not mapped yet" are two answers.
 * Nothing here says that a list is met, and a count is of findings, never of items done.
 * It draws what was served, asks nothing, and no stop waits on it.
 */
import {
  BY_A_RULE, CHECKED, NOT_SERVED, READING_WORDS, type FindingStandard, type FindingStandards,
} from "@shared/finding-standards";

/** The lists the counts are of, the newest first: their items have codes, and tell one kind of finding from another. */
const COUNTED = ["owasp-llm", "owasp-agentic"];

/** The list with its edition. A draft is called one, once: some titles say it themselves. */
const nameOf = (one: FindingStandard) => {
  if (one.title === null) return one.family;
  if (one.draft) return /\bdraft\b/i.test(one.title) ? one.title : `${one.title}, a draft`;
  return one.edition === null ? one.title : `${one.title}, ${one.edition}`;
};

/** An item's code, never without the year of its edition: the same code stands for another item in another year. */
const codeOf = (one: FindingStandard, tag: FindingStandard["tags"][number]) =>
  tag.label !== "" ? tag.label : `${tag.id} (${one.edition ?? "edition not stated"})`;

export default function FindingStandardsLines({ standards }: { standards?: FindingStandards }) {
  if (standards === undefined || standards.lists === null) {
    return (
      <p className="mt-2 text-[11px] text-muted-foreground" data-testid="finding-standards-not-said">
        {standards === undefined ? NOT_SERVED : "Where this finding falls in a published list was served in a form this console cannot read."}
      </p>
    );
  }
  return (
    <dl className="mt-2 space-y-1 text-[11px]" title={standards.says} data-testid="finding-standards">
      {standards.lists.map((one) => (
        <div key={one.family} className="flex flex-wrap gap-x-1.5" data-testid={`finding-standard-${one.family}`}>
          <dt className="text-muted-foreground">{nameOf(one)}:</dt>
          {one.reads === "mapped" ? one.tags.map((tag) => (
            <dd key={tag.id}>
              <span className="font-medium text-foreground">{COUNTED.includes(one.family) ? `${codeOf(one, tag)} ` : ""}{tag.title}</span>{" "}
              <span className="text-muted-foreground">({tag.checked ? CHECKED : BY_A_RULE})</span>
            </dd>
          )) : (
            <dd>
              <span className="font-medium text-foreground">{READING_WORDS[one.reads]}</span>
              {one.why !== null && <span className="text-muted-foreground">: {one.why}</span>}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/** The counts by item of one list, the items in the order of their codes and the findings under none after them. */
export function countByItem(findings: { standards?: FindingStandards }[], family: string): { list: string; counts: [string, number][] } | null {
  const items = new Map<string, number>();
  const rest = new Map<string, number>();
  const add = (to: Map<string, number>, key: string) => to.set(key, (to.get(key) ?? 0) + 1);
  let list: string | null = null;
  for (const finding of findings) {
    const one = finding.standards?.lists?.find((held) => held.family === family);
    if (one === undefined) { add(rest, "Not said"); continue; }
    if (one.title !== null) list ??= nameOf(one);
    if (one.reads === "mapped") for (const tag of one.tags) add(items, `${codeOf(one, tag)} ${tag.title}`);
    else add(rest, READING_WORDS[one.reads]);
  }
  if (list === null) return null;
  return { list, counts: [...Array.from(items).sort(([a], [b]) => (a < b ? -1 : 1)), ...Array.from(rest)] };
}

export function FindingStandardCounts({ findings }: { findings: { standards?: FindingStandards }[] }) {
  return <>{COUNTED.map((family) => <CountsOfOneList key={family} findings={findings} family={family} />)}</>;
}

function CountsOfOneList({ findings, family }: { findings: { standards?: FindingStandards }[]; family: string }) {
  const counted = countByItem(findings, family);
  if (counted === null) return null;
  return (
    <section className="text-[12px]" data-testid={`finding-standard-counts-${family}`}>
      <p className="text-muted-foreground">
        {findings.length === 1 ? "1 finding" : `${findings.length} findings`} by item of {counted.list}. Each item is {BY_A_RULE}, unless the finding says otherwise. A finding can fall under two.
      </p>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5">
        {counted.counts.map(([name, count]) => (
          <li key={name}><span className="text-foreground">{name}</span> <span className="font-semibold tabular-nums">{count}</span></li>
        ))}
      </ul>
    </section>
  );
}
