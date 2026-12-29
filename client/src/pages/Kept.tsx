/**
 * What the engine keeps, and four of its lists, each at its own address. The four stand together in the
 * menu, as what is watched while AI is used at work; what is kept, and until when, stands by itself:
 *
 *   /kept                  what is kept of each kind of record, and until when
 *   /kept/confirmations    whether a confirmation leads back to whoever asked
 *   /kept/routes           the AI routes somebody asked for
 *   /kept/people           the notices that something found exposes a person
 *   /kept/assistants       what assistants on employees' computers may open
 *
 * One list is read at a time, when its page is opened, and none is polled (server/engine-lists.ts). No
 * Stop is on this page or waits for it. Confirmations, people and assistants are for administrators and
 * operators, which the server decides; here a person of another role is told so and nothing is read.
 */
import { Link } from "wouter";
import { useContext } from "react";
import { Archive } from "lucide-react";
import { changesClients } from "@shared/roles";
import PageHeader from "@/components/PageHeader";
import { tabsAt } from "@/lib/menu";
import { AccountRole } from "@/hooks/use-changes-clients";
import WhatIsKept from "@/components/kept/WhatIsKept";
import Confirmations from "@/components/kept/Confirmations";
import AiRoutes from "@/components/kept/Routes";
import People from "@/components/kept/People";
import Assistants from "@/components/kept/Assistants";
import { cn } from "@/lib/utils";

const SCREENS = [
  { key: "", label: "What is kept", people: false, draw: () => <WhatIsKept /> },
  { key: "confirmations", label: "Confirmations", people: true, draw: () => <Confirmations /> },
  { key: "routes", label: "AI routes", people: false, draw: () => <AiRoutes /> },
  { key: "people", label: "Notices about people", people: true, draw: () => <People /> },
  { key: "assistants", label: "Assistants", people: true, draw: () => <Assistants /> },
] as const;

export default function Kept({ params }: { params?: { screen?: string } }) {
  const screen = SCREENS.find((one) => one.key === (params?.screen ?? "")) ?? SCREENS[0], role = useContext(AccountRole);
  // A role that is not known hides nothing: the server decides.
  const together = tabsAt(screen.key === "" ? "/kept" : `/kept/${screen.key}`);
  const refused = screen.people && role !== null && !changesClients(role);
  return (
    <div className="space-y-6 p-6" data-kept-screen={screen.key}>
      <PageHeader
        title={together.length === 0 ? "What is kept" : "AI use at work"}
        icon={<Archive className="h-8 w-8" />}
        description={together.length === 0
          ? "What the engine keeps of each kind of record, and until when."
          : "What the engine has on record of the AI routes people asked for, assistants on their computers, confirmations, and notices about people."}
        actions={together.length > 0 && (
          <nav className="inline-flex flex-wrap overflow-hidden rounded-lg border border-border/60" aria-label="The engine's lists">
            {together.flatMap((tab) => SCREENS.filter((one) => tab.path === `/kept/${one.key}`)).map((one) => (
              <Link key={one.key} href={one.key === "" ? "/kept" : `/kept/${one.key}`} aria-current={one.key === screen.key ? "page" : undefined}
                className={cn("px-3 py-1.5 text-[12px] font-medium transition-colors", one.key === screen.key ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-surface-1/50 hover:text-foreground")}>{one.label}</Link>
            ))}
          </nav>
        )}
      />
      {refused ? <p className="text-[13px] text-muted-foreground" data-testid="kept-refused">Only administrators and operators read this list.</p> : screen.draw()}
    </div>
  );
}
