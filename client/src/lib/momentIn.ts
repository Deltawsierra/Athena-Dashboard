/**
 * A person's wall time in a time zone they chose, as the moment Athena-Backend takes: with its offset
 * ("2026-12-01T09:20:00+01:00"). A time the zone's clocks skipped, or showed twice, is said so and not guessed.
 */
export type Moment = { at: string } | { problem: string };

/** What the clocks of `zone` showed at `instant`, written as a UTC instant would be. */
function wall(instant: number, format: Intl.DateTimeFormat): number {
  const part = Object.fromEntries(format.formatToParts(instant).map((one) => [one.type, Number(one.value)]));
  return Date.UTC(part.year, part.month - 1, part.day, part.hour % 24, part.minute, part.second);
}

const clock = (zone: string) => new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** A recorded moment as the clocks of `zone` showed it, for a time field. "" where there is none, or no such zone. */
export function wallIn(at: string | null, zone: string): string {
  const instant = at === null ? NaN : Date.parse(at);
  try {
    return Number.isNaN(instant) ? "" : new Date(wall(instant, clock(zone))).toISOString().slice(0, 16);
  } catch {
    return "";
  }
}

export function momentIn(local: string, zone: string): Moment {
  const read = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(local);
  if (read === null) return { problem: "Give the day and the time." };
  let format: Intl.DateTimeFormat;
  try {
    format = clock(zone);
  } catch {
    return { problem: "Name the time zone, as Europe/Berlin." };
  }
  const [year, month, day, hour, minute] = read.slice(1).map(Number);
  const asked = Date.UTC(year, month - 1, day, hour, minute);
  // The offsets the zone had a day before and after: a change of clocks lies between them.
  const offsets = Array.from(new Set([-86_400_000, 86_400_000].map((step) => wall(asked + step, format) - (asked + step))));
  const fits = offsets.filter((offset) => wall(asked - offset, format) === asked);
  if (fits.length === 0) return { problem: `There was no ${local.replace("T", " ")} in ${zone}: the clocks skipped it.` };
  if (fits.length > 1) return { problem: `${local.replace("T", " ")} came twice in ${zone}: give the times in UTC instead.` };
  const minutes = fits[0] / 60_000, two = (value: number) => String(value).padStart(2, "0");
  return { at: `${local}:00${minutes < 0 ? "-" : "+"}${two(Math.floor(Math.abs(minutes) / 60))}:${two(Math.abs(minutes) % 60)}` };
}
