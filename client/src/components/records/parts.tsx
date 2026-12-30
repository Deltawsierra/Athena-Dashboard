/**
 * What the pages of a deployment's records share (components/records): where each is, how a
 * page of one is read, and the words for what is not there. Read through this console's relay
 * (server/deployment-records.ts), by the parts every authority screen uses.
 *
 * Four states, never taken for one another: being read; none recorded; could not be read, with
 * why (a sign-in, a role or a backend that did not answer); and the records.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PublicUser } from "@shared/schema";
import { recordPage, type RecordPage } from "@/lib/assuranceRecords";
import { list, text } from "@/lib/economics";
import type { Loaded } from "@/lib/loaded";
import { isAdmin } from "@/utils/auth";
import { HistoryPageFrame, HistoryPages, answeredFor, type PageSlot } from "@/components/authority/history";
import { Absent, NotInHand, served, unreadableIn } from "@/components/authority/parts";
import { WhatBecame, useRecordWrite, type RecordWrite } from "@/components/authority/recordWrite";
import type { Said } from "@/lib/recordWrites";

export const NOTE = "text-[12px] leading-relaxed text-muted-foreground";
export const WARN = "text-[12px] leading-relaxed text-amber-400";
export const CARD = "space-y-2 rounded-lg border border-border bg-surface-0/50 p-4";
export const BUTTON = "inline-flex min-h-9 items-center gap-2 rounded-lg border border-input px-3.5 py-1.5 text-[13px] font-medium text-foreground hover:bg-surface-2 disabled:opacity-60";
export const FIELD = "min-h-9 w-full rounded-lg border border-input bg-card px-3 py-1.5 text-[13px] text-foreground";
export const NOT_KNOWN = "not known";

export const RECORDS = [
  { key: "today", label: "Today" },
  { key: "promises", label: "Promised fixes" },
  { key: "copies", label: "What is in each copy" },
  { key: "devices", label: "Devices" },
  { key: "cards", label: "Failure cards" },
  { key: "people", label: "People affected" },
  { key: "suppliers", label: "Suppliers" },
] as const;
export type RecordKey = (typeof RECORDS)[number]["key"];

export const recordOf = (name: string | null): RecordKey => RECORDS.find((one) => one.key === name)?.key ?? "today";
export const recordHref = (deployment: string, record: RecordKey) =>
  `/authority/records?deployment=${encodeURIComponent(deployment)}${record === "today" ? "" : `&record=${record}`}`;
/** Where a record of a deployment is written, on this console's server; its reads begin with the same address. */
export const recordsAt = (deployment: string, path: string) => `/api/assurance/deployments/${encodeURIComponent(deployment)}/${path}`;

/** The list and the count of each record, by their names in the backend's answer. */
export const SERVED = {
  promises: { path: "fix-promises", list: "promises", counted: "promise_count", what: "the promised fixes" },
  copies: { path: "copy-tables", list: "copy_tables", counted: "copy_table_count", what: "what is in each copy" },
  devices: { path: "devices", list: "devices", counted: "device_count", what: "what the devices are set to" },
  cards: { path: "failure-cards", list: "failure_cards", counted: "failure_card_count", what: "the cards of the failures" },
  people: { path: "people-counts", list: "people_counts", counted: "people_count_count", what: "how many people the incidents affect" },
  suppliers: { path: "supplier-sheets", list: "supplier_sheets", counted: "supplier_sheet_count", what: "what was recorded about the suppliers" },
} as const;
export type RecordPath = (typeof SERVED)[keyof typeof SERVED]["path"];
/** What belongs to one row and is read by itself: the looks for a promise, by its id, or what was handed in of a device, by its key. */
export interface Inner { list: "looks" | "reports"; id: string }
export interface Named { path: RecordPath; list: string; counted: string; what: string; inner?: Inner }

const from = (offset: number): { offset?: number } => (offset === 0 ? {} : { offset });

