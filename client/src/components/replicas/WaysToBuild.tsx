/**
 * The three ways to a new replica: in words, by the form, and a permission for software from outside.
 * Words come first; a link that fills in the form opens the form. What was said in words stays while
 * another way is looked at, and is gone when the page is left.
 */
import { useState } from "react";
import { useSearch } from "wouter";
import { cn } from "@/lib/utils";
import NewReplica from "./NewReplica";
import OutsideSoftware from "./OutsideSoftware";
import SayWhatToBuild from "./SayWhatToBuild";

type Way = "words" | "form" | "outside";
const WAYS: Array<[Way, string]> = [["words", "Say what to build"], ["form", "Fill in the form"], ["outside", "Software from outside"]];

export default function WaysToBuild({ person }: { person: string }) {
  const [way, setWay] = useState<Way>(new URLSearchParams(useSearch()).has("with") ? "form" : "words");
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="sr-only">How to begin</legend>
        <div className="grid gap-1 rounded-lg border border-border bg-background/60 p-1 sm:inline-grid sm:grid-cols-3">
          {WAYS.map(([name, label]) => (
            <label key={name} className={cn("relative cursor-pointer rounded-md px-4 py-2 text-center text-sm focus-within:ring-2 focus-within:ring-ring", way === name ? "bg-primary/15 font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
              <input type="radio" name="way-to-build" className="absolute inset-0 cursor-pointer appearance-none opacity-0" checked={way === name} onChange={() => setWay(name)} data-testid={`way-${name}`} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div hidden={way !== "words"}><SayWhatToBuild onForm={() => setWay("form")} /></div>
      {way === "form" && <NewReplica person={person} />}
      {way === "outside" && <OutsideSoftware />}
    </div>
  );
}
