/**
 * The systems of a company and who may talk to whom, drawn from the service's own list. The drawing
 * is hidden from a screen reader: the lists below it say the same, and explain each number to all.
 */
import type { CompanyOpen } from "@/lib/replicasAround";

/** `text` in lines of at most `most` letters, broken between words. */
function linesOf(text: string, most: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + word.length < most) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

const visitors = (open: string): string => (open === "nothing" ? "Closed to visitors" : `Visitors see ${open}`);
const WIDE = 270;
const HIGH = 124;

function Drawing({ open, upright, className }: { open: CompanyOpen; upright: boolean; className: string }) {
  const size = upright ? HIGH : WIDE;
  const cross = upright ? WIDE : HIGH;
  const step = size + (upright ? 64 : 125);
  const place = new Map(open.systems.map((one, n) => [one.system, n]));
  const far = open.talks.some((one) => Math.abs((place.get(one.from) ?? 0) - (place.get(one.to) ?? 0)) > 1);
  const long = open.systems.length * step - (step - size) + 4;
  const across = cross + (far ? 80 : 0) + 4;
  const tip = `tip-${upright ? "upright" : "level"}`;
  /** A point `along` the row of systems and `side` across it. */
  const at = (along: number, side: number) => (upright ? [side + 2, along + 2] : [along + 2, side + 2]);
  return (
    <svg viewBox={`0 0 ${upright ? across : long} ${upright ? long : across}`} className={className} aria-hidden="true" focusable="false">
      <defs>
        <marker id={tip} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" className="fill-primary" /></marker>
      </defs>
      {open.systems.map((one, n) => {
        const [x, y] = at(n * step, 0);
        return (
          <g key={one.system}>
            <rect x={x} y={y} width={WIDE} height={HIGH} rx={12} className="fill-background stroke-border" strokeWidth={1.5} />
            <text x={x + 18} y={y + 32} className="fill-foreground text-[18px] font-semibold">{one.system.charAt(0).toUpperCase() + one.system.slice(1)}</text>
            {linesOf(one.what, 34).slice(0, 2).map((line, row) => <text key={line} x={x + 18} y={y + 56 + row * 18} className="fill-foreground text-[14px]">{line}</text>)}
            <text x={x + 18} y={y + 106} className="fill-muted-foreground text-[13px]">{visitors(one.open_to_visitors)}</text>
          </g>
        );
      })}
      {open.talks.map((one, n) => {
        const [from, to] = [place.get(one.from), place.get(one.to)];
        if (from === undefined || to === undefined || from === to) return null;
        const onward = to > from;
        const beside = Math.abs(to - from) === 1;
        // There and back between two neighbours are two lines; a line past a neighbour goes round it.
        const back = open.talks.some((two) => two.from === one.to && two.to === one.from);
        const side = beside ? cross / 2 + (back ? (onward ? -20 : 20) : 0) : cross;
        const [a, b] = beside ? [from * step + (onward ? size + 4 : -4), to * step + (onward ? -6 : size + 6)] : [from * step + size / 2, to * step + size / 2];
        const [x1, y1] = at(a, side);
        const [x2, y2] = at(b, side);
        const [cx, cy] = at((a + b) / 2, beside ? side : side + 110);
        const [mx, my] = at((a + b) / 2, beside ? side : side + 55);
        return (
          <g key={n}>
            <path d={`M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}`} fill="none" className="stroke-primary" strokeWidth={2} markerEnd={`url(#${tip})`} />
            <circle cx={mx} cy={my} r={14} className="fill-background stroke-primary" strokeWidth={2} />
            <text x={mx} y={my + 5} textAnchor="middle" className="fill-foreground text-[14px] font-semibold">{n + 1}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function CompanyMap({ open }: { open: CompanyOpen }) {
  return (
    <figure data-testid="company-map">
      <Drawing open={open} upright={false} className="hidden h-auto w-full max-w-[1060px] md:block" />
      <Drawing open={open} upright className="mx-auto h-auto w-full max-w-[320px] md:hidden" />
      <figcaption className="mt-5 space-y-3">
        <ul className="sr-only" aria-label="The systems">
          {open.systems.map((one) => <li key={one.system}>{one.system}: {one.what}. {visitors(one.open_to_visitors)}.</li>)}
        </ul>
        <ol className="space-y-2" aria-label="Who may talk to whom">
          {open.talks.map((one, n) => (
            <li key={n} className="flex gap-3 text-[15px] leading-relaxed text-foreground">
              <span aria-hidden="true" className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-primary text-xs font-semibold">{n + 1}</span>
              <span>The {one.from} talks to the {one.to}: it {one.what}.</span>
            </li>
          ))}
        </ol>
        <p className="text-sm text-muted-foreground">{open.beyond}</p>
      </figcaption>
    </figure>
  );
}
