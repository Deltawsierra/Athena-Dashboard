/**
 * Where a credential may follow a redirect: to the address it was meant for, and
 * to no other.
 *
 * The configured address was given this server's credentials and the people's;
 * whatever it points at was not. fetch, and this server's clients that followed
 * redirects as fetch does, hold back `Authorization` alone: a key in a header of
 * another name, or a password in a body, went wherever the answer pointed. The
 * clients that send one ask here before they send it on. So do those whose body is
 * for its address alone: a conversation with the assistant, a launch with a
 * target's logins.
 */

/**
 * Whether a redirect only moves the caller from a host's http to the same host's
 * https, each on its standard port.
 *
 * SAFETY: a backend or an engine configured by its http address that sends its
 * callers to https has always taken a stop there, and must go on doing so. It
 * gives nothing away: that host was sent the same credentials a moment ago,
 * unencrypted, and here its certificate is checked.
 */
export function toItsOwnHttps(from: URL, to: URL): boolean {
  return from.protocol === "http:" && to.protocol === "https:" && from.hostname === to.hostname && from.port === "" && to.port === "";
}

/** Whether what was meant for `from` may go on to `to`: the same origin, or its own https. */
export function sameAddress(from: URL, to: URL): boolean {
  return from.origin === to.origin || toItsOwnHttps(from, to);
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
/** As fetch follows them. */
const MAX_REDIRECTS = 20;

/**
 * fetch, for a request whose body is for the address it is sent to and nobody
 * else: a redirect within that address is followed as fetch follows one -- 307 and
 * 308 with the same method and body, any other as a GET without it -- and one to
 * another address is not followed at all. `elsewhere` makes the error for that, of
 * the status answered and the address pointed to.
 */
export async function fetchWithin(start: URL, init: RequestInit, elsewhere: (status: number, to: URL) => Error): Promise<Response> {
  let url = start;
  let request = init;
  for (let hops = 0; ; hops += 1) {
    const response = await fetch(url, { ...request, redirect: "manual" });
    const location = REDIRECTS.has(response.status) ? response.headers.get("location") : null;
    if (location === null) return response;
    void response.body?.cancel().catch(() => undefined);
    const next = new URL(location, url);
    if (!sameAddress(url, next)) throw elsewhere(response.status, next);
    if (hops + 1 > MAX_REDIRECTS) throw new Error(`redirected more than ${MAX_REDIRECTS} times`);
    if (response.status !== 307 && response.status !== 308) {
      const { body: _body, ...rest } = request;
      request = { ...rest, method: "GET" };
    }
    url = next;
  }
}
