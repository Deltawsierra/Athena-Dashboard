/** Whether nothing new was read for a while: a read that hangs neither fails nor answers, and what was read before it is then no word of now. */
import { useEffect, useState } from "react";

/** Tests shorten this. */
export const LATE_AFTER = { ms: 15_000 };

export function useLate(readAt: number): boolean {
  const [lateFor, setLateFor] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setLateFor(readAt), LATE_AFTER.ms);
    return () => clearTimeout(timer);
  }, [readAt]);
  return lateFor === readAt;
}
