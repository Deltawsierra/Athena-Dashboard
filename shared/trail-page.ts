/**
 * What Athena-Backend says beside a page of the stop trail (athena-backend failsafe/views.py
 * audit_log): how many events the trail holds, whether any are left after this page, and the
 * place to read on from. The page itself is a list, so it says them in headers, which this
 * console's server passes on and its page reads, both by this.
 *
 * null is "not said": an older Athena-Backend sends none of them, and a header that is no answer
 * is none. It is never read as "none are left".
 */
export const TRAIL_TOTAL = "X-Failsafe-Total";
export const TRAIL_MORE = "X-Failsafe-More";
export const TRAIL_NEXT = "X-Failsafe-Next";
/** A row's place in the order the trail was written, as the backend takes one. */
export const TRAIL_CURSOR = /^[0-9]{1,19}$/;

export interface TrailPage {
  total: number | null;
  more: boolean | null;
  next: string | null;
}

export function trailPageOf(header: (name: string) => string | null | undefined): TrailPage {
  const total = header(TRAIL_TOTAL) ?? "", said = header(TRAIL_MORE) ?? "", next = header(TRAIL_NEXT) ?? "";
  const more = said === "true" ? true : said === "false" ? false : null;
  const place = TRAIL_CURSOR.test(next) ? next : null;
  return {
    total: /^[0-9]{1,15}$/.test(total) ? Number(total) : null,
    // A way on beside "none are left": the two do not agree, so neither is believed.
    more: more === false && place !== null ? null : more ?? (place !== null ? true : null),
    next: more === false ? null : place,
  };
}
