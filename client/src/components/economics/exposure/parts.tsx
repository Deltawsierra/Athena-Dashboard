/**
 * What the pages on what a loss would cost share: a read and what stands in its place, a panel
 * that says in plain words what it means before its figures, a table a screen reader can walk,
 * and an amount with its digits as served.
 *
 * A read has five ends, never taken for one another: being read; this Athena-Backend does not
 * keep it yet; refused or not reached, in the words that came; an answer that cannot be read; and
 * the answer. No page here starts, stops or polls anything.
 */
import type { ReactNode } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import GlassCard from "@/components/GlassCard";
import { BUTTON, NOTE, WARN } from "@/components/records/parts";
import { Chip } from "@/components/authority/parts";
import { Banner } from "@/components/economics/sections";
import { isRefused, list, obj, residualMarker, servedAmount, text, type Doc } from "@/lib/economics";
import { directed, grouped, notKeptYet, viewHref, withCurrency, type At, type View } from "@/lib/exposure";

export const economicsAt = (deployment: string, path: string) => `/api/assurance/deployments/${encodeURIComponent(deployment)}/economics/${path}`;
export const FIGURE = "font-mono tabular-nums text-foreground";
export const TEXT = "text-[13px] leading-relaxed text-foreground";

export function Panel({ title, id, says, children }: { title: string; id: string; says?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} data-testid={id}>
      <GlassCard hover={false} glow={false}>
        <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight">{title}</h2>
        {says !== undefined && <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">{says}</p>}
        <div className="mt-4 space-y-4">{children}</div>
      </GlassCard>
    </section>
  );
}

/** An amount as served, its thousands set apart; or that it is not known, with why. */
export function Amount({ value, currency, why = null }: { value: unknown; currency: string | null; why?: string | null }) {
  const amount = servedAmount(value);
  if (amount.kind !== "amount") return <span className="text-muted-foreground" data-not-known="">not known{amount.kind === "unreadable" ? `: ${amount.why}` : why !== null ? `: ${why}` : ""}</span>;
  return <span className="whitespace-nowrap font-mono tabular-nums" data-money="" data-amount={amount.text}>{currency ?? "currency not known"} {grouped(amount.text)}</span>;
}
/** An amount whose currency is in the same text, as some answers give it. */
export function Priced({ value }: { value: unknown }) {
  const both = withCurrency(value);
  return <Amount value={both?.amount ?? null} currency={both?.currency ?? null} />;
}
/** A difference in money, its direction in a word before its digits, and never by a colour alone. */
export function Difference({ value, currency }: { value: unknown; currency: string | null }) {
  const said = directed(value);
  if (said === null) return <span className="text-muted-foreground" data-not-known="">not known</span>;
  return said.way === "none" ? <span className="text-muted-foreground">nothing</span> : <span className="whitespace-nowrap" data-way={said.way}>{said.way} by <Amount value={said.digits} currency={currency} /></span>;
}
/** What every figure of a simulation wears: it was worked out, and nobody measured or promises it. */
export const Modelled = () => <Chip tone="info">modelled</Chip>;
/** A sum that is a range where one of its amounts is an estimate. */
export function Between({ value, currency }: { value: unknown; currency: string | null }) {
  const both = obj(value);
  if (both === null) return <span className="text-muted-foreground" data-not-known="">not known</span>;
  return both.exact === true ? <Amount value={both.least} currency={currency} /> : <><Amount value={both.least} currency={currency} /> to <Amount value={both.most} currency={currency} /></>;
}
export function Known({ value, absent = "not known" }: { value: string | null; absent?: string }) {
  return value === null || value === "" ? <span className="text-muted-foreground" data-not-known="">{absent}</span> : <span className="[overflow-wrap:anywhere]">{value}</span>;
}