/** One page of a record, and whether its read is over: the next one may begin then. */
export function useRecord(deployment: string, path: RecordPath, { offset = 0, enabled = true }: { offset?: number; enabled?: boolean } = {}) {
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/${path}`, from(offset)], enabled });
  return { source: served(query), over: (query.isSuccess || query.isError) && !query.isFetching };
}

/** The page an answer holds. A list whose answer does not say how many rows it gave gave as many as are in it. */
export function pageOf(answer: unknown, named: Named): RecordPage | null {
  const page = recordPage(answer, named.list, named.counted);
  return page === null ? null : { ...page, returned: page.returned ?? list(page.doc[named.list]).length };
}

/** A record's first page, or what stands in its place: being read, not read and why, or another deployment's. */
export function InHand({ source, deployment, named, children }: { source: Loaded<unknown>; deployment: string; named: Named; children: (page: RecordPage) => ReactNode }) {
  if (source.state !== "ready") return <NotInHand source={source} what={named.what} />;
  const page = pageOf(source.data, named);
  if (page === null) return <Unread what={named.what} />;
  if (!answeredFor(page.deployment, deployment)) return <p className={WARN} data-testid="other-deployment">Athena-Backend answered for another deployment, so nothing is shown as this one&apos;s.</p>;
  return <>{children(page)}</>;
}

export function Unread({ what }: { what: string }) {
  return <p className={WARN} data-testid="records-unreadable">The answer could not be read, so {what} is not known here.</p>;
}

/** Every page of one record, each read as it is asked for. `none` is said only where the backend counts none. */
export function RecordPages({ deployment, named, none, children }: { deployment: string; named: Named; none: string; children: (page: RecordPage) => ReactNode }) {
  const Page = named.inner === undefined ? RecordsPage : named.inner.list === "looks" ? LooksPage : ReportsPage;
  return <HistoryPages key={`${deployment} ${named.path} ${named.inner?.id ?? ""}`} page={(slot) => <Page deployment={deployment} named={named} none={none} slot={slot}>{children}</Page>} />;
}

interface PageOf { deployment: string; named: Named; none: string; slot: PageSlot; children: (page: RecordPage) => ReactNode }
const RecordsPage = (props: PageOf) => <OnePage {...props} source={useRecord(props.deployment, props.named.path, { offset: props.slot.offset }).source} />;
function LooksPage(props: PageOf) {
  const { deployment, named, slot } = props;
  return <OnePage {...props} source={served(useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/fix-promises/${encodeURIComponent(named.inner!.id)}/looks`, from(slot.offset)] }))} />;
}
function ReportsPage(props: PageOf) {
  const { deployment, named, slot } = props;
  return <OnePage {...props} source={served(useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/devices/${encodeURIComponent(named.inner!.id)}/reports`, from(slot.offset)] }))} />;
}

function OnePage({ deployment, named, none, slot, source, children }: PageOf & { source: Loaded<unknown> }) {
  const page = source.state === "ready" ? pageOf(source.data, named) : null;
  if (source.state === "ready" && page === null) return <Unread what={named.what} />;
  return (
    <HistoryPageFrame<RecordPage>
      source={source.state === "ready" ? { state: "ready", data: page! } : source} deployment={deployment} slot={slot}
      what={named.what} list={named.list} count={(one) => one.count} rows={(one) => one.rows.length}
    >
      {(one) => (
        <>
          {children(one)}
          {one.rows.length === 0 && unreadableIn(one, named.list) === 0 && (
            <p className="text-[13px] text-muted-foreground" data-testid="records-none">
              {one.count === 0 ? none
                : one.count === null ? "Athena-Backend listed none and did not say how many it has, so whether any is recorded is not known."
                  : `Athena-Backend counts ${one.count} and listed none of them here: which they are is not known.`}
            </p>
          )}
        </>
      )}
    </HistoryPageFrame>
  );
}

/** A text as served, or that it is not recorded. */
export function Say({ value, absent = "not recorded" }: { value: unknown; absent?: string }) {
  const said = text(value);
  return said === null || said === "" ? <Absent>{absent}</Absent> : <span className="text-foreground [overflow-wrap:anywhere]">{said}</span>;
}

/** Each text of a list, and what stands for one that is none. */
export const lines = (value: unknown): string[] => list(value).map((one) => text(one) ?? "one that could not be read");
export const counted = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

export function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1 text-[12px] text-muted-foreground"><span>{label}</span>{children}</label>;
}

/** Whether the person is an administrator of this console: only they are offered a form. Athena-Backend decides again. */
export function useAdmin(): boolean {
  const { data } = useQuery<{ authenticated: boolean; user: PublicUser | null }>({ queryKey: ["/api/auth/check"] });
  return isAdmin(data?.user ?? null);
}

/** What one form may do: send, and say what became of what it sent. */
export interface FormWrite { pending: boolean; busy: boolean; said: Said | null; send: (body: Record<string, unknown>) => void }

/**
 * The forms of one page, and what is open on it: one thing at a time, so a page has one more
 * read out at the most. What became of a write is said in the form it was sent from, and above
 * the list once it is recorded or that form is closed: a new revision takes its form's place.
 * `first`: the form that is open when the page opens.
 */
export function useForms(write: Omit<RecordWrite<never>, "onRecorded" | "send">, first: string | null = null) {
  const [open, setOpen] = useState<string | null>(first);
  const [from, setFrom] = useState<string | null>(null);
  const { said, pending, busy, send } = useRecordWrite<{ url: string; body: Record<string, unknown> }>({
    ...write, onRecorded: () => setOpen((now) => (now === from ? null : now)), send: ({ url, body }) => [url, body],
  });
  const form = (key: string, url: string): FormWrite => ({
    pending: pending && from === key, busy, said: from === key && said?.tone !== "recorded" ? said : null,
    send: (body) => { if (!busy) { setFrom(key); send({ url, body }); } },
  });
  // A refusal after which the records are read again is said above too: the form it was sent from may be gone with what it was about.
  const gone = said !== null && said.code !== null && (write.changed ?? []).includes(said.code);
  const apart = said !== null && (said.tone === "recorded" || from !== open || gone) ? said : null;
  return { open, toggle: (key: string) => (now: boolean) => setOpen(now ? key : null), form, became: <WhatBecame said={apart} testId="record-said" /> };
}
export type Forms = ReturnType<typeof useForms>;
