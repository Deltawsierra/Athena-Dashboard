/**
 * The table of this console: sorted by its heads, found in, narrowed, in two heights, saved as a CSV or printed;
 * a row opens beside it and the table keeps its place. What was typed, chosen, sorted and opened is in the
 * address (`<id>.find`, `.show`, `.sort`, `.row`), so a link shows somebody else the same.
 *
 * It holds what it was handed and asks the server for nothing but the wording it speaks in (lib/athenaVoice.ts). The rows are found, narrowed and sorted by
 * @tanstack/react-table; the page is drawn here. It loses no row in silence: it says how many it shows of how
 * many, and when none fits it offers to clear what was typed. The CSV and the print hold the rows shown.
 *
 * Keyboard: one Tab stop for the rows. The arrows, Home and End go from row to row, Enter opens one, Escape
 * closes it and goes back to its row. The width beside the table changes by dragging or with the arrows.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import {
  columnFilteringFeature, createColumnHelper, createFilteredRowModel, createSortedRowModel, globalFilteringFeature, rowSortingFeature, tableFeatures, useTable,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, Download, Printer, X } from "lucide-react";

import { WORDS } from "@shared/athena-words";
import { useAthenaWords } from "@/lib/athenaVoice";
import { saveCsv } from "@/lib/csvFile";
import { cn } from "@/lib/utils";

export interface Column<T> {
  id: string;
  head: string;
  cell: (row: T) => ReactNode;
  /** What it is sorted by, and what the CSV holds where `text` is not given. */
  value: (row: T) => string | number;
  text?: (row: T) => string;
  number?: boolean;
  /** Left out while a row is open beside the table, and on a phone. */
  less?: boolean;
}
export interface Show<T> { key: string; label: string; fits: (row: T) => boolean }

interface DataTableProps<T> {
  /** Its name in the address and the file's name. */
  id: string;
  /** What the table is, for a screen reader. */
  caption: string;
  columns: ReadonlyArray<Column<T>>;
  rows: ReadonlyArray<T>;
  keyOf: (row: T) => string;
  /** What the find field looks through, and what it says. */
  find: { label: string; text: (row: T) => string };
  shows?: ReadonlyArray<Show<T>>;
  /** What stands beside the table when a row is opened. */
  beside?: (row: T) => { title: string; state?: ReactNode; body: ReactNode };
  sort?: { by: string; down?: boolean };
  className?: string;
}

const features = tableFeatures({
  columnFilteringFeature, globalFilteringFeature, rowSortingFeature,
  filteredRowModel: createFilteredRowModel(), sortedRowModel: createSortedRowModel(),
});
const NARROWEST = 320, WIDEST = 620, FIRST_WIDTH = 392;

/** Numbers before words, words as a person sorts them. */
function compared(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "number") return -1;
  return typeof b === "number" ? 1 : a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** One word of this table in the address. */
function useInAddress(name: string, first = ""): [string, (value: string) => void] {
  const [value, setValue] = useState(() => new URLSearchParams(window.location.search).get(name) ?? first);
  return [value, (next) => {
    setValue(next);
    const at = new URL(window.location.href);
    if (next === "" || next === first) at.searchParams.delete(name); else at.searchParams.set(name, next);
    window.history.replaceState(window.history.state, "", at);
  }];
}

