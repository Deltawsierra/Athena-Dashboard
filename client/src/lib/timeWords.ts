/**
 * How long, and when, in the words a person reads them by.
 *
 * A span is said by its size, and never as more than it is: to the second up to two
 * hours, in days and hours up to two days, in whole days past that, where a date says
 * more than an hour does. What another service sent as a time and is not one is said to
 * be unreadable: it was drawn as nothing, or as "Invalid Date".
 */
const SECOND = 1_000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

export const TIME_UNREADABLE = "a time that could not be read";

/** An instant in milliseconds, or null for a value that is not one. A missing value is not the year 1970. */
function instant(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number" && !(value instanceof Date)) return null;
  const at = value === "" ? NaN : new Date(value).getTime();
  return Number.isNaN(at) ? null : at;
}

const days = (count: number) => (count === 1 ? "1 day" : `${count} days`);

/** "19s", "75m 10s", "5 h", "1 day 4 h", "12 days". */
export function spanWords(ms: number): string {
  if (ms <= 2 * HOUR) {
    const minutes = Math.floor(ms / MINUTE), seconds = Math.floor((ms % MINUTE) / SECOND);
    return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
  }
  const whole = Math.floor(ms / DAY), hours = Math.floor((ms % DAY) / HOUR);
  if (whole === 0) return `${hours} h`;
  return ms > 2 * DAY || hours === 0 ? days(whole) : `${days(whole)} ${hours} h`;
}

/** A moment in the reader's own zone, or that it could not be read. */
export function momentWords(value: unknown): string {
  const at = instant(value);
  return at === null ? TIME_UNREADABLE : new Date(at).toLocaleString(undefined, { timeZoneName: "short" });
}

/** A date in the reader's own zone, or that it could not be read. */
export function dayWords(value: unknown): string {
  const at = instant(value);
  return at === null ? "a date that could not be read" : new Date(at).toLocaleDateString();
}

/**
 * What is left until a time: "5 h left", or past two days "12 days left, until <when>".
 * `said` is the word for what is left; `passed` and `unreadable` are what is said of a
 * time that has gone by and of one that cannot be read.
 */
export function timeLeft(
  until: unknown, now = Date.now(),
  { said = "left", passed = "expired", unreadable = "its expiry could not be read" }: { said?: string; passed?: string; unreadable?: string } = {},
): string {
  const at = instant(until);
  if (at === null) return unreadable;
  const ms = at - now;
  if (ms <= 0) return passed;
  return `${spanWords(ms)} ${said}${ms > 2 * DAY ? `, until ${new Date(at).toLocaleString(undefined, { timeZoneName: "short" })}` : ""}`;
}
