/**
 * Evidence beside the rules: for each part of a published rule, the records that could be
 * evidence for it, what they leave out, and what the customer does. For administrators.
 *
 * It is a draft no lawyer has read until one has, and the notice that says so stays at the
 * top while the page scrolls. "Nothing of ours" is written as plainly as any other answer,
 * and what a record does not show is always open, never behind a press. There is no score,
 * no count of parts done and no tick: nothing here says that a rule is met.
 *
 * Switched off as delivered: with no map on the installation the page says that and shows
 * no rule. It reads one route, when it is opened, and no stop waits on it.
 */
import { useQuery } from "@tanstack/react-query";
import { Download, ScrollText } from "lucide-react";

import AppFileLink from "@/components/AppFileLink";
import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";
import { loaded, notInHand } from "@/lib/loaded";
import { cn } from "@/lib/utils";
import {
  RULE_MAP_OUTPUTS, RULE_STATE_WORDS, type MappedRow, type MappedRule, type RuleMap, type RuleMapOn,
} from "@shared/rule-map";

const NOTHING_OF_OURS = "Nothing of ours.";

const buttonLink = "inline-flex items-center gap-1.5 rounded-md border border-primary/50 px-3 py-1.5 text-[13px]";

/** What each kind of coming change is called, in words. An unknown kind is shown as it came. */
const COMING_WORDS: Record<string, string> = {
  proposed: "Proposed, not adopted",
  adopted_not_in_force: "Adopted, not yet in force",
  suspended: "Suspended",
  reported_only: "Reported by others, not confirmed",
};

function Part({ row }: { row: MappedRow }) {
  return (
    <li className="space-y-3 border-t border-border/50 px-5 py-4 text-[13px]" data-testid="rule-part">
      <div>
        <h3 className="font-semibold text-foreground">{row.number}{row.title === null ? "" : `: ${row.title}`}</h3>
        {row.readAtSource !== null && <p className="text-muted-foreground" data-testid="read-at-source">{row.readAtSource}</p>}
      </div>
      <dl className="space-y-3">
        <div>
          <dt className="text-muted-foreground">What it asks</dt>
          <dd>{row.asks}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Our records that could be evidence for a part of it</dt>
          {row.nothingOfOurs ? (
            <dd className="font-medium" data-testid="nothing-of-ours">{NOTHING_OF_OURS}</dd>
          ) : row.records.map((record) => (
            <dd key={record.what} className="mt-1">
              {record.what} <span className="text-muted-foreground">How to get it: {record.howToGetIt}</span>
            </dd>
          ))}
        </div>
        {row.notShown.length > 0 && (
          <div data-testid="not-shown">
            <dt className="text-muted-foreground">What this does not show</dt>
            {row.notShown.map((one) => <dd key={one} className="mt-1">{one}</dd>)}
          </div>
        )}
        <div>
          <dt className="text-muted-foreground">What the customer does</dt>
          <dd>{row.customerDoes}</dd>
        </div>
      </dl>
    </li>
  );
}

