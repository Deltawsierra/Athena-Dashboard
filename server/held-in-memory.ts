/**
 * What this process holds in its memory only, and says as it ends.
 *
 * A kill switch engaged, or a deployment's pause owed, while the store takes no
 * write is stored as soon as it does (routes.ts, owed-pauses.ts). A process that
 * ends before then takes it along, and the next one knows nothing of it: there was
 * nowhere to write it. The log may still have a reader, so each is named there as
 * the process ends -- on an exit, and on a signal that ends it, for which this
 * listens only while there is something to say. A process that is killed outright
 * says nothing. The desktop app ends itself on a signal, with an exit: nothing
 * listens for one there.
 */
import { onceWritten } from "./output";

const held = new Map<string, () => string>();
const SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;
let listening = false;

function sayWhatIsLost(why: string): void {
  if (held.size === 0) return;
  console.error(`[memory] this server ends (${why}), and with it what was in its memory only: ${Array.from(held.values(), (words) => words()).join("; ")}`);
  held.clear();
}

/**
 * Say it, and end by the same signal as if nothing had listened: once the line is out, which is
 * waited for at most a quarter of a second. A second signal ends the process at once.
 */
function onSignal(signal: NodeJS.Signals): void {
  sayWhatIsLost(signal);
  listen(false);
  onceWritten(() => process.kill(process.pid, signal));
}

function listen(on: boolean): void {
  if (on === listening || process.versions.electron !== undefined) return;
  listening = on;
  for (const signal of SIGNALS) {
    if (on) process.on(signal, onSignal);
    else process.off(signal, onSignal);
  }
}

// Before the output's own listener, which writes the last of it (output.ts).
process.prependListener("exit", (code) => sayWhatIsLost(`exit ${code}`));

/** `what` is in memory only from now on, in the words its loss is said with; null: it is no longer. */
export function heldInMemory(what: string, words: (() => string) | null): void {
  if (words === null) held.delete(what);
  else held.set(what, words);
  listen(held.size > 0);
}
