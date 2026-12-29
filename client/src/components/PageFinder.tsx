/**
 * The search field of the shell: it finds a page of this console by its name, by the name it had
 * before, or by a word for what is on it (lib/menu.ts).
 *
 * It looks through the menu and nothing else. It asks the server nothing, so it finds no client, scan
 * or finding, and says that it finds pages. An administrator's page is found by an administrator alone.
 *
 * Keyboard: Ctrl+K or Cmd+K brings the cursor here (`shortcut`), the arrows choose, Enter opens, Escape
 * closes.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useLocation, useSearch } from "wouter";
import { Search } from "lucide-react";

import { aboutTheSame, placesFor, type Place } from "@/lib/menu";
import { cn } from "@/lib/utils";

const MOST_FOUND = 8;

/** The pages that every word of `asked` fits, those it names first. */
export function pagesFor(asked: string, isAdmin: boolean): Place[] {
  const wanted = asked.toLowerCase().split(/\s+/).filter(Boolean);
  if (wanted.length === 0) return [];
  const rank = ({ tab, entry }: Place) => {
    const label = tab.label.toLowerCase();
    return label.startsWith(wanted[0]) ? 0 : label.includes(wanted[0]) ? 1 : entry.label.toLowerCase().includes(wanted[0]) ? 2 : 3;
  };
  return placesFor(isAdmin)
    .filter(({ group, entry, tab }) => {
      const said = `${tab.label} ${tab.words ?? ""} ${entry.label} ${group?.label ?? ""}`.toLowerCase();
      return wanted.every((one) => said.includes(one));
    })
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MOST_FOUND);
}

export default function PageFinder({ isAdmin, shortcut = false, testId, className }: {
  isAdmin: boolean;
  shortcut?: boolean;
  testId: string;
  className?: string;
}) {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const [asked, setAsked] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const list = useId();

  useEffect(() => {
    if (!shortcut) return;
    const press = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        field.current?.focus();
        field.current?.select();
      }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [shortcut]);

  const found = pagesFor(asked, isAdmin);
  const shown = open && asked.trim() !== "";
  const go = (place: Place) => {
    setAsked("");
    setOpen(false);
    navigate(aboutTheSame(place.tab.path, location, search));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && shown) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Enter" && shown && found.length > 0) {
      event.preventDefault();
      go(found[Math.min(at, found.length - 1)]);
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && found.length > 0) {
      event.preventDefault();
      setOpen(true);
      setAt((now) => (now + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
    }
  };

  return (
    <div className={cn("relative items-center", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        ref={field}
        type="search"
        role="combobox"
        aria-label="Find a page"
        aria-expanded={shown && found.length > 0}
        aria-controls={shown && found.length > 0 ? list : undefined}
        aria-autocomplete="list"
        aria-activedescendant={shown && found.length > 0 ? `${list}-${Math.min(at, found.length - 1)}` : undefined}
        autoComplete="off"
        placeholder="Find a page…"
        value={asked}
        onChange={(event) => { setAsked(event.target.value); setAt(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="h-9 w-full rounded-lg border border-border/70 bg-surface-1/50 pl-9 pr-14 text-sm text-foreground placeholder:text-muted-foreground/80 focus:border-primary/60 focus:outline-none focus:ring-1 focus:ring-primary/40"
        data-testid={testId}
      />
      {shortcut && (
        <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-1 rounded border border-border/70 bg-surface-2/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground lg:flex">
          ⌘K
        </kbd>
      )}
      {shown && found.length > 0 && (
        <ul id={list} role="listbox" aria-label="Pages found"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-y-auto rounded-lg border border-border bg-background p-1 shadow-lg">
          {found.map((place, index) => (
            <li
              key={place.tab.path}
              id={`${list}-${index}`}
              role="option"
              aria-selected={index === Math.min(at, found.length - 1)}
              // Before the field loses the cursor, which closes the list.
              onMouseDown={(event) => { event.preventDefault(); go(place); }}
              className="cursor-pointer rounded-md px-3 py-2 text-sm text-foreground hover:bg-surface-1 aria-selected:bg-primary/15"
              data-testid={`found-${place.tab.path}`}
            >
              {place.tab.label}
              {place.group !== null && <span className="block text-[11px] text-muted-foreground">{place.group.label}</span>}
            </li>
          ))}
        </ul>
      )}
      {shown && found.length === 0 && (
        <p role="status" className="absolute left-0 right-0 top-full z-50 mt-1 rounded-lg border border-border bg-background p-3 text-sm text-muted-foreground shadow-lg" data-testid="text-no-page-found">
          No page has that name. This field finds pages, not clients, scans or findings.
        </p>
      )}
    </div>
  );
}
