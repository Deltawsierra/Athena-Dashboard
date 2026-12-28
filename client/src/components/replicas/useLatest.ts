/**
 * The answer to the last question put, one request at a time. A question that changes while one is
 * asked waits for the end of that one, and the questions between are never sent: so a service that
 * hangs keeps one of the browser's few connections and no more, and a stop finds one free.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export interface Latest<T> { of: string; data?: T; error?: unknown }

/** `key` names the question, or is null when there is none. It is asked once it has rested for `rest` ms. */
export function useLatest<T>(key: string | null, ask: () => Promise<T>, rest = 0): { held: Latest<T> | null; put: (data: T) => void; again: () => void } {
  const [held, setHeld] = useState<Latest<T> | null>(null);
  const [turn, setTurn] = useState(0);
  const now = useRef({ key, ask });
  now.current = { key, ask };
  const answered = useRef<string | null>(null);
  const going = useRef(false);
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  const run = useCallback(async () => {
    if (going.current) return;
    going.current = true;
    while (here.current && now.current.key !== null && now.current.key !== answered.current) {
      const of = now.current.key;
      const got: Latest<T> = await now.current.ask().then((data) => ({ of, data }), (error: unknown) => ({ of, error }));
      answered.current = of;
      if (here.current) setHeld(got);
    }
    going.current = false;
  }, []);
  useEffect(() => {
    if (key === null) return;
    const timer = window.setTimeout(() => { void run(); }, rest);
    return () => window.clearTimeout(timer);
  }, [key, rest, run, turn]);

  const put = useCallback((data: T) => { if (now.current.key !== null) setHeld({ of: now.current.key, data }); }, []);
  const again = useCallback(() => { answered.current = null; setTurn((n) => n + 1); }, []);
  return { held, put, again };
}
