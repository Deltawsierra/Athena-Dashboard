/**
 * The metric card that heads every page. Two layouts cover the references: a
 * "stat" (label above, ringed icon in the corner, a big figure, a delta line)
 * and a "tile" (a ringed icon on the left, figure and label to its right).
 */
import { type ReactNode } from "react";
import { type LucideIcon } from "lucide-react";
import GlassCard from "@/components/GlassCard";
import { cn } from "@/lib/utils";
import { Delta } from "./atoms";

interface DeltaSpec {
  value: string;
  direction: "up" | "down";
  good?: boolean;
  note?: string;
}

/** The ring's border, tint and icon for each accent a card takes. */
const RING = {
  critical: "border-sev-critical/40 bg-sev-critical/[0.08] text-sev-critical",
  high: "border-sev-high/40 bg-sev-high/[0.08] text-sev-high",
};
export type Accent = keyof typeof RING;

interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  layout?: "stat" | "tile";
  delta?: DeltaSpec;
  sublabel?: string;
  /** The severity the ringed icon is tinted for; none where there is none. */
  accent?: Accent;
  className?: string;
  /**
   * Rendered above everything else in the card -- e.g. the sample-data label,
   * which has to sit inside the card so a crop of one card still carries it.
   */
  tag?: ReactNode;
  "data-testid"?: string;
}

function Ring({ icon: Icon, accent }: { icon: LucideIcon; accent?: Accent }) {
  return (
    <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full border max-[599px]:hidden", accent ? RING[accent] : "border-input text-primary")}>
      <Icon className="h-5 w-5" />
    </span>
  );
}

export default function StatCard({
  label,
  value,
  icon,
  layout = "stat",
  delta,
  sublabel,
  accent,
  className,
  tag,
  "data-testid": testId,
}: StatCardProps) {
  if (layout === "tile") {
    const row = (
      <>
        <Ring icon={icon} accent={accent} />
        <div className="min-w-0">
          <p className="athena-label break-words">{label}</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="athena-figure text-[30px] font-medium leading-none text-foreground">{value}</span>
            {delta && <Delta {...delta} />}
          </p>
          {sublabel && <p className="mt-1 text-[11px] text-muted-foreground">{sublabel}</p>}
        </div>
      </>
    );
    return (
      <GlassCard
        hover={false}
        bodyClassName={tag ? "space-y-3" : "flex items-center gap-4"}
        className={className}
        data-testid={testId}
      >
        {tag ? (
          <>
            {tag}
            <div className="flex items-center gap-4">{row}</div>
          </>
        ) : (
          row
        )}
      </GlassCard>
    );
  }

  return (
    <GlassCard hover={false} className={cn("flex flex-col", className)} data-testid={testId}>
      {tag && <div className="mb-3">{tag}</div>}
      <div className="flex items-start justify-between gap-2">
        <p className="athena-label min-w-0 max-w-[8rem] break-words leading-tight">{label}</p>
        <Ring icon={icon} accent={accent} />
      </div>
      <p className="mt-3 flex items-baseline gap-3">
        <span className="athena-figure text-[34px] font-medium leading-none text-foreground">{value}</span>
        {delta && <Delta {...delta} />}
      </p>
      {sublabel && <p className="mt-1.5 text-[11px] text-muted-foreground">{sublabel}</p>}
    </GlassCard>
  );
}
