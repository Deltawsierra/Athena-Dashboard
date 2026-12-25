/**
 * Where a credential may follow a redirect: to the address it was meant for, and
 * to no other.
 *
 * The configured address was given this server's credentials and the people's;
 * whatever it points at was not. fetch, and this server's clients that followed
 * redirects as fetch does, hold back `Authorization` alone: a key in a header of
 * another name, or a password in a body, went wherever the answer pointed. The
 * clients that send one ask here before they send it on.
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
function toItsOwnHttps(from: URL, to: URL): boolean {
  return from.protocol === "http:" && to.protocol === "https:" && from.hostname === to.hostname && from.port === "" && to.port === "";
}

/** Whether what was meant for `from` may go on to `to`: the same origin, or its own https. */
export function sameAddress(from: URL, to: URL): boolean {
  return from.origin === to.origin || toItsOwnHttps(from, to);
}
