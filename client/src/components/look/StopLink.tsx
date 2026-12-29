/**
 * The stop in the corner of the bar: a link to the page of the stops, on every page and at every width.
 *
 * SAFETY: it is a link and nothing else. It reads nothing, waits for nothing, has no picture and no face that
 * has to have come, says one word in every state of the console, and is drawn before anything was read. The
 * bar it stands in is above every layer of the console: the palette, the menu of a narrow window and the
 * ground of a dialog all begin under it. Its look is `.stop` in styles/house.css; the red there is its own.
 */
import { forwardRef, type AnchorHTMLAttributes } from "react";
import { Link } from "wouter";

/** The sign on it: an octagon with a cross. Drawn here, so it is there when the icons are not. */
function StopSign({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.586 16.726A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2h6.624a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586zM15 9l-6 6M9 9l6 6" />
    </svg>
  );
}

export default function StopLink() {
  return (
    <Link href="/stops" className="stop no-print" data-testid="link-top-stops">
      <i aria-hidden="true" />
      <StopSign />
      <span>Stop</span>
    </Link>
  );
}

/** For inside a dialog, which keeps the keyboard to itself: the same page, within reach of the Tab key. */
export const StopFromDialog = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement>>(function StopFromDialog(props, ref) {
  return (
    <Link {...props} ref={ref} href="/stops" className="inline-flex w-fit items-center gap-1.5 justify-self-start text-[12px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" data-testid="link-dialog-stops">
      <StopSign className="h-3.5 w-3.5" />
      To the stops
    </Link>
  );
});
