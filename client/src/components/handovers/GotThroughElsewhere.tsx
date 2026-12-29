/**
 * Beside the release decision: what Achilles got through and is not closed on both sides. It is no part of the
 * decision and holds nothing back (athena-backend assurance/handovers/beside.py), and it says so. Where it could not
 * be read, or this Athena-Backend does not say it, it reads "not known", and never as none.
 */
import { Link } from "wouter";
import { ArrowLeftRight } from "lucide-react";
import { Chip, Moment, Section } from "@/components/authority/parts";
import type { GotThroughElsewhere as Served } from "@/components/authority/types";
import { NOTE, WARN } from "@/components/records/parts";
import { hrefOf, said, severityTone } from "@/lib/handovers";
import { sentence } from "./parts";

export default function GotThroughElsewhere({ served, deployment }: { served: Served | undefined; deployment: string }) {
  const count = served?.count ?? null, threads = served?.threads ?? [], known = served?.known === true;
  return (
    <Section title="Beside the decision: what Achilles got through" icon={<ArrowLeftRight className="h-4 w-4 shrink-0 text-primary" />} testId="got-through-elsewhere">
      <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-foreground" data-testid="got-through-verdict" data-known={String(known)}>
        {known && count === 0 ? "Nothing that Achilles got through is open."
          : known ? <><Chip tone="critical">open</Chip>{count === 1 ? "Achilles got through once, and it is not closed." : `Achilles got through ${count} weak spots that are not closed.`}</>
            : count !== null && count > 0 ? <><Chip tone="critical">open</Chip>{`At least ${count} that Achilles got through ${count === 1 ? "is" : "are"} not closed. Whether there are more is not known.`}</>
              : <><Chip tone="caution">not known</Chip>Whether Achilles got through anywhere is not known.</>}
      </p>
      {!known && <p className={WARN}>{served === undefined ? "This Athena-Backend does not say it yet. A newer version does." : sentence(served.why ?? "why was not said")}</p>}
      {known && count === 0 && <p className={NOTE}>That is no word on what Achilles did not try.</p>}
      {threads.length > 0 && <ul className="space-y-2">{threads.map((one) => (
        <li key={one.handover} className="rounded-lg border border-border/60 bg-surface-1/30 p-3 text-[13px] leading-relaxed text-foreground" data-testid="got-through">
          <span className="mr-2 inline-block align-middle"><Chip tone={severityTone(one.severity)}>{one.severity === null || one.severity === "not_known" ? "severity not known" : `${one.severity} severity`}</Chip></span>
          {sentence(said(one.says ?? "what it is was not said"))} <span className={NOTE}>{one.system ?? "A system without a name"}, on <Moment iso={one.gotThroughAt} />.</span>{" "}
          <Link href={hrefOf(deployment, one.handover)} className="font-medium text-primary hover:underline">Open it</Link>
        </li>
      ))}</ul>}
      {count !== null && count > threads.length && threads.length > 0 && <p className={NOTE}>{threads.length} of {count} are shown.</p>}
      <p className={NOTE} data-testid="holds-nothing-back">The release does not wait for it, and the decision above does not count it. It stands here so that whoever decides has seen it.</p>
    </Section>
  );
}
