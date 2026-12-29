/**
 * The watch: the last 24 hours of each deployment as one ring of her shield, now at the top, eight hours a
 * quarter; and beside it what waits for a person. Every value is lib/watch.ts's, from the server's answers.
 *
 * THE DRAWING NEEDS NO KEY: each ring runs into its own row, which says the same in words (on a narrow screen
 * the rings and the rows have numbers). Its colour is the state, always with a sign where the state began; whether
 * a stretch is solid, dotted or thin is whether somebody was heard, and the words beside it say which it is.
 *
 * WHAT MEANS NOTHING: the rim, its key, the owl. They never change. The olive shoot beside a name means that a
 * repair of this system was verified in the last days, with the word and the day, and never that it is fine.
 *
 * SAFETY: nothing here is a stop or on one's path. The page's own way to the stops is drawn whatever this shows.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";

import { Olive, OwlFace, SignLines, State, arcPath, keyPath, onCircle } from "@/components/look/marks";
import { HOURS, restKind, restWords, type Stretch, type WatchModel, type WatchRow } from "@/lib/watch";
import { cn } from "@/lib/utils";

/** Three quarters of a circle hold the day; the open quarter holds the rows. */
const angle = (ago: number) => 360 - ago * (270 / HOURS);
const at = (r: number, ago: number) => onCircle(250, 250, r, angle(ago));
const line = ([x, y]: [number, number], [a, b]: [number, number]) => `M${x.toFixed(1)} ${y.toFixed(1)}L${a.toFixed(1)} ${b.toFixed(1)}`;

const PARTS = [[94, 174, 20], [186, 264, 20], [276, 350, 19]] as const;
const RIM = [
  ...[253, 277].flatMap((r) => PARTS.map(([from, to]) => arcPath(250, 250, r, from, to))),
  ...PARTS.flatMap(([from, to]) => [from, to]).map((a) => line(onCircle(250, 250, 253, a), onCircle(250, 250, 277, a))),
].join("");
const KEY = PARTS.map(([from, to, hooks]) => keyPath(250, 250, 257, 273, from + 1, to - 1, hooks)).join("");
const TICKS = Array.from({ length: 12 }, (_, n) => n * 2).map((ago) => line(at(238, ago), at(ago % 8 ? 243 : 248, ago))).join("");
const SPOKES = [8, 16, 24].map((ago) => line(at(66, ago), at(238, ago))).join("");
const CLOCK = [[0, "Now", 0, -10, "middle"], [8, "8 h", -15, 4, "middle"], [16, "16 h", 0, 19, "middle"], [24, "24 hours ago", 0, -10, "end"]] as const;

/** The rings' distance and the boss they leave room for: up to six stand 30 apart, eight 24. */
function sizes(rings: number) {
  return rings <= 6 ? { step: 30, boss: 74 } : rings === 7 ? { step: 26, boss: 64 } : { step: 24, boss: 54 };
}

function Ring({ r, stretches, n, marked }: { r: number; stretches: Stretch[]; n: number; marked: boolean }) {
  return (
    <g className="ring" data-at={marked || undefined}>
      <circle className="base" cx="250" cy="250" r={r} />
      {stretches.map((one) => (one.from - one.to < 0.02
        // Heard once: a tick, not a stretch.
        ? <circle key={one.from} cx={at(r, one.from)[0]} cy={at(r, one.from)[1]} r="2.2" className={cn("a", one.kind)} />
        : <path key={one.from} className={cn("a", one.kind, one.drawn)} d={arcPath(250, 250, r, angle(one.from) + (one.from < HOURS ? 0.25 * (270 / HOURS) : 0), angle(one.to))} />))}
      {stretches.map((one, index) => {
        const before = stretches[index - 1];
        if (one.from >= HOURS || !before || before.kind === one.kind || (one.kind !== "look" && one.kind !== "bad" && one.kind !== "held")) return null;
        const [x, y] = at(r, one.from);
        return <g key={`pin-${one.from}`} className={cn("pin", `state-${one.kind}`)} transform={`translate(${(x - 8).toFixed(1)} ${(y - 8).toFixed(1)})`}><circle cx="8" cy="8" r="11" /><SignLines kind={one.kind} /></g>;
      })}
      <text className="n" x="258" y={250 - r + 4}>{n}</text>
    </g>
  );
}

function Shield({ rows, rest, waits, hovered }: { rows: WatchRow[]; rest: number; waits: string; hovered: number | null }) {
  const rings = rows.length + (rest > 0 ? 1 : 0);
  const { step, boss } = sizes(rings);
  const small = boss < 70;
  return (
    <svg className="sky" viewBox="-28 -28 556 556" role="img" data-at={hovered === null ? undefined : hovered}
      aria-label={`The last 24 hours of ${rows.length === 1 ? "one deployment" : `${rows.length} deployments`}, one ring each, now at the top. The list beside it says the same in words.`}>
      <defs>
        <mask id="watch-sweep" maskUnits="userSpaceOnUse" x="-10" y="-10" width="520" height="520">
          <path className="sweep" pathLength={1} d={arcPath(250, 250, 150, 90, 360)} stroke="white" strokeWidth="200" />
        </mask>
      </defs>
      <path className="face" d="M250 250V1A249 249 0 1 0 499 250Z" />
      <path className="rim" d={RIM} /><path className="key" d={KEY} /><path className="tick" d={TICKS} /><path className="spoke" d={SPOKES} />
      <g mask="url(#watch-sweep)">
        {rows.map((row, n) => <Ring key={row.uuid} r={231 - step * n} stretches={row.stretches} n={n + 1} marked={hovered === n} />)}
        {rest > 0 && <Ring r={231 - step * rows.length} stretches={[{ from: HOURS, to: 0, kind: "unk", drawn: "dots" }]} n={rows.length + 1} marked={hovered === rows.length} />}
      </g>
      {CLOCK.map(([ago, words, dx, dy, anchor]) => {
        const [x, y] = at(250, ago);
        return <text key={ago} className="hour" x={(x + dx).toFixed(0)} y={(y + dy).toFixed(0)} textAnchor={anchor}>{words}</text>;
      })}
      <circle className="boss" cx="250" cy="250" r={boss} /><circle className="rim" cx="250" cy="250" r={boss - 4} />
      <g className="owl" transform={small ? `translate(240 ${250 - boss + 7}) scale(.32)` : "translate(236 182) scale(.44)"}><OwlFace /></g>
      <text className="count" x="250" y={small ? 258 : 258} textAnchor="middle" style={small ? { fontSize: 40 } : undefined} data-testid="watch-count">{waits}</text>
      <text className="sub" x="250" y={small ? 276 : 283} textAnchor="middle" style={small ? { fontSize: 11 } : undefined}>{waits === "1" ? "needs a person" : "need a person"}</text>
    </svg>
  );
}

