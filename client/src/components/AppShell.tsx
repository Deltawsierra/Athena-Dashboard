/**
 * The Mythos shell: a fixed left rail of navigation and a top bar of context,
 * with every screen rendered into the panel between them.
 *
 * What the rail lists, and in which group, is lib/menu.ts. The stops stand first
 * and outside the groups, in a part of the rail that does not scroll; one group is
 * open at a time, the one the page on screen belongs to until another is opened.
 * Admin-only destinations are not dimmed for everyone else, they are absent -- a
 * link to a page whose API will 403 is a worse experience than no link.
 *
 * SAFETY: the way to the Stops page is a plain link on every page and at every
 * width. In a window too narrow for the rail it stands in the top bar, beside the
 * button that opens the same menu. It waits for no read, and the shell keeps none
 * open for the menu.
 */
import { Link, useLocation, useSearch } from "wouter";
import { Bell, ChevronDown, LogOut, Menu, OctagonX } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import ThemeToggle from "./ThemeToggle";
import BackendHealthStrip from "./BackendHealthStrip";
import EmergencyNotices from "./EmergencyNotices";
import OwedPauses from "./OwedPauses";
import PageFinder from "./PageFinder";
import { useProviderLabel } from "@/lib/providerSignIn";
import StoreNotice from "./StoreNotice";
import { isSampleMode, SAMPLE_LABEL, shellSample } from "@/sample";
import { GROUPS, PINNED, aboutTheSame, placeOf, type MenuEntry } from "@/lib/menu";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import athenaStatue from "@assets/mythos/athena-statue.webp";
import mythosGlyph from "@assets/mythos/mark-glyph.webp";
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
    <Link
      href={item.path}
      onClick={onChosen}
      data-testid={`nav-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
        active
          ? "bg-primary/10 text-foreground"
          : "text-muted-foreground hover:bg-surface-1/60 hover:text-foreground",
        // The one entry that is found without reading.
        item.icon === OctagonX && "border border-destructive font-semibold text-foreground hover:bg-destructive/20",
      )}
    >
        {/* The lit rail. Present on the active row, and a whisper on hover so
            the pointer has something to land on before the click. */}
        <span
          aria-hidden="true"
          className={cn(
            "absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r",
            active
              ? "bg-primary shadow-[0_0_12px_hsl(var(--primary)/0.7)]"
              : "bg-transparent group-hover:bg-primary/40",
          )}
        />
        {item.img ? (
          <img
            src={item.img}
            alt=""
            aria-hidden="true"
            className={cn(
              "h-[22px] w-[22px] shrink-0 select-none object-contain transition-opacity",
              active ? "opacity-100" : "opacity-70 group-hover:opacity-100",
            )}
          />
        ) : (
          <Icon
            className={cn(
              "mx-0.5 h-[18px] w-[18px] shrink-0",
              active ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
            )}
          />
        )}
        <span className="truncate">{item.label}</span>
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
    <nav aria-label="Pages" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1 border-b border-border/40 px-3 pb-3" data-testid="nav-pinned">{rows(PINNED)}</div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {GROUPS.map((group) => {
          const shown = open === group.key;
          return (
            <div key={group.key} data-testid={`nav-group-${group.key}`}>
              <button
                type="button"
                aria-expanded={shown}
                aria-controls={`${id}-${group.key}`}
                onClick={() => setOpen(shown ? null : group.key)}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-semibold transition-colors hover:bg-surface-1/60",
                  here?.group?.key === group.key ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {group.label}
                <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 transition-transform", shown && "rotate-180")} />
              </button>
              <div id={`${id}-${group.key}`} role="group" aria-label={group.label} hidden={!shown} className="space-y-1 pb-2">
                {rows(group.entries)}
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

/** The menu of a window too narrow for the rail: the same one, in a panel that a button opens. */
function NarrowMenu({ isAdmin }: { isAdmin: boolean }) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [location]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Open the menu"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-surface-1/50 text-foreground md:hidden"
          data-testid="button-menu"
        >
          <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </DialogTrigger>
      <DialogContent className="left-0 top-0 flex h-dvh max-h-dvh w-[min(20rem,90vw)] max-w-none translate-x-0 translate-y-0 flex-col gap-3 overflow-hidden px-0 pb-0 pt-4 sm:rounded-none" data-testid="narrow-menu"
        // Not the search field: that would bring up the keyboard of a phone over the menu.
        onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement | null)?.focus(); }}
      >
        <DialogTitle className="px-5 text-base">Menu</DialogTitle>
        <DialogDescription className="sr-only">Every page of this console, the stops first.</DialogDescription>
        <PageFinder isAdmin={isAdmin} testId="input-menu-search" className="mx-3 flex shrink-0" />
        <MainMenu isAdmin={isAdmin} onChosen={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Where the page on screen stands in the menu; nothing for a page above the groups or outside the menu. */
function WhereThisIs() {
  const [location] = useLocation();
  const here = placeOf(location);
  if (here === null || here.group === null) return null;
  const names = [here.group.label, here.entry.label, here.tab.label].filter((one, index, all) => all.indexOf(one) === index);
  return <p className="px-6 pt-4 text-[12px] text-muted-foreground" data-testid="text-where-this-is">{names.join(" / ")}</p>;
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
    <div className="flex min-h-screen bg-background text-foreground">
      {/* ---- Rail --------------------------------------------------------- */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-border/60 bg-surface-0/70 backdrop-blur-md md:flex">
        {/* Brand */}
        <Link href="/dashboard" className="flex items-center gap-3 px-5 pb-5 pt-6" data-testid="link-brand">
          <img src={mythosGlyph} alt="" aria-hidden="true" className="h-8 w-8 shrink-0 select-none object-contain" />
          <div className="flex flex-col leading-none">
            <span className="text-[17px] font-semibold tracking-[0.18em] text-foreground">
              ATHENA
            </span>
            <span className="mt-1.5 text-[10px] tracking-[0.08em] text-muted-foreground">Mythos AI Security</span>
          </div>
        </Link>
        <p className="px-5 pb-5 text-[10px] uppercase leading-relaxed tracking-[0.22em] text-muted-foreground/80">
          AI security for
          <br />a more human tomorrow.
        </p>

        <MainMenu isAdmin={isAdmin} />

        {/* Emblem + creed */}
        <div className="relative shrink-0 overflow-hidden border-t border-border/40 px-5 py-6 [@media(max-height:900px)]:hidden">
          <img
            src={athenaStatue}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-8 -right-6 h-40 w-auto opacity-[0.22] [mask-image:linear-gradient(to_top,transparent,black_45%)]"
          />
          <div className="relative flex flex-col gap-1 text-[10px] uppercase tracking-[0.22em] text-muted-foreground/80">
            <span>Wisdom</span>
            <span>finds</span>
            <span className="text-gold">a way.</span>
          </div>
        </div>
      </aside>

      {/* ---- Column ------------------------------------------------------- */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-40 flex h-16 items-center gap-2 border-b border-border/60 bg-background/80 px-4 md:gap-4 backdrop-blur-md md:px-6">
          <NarrowMenu isAdmin={isAdmin} />
          {/* In the rail from the width that has one, and first there. */}
          <Link href="/stops" className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-destructive bg-destructive px-3 text-sm font-semibold text-destructive-foreground md:hidden" data-testid="link-top-stops">
            <OctagonX className="h-4 w-4" aria-hidden="true" />
            Stops
          </Link>
          <PageFinder isAdmin={isAdmin} shortcut testId="input-global-search" className="hidden max-w-md flex-1 sm:flex" />

          <div className="ml-auto flex items-center gap-2 md:gap-3">
            {/* Org switcher. Sample mode only: this build stores no
                organization, so a real install names none rather than a
                fixture tenant on every screen. */}
            {sampleOrg && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="flex items-center gap-2 rounded-lg border border-border/70 bg-surface-1/50 px-3 py-1.5 text-left hover:border-primary/50"
                    data-testid="button-org-switcher"
                    title={SAMPLE_LABEL}
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded bg-primary/15 text-[11px] font-semibold text-primary">
                      {sampleOrg.initials}
                    </span>
                    <span className="hidden flex-col leading-tight sm:flex">
                      <span className="text-xs font-medium text-foreground">{sampleOrg.name}</span>
                      <span className="text-[10px] uppercase tracking-wider text-gold" data-testid="org-sample-label">
                        Sample data
                      </span>
                    </span>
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

            {/* Notifications. It used to carry a lit "unread" dot on every
                screen for every user; nothing records notifications, so
                nothing can be unread, and the dot is gone. */}
            <button
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border/70 bg-surface-1/50 text-muted-foreground hover:border-primary/50 hover:text-foreground"
              aria-label="Notifications (not tracked yet)"
              title="Notifications are not tracked yet"
              data-testid="button-notifications"
            >
              <Bell className="h-[18px] w-[18px]" />
            </button>

            {/* Account */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-gold-dim/50 bg-gradient-to-br from-primary/25 to-surface-2 text-xs font-semibold text-foreground"
                  data-testid="button-account"
                >
                  {initials}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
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
                <DropdownMenuItem onClick={onLogout} data-testid="button-logout">
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* This server can keep nothing, on every screen while it cannot (its own disk or database). */}
        <StoreNotice signedIn />

        {/* An emergency code was used, on every screen until an administrator acknowledges it. */}
        <EmergencyNotices admin={isAdmin} />

        {/* Athena-Backend's health, on every screen: its state and every count by
            name, never "ok" unless the backend said so with every count zero. */}
        <BackendHealthStrip />

        {/* A deployment's pause the backend has not saved yet, on every screen until it is in force. */}
        <OwedPauses />

        <WhereThisIs />

        {/* Page */}
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
