/** The two lines of the System health page, loaded when they are drawn (components/Later.tsx). */
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS_TEXT, TOOLTIP_TEXT } from "@/lib/chartText";

export interface HealthPoint { time: string; cpu: number | null; memory: number | null; response: number | null }

const AXIS = { fontSize: 12, fill: "hsl(var(--muted-foreground))" } as const;
const TOOLTIP = { background: "hsl(var(--surface-1))", border: "1px solid hsl(var(--border))", borderRadius: 10, fontSize: 12 } as const;

export default function HealthChart({ series, which }: { series: HealthPoint[]; which: "machine" | "response" }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      {which === "machine" ? (
        <AreaChart data={series}>
          <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="time" tick={AXIS} axisLine={false} tickLine={false} {...AXIS_TEXT} />
          <YAxis tick={AXIS} axisLine={false} tickLine={false} domain={[0, 100]} {...AXIS_TEXT} />
          <Tooltip contentStyle={TOOLTIP} {...TOOLTIP_TEXT} />
          <Area type="monotone" dataKey="cpu" name="CPU %" stroke="hsl(var(--chart-1))" strokeWidth={2} fill="none" />
          <Area type="monotone" dataKey="memory" name="Memory %" stroke="hsl(var(--chart-2))" strokeWidth={2} strokeDasharray="7 3" fill="none" />
        </AreaChart>
      ) : (
        <LineChart data={series}>
          <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="time" tick={AXIS} axisLine={false} tickLine={false} {...AXIS_TEXT} />
          <YAxis tick={AXIS} axisLine={false} tickLine={false} {...AXIS_TEXT} />
          <Tooltip contentStyle={TOOLTIP} {...TOOLTIP_TEXT} />
          {/* A reading with no traffic has no response time. Joining across it would draw a line through a number that does not exist. */}
          <Line type="monotone" dataKey="response" name="ms" stroke="hsl(var(--chart-1))" strokeWidth={2} dot={false} connectNulls={false} />
        </LineChart>
      )}
    </ResponsiveContainer>
  );
}
