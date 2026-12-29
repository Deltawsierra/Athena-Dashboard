/**
 * The drawings of the console: the owl, the M of the company, the medallion beside a page's title, the olive
 * shoot, and the signs of the states. All are drawn here as lines of ours, so none is a file that can fail to
 * come, and each takes its colours from the theme (styles/athena.css).
 *
 * WHAT IS AN ORNAMENT AND WHAT IS NOT. The rim, the key, the medallion and the owl mean nothing, never change
 * and are hidden from a screen reader. A state's sign (`State`) means what its word says and stands beside the
 * word, never in place of it. The olive shoot is a fact about a repair (components/watch/Watch.tsx).
 */
import { useId, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** The point at `angle` degrees, clockwise from the top, on a circle round (cx, cy). */
export function onCircle(cx: number, cy: number, r: number, angle: number): [number, number] {
  const a = (angle * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}
const at = ([x, y]: [number, number]) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** An arc round (cx, cy) from one angle to another, clockwise. */
export function arcPath(cx: number, cy: number, r: number, from: number, to: number): string {
  return `M${at(onCircle(cx, cy, r, from))}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${at(onCircle(cx, cy, r, to))}`;
}

/** A Greek key along a circle, one hook a step, standing on its inner line. */
export function keyPath(cx: number, cy: number, inner: number, outer: number, from: number, to: number, hooks: number): string {
  const step = (to - from) / hooks;
  const hook = [[0, 0], [0, 1], [0.76, 1], [0.76, 0.36], [0.38, 0.36], [0.38, 0.66]];
  return Array.from({ length: hooks }, (_, n) =>
    `M${hook.map(([along, up]) => at(onCircle(cx, cy, inner + (outer - inner) * up, from + step * (n + along + 0.12)))).join("L")}`).join("");
}

/** The owl's face that is a shield, on a ground of 64 by 64: for inside another drawing. */
export function OwlFace() {
  return (
    <>
      <path fillRule="evenodd" fill="hsl(var(--mark))" d="M6 4C13 12.500 22 17 32 17C42 17 51 12.500 58 4C62.500 33 53.500 52 32 62.500C10.500 52 1.500 33 6 4ZM20.800 21.200a10.300 10.300 0 1 0 .01 0ZM43.200 21.200a10.300 10.300 0 1 0 .01 0ZM32 38.500L27.600 44.500L32 53L36.400 44.500Z" />
      <circle cx="20.8" cy="31.5" r="5" fill="hsl(var(--mark-eye))" />
      <circle cx="43.2" cy="31.5" r="5" fill="hsl(var(--mark-eye))" />
    </>
  );
}

export function Owl({ size = 34 }: { size?: number }) {
  return <svg viewBox="0 0 64 64" width={size} height={size} className="shrink-0" aria-hidden="true"><OwlFace /></svg>;
}

const M = "M70 96L121 115L151 154L181 115L232 96L222 120V228L237 240L167 274L173 250V198L184 182V249L211 233V118L187 126L151 172L115 126L91 118V233L118 249V182L129 198V250L135 274L65 240L80 228V120ZM99 131L111 137L151 188L191 137L203 131V227L191 237V157L151 213L111 157V237L99 227Z";

/** The company's M. */
export function HouseMark({ size = 26 }: { size?: number }) {
  const id = useId();
  return (
    <svg viewBox="59 93 184 184" width={size} height={size} className="shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.5" y2="1">
          <stop offset="0" stopColor="hsl(var(--text-gold))" />
          <stop offset="0.45" stopColor="hsl(var(--gold))" />
          <stop offset="1" stopColor="hsl(var(--gold-dim))" />
        </linearGradient>
      </defs>
      <path fill={`url(#${id})`} d={M} />
    </svg>
  );
}

/** One line, once on a screen: whose console this is. */
export function OfTheHouse({ className }: { className?: string }) {
  return <div className={cn("of-the-house", className)}><HouseMark /><span>Mythos AI Security</span></div>;
}

const MEDAL_KEY = keyPath(32, 32, 24.3, 28.3, 0, 360, 18);

/** The round medallion left of a page's title, with the page's icon in it. */
export function Medal({ children }: { children: ReactNode }) {
  return (
    <div className="medal" aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none" stroke="hsl(var(--gold))">
        <circle cx="32" cy="32" r="30.5" fill="hsl(var(--card))" strokeWidth="1.5" />
        <circle cx="32" cy="32" r="22" />
        <path d={MEDAL_KEY} strokeWidth="0.9" />
      </svg>
      {children}
    </div>
  );
}

/** What a state's sign says. `held`: stopped or paused, a fact and neither good nor bad. `unk`: nobody can say. */
export type StateKind = "ok" | "look" | "bad" | "unk" | "held";

/** The sign alone, on a ground of 16 by 16: for inside another drawing. */
export function SignLines({ kind }: { kind: StateKind }) {
  switch (kind) {
    case "ok":
      return <><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5 8.300l2.100 2.100L11 6" fill="none" stroke="currentColor" strokeWidth="1.7" /></>;
    case "look":
      return <><path d="M8 1.600L15 14H1Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /><path d="M8 6v3.600M8 11.200v1.300" stroke="currentColor" strokeWidth="1.7" /></>;
    case "bad":
      return <><path className="solid" d="M8 .8L15.200 8 8 15.200.8 8Z" fill="currentColor" /><path d="M5.900 5.900l4.200 4.200M10.100 5.900l-4.200 4.200" stroke="hsl(var(--card))" strokeWidth="1.7" /></>;
    case "held":
      return <><path d="M5.200 1.500h5.600l3.700 3.700v5.600l-3.700 3.700H5.200L1.500 10.800V5.200Z" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5.200 8h5.600" stroke="currentColor" strokeWidth="1.9" /></>;
    default:
      return <><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.600 2" /><path d="M6.200 6.600c0-2.400 3.700-2.300 3.700 0 0 1.400-1.900 1.500-1.900 3M8 11v1.300" fill="none" stroke="currentColor" strokeWidth="1.5" /></>;
  }
}

/** The sign of a state, for beside its word. */
export function Sign({ kind, className }: { kind: StateKind; className?: string }) {
  return <svg viewBox="0 0 16 16" className={cn("h-4 w-4 shrink-0", className)} aria-hidden="true"><SignLines kind={kind} /></svg>;
}

/** A state: its sign, its word, and last its colour. */
export function State({ kind, children, className, testId }: { kind: StateKind; children: ReactNode; className?: string; testId?: string }) {
  return <span className={cn("state", `state-${kind}`, className)} data-testid={testId}><Sign kind={kind} />{children}</span>;
}

/** The olive shoot of a repair that was verified, always with its word. */
export function Olive({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span className="olive" title={title} data-testid="olive">
      <svg viewBox="0 0 22 22" aria-hidden="true">
        <path d="M2 19C7 17 12 12 20 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M7.500 16.200C4 16 2.800 13.500 3 11c2.800.2 4.800 2.200 4.500 5.200ZM11.800 12.300C8.600 11.200 8 8.600 8.800 6.200c2.700.9 4 3.200 3 6.100ZM9.800 14.400c1.200 3 3.900 3.600 6.200 2.700-.9-2.600-3.300-3.900-6.200-2.700ZM14.200 9.900c.8 2.900 3.300 3.800 5.600 3.200-.6-2.600-2.700-4.100-5.600-3.200ZM16 7.600c-1.600-1.900-1.300-4.300 0-6 1.900 1.700 2.200 4 0 6Z" fill="currentColor" />
      </svg>
      {children}
    </span>
  );
}