function Rule({ rule, map }: { rule: MappedRule; map: RuleMapOn }) {
  const rows = map.rows.filter((row) => row.rule === rule.id);
  const periods = map.periods.filter((period) => period.rule === rule.id);
  const old = rule.state === "out_of_date";
  return (
    <GlassCard hover={false} bodyClassName="p-0">
      <section id={`rule-${rule.id}`} className="scroll-mt-36" aria-label={rule.name} data-testid={`rule-${rule.id}`} data-state={rule.state}>
        <div className="space-y-2 px-5 py-4 text-[13px]">
          <h2 className="text-lg font-semibold">{rule.name}</h2>
          <p data-testid="rule-state">
            <span className="rounded border border-border px-2 py-0.5 font-medium">{RULE_STATE_WORDS[rule.state]}</span>{" "}
            {rule.why}
          </p>
          <p data-testid="rule-kind">
            <span className={cn(rule.kind !== null && "font-medium")}>
              {rule.kindSays ?? "This server does not say yet what kind of text this is, or whom it binds. That comes with a newer version of Athena-Backend."}
              {rule.kind === null ? "" : "."}
            </span>
            {rule.binds !== null && <> Whom it binds: {rule.binds}</>}
          </p>
          <p>
            Made against: {rule.version}. In force since: {rule.inForceSince.replace(/\.$/, "")}. Last read {rule.lastReadOn}, to be read again by {rule.readAgainBy}.
          </p>
          <p className="break-all text-muted-foreground">Read at: {rule.addresses.join(", ")}</p>
          {rule.noEvidence !== null && <p className="font-medium" data-testid="no-evidence">{rule.noEvidence}</p>}
          {rule.coming.length > 0 && (
            <div>
              <p className="text-muted-foreground">On its way</p>
              <ul className="list-disc pl-5">
                {rule.coming.map((one) => (
                  <li key={`${one.kind} ${one.what}`} data-testid="rule-coming">
                    {COMING_WORDS[one.kind] ?? one.kind}: {one.what}{one.date === null ? "" : ` Date: ${one.date}.`}{" "}
                    <span className="break-all text-muted-foreground">{one.address}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        {/* The rows of a rule that changed stay readable, greyed: an export leaves them out. */}
        <ul className={cn(old && "opacity-50")}>{rows.map((row) => <Part key={row.number} row={row} />)}</ul>
        {periods.length > 0 && (
          <div className={cn("overflow-x-auto border-t border-border/50 px-5 py-4", old && "opacity-50")}>
            <table className="w-full text-left text-[13px]">
              <caption className="pb-2 text-left text-muted-foreground">How long records are kept</caption>
              <thead><tr><th className="pr-4">Part</th><th className="pr-4">The rule says</th><th>We keep</th></tr></thead>
              <tbody>
                {periods.map((period) => (
                  <tr key={`${period.number} ${period.theRuleSays}`} className="align-top" data-testid="rule-period">
                    <td className="py-1 pr-4">{period.number}</td><td className="py-1 pr-4">{period.theRuleSays}</td><td className="py-1">{period.weKeep}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </GlassCard>
  );
}

function TheMap({ map }: { map: RuleMapOn }) {
  return (
    <>
      <div className="sticky top-16 z-10 rounded-md border border-primary/60 bg-background px-5 py-3 text-[13px] font-medium" role="note" data-testid="rule-map-notice">
        {map.notice}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        {RULE_MAP_OUTPUTS.map((output) => (
          <AppFileLink
            key={output}
            path={`/api/assurance/rule-map/export?output=${output}`}
            fileName={`${map.rules.some((rule) => rule.state !== "read_by_counsel") ? "DRAFT-" : ""}evidence-beside-the-rules-v${map.mapVersion}.${output}`}
            className={buttonLink}
            testId={`export-${output}`}
          >
            <Download className="h-3.5 w-3.5" /> Export as {output.toUpperCase()}
          </AppFileLink>
        ))}
        <span className="text-muted-foreground" data-testid="rule-map-version">
          Map version {map.mapVersion}, written {map.writtenOn}, <span className="break-all font-mono">{map.digest}</span>.
          {map.signed ? "" : " This file is not signed."}
        </span>
      </div>
      {/* What is on this page and what kind of text each one is, before anybody scrolls. */}
      <nav aria-label="The rules on this page" data-testid="rule-map-index">
        <ul className="space-y-1 text-[13px]">
          {map.rules.map((rule) => (
            <li key={rule.id}>
              {/* A press, not a link: no served text becomes an address. */}
              <button type="button" className="text-left text-primary hover:underline" onClick={() => document.getElementById(`rule-${rule.id}`)?.scrollIntoView()}>
                {rule.name}
              </button>
              {rule.kind !== null && <span className="text-muted-foreground"> ({rule.kind})</span>}
            </li>
          ))}
        </ul>
      </nav>
      {map.rules.map((rule) => <Rule key={rule.id} rule={rule} map={map} />)}
    </>
  );
}

export default function RuleMapPage() {
  const map$ = loaded(useQuery<RuleMap>({ queryKey: ["/api/assurance/rule-map"] }));
  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8">
      <PageHeader
        title="Evidence beside the rules"
        icon={<ScrollText className="h-8 w-8" />}
        description="Which of our records could be evidence for a part of a published rule, and what each one leaves out."
      />
      {map$.state !== "ready" ? (
        <p className="text-[13px] text-muted-foreground" data-testid="rule-map-not-in-hand">{notInHand(map$, "the rule map")}</p>
      ) : map$.data.state === "on" ? (
        <TheMap map={map$.data} />
      ) : (
        <GlassCard hover={false}>
          <p className="text-[13px]" data-testid={`rule-map-${map$.data.state}`}>
            {map$.data.state === "unreadable" ? `A map is switched on and cannot be read, so none of it is shown. ${map$.data.detail}` : map$.data.detail}
          </p>
        </GlassCard>
      )}
    </div>
  );
}