export default function DataTable<T>({ id, caption, columns, rows, keyOf, find, shows = [], beside, sort, className }: DataTableProps<T>) {
  const say = useAthenaWords();
  const [typed, setTyped] = useInAddress(`${id}.find`);
  const [shown, setShown] = useInAddress(`${id}.show`);
  const [sorted, setSorted] = useInAddress(`${id}.sort`, sort ? `${sort.down ? "-" : ""}${sort.by}` : "");
  const [openKey, setOpenKey] = useInAddress(`${id}.row`);
  const [dense, setDense] = useState(false);
  const [width, setWidth] = useState(FIRST_WIDTH);
  const [at, setAt] = useState<string | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);

  const data = useMemo(() => {
    const show = shows.find((one) => one.key === shown);
    return show ? rows.filter(show.fits) : [...rows];
  }, [rows, shows, shown]);
  const defs = useMemo(() => {
    const helper = createColumnHelper<typeof features, T & object>();
    return helper.columns(columns.map((one) => helper.accessor((row) => one.value(row), {
      id: one.id, header: one.head, enableGlobalFilter: true, sortFn: (a, b, by) => compared(a.getValue(by) as string | number, b.getValue(by) as string | number),
    })));
  }, [columns]);
  const sorting: SortingState = sorted === "" ? [] : [{ id: sorted.replace(/^-/, ""), desc: sorted.startsWith("-") }];
  const table = useTable({
    features, columns: defs, data: data as Array<T & object>, state: { sorting, globalFilter: typed.trim().toLowerCase() },
    getRowId: (row) => keyOf(row as T),
    getColumnCanGlobalFilter: () => true,
    globalFilterFn: (row, _column, wanted: string) => find.text(row.original as T).toLowerCase().includes(wanted),
  });
  const drawn = table.getRowModel().rows.map((row) => row.original as T);
  const opened = beside ? rows.find((row) => keyOf(row) === openKey) : undefined;
  const side = opened && beside ? beside(opened) : null;

  /** The row the Tab key comes to: the one last at, or the first. */
  const stop = drawn.some((row) => keyOf(row) === at) ? at : drawn.length > 0 ? keyOf(drawn[0]) : null;
  const goTo = (index: number) => {
    const row = drawn[Math.max(0, Math.min(drawn.length - 1, index))];
    if (row === undefined) return;
    setAt(keyOf(row));
    if (opened) setOpenKey(keyOf(row));
    body.current?.querySelectorAll<HTMLElement>("tr[data-key]")[drawn.indexOf(row)]?.focus();
  };
  const close = () => {
    const index = drawn.findIndex((row) => keyOf(row) === openKey);
    setOpenKey("");
    if (index >= 0) body.current?.querySelectorAll<HTMLElement>("tr[data-key]")[index]?.focus();
  };
  const onRowKey = (event: KeyboardEvent, index: number) => {
    if (event.target !== event.currentTarget) return;
    const to = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: drawn.length - 1 }[event.key];
    if (to !== undefined) { event.preventDefault(); goTo(to); }
    else if (event.key === "Enter" && beside) { event.preventDefault(); setOpenKey(keyOf(drawn[index])); }
    else if (event.key === "Escape" && opened) { event.preventDefault(); close(); }
  };
  const wider = (to: number) => setWidth(Math.max(NARROWEST, Math.min(WIDEST, to)));
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const from = event.clientX, was = width, grip = event.currentTarget;
    grip.setPointerCapture(event.pointerId);
    const move = (moved: globalThis.PointerEvent) => wider(was + from - moved.clientX);
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", () => grip.removeEventListener("pointermove", move), { once: true });
  };
  // An address that names a row that is not here (any more) opens none.
  useEffect(() => { if (openKey !== "" && rows.length > 0 && opened === undefined) setOpenKey(""); }, [openKey, rows, opened]);

  const inText = (row: T, one: Column<T>) => one.text?.(row) ?? String(one.value(row));
  return (
    <section className={className} aria-label={caption} data-testid={`table-${id}`}>
      <div className="dt-tools">
        <input
          type="search" value={typed} onChange={(event) => setTyped(event.target.value)} aria-label={find.label} placeholder={find.label}
          className="h-9 w-[190px] rounded-lg border border-input bg-card px-3 text-sm placeholder:text-muted-foreground max-[899px]:h-11" data-testid={`table-${id}-find`}
        />
        {shows.length > 0 && (
          <div className="seg" role="group" aria-label="Show">
            {[{ key: "", label: "All", fits: () => true }, ...shows].map((one) => (
              <button key={one.key} type="button" aria-pressed={shown === one.key} onClick={() => setShown(one.key)}>
                {one.label}<span className="text-muted-foreground">{rows.filter(one.fits).length}</span>
              </button>
            ))}
          </div>
        )}
        <span className="wide flex-1" />
        <div className="seg wide" role="group" aria-label="Row height">
          <button type="button" aria-pressed={!dense} onClick={() => setDense(false)}>Roomy</button>
          <button type="button" aria-pressed={dense} onClick={() => setDense(true)}>Dense</button>
        </div>
        <button type="button" className="wide inline-flex h-9 items-center gap-2 rounded-lg border border-input px-3.5 text-sm font-medium hover:bg-surface-2"
          onClick={() => saveCsv(id, columns.map((one) => one.head), drawn.map((row) => columns.map((one) => inText(row, one))))} data-testid={`table-${id}-csv`}>
          <Download className="h-4 w-4" aria-hidden="true" />CSV
        </button>
        <button type="button" className="wide inline-flex h-9 items-center gap-2 rounded-lg border border-input px-3.5 text-sm font-medium hover:bg-surface-2" onClick={() => window.print()}>
          <Printer className="h-4 w-4" aria-hidden="true" />Print
        </button>
      </div>

      <div className="dt" data-open={side !== null || undefined} data-density={dense ? "dense" : undefined} style={{ "--side": `${width}px` } as React.CSSProperties}>
        <div className="dt-frame">
          <table>
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                {columns.map((one) => {
                  const down = sorting[0]?.id === one.id ? sorting[0].desc : null;
                  return (
                    <th key={one.id} scope="col" className={cn(one.number && "num", one.less && "less")} aria-sort={down === null ? undefined : down ? "descending" : "ascending"}>
                      <button type="button" onClick={() => setSorted(down === false ? `-${one.id}` : one.id)}>
                        {one.head}{down !== null && (down ? <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody ref={body}>
              {drawn.map((row, index) => {
                const key = keyOf(row);
                return (
                  <tr key={key} data-key={key} tabIndex={key === stop ? 0 : -1} aria-selected={beside ? key === openKey : undefined} className={beside ? "cursor-pointer" : undefined}
                    onKeyDown={(event) => onRowKey(event, index)} onFocus={() => setAt(key)}
                    // A link or a button in the row does its own thing.
                    onClick={(event) => { if (beside && !(event.target as HTMLElement).closest("a, button")) setOpenKey(key); }}>
                    {columns.map((one) => <td key={one.id} className={cn(one.number && "num", one.less && "less")}>{one.cell(row)}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {drawn.length === 0 && (
            <p className="p-7 text-center text-sm text-muted-foreground" role="status">
              {say(WORDS.noRowFits, typed.trim() !== "" && shown === "" ? rows.length : null)}{" "}
              <button type="button" className="text-primary underline underline-offset-4" onClick={() => { setTyped(""); setShown(""); }}>Clear what was typed and chosen</button>
            </p>
          )}
        </div>
        {side !== null && (
          <>
            <div className="dt-grip" role="separator" aria-orientation="vertical" aria-label="Width of what stands beside the table" aria-valuemin={NARROWEST} aria-valuemax={WIDEST} aria-valuenow={width} tabIndex={0}
              onPointerDown={drag}
              onKeyDown={(event) => { const by = { ArrowLeft: 24, ArrowRight: -24 }[event.key]; if (by) { event.preventDefault(); wider(width + by); } }} />
            <aside className="dt-side" aria-label={side.title} onKeyDown={(event) => { if (event.key === "Escape") close(); }} data-testid={`table-${id}-beside`}>
              <header>
                <div className="grid min-w-0 flex-1 gap-2"><h2 className="break-words text-base font-semibold leading-snug">{side.title}</h2>{side.state && <div>{side.state}</div>}</div>
                <button type="button" className="icon-button" onClick={close} aria-label="Close"><X className="h-4 w-4" aria-hidden="true" /></button>
              </header>
              <div className="grid gap-4 p-5 text-sm">{side.body}</div>
            </aside>
          </>
        )}
      </div>
      <p className="no-print mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground" aria-live="polite">
        <span>{drawn.length === rows.length ? `${rows.length} ${rows.length === 1 ? "row" : "rows"}.` : `${drawn.length} of ${rows.length} rows.`}</span>
        <span className="hidden min-[900px]:inline"><kbd>↑</kbd> <kbd>↓</kbd> move by row</span>
        {beside && <span className="hidden min-[900px]:inline"><kbd>Enter</kbd> open beside the table</span>}
        {beside && <span className="hidden min-[900px]:inline"><kbd>Esc</kbd> close</span>}
      </p>
    </section>
  );
}

/** Names and what they are, for beside a table. */
export function Facts({ of }: { of: ReadonlyArray<readonly [string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-3 gap-y-1.5">
      {of.map(([name, value]) => <div key={name} className="contents"><dt className="text-muted-foreground">{name}</dt><dd className="break-words">{value}</dd></div>)}
    </dl>
  );
}
