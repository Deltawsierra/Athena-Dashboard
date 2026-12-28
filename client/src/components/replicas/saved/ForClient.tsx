/**
 * For a client: the page that the service writes from finished results, shown and to be saved. What
 * it does not show stands in its upper half, here and in the file. The page holds neither the name
 * of the saved test nor its note nor whom it is for.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Panel } from "../parts";
import { notCome, saveText, type ClientPage, type Result } from "./model";
import { ResultName } from "./ResultParts";

const LIMITS = "What this does not show";
const second = <T,>(list: T[], at: number): T[] => (at < 2 ? list : [list[0], list[at], ...list.slice(1, at), ...list.slice(at + 1)]);

/** The service's text with the part on what it does not show moved up behind what was tested. Not a word of it is changed. */
export function limitsFirst(text: string): string {
  const [head, ...parts] = text.trimEnd().split(/\n(?=## )/);
  return `${[head, ...second(parts, parts.findIndex((one) => one.startsWith(`## ${LIMITS}\n`)))].map((one) => one.trimEnd()).join("\n\n")}\n`;
}

export default function ForClient({ id, finished }: { id: string; finished: Result[] }) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState<string[] | null>(null);
  const taken = finished.filter((one) => (left === null ? finished.indexOf(one) < 2 : left.includes(one.id))).slice(0, 10).reverse();
  const page = useQuery<ClientPage>({ queryKey: [`/api/replicas/saved/${id}/page`, { results: taken.map((one) => one.id).join(",") }], enabled: open && taken.length > 0, staleTime: 60_000 });
  const sections = page.data && second(page.data.sections, page.data.sections.findIndex((one) => one.heading === LIMITS));
  return (
    <Panel title="For a client" about="A page to hand over, written from finished results. It names neither this saved test, nor whom it is for, nor your notes." testId="for-client">
      {finished.length === 0 ? <p className="text-sm text-muted-foreground">There is no finished result to write it from.</p> : !open ? <Button variant="outline" onClick={() => setOpen(true)} data-testid="button-for-client">Show the page</Button> : (
        <div className="space-y-5">
          <fieldset>
            <legend className="text-sm font-medium text-foreground">Results on the page, at most ten</legend>
            <ul className="mt-2 space-y-2">
              {finished.map((one) => (
                <li key={one.id}><label className="flex items-start gap-2.5 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]" checked={taken.includes(one)} disabled={!taken.includes(one) && taken.length === 10}
                    onChange={(e) => setLeft(e.target.checked ? [...taken.map(({ id: name }) => name), one.id] : taken.filter((other) => other !== one).map(({ id: name }) => name))} />
                  <ResultName result={one} />
                </label></li>
              ))}
            </ul>
          </fieldset>
          {taken.length === 0 ? <p className="text-sm text-muted-foreground">Choose at least one result.</p>
            : page.isError ? <p className="text-sm text-foreground">{notCome(page.error, "the page")}</p>
              : page.data === undefined || sections === undefined ? <p role="status" className="text-sm text-muted-foreground">Writing the page…</p> : (
                <>
                  <Button onClick={() => saveText(limitsFirst(page.data.text), "What was tested on an invented copy.md", "text/markdown;charset=utf-8")} data-testid="button-save-page"><Download aria-hidden="true" />Save the page</Button>
                  <article className="space-y-5 rounded-lg border border-border bg-background p-5 md:p-8" data-testid="client-page">
                    <h3 className="text-xl font-semibold text-foreground">What was tested on an invented copy, and what came of it</h3>
                    {sections.map(({ heading, lines }) => (
                      <section key={heading} className={cn(heading === LIMITS && "border-l-2 border-gold/60 pl-4")}>
                        <h4 className="text-base font-semibold text-foreground">{heading}</h4>
                        <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground marker:text-muted-foreground">{lines.map((one, at) => <li key={at} className="break-words">{one}</li>)}</ul>
                      </section>
                    ))}
                  </article>
                </>
              )}
        </div>
      )}
    </Panel>
  );
}
