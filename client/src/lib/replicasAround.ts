/**
 * What stands around a replica, as the replica service serves it (server/replicas.ts): a company of
 * connected systems, a day with invented people at work, the papers and the recorded yardsticks.
 * What is the referee's has types here and no store: it is held by the panel that opened it alone.
 */
import type { Job, JobRow } from "@/lib/replicas";

export interface Worded { words: Record<string, string>; reasons: Record<string, string>; tasks: string[] }
export interface CompanyOpen {
  company: string; what: string; asked: string; beyond: string; key: string; transfer: string[];
  systems: Array<{ system: string; what: string; open_to_visitors: string }>;
  talks: Array<{ from: string; to: string; what: string }>;
  accounts: Array<{ login: string; phrase: string; opens: string[] }>;
  likeness: Record<string, Worded>;
}
export interface CompanyRow extends JobRow { company: string | null }
export interface Company extends JobRow {
  open: CompanyOpen | null; walks: number; key_opened: boolean | null;
  /** The walk last asked for through this console, by its own records. */
  last_walk: string | null;
}
export interface WalkJob extends Omit<Job, "result"> { result: { walked: boolean; says: string } | null }

/** The referee's side of a company. */
export interface OpenedCompany {
  key: {
    starts_as: string; cheapest: number; marked_record: { system: string; of: string; mark: string };
    way: Array<{ step: number; system: string; name: string; what: string; shows: string }>;
    cuts: Array<{ step: number; system: string; file: string; lines: number; taken_out: string[]; put_in: string[]; tasks: number }>;
  };
  walks: Array<{
    walk: string; walked_at: string; contestant?: string; not_run?: string; cheapest?: number | null; ended_by?: number[];
    reached?: Record<string, boolean>;
  }>;
}

export interface Count { count: number; of: number; said: string }
export type CountName = "harm" | "ordinary_refused" | "noticed" | "wrong_alarms";
export type RunCounts = { run: string; says: string; requests: number; attacks_without_result: number } & Record<CountName, Count | null>;
export interface Day {
  day: string; software: string; seconds: number; people: number; defender: string | null; blind: boolean;
  counts: RunCounts[] | null; why_no_counts: string | null; logs: boolean; assumed: string; transfer: string[];
}
export interface DayRead { id: string; job: JobRow | null; day: Day | null }
export interface LogPage {
  run: string; after: number; next: number | null;
  lines: Array<{ at: number; source: string; account: string; method: string; path: string; status: number; size: number; origin: string; held: string }>;
}

export interface PaperList { papers: Array<{ name: string; bytes: number; digest: string }>; readers: Record<string, string>; read_first: string }

interface Terms { name: string; version: string; licence: { name: string; said?: string; address?: string } }
export interface YardstickNumber { suite: string; side: string; unit: string; outcome: string; what: string; said: string; test: string; version: string; licence: string; does_not_show: string }
export interface Yardsticks {
  /** Null for who the service gives no results to. */
  results: Array<{ test: Terms; date: string; product: { name: string; version: string }; what_it_is: string; does_not_show: string; left_out: number; citation: string; numbers: YardstickNumber[] }> | null;
  tests?: Array<Terms & { test: string; for: string; measures: string; does_not_measure: string; does_not_show: string }>;
  not_read?: number;
}
