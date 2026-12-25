/**
 * The nonce this page's policy takes on a style added while it is open
 * (server/built-client.ts), as the server wrote it into the page.
 *
 * Three libraries add one, each as something opens or leaves: the scroll lock
 * behind every menu, list and dialog, a select's list, and a message leaving a
 * list that is animated. The first asks for it by the global name webpack gave
 * it; the others are handed it (components/ui/select.tsx, App.tsx). Without it
 * their styles are refused, and nothing else is: the page scrolls behind an open
 * dialog, and a list shows its scroll bar.
 */
export const styleNonce: string | undefined =
  typeof document === "undefined" ? undefined
    : document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce || undefined;

(globalThis as { __webpack_nonce__?: string }).__webpack_nonce__ = styleNonce;
