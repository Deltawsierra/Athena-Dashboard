/**
 * The frame of the console: the menu on the left, the bar above, the page between them.
 *
 * What the menu lists, and in which group, is lib/menu.ts. The stops stand first and outside the groups, in a
 * part of the menu that does not scroll; one group is open at a time, the one the page on screen belongs to
 * until another is opened. Admin-only destinations are not dimmed for everyone else, they are absent -- a link
 * to a page whose API will 403 is a worse experience than no link.
 *
 * SAFETY: the stop is a plain link in the corner of the bar, on every page and at every width
 * (components/look/StopLink.tsx). Nothing lies over the bar: the search (components/Palette.tsx), the menu of a
 * narrow window and the ground of a dialog begin under it, and none of the first two takes the page out of
 * reach while it is open. The stop waits for no read, and the shell keeps none open for the menu. The search is
 * loaded when it is first asked for; when it cannot be, the field that is always here finds the pages.
 */
import { SLOGAN_SAID } from "@shared/slogan";
import { Link, useLocation, useSearch } from "wouter";
import { ChevronDown, LogOut, Menu, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from "react";
import ThemeToggle from "./ThemeToggle";
import VoiceSwitch from "./VoiceSwitch";
import BackendHealthStrip from "./BackendHealthStrip";
import EmergencyNotices from "./EmergencyNotices";
import HeldLine from "./HeldLine";
import OwedPauses from "./OwedPauses";
import PageFinder from "./PageFinder";
import type { PaletteProps } from "./Palette";
import StopLink from "./look/StopLink";
import { OfTheHouse, Owl } from "./look/marks";
import { useProviderLabel } from "@/lib/providerSignIn";
import StoreNotice from "./StoreNotice";
import { isSampleMode, SAMPLE_LABEL, shellSample } from "@/sample";
import { GROUPS, PINNED, aboutTheSame, placeOf, type MenuEntry } from "@/lib/menu";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface AppShellProps {
  children: ReactNode;
  onLogout: () => void;
  isAdmin: boolean;
  username: string;
}

function NavRow({ item, active, onChosen }: { item: MenuEntry; active: boolean; onChosen?: () => void }) {
  const Icon = item.icon;
  return (
    <Link href={item.path} onClick={onChosen} data-testid={`nav-${item.label.toLowerCase().replace(/\s+/g, "-")}`} aria-current={active ? "page" : undefined}>
      <Icon aria-hidden="true" />
      <span className="truncate" title={item.label}>{item.label}</span>
    </Link>
  );
}

/** The menu, in the rail and in the panel of a narrow window: what is above the groups, and the groups. */
function MainMenu({ isAdmin, onChosen }: { isAdmin: boolean; onChosen?: () => void }) {
  const [location] = useLocation();
  const search = useSearch();
  const here = placeOf(location);
  // A page above the groups opens the first: the way to a scan is as short from the overview as it was.
  const its = here?.group?.key ?? GROUPS[0].key;
  const [open, setOpen] = useState<string | null>(its);
  useEffect(() => setOpen(its), [its, location]);
  const id = useId();
  const rows = (entries: readonly MenuEntry[]) => entries.filter((one) => one.admin !== true || isAdmin).map((one) => (
    <NavRow key={one.path} item={{ ...one, path: aboutTheSame(one.path, location, search) }} active={here?.entry.path === one.path} onChosen={onChosen} />
  ));
  return (
    <nav aria-label="Pages" className="menu flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3 pb-2" data-testid="nav-pinned">{rows(PINNED)}</div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {GROUPS.map((group) => {
          const shown = open === group.key;
          return (
            <div key={group.key} className="mt-1" data-testid={`nav-group-${group.key}`}>
              <button
                type="button"
                aria-expanded={shown}
                aria-controls={`${id}-${group.key}`}
                onClick={() => setOpen(shown ? null : group.key)}
                className={here?.group?.key === group.key ? "text-foreground" : undefined}
              >
                {group.label}
                <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0", shown && "rotate-180")} />
              </button>
              <div id={`${id}-${group.key}`} role="group" aria-label={group.label} hidden={!shown} className="pb-2">
                {rows(group.entries)}
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * What is open over the page goes away with a press or the keyboard anywhere else, and the press does its own work
 * all the same. SAFETY: so neither the search nor the menu is still over the Stops page after the stop was pressed.
 */
function useGoneElsewhere(open: boolean, inside: string, gone: () => void) {
  useEffect(() => {
    if (!open) return;
    const elsewhere = (event: Event) => { if (event.target instanceof Element && !event.target.closest(inside)) gone(); };
    window.addEventListener("pointerdown", elsewhere, true);
    window.addEventListener("focusin", elsewhere, true);
    return () => {
      window.removeEventListener("pointerdown", elsewhere, true);
      window.removeEventListener("focusin", elsewhere, true);
    };
  }, [open, inside, gone]);
}

/**
 * The menu of a window too narrow for the rail: the same one, in a panel under the bar. It is no dialog that
 * holds the page: the bar and its stop go on working beside it. Escape, a page chosen or a press beside it closes it.
 */
function NarrowMenu({ isAdmin }: { isAdmin: boolean }) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const gone = useCallback(() => setOpen(false), []);
  useEffect(gone, [gone, location]);
  // Its own button closes it by itself: without that, the press that closes it here would open it again.
  useGoneElsewhere(open, ".drawer, [data-testid=button-menu]", gone);
  // On the panel, not in its field: that would bring up the keyboard of a phone over the menu.
  useEffect(() => { if (open) panel.current?.focus(); }, [open]);
  const close = () => { setOpen(false); button.current?.focus(); };
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={open ? "Close the menu" : "Open the menu"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="icon-button narrow"
        data-testid="button-menu"
      >
        {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
      </button>
      {open && (
        <>
          <div className="veil narrow" onClick={close} aria-hidden="true" />
          <div ref={panel} id={id} tabIndex={-1} className="drawer narrow outline-none" data-testid="narrow-menu" onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
            <PageFinder isAdmin={isAdmin} testId="input-menu-search" className="mx-3 flex shrink-0" />
            <MainMenu isAdmin={isAdmin} onChosen={() => setOpen(false)} />
          </div>
        </>
      )}
    </>
  );
}

/** Where the page on screen stands in the menu; nothing for a page above the groups or outside the menu. */
function WhereThisIs() {
  const [location] = useLocation();
  const here = placeOf(location);
  if (here === null || here.group === null) return null;
  const names = [here.group.label, here.entry.label, here.tab.label].filter((one, index, all) => all.indexOf(one) === index);
  return <p className="px-4 pt-5 text-[13px] text-muted-foreground min-[900px]:px-8" data-testid="text-where-this-is">{names.join(" / ")}</p>;
}

/** The search of the bar, and Ctrl K: the pages and what a person may do here, loaded when it is first opened. */
function Find({ isAdmin, onLogout }: { isAdmin: boolean; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const [Palette, setPalette] = useState<ComponentType<PaletteProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const before = useRef<HTMLElement | null>(null);

  const [location] = useLocation();
  const gone = useCallback(() => setOpen(false), []);
  useEffect(gone, [gone, location]);
  useGoneElsewhere(open, ".palette", gone);

  const show = useCallback(() => {
    before.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    setOpen(true);
    import("./Palette").then((loaded) => { setPalette(() => loaded.default); setFailed(false); }, () => setFailed(true));
  }, []);
  const close = useCallback((back = true) => {
    setOpen(false);
    if (back && before.current?.isConnected) before.current.focus();
  }, []);

  useEffect(() => {
    const press = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) close(); else show();
      }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [open, show, close]);

  return (
    <>
      <button type="button" className="find" onClick={show} aria-haspopup="dialog" aria-expanded={open} data-testid="button-find">
        <Search className="h-[18px] w-[18px]" aria-hidden="true" />
        Find a page or do something
        <kbd className="ml-auto">Ctrl K</kbd>
      </button>
      {open && Palette !== null && <Palette isAdmin={isAdmin} onClose={close} onLogout={onLogout} />}
      {open && Palette === null && failed && (
        <>
          <div className="veil" onClick={() => close()} aria-hidden="true" />
          <div className="palette overflow-visible p-4" role="dialog" aria-label="Find a page" onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
            <p className="mb-3 text-[13px] text-muted-foreground" data-testid="text-palette-not-loaded">The search with its actions could not be loaded from this server. This field finds the pages all the same.</p>
            <PageFinder isAdmin={isAdmin} testId="input-plain-search" className="flex" autoFocus onGone={() => close(false)} />
          </div>
        </>
      )}
    </>
  );
}

export default function AppShell({ children, onLogout, isAdmin, username }: AppShellProps) {
  const provider = useProviderLabel();
  const initials =
    username
      ?.split(/[\s._-]+/)
      .map((p) => p[0])
      .filter(Boolean)
      .slice(0, 2)
      .join("")
      .toUpperCase() || "U";
  // Asked for only when sample mode is on; shellSample() refuses otherwise.
  const sampleOrg = isSampleMode() ? shellSample().organization : null;

  return (
    <div className="app bg-background text-foreground">
      <aside className="rail w-64">
        <Link href="/dashboard" className="brand" data-testid="link-brand"><Owl /><b>ATHENA</b></Link>
        <p className="creed">{SLOGAN_SAID}</p>
        <MainMenu isAdmin={isAdmin} />
        <OfTheHouse />
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="bar">
          <NarrowMenu isAdmin={isAdmin} />
          <Link href="/dashboard" className="brand" aria-label="Athena, the overview"><Owl size={28} /><b>ATHENA</b></Link>
          <Find isAdmin={isAdmin} onLogout={onLogout} />

          <div className="ml-auto flex items-center gap-1 min-[900px]:gap-2.5">
            {/* Sample mode only: this build stores no organization, so a real install names none. */}
            {sampleOrg && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-input px-3 text-left text-[13px] hover:bg-surface-2 max-[899px]:hidden"
                    data-testid="button-org-switcher"
                    title={SAMPLE_LABEL}
                  >
                    <span className="hidden font-medium xl:inline">{sampleOrg.name}</span>
                    <span className="text-gold" data-testid="org-sample-label">Sample data</span>
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel>{SAMPLE_LABEL}</DropdownMenuLabel>
                  <DropdownMenuItem>{sampleOrg.name} · {sampleOrg.plan}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <ThemeToggle />

            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button className="icon-button me" aria-label={`Your account: ${username}`} data-testid="button-account">
                  {initials}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={16} className="w-48">
                <DropdownMenuLabel className="truncate" title={username}>{username}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {/* Admins only, as in the rail: the route is registered for nobody else. */}
                {isAdmin && (
                  <Link href="/settings">
                    <DropdownMenuItem>Settings</DropdownMenuItem>
                  </Link>
                )}
                {provider !== null && (
                  <Link href="/link-sign-in">
                    <DropdownMenuItem>Sign-in through {provider}</DropdownMenuItem>
                  </Link>
                )}
                <DropdownMenuSeparator />
                <VoiceSwitch />
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onLogout} data-testid="button-logout">
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <StopLink />
        </header>

        {/* What stands stopped, in one line under the bar. Then, on every screen: this server can keep nothing while it
            cannot (its own disk or database); an emergency code was used, until an administrator acknowledges it; and
            Athena-Backend's health, its state and every count by name, never "ok" unless the backend said so with
            every count zero. */}
        <HeldLine between={<><StoreNotice signedIn /><EmergencyNotices admin={isAdmin} /></>} health={<BackendHealthStrip />} />

        {/* A deployment's pause the backend has not saved yet, on every screen until it is in force. */}
        <OwedPauses />

        <WhereThisIs />

        {/* Page */}
        <main className="relative isolate min-w-0 flex-1">{children}</main>
        <OfTheHouse className="foot" />
      </div>
    </div>
  );
}
