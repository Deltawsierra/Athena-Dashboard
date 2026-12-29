/** The lines of the trend, critical to low. Two severities share a colour, so each line is told by its dashes too. */
export const TREND_SERIES = [
  { key: "critical", label: "Critical", color: "hsl(var(--sev-critical))", dash: undefined },
  { key: "high", label: "High", color: "hsl(var(--sev-high))", dash: "7 3" },
  { key: "medium", label: "Medium", color: "hsl(var(--sev-medium))", dash: undefined },
  { key: "low", label: "Low", color: "hsl(var(--sev-low))", dash: "2 3" },
] as const;
