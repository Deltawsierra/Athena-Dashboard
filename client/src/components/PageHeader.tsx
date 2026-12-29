/**
 * The top of a page: the round medallion with the page's icon, its name, one sentence on what it is for, and
 * on the right its buttons. Shared, so every page begins alike.
 *
 * The icon is the one the page has in the menu (lib/menu.ts), so a page and its entry are seen to be the same.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "wouter";

import { Medal } from "@/components/look/marks";
import { placeOf } from "@/lib/menu";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: ReactNode;
  /** One sentence on what this screen is for. */
  description?: ReactNode;
  /** For a page that is not in the menu, or whose own icon says more. */
  icon?: ReactNode;
  /** Buttons or filters, aligned to the right of the title. */
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}

export default function PageHeader({ title, description, icon, actions, className, children }: PageHeaderProps) {
  const [location] = useLocation();
  const Icon = placeOf(location)?.entry.icon;
  // In a narrow window the strip of tabs scrolls sideways: the tab one is on is in sight as the page arrives.
  const head = useRef<HTMLElement>(null);
  useEffect(() => {
    const strip = head.current?.querySelector<HTMLElement>(".tabs"), here = strip?.querySelector<HTMLElement>("[aria-current]");
    if (strip && here) strip.scrollLeft = here.offsetLeft - strip.offsetLeft - 16;
  }, [location]);
  const drawn = Icon !== undefined ? <Icon /> : icon;
  return (
    <header ref={head} className={cn("page-head flex flex-wrap items-start gap-x-5 gap-y-4", className)}>
      <div className="flex min-w-0 flex-1 basis-[20rem] items-start gap-3 md:gap-5">
        {drawn && <Medal>{drawn}</Medal>}
        <div className="min-w-0 flex-1">
          <h1 className="page-title break-words">{title}</h1>
          {description && <p className="mt-2 max-w-[70ch] text-[15px] leading-[22px] text-muted-foreground">{description}</p>}
          {children}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
