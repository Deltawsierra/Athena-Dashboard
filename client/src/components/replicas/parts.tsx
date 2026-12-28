/**
 * What the replica pages share: the word a job stands in, the two stops, the two sentences on
 * what a result means, and a value to copy. A word of the service is shown as it is served.
 */
import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Copy, OctagonX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@/lib/loaded";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { TRANSFER_SENTENCES } from "@shared/replicas";

const WORD_CLASS: Record<string, string> = {
  waiting: "text-muted-foreground border-border bg-surface-1/60",
  running: "text-sev-info border-sev-info/40 bg-sev-info/10",
  stopping: "text-sev-medium border-sev-medium/40 bg-sev-medium/10",
  sealed: "text-gold border-gold/40 bg-gold/10",
  supplied: "text-gold border-gold/40 bg-gold/10",
  reconstructed: "text-sev-info border-sev-info/40 bg-sev-info/10",
  refused: "text-sev-high border-sev-high/40 bg-sev-high/10",
  failed: "text-sev-high border-sev-high/40 bg-sev-high/10",
  hit: "text-sev-high border-sev-high/40 bg-sev-high/10",
  "not repaired": "text-sev-high border-sev-high/40 bg-sev-high/10",
};

/** A word as the service serves it. One that this page gives no colour is neutral, `not known` and `not run here` among them. */
export function Word({ children, testId }: { children: string; testId?: string }) {
  return (
    <span
      data-testid={testId}
      className={cn("inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium",
        WORD_CLASS[children] ?? "text-foreground border-border bg-surface-1/60")}
    >
      {children}
    </span>
  );
}

/** What a running job does now, in the service's own words. Nothing where it does not say. */
export function StepNow({ step, className }: { step?: string | null; className?: string }) {
  return step ? <span className={cn("text-sm text-foreground", className)} data-testid="step-now">Now: {step}</span> : null;
}

/** What a result on a replica means: on every page that shows one. */
export function WhatAResultMeans({ sentences }: { sentences?: string[] }) {
  const said = sentences !== undefined && sentences.length > 0 ? sentences : TRANSFER_SENTENCES;
  return (
    <aside aria-label="What a result on a replica means" data-testid="what-a-result-means" className="space-y-1 border-l-2 border-gold/60 pl-4 text-sm leading-relaxed text-foreground">
      {said.map((one) => <p key={one}>{one}</p>)}
    </aside>
  );
}

/** Read the replicas again, wherever they are shown. */
export const replicasChanged = () => {
  void queryClient.invalidateQueries({ queryKey: ["/api/replicas"] });
};

interface Stopped { jobs?: Array<{ state: string }>; count?: number }

/** One stop's press and what came of it. It is never disabled: a stop may be pressed again. */
function useStop(url: string, about: string) {
  const { toast } = useToast();
  return useMutation({
    mutationFn: async (): Promise<Stopped> => (await apiRequest("POST", url)).json(),
    onSuccess: ({ count }) => toast({
      title: count === 0 ? "Nothing was running" : `The stop of ${about} was taken`,
      description: count === undefined || count === 0 ? undefined : `${count} ${count === 1 ? "job is" : "jobs are"} stopped.`,
    }),
    onError: (cause) => toast({ title: `The stop of ${about} was not confirmed`, description: errorMessage(cause), variant: "destructive" }),
    onSettled: replicasChanged,
  });
}

export function StopAllReplicas() {
  const press = useStop("/api/replicas/stop-all", "all replicas");
  return (
    <Button variant="destructive" onClick={() => press.mutate()} data-testid="button-stop-all-replicas">
      <OctagonX aria-hidden="true" />{press.isPending ? "Stopping all" : "Stop all"}
    </Button>
  );
}

export function StopReplica({ id, name }: { id: string; name: string }) {
  const press = useStop(`/api/replicas/${id}/stop`, name);
  return (
    <Button size="sm" variant="destructive" onClick={() => press.mutate()} aria-label={`Stop ${name}`} data-testid={`button-stop-${id}`}>
      <OctagonX aria-hidden="true" />{press.isPending ? "Stopping" : "Stop"}
    </Button>
  );
}

/** A value in fixed-width letters, with a button that copies it. */
export function Copied({ value, what, testId }: { value: string; what: string; testId?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    void Promise.resolve(navigator.clipboard?.writeText(value) ?? Promise.reject(new Error("no clipboard")))
      .then(() => setCopied(true), () => setCopied(false));
  };
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <code className="min-w-0 break-all font-mono text-xs text-foreground" data-testid={testId}>{value}</code>
      <button type="button" onClick={copy} aria-label={`Copy ${what}`} className="shrink-0 rounded p-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
        {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      </button>
      <span role="status" className="text-xs text-muted-foreground">{copied === null ? "" : copied ? "Copied" : "Not copied: select it and copy it by hand"}</span>
    </span>
  );
}

/** The sentence of a service that has no such route, or that the read of `what` did not come. */
export const isOlder = (cause: unknown): boolean => cause instanceof ApiError && cause.status === 501;
export const notReadWords = (cause: unknown, what: string): string =>
  isOlder(cause) ? "The replica service of this console is an older version that does not offer this." : `Could not read ${what}: ${errorMessage(cause)}`;

/** A table heading and a plain cell, as the console's tables have them. */
export const TH = "px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground";
export const TD = "px-3 py-3 align-top text-sm";

export function Panel({ title, about, children, testId }: { title: string; about?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section aria-label={title} data-testid={testId} className="rounded-xl border border-card-border/60 bg-card/50 p-4 shadow-sm md:p-6">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {about !== undefined && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">{about}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
