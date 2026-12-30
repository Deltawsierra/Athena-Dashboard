/** The strip of the pages that stand together under one entry of the menu (lib/menu.ts), the open one marked. */
import { Link } from "wouter";
import { tabsAt } from "@/lib/menu";

export default function PageStrip({ at, label }: { at: string; label: string }) {
  return (
    <nav className="tabs" aria-label={label}>
      {tabsAt(at).map((tab) => <Link key={tab.path} href={tab.path} aria-current={tab.path === at ? "page" : undefined}>{tab.label}</Link>)}
    </nav>
  );
}
