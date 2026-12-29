/**
 * The search with its actions (Ctrl K): every page of the menu a person may open, by its name, by the name it
 * had before or by a word for what is on it (lib/menu.ts), and what can be done from anywhere. Loaded when it is
 * first opened (components/AppShell.tsx).
 *
 * It asks the server nothing. What waits for a person is offered only where a page has read the deployments
 * already, so the search opens at once and finds no client, scan or finding, and says so.
 *
 * SAFETY: it stands under the bar and holds nothing: the stop beside it goes on working, and "Stop something"
 * is its first entry. It sends no stop itself; it leads to the page that does.
 */
import { useEffect, useRef } from "react";
import * as CommandPrimitive from "cmdk";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useSearch } from "wouter";
import { CirclePause, FileCheck2, LogOut, OctagonX, Search, SunMoon, Wrench } from "lucide-react";

import { drawsTargetText } from "@/lib/hiddenChars";
import { aboutTheSame, placesFor } from "@/lib/menu";
import { getStoredTheme, switchTheme } from "@/lib/theme";

// Its primitives draw the text they are handed past this app's JSX runtime: guarded where it is handed over (lib/hiddenChars.ts).
drawsTargetText(CommandPrimitive);
const { Command } = CommandPrimitive;

export interface PaletteProps {
  isAdmin: boolean;
  /** `back`: whether the keyboard goes back to where it was; not after leaving for another page. */
  onClose: (back?: boolean) => void;
  onLogout: () => void;
}

/** 0: not found. Every word typed is in the name or the words; a name that begins with it comes first. */
export function fits(name: string, asked: string, words: string[] = []): number {
  const wanted = asked.toLowerCase().split(/\s+/).filter(Boolean);
  const label = name.toLowerCase(), all = [label, ...words].join(" ").toLowerCase();
  if (!wanted.every((one) => all.includes(one))) return 0;
  return label.startsWith(wanted[0] ?? "") ? 1 : label.includes(wanted[0] ?? "") ? 0.8 : 0.5;
}

/** The most deployments that wait, offered here. */
const MOST_WAITING = 4;
/** What a decision asks for, where one press leads to the page that answers it. */
const WAITS: Record<string, { say: (name: string) => string; icon: typeof Wrench; path: string }> = {
  needs_remediation: { say: (name) => `Open the repair for ${name}`, icon: Wrench, path: "/authority/repairs" },
  needs_more_evidence: { say: (name) => `See what evidence ${name} needs`, icon: FileCheck2, path: "/authority/release" },
  paused: { say: (name) => `Read the pause of ${name}`, icon: CirclePause, path: "/authority/release" },
};

export default function Palette({ isAdmin, onClose, onLogout }: PaletteProps) {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const field = useRef<HTMLInputElement>(null);
  const held = useQueryClient().getQueryData<Array<{ uuid: string; name?: string; decision: string | null }>>(["/api/assurance/deployments"]);
  useEffect(() => { field.current?.focus(); }, []);

  const go = (path: string) => { onClose(false); navigate(path); };
  const waiting = (Array.isArray(held) ? held : []).filter((one) => one.decision !== null && Object.hasOwn(WAITS, one.decision)).slice(0, MOST_WAITING);

  return (
    <>
      <div className="veil" onClick={() => onClose()} aria-hidden="true" />
      <div className="palette" role="dialog" aria-label="Find a page or do something" data-testid="palette" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
        <Command label="Find a page or do something" filter={fits} vimBindings={false} loop>
          <div className="in">
            <Search className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <Command.Input ref={field} placeholder="Find a page or do something" data-testid="input-global-search" />
            <kbd>Esc</kbd>
          </div>
          <Command.List label="Pages and actions">
            <Command.Empty><p role="status" data-testid="text-no-page-found">No page has that name. This field finds pages, not clients, scans or findings.</p></Command.Empty>
            <Command.Group heading="First">
              <Command.Item value="Stop something" keywords={["kill switch halt pause off emergency terminate"]} onSelect={() => go("/stops")} data-testid="found-stop">
                <OctagonX aria-hidden="true" />Stop something<small>always at the top right</small>
              </Command.Item>
            </Command.Group>
            {waiting.length > 0 && (
              <Command.Group heading="Waits for a person">
                {waiting.map((one) => {
                  const { say, icon: Icon, path } = WAITS[one.decision as string];
                  const name = one.name || `deployment ${one.uuid}`;
                  return (
                    <Command.Item key={one.uuid} value={`${say(name)} ${one.uuid}`} onSelect={() => go(`${path}?deployment=${encodeURIComponent(one.uuid)}`)}>
                      <Icon aria-hidden="true" />{say(name)}
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}
            <Command.Group heading="Go to">
              {placesFor(isAdmin).map(({ group, entry, tab }) => (
                <Command.Item
                  key={tab.path}
                  value={tab.label}
                  keywords={[tab.words ?? "", entry.label, group?.label ?? ""]}
                  onSelect={() => go(aboutTheSame(tab.path, location, search))}
                  data-testid={`found-${tab.path}`}
                >
                  <entry.icon aria-hidden="true" />{tab.label}{group !== null && <small>{group.label}</small>}
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group heading="Do">
              <Command.Item value="Switch between dark and light" keywords={["theme day night mode"]} onSelect={() => { switchTheme(getStoredTheme() === "dark" ? "light" : "dark"); onClose(); }}>
                <SunMoon aria-hidden="true" />Switch between dark and light
              </Command.Item>
              <Command.Item value="Sign out" keywords={["log out leave"]} onSelect={() => { onClose(false); onLogout(); }}>
                <LogOut aria-hidden="true" />Sign out
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
        <footer><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span>The stop stays in reach while this is open.</span></footer>
      </div>
    </>
  );
}
