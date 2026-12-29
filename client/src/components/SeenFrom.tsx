/**
 * From where a finding was seen, or a retest looked: over IPv4 and IPv6, each by itself, and the region
 * (shared/looked-from.ts). A family nobody looked over is named, and never counted as fine.
 */
import type { LookedFrom } from "@shared/looked-from";

export default function SeenFrom({ from, what }: { from: LookedFrom | null; what: string }) {
  if (from === null) return <p className="text-xs text-muted-foreground" data-testid="seen-from">{what} from a place that was not written down.</p>;
  const over = (reads: string) => from.families.filter((one) => one.reads === reads).map((one) => one.family);
  const parts = [
    over("looked at").length > 0 ? `${what} over ${over("looked at").join(" and ")}` : `${what} over an address family that is not known`,
    ...over("not looked at").map((family) => `${family} was not looked at`),
    ...(over("looked at").length > 0 ? over("not known").map((family) => `whether over ${family} is not known`) : []),
    from.region === null ? "the region is not known" : `from ${from.region}`,
  ];
  return <p className="text-xs text-muted-foreground" data-testid="seen-from">{parts.join("; ")}.</p>;
}
