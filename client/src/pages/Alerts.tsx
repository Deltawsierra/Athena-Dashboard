/**
 * What an alert may do by itself, and what a finding or a repair is worth, each at its own address:
 *
 *   /alerts            the table: four kinds of evidence, and what each may do without a person
 *   /alerts/finding    how far a finding went, and what could be done with the harm of each option
 *   /alerts/repair     whether a repair held, by a log from before it and one from after
 *   /alerts/logs       what came in of a log that was handed in in parts; who touched a decoy; an export in order; and
 *                      the paths visitors looked for
 *   /alerts/files      the files that came in, and for which one use each was admitted
 *   /alerts/visitors   the AI assistants that have a limit of their own
 *
 * The table and the lists are read when their page is opened, and nothing is polled (server/engine-lists.ts). No Stop
 * is on this page or waits for it.
 */
import { Link } from "wouter";
import { BellRing } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import Policy from "@/components/alerts/Policy";
import { AskFinding, AskRepair } from "@/components/alerts/Asked";
import LogBatches from "@/components/alerts/LogBatches";
import CameIn, { CameInSample } from "@/components/alerts/CameIn";
import Visitors, { AssistantsSample, LookedForPart } from "@/components/alerts/Visitors";
import { SampleModeBanner, filesSample, isSampleMode, visitorsSample } from "@/sample";
import { DecoyPart, TimelinePart } from "@/components/asked/Parts";
import { cn } from "@/lib/utils";

const SCREENS = [
  { key: "", label: "The table", draw: () => <Policy /> },
  { key: "finding", label: "A finding", draw: () => <AskFinding /> },
  { key: "repair", label: "A repair", draw: () => <AskRepair /> },
  { key: "logs", label: "Logs that came in", draw: () => <><LogBatches /><DecoyPart /><TimelinePart /><LookedForPart /></> },
  { key: "files", label: "Files that came in", draw: () => (isSampleMode() ? <><SampleModeBanner /><CameInSample answer={filesSample()} /></> : <CameIn />) },
  { key: "visitors", label: "AI assistants that visit", draw: () => (isSampleMode() ? <><SampleModeBanner /><AssistantsSample answer={visitorsSample()} /></> : <Visitors />) },
] as const;

export default function Alerts({ params }: { params?: { screen?: string } }) {
  const screen = SCREENS.find((one) => one.key === (params?.screen ?? "")) ?? SCREENS[0];
  return (
    <div className="space-y-6 p-6" data-alerts-screen={screen.key}>
      <PageHeader
        title="Alerts"
        icon={<BellRing className="h-8 w-8" />}
        description="What an alert may do without a person, how far a finding really went, whether a repair held, and what came in from outside."
        actions={(
          <nav className="inline-flex flex-wrap overflow-hidden rounded-lg border border-border/60" aria-label="Alerts">
            {SCREENS.map((one) => (
              <Link key={one.key} href={one.key === "" ? "/alerts" : `/alerts/${one.key}`} aria-current={one.key === screen.key ? "page" : undefined}
                className={cn("px-3 py-1.5 text-[12px] font-medium transition-colors", one.key === screen.key ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-surface-1/50 hover:text-foreground")}>{one.label}</Link>
            ))}
          </nav>
        )}
      />
      {screen.draw()}
    </div>
  );
}