/** The most that wait shown before the rest is asked for: what fits beside the drawing. */
const MOST_WAITING = 3;

export default function Watch({ model, tag }: {
  /** The watch, or why there is none to draw. */
  model: WatchModel | { note: string; waits: string };
  tag?: ReactNode;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const drawn = "rows" in model ? model : null;
  const rows = drawn?.rows ?? [], rest = drawn?.rest ?? [], waiting = drawn?.waiting ?? [];
  const { step } = sizes(rows.length + (rest.length > 0 ? 1 : 0));
  const pointed = (n: number) => ({ onMouseEnter: () => setHovered(n), onMouseLeave: () => setHovered(null), onFocus: () => setHovered(n), onBlur: () => setHovered(null) });
  const waits = drawn === null ? (model as { waits: string }).waits : drawn.waits === null ? "?" : String(drawn.waits);
  return (
    <section className="watch" aria-label="The watch">
      <Shield rows={rows} rest={rest.length} waits={waits} hovered={hovered} />
      <div className="watch-rows" style={{ "--step": `${step}px`, top: 23 - step / 2 } as CSSProperties} data-testid="start-live">
        {tag && <div className="mb-1 min-[1340px]:absolute min-[1340px]:-top-7 min-[1340px]:left-9">{tag}</div>}
        {drawn === null ? <p className="py-2 text-[15px] text-muted-foreground min-[1340px]:ml-9 min-[1340px]:max-w-[34rem]" role="status">{(model as { note: string }).note}</p> : (
          <ol>
            {rows.map((row, n) => (
              <li key={row.uuid} className={cn(row.kind, row.stretches.every((one) => one.drawn === "dots") && "dots")}>
                <Link href={`/authority/release?deployment=${encodeURIComponent(row.uuid)}`} {...pointed(n)}>
                  <span className="n">{n + 1}</span>
                  <span className="min-w-0 truncate" title={`${row.name}, ${row.environment}`}><b className="font-medium">{row.name}</b><span className="ml-2.5 text-muted-foreground">{row.environment}</span></span>
                  {row.repaired && <Olive title={`${row.repaired.times === 1 ? "A repair was" : `${row.repaired.times} repairs were`} verified, the last on ${new Date(row.repaired.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}. This shoot stands for 7 days.`}>repaired</Olive>}
                  <span className="grow" />
                  <span className="since shrink-0 text-[13px] text-muted-foreground" title={row.sinceFull}>{row.sinceWords}</span>
                  <State kind={row.kind}>{row.words}</State>
                </Link>
              </li>
            ))}
            {rest.length > 0 && (
              <li className={cn(restKind(rest), "dots")}>
                <a href="#all-deployments" {...pointed(rows.length)} data-testid="watch-rest">
                  <span className="n">{rows.length + 1}</span>
                  <b className="font-medium">and {rest.length} more</b><span className="grow" />
                  <span className="min-w-0 truncate text-muted-foreground max-[1339px]:col-start-2" title={restWords(rest)}>{restWords(rest)}</span>
                </a>
              </li>
            )}
          </ol>
        )}
      </div>

      <div className="watch-need" data-testid="start-waiting">
        <h2 className="section-title">What waits for a person</h2>
        {tag}
        {waiting.length > 0 && (
          <ul>
            {(all ? waiting : waiting.slice(0, MOST_WAITING)).map((one) => (
              <li key={one.key}>
                <State kind={one.kind}>{null}</State>
                <div className="min-w-0 flex-1"><b className="block break-words text-[15px] font-semibold">{one.title}</b><p className="text-[14px] text-muted-foreground">{one.why}</p></div>
                <Link href={one.href} className="no-print inline-flex h-9 shrink-0 items-center rounded-lg border border-input px-3.5 text-sm font-medium hover:bg-surface-2">{one.go}</Link>
              </li>
            ))}
          </ul>
        )}
        {waiting.length > MOST_WAITING && (
          <button type="button" className="mt-1 text-[13px] text-primary underline underline-offset-4" onClick={() => setAll(!all)}>
            {all ? "Show the first three" : `Show all ${waiting.length}`}
          </button>
        )}
        <ul className="mt-2 grid gap-1 text-[13px] leading-[19px] text-muted-foreground">
          {(drawn?.notes ?? []).map((note) => <li key={note} className="!block !border-0 !p-0">{note}</li>)}
          {drawn !== null && drawn.waitsUnread > 0 && <li className="!block !border-0 !p-0">For {drawn.waitsUnread} of them not everything that may wait could be read.</li>}
        </ul>
      </div>
    </section>
  );
}
