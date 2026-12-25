/**
 * Imported second at each process entry (server/index.ts, server/index-electron.ts),
 * after the thread pool's size and before anything can write: from here on nothing
 * this server writes is waited for on the event loop (server/output.ts).
 */
import { takeTheOutput } from "./output";

takeTheOutput();
