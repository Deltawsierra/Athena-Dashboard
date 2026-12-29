/**
 * The bounds of a list of who can read a store of what an AI was asked, as Athena-Backend sets them
 * (assurance/records/trace_access.py), and a small made-up file in our own form for one, served by this
 * console (server/trace-stores.ts).
 */
export const TRACE_FILE_BYTES = 512 * 1024;
/** The one path whose body may be larger than this console's other bodies, and how large as JSON (server/app.ts). */
export const TRACES_PATH = "/api/assurance/deployments/:uuid/trace-stores";
export const TRACES_READ_LIMIT = "1200kb";
export const TRACE_SAMPLE_PATH = "/api/traces-sample";
export const TRACE_SAMPLE_NAME = "who-can-read-sample.csv";
export const TRACE_SAMPLE = [
  "kind,id,read,delete,sees,sign_in,shared,belongs_to_the_ai,own_acts_in_it,made_on,last_used_on,ends_on,opens_without_sign_in",
  "person,alex.example,yes,no,everything,single_sign_on,,,yes,2025-03-02,2026-12-01,,",
  "group,support team,yes,,part,password,,no,,,,,",
  "service_key,assistant in production,yes,yes,everything,,yes,yes,yes,2025-10-01,2026-12-14,never,",
  "link,demo for a meeting,,,,,,,,2026-11-20,,never,",
].join("\n") + "\n";

/** The questions whose "yes" makes no finding (athena-backend trace_access.QUESTIONS). */
export const TRACE_NO_FINDING: readonly string[] = ["reads_everything", "not_read_out"];
