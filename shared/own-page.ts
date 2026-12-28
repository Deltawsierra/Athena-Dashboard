/**
 * What this console's own page sends with every write (client/src/lib/queryClient.ts,
 * client/src/utils/auth.ts), and the server takes as its word for where it came from
 * (server/own-page.ts). Another page cannot send it: a browser asks the server before it
 * sends a header of this kind to another origin, and this server lets none.
 */
export const OWN_PAGE = "X-Console-Page";