/** A table with its caption, column headers and row headers; it scrolls by itself on a narrow screen, by keyboard too. */
export function Table({ caption, columns, rows, testId }: { caption: string; columns: string[]; rows: Array<{ key: string; mark?: boolean; cells: ReactNode[] }>; testId?: string }) {
  return (
    <div className="space-y-2">
    <p className="text-[12px] text-muted-foreground" aria-hidden="true">{caption}</p>
    <div className="overflow-x-auto rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" role="region" aria-label={caption} tabIndex={0} data-testid={testId}>
      <table className="w-full min-w-[34rem] border-collapse text-left text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{columns.map((one) => <th key={one} scope="col" className="border-b border-border px-2 py-1.5 align-bottom text-[12px] font-medium text-muted-foreground">{one}</th>)}</tr></thead>
        <tbody>
          {rows.map(({ key, mark, cells: [first, ...rest] }) => (
            <tr key={key} data-marked={mark ? "true" : undefined} className={mark ? "bg-primary/10" : undefined}>
              <th scope="row" className="border-b border-border/50 px-2 py-2 align-top font-medium text-foreground">{first}</th>
              {rest.map((cell, index) => <td key={index} className="border-b border-border/50 px-2 py-2 align-top text-foreground">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
}

/** A link to another of these pages, about the same deployment. */
export const PageLink = ({ view, at, children }: { view: View; at: At; children: ReactNode }) => <Link href={viewHref(view, at)} className="text-[13px] font-medium text-foreground underline decoration-primary underline-offset-4" data-testid={`to-${view}`}>{children}</Link>;
/** Where what waits for a second person is read in full and confirmed. */
export const ToWaiting = ({ at }: { at: At }) => <PageLink view="waiting" at={at}>Read and confirm what waits for a second person</PageLink>;
export const rowsOf = (value: unknown): Doc[] => list(value).map((one) => obj(one) ?? {});

/** Texts of the backend's, one under the other. */
export function Notes({ of, testId }: { of: Array<string | null>; testId?: string }) {
  const said = of.filter((one): one is string => one !== null && one !== "");
  return said.length === 0 ? null : <ul className="list-disc space-y-1 pl-5 text-[12px] leading-relaxed text-muted-foreground" data-testid={testId}>{said.map((one) => <li key={one}>{one}</li>)}</ul>;
}

/** `refused`: the code Athena-Backend refused the read with. `late`: this console's server stopped waiting for it. */
export interface ReadOf { doc: Doc | null; over: boolean; instead: ReactNode; refused?: string | null; late?: boolean }
/**
 * One read by its key, which each caller writes out (a test walks every key to its route): the
 * document, or what stands in its place. `over`: the next read may begin.
 */
export function useRead(key: [string] | [string, Record<string, string | undefined>], what: string, { enabled = true }: { enabled?: boolean } = {}): ReadOf {
  const read = useQuery<unknown>({ queryKey: key, enabled });
  // Another question's answer, kept on screen by the app while this one is read, is not this one's.
  const answered = read.isSuccess && !read.isPlaceholderData, doc = answered ? obj(read.data) : null;
  const failed = read.isError ? (read.error as { body?: { code?: unknown; error?: unknown } | null }).body ?? null : null;
  const instead = read.isError
    ? notKeptYet(read.error) ? <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not keep this yet ({what}).</p>
      : <p className={WARN} data-testid="read-failed">Not known: {what} could not be read. {read.error instanceof Error ? read.error.message : "No reason came back"}.</p>
    : !answered ? <p className={NOTE} data-testid="being-read">Reading {what}…</p>
      : doc === null ? <p className={WARN}>Not known: the answer about {what} could not be read.</p> : null;
  return { doc, over: answered || read.isError, instead, refused: /\(([a-z][a-z0-9_]*)[:)]/.exec(text(failed?.error) ?? "")?.[1] ?? null, late: failed?.code === "backend_timeout" };
}

/**
 * A read that draws simulated years, where it met the time a page's read has: the same one with up
 * to two minutes, at a person's press and never by itself. `url`: its address with its question.
 */
export function useLonger(read: ReadOf, url: string, what: string): ReadOf {
  const longer = useMutation({ mutationFn: async (asked: string) => ({ asked, doc: obj(await (await apiRequest("POST", asked, {})).json()) }) });
  if (read.late !== true) return read;
  const mine = longer.data?.asked === url ? longer.data.doc : null;
  if (mine !== null) return { ...read, doc: mine, instead: null };
  return { ...read, instead: (
    <div className="space-y-2" data-testid="took-long">
      <p className={TEXT}>Not known yet: Athena-Backend is still working out {what}, and a page waits 20 seconds.</p>
      <button type="button" className={BUTTON} disabled={longer.isPending} onClick={() => longer.mutate(url)}>{longer.isPending ? "Working it out…" : "Give it up to two minutes"}</button>
      {longer.isError && <p role="alert" className={WARN}>Not known: there is no answer. {longer.error instanceof Error ? longer.error.message : "No reason came back"}.</p>}
    </div>
  ) };
}

/** The report of one stored result, by the same address the whole report is read from. */
export const useReport = ({ deployment, scenario, simulation }: At) =>
  useRead(["/api/economics/report", { deployment, scenario: scenario ?? undefined, simulation: simulation ?? undefined }], "the report of this scenario", { enabled: scenario !== null });

/**
 * A report's figures, or why none is shown: a refused run has none, and the counterfactual run of
 * a remediation, or one that does not say whether it is one, is never read as exposure. What
 * stands on a result that is not for capital decisions is said above every figure.
 */
export function Figures({ read, children }: { read: ReadOf; children: (report: Doc) => ReactNode }) {
  if (read.doc === null) return <>{read.instead}</>;
  const report = read.doc;
  if (residualMarker(report) !== "own") return <p className={WARN} data-testid="no-figures">No figure is shown: this result is not known to be the scenario&apos;s own run, and only that is exposure.</p>;
  if (isRefused(report)) return <p className={WARN} data-testid="no-figures">There are no figures: the run was refused ({text(obj(report.refusal)?.code) ?? "no reason was served"}). The whole report shows what was kept of it.</p>;
  return <><Banner doc={report} />{children(report)}</>;
}
