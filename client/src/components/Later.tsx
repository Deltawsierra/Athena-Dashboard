/**
 * A part of a page that is loaded when it is first drawn, because the start does not need it: a chart. While it
 * comes, and when it cannot be loaded, the page says so in its place, and the rest of the page stands.
 *
 * SAFETY: never for a stop, or for a page or a dialog that sends one. Those are in the console's first file.
 */
import { useEffect, useState, type ComponentType } from "react";

export default function Later<P extends object>({ load, what, props }: {
  /** Written where the module is, so that it stays the same from one drawing to the next. */
  load: () => Promise<{ default: ComponentType<P> }>;
  /** What it is, for the words: "The chart". */
  what: string;
  props: P;
}) {
  const [Part, setPart] = useState<ComponentType<P> | null>(null);
  const [failed, setFailed] = useState(false);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let gone = false;
    load().then((loaded) => { if (!gone) { setPart(() => loaded.default); setFailed(false); } }, () => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [load, asked]);
  if (Part !== null) return <Part {...props} />;
  return (
    <p className="py-6 text-[13px] text-muted-foreground" role="status">
      {failed ? <>{what} could not be loaded from this server. The figures beside it stand.{" "}
        <button type="button" className="text-primary underline underline-offset-4" onClick={() => setAsked((n) => n + 1)}>Load it again</button></> : `${what} is being loaded…`}
    </p>
  );
}
