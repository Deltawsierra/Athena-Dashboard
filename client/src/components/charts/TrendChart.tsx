/** New findings by month, one line a severity: the chart of the start page, loaded when it is drawn (components/Later.tsx). */
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_TEXT, TOOLTIP_TEXT } from "@/lib/chartText";
import { TREND_SERIES } from "@/lib/trendSeries";
import type { TrendRow } from "@/pages/Overview";

export default function TrendChart({ rows }: { rows: TrendRow[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={rows} margin={{ top: 6, right: 24, bottom: 0, left: -18 }}>
        <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="m" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} {...AXIS_TEXT} />
        <YAxis allowDecimals={false} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} axisLine={false} tickLine={false} {...AXIS_TEXT} />
        <Tooltip
          contentStyle={{
            background: "hsl(var(--surface-2))",
            border: "1px solid hsl(var(--border))",
            borderRadius: 10,
            fontSize: 12,
          }}
          labelStyle={{ color: "hsl(var(--foreground))" }}
          {...TOOLTIP_TEXT}
        />
        {TREND_SERIES.map((s) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            stroke={s.color}
            strokeWidth={2}
              strokeDasharray={s.dash}
            dot={{ r: 2.5, fill: s.color, strokeWidth: 0 }}
            activeDot={{ r: 4 }}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
