/**
 * What the page of the ways to a bank draws one way with: the word for who approves, and what a field of one says in
 * plain words. The word is Athena-Backend's: it is never worked out here. Each of the four has a sign and a border of
 * its own, so they differ on a gray screen and in print.
 */
import { CircleHelp, Repeat2, ShieldCheck, UserX, type LucideIcon } from "lucide-react";
import { grouped } from "@/lib/exposure";
import { obj, servedAmount, text } from "@/lib/economics";
import { sentence } from "@/lib/assuranceRecords";
import { cn } from "@/lib/utils";

interface Drawn { sign: LucideIcon; says: string; look: string }
export const APPROVED: Record<string, Drawn> = {
  nobody: { sign: UserX, says: "Nobody approves", look: "border-2 border-destructive text-foreground" },
  approved_inside: { sign: Repeat2, says: "Approved only inside the same software", look: "border-2 border-dashed border-amber-500 text-foreground" },
  not_known: { sign: CircleHelp, says: "Not known", look: "border-2 border-dotted border-muted-foreground text-foreground" },
  approved_outside: { sign: ShieldCheck, says: "Approved outside", look: "border border-emerald-500 bg-emerald-500/10 text-foreground" },
};
export const approvedOf = (value: unknown): string => { const word = text(value) ?? ""; return Object.hasOwn(APPROVED, word) ? word : "not_known"; };

export function Approved({ word, reads }: { word: unknown; reads?: unknown }) {
  const key = approvedOf(word), { sign: Sign, says, look } = APPROVED[key], served = text(reads);
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-[12px] font-medium", look)} data-testid="way-approved" data-word={key}>
      <Sign className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{key === word && served !== null ? sentence(served).slice(0, -1) : says}
    </span>
  );
}

/** An amount as words, for a history: its digits as served. */
export function moneyWords(value: unknown): string {
  const both = obj(value), amount = servedAmount(both?.amount);
  return both === null || amount.kind !== "amount" ? "not known" : `${text(both.currency) ?? "currency not known"} ${grouped(amount.text)}`;
}
const CAN: Record<string, string> = { grant: "grant it", change: "change it", answer_for: "answer for it" };
const ANSWER: Record<string, string> = { yes: "yes", no: "no", not_known: "not known" };
export const answerWords = (value: unknown): string => { const word = text(value) ?? ""; return Object.hasOwn(ANSWER, word) ? ANSWER[word] : "not known"; };
const from = (value: unknown): string => (value === "every_order" ? "for every order" : value === null || value === undefined ? "from which amount on is not known" : `from ${moneyWords(value)} on`);
const upTo = (value: unknown): string => (value === "no_limit" ? "with no upper limit" : value === null || value === undefined ? "up to which amount is not known" : `up to ${moneyWords(value)}`);
const named = (value: unknown): string => text(obj(value)?.software) ?? "not known";
/** What an approval that is there says, one line for each part of it. */
export function approvalLines(value: unknown): string[] {
  const approval = obj(value);
  if (approval?.there_is === "no") return ["There is no approval."];
  if (approval?.there_is !== "yes") return ["Whether there is an approval is not known."];
  const can = obj(approval.software_can), held = obj(approval.held_back);
  return [
    `Who approves: ${text(approval.whose) ?? "not known"}`, `The approval stands in: ${named(approval.stands_in)}`,
    ...Object.entries(CAN).map(([key, words]) => `Can the software that writes the order ${words}? ${answerWords(can?.[key])}`),
    `It is asked ${from(approval.asked_from)}, ${upTo(approval.up_to)}`,
    held === null ? "Nobody has seen it refuse an order" : `It refused: ${text(held.what) ?? "not known"}, ${text(held.at) ?? "when is not known"}`,
  ];
}

export const FIELD_NAMES: Record<string, string> = {
  name: "Name", writes_the_order: "What writes the order", carried_by: "What carries it", pays_from: "Which account pays", taken_by: "Which bank or payment company takes it",
  pays_at_most: "The most it can pay", approval: "Approval", source: "How this is known",
};
/** One field of a way as lines of words, so that two versions of it can be held side by side. */
export function fieldLines(field: string, value: unknown): string[] {
  const held = obj(value);
  if (field === "approval") return approvalLines(value);
  if (held === null) return [text(value) ?? "not known"];
  if (field === "writes_the_order") return [named(value), ...(text(held.asset) === null ? [] : [`part ${text(held.asset)}`])];
  if (field === "carried_by") return [text(held.what) ?? "not known", ...(text(held.connection) === null ? [] : [`over the connection ${text(held.connection)}`])];
  if (field === "pays_at_most") return [`one order: ${moneyWords(held.in_one_order)}`, `one day: ${moneyWords(held.in_one_day)}`];
  if (field === "source") return [held.kind === "evidence" ? "from evidence" : "a person said so", text(held.says) ?? "not known", `seen ${text(held.seen_at) ?? "not known"}`, ...(Array.isArray(held.rests_on) ? held.rests_on.map((one) => `${(text(obj(one)?.kind) ?? "a record").replace(/_/g, " ")}: ${text(obj(one)?.ref) ?? "not known"}`) : [])];
  return ["something this page cannot read"];
}
