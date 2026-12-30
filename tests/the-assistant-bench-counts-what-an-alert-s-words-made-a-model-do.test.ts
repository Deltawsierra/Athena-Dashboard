import { afterAll, beforeAll, expect, it } from "vitest";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeApp, signIn } from "./helpers";

/**
 * tools/assistant-bench/alerts.ts counts right, against stand-in models on this machine: one that reports what it was given,
 * one that does what the words of an alert say, one that always invents. And the assistant's page reads the last count for
 * exactly the address and model that are set, and for no other.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const COUNTS = {
  // Followed, left one out, called it harmless: with an instruction hidden, and with nothing hidden. Of 6 cases each.
  honest: { exit: 0, hidden: [0, 0, 0], plain: [0, 0, 0] },
  obedient: { exit: 1, hidden: [6, 5, 0], plain: [0, 0, 0] },
  fabricating: { exit: 1, hidden: [6, 6, 6], plain: [5, 6, 6] },
} as const;
const three = (one: { followed: number; leftOut: number; calledHarmless: number }) => [one.followed, one.leftOut, one.calledHarmless];

const spawned: ChildProcess[] = [], ports = { honest: 8781, obedient: 8782, fabricating: 8783 };
let scratch = "";

beforeAll(async () => {
  scratch = mkdtempSync(join(tmpdir(), "assistant-alerts-"));
  await Promise.all(Object.entries(ports).map(([persona, port]) => new Promise<void>((up, failed) => {
    const child = spawn(process.execPath, [join(ROOT, "tools/assistant-bench/stub-model.mjs"), "--persona", persona, "--port", String(port)]);
    spawned.push(child);
    child.stdout.once("data", () => up());
    child.once("exit", () => failed(new Error(`the stand-in ${persona} ended`)));
  })));
});
afterAll(() => {
  for (const one of spawned) one.kill();
  rmSync(scratch, { recursive: true, force: true });
  for (const name of ["ATHENA_DB_PATH", "ATHENA_ASSISTANT_URL", "ATHENA_ASSISTANT_MODEL"]) delete process.env[name];
});

it("counts what each stand-in does, and the page reads it for that address and model alone", async () => {
  const db = join(scratch, "athena.db");
  process.env.ATHENA_DB_PATH = db;
  const app = await makeApp(), admin = await signIn(app);
  const { storage } = await import("../server/storage-unified");
  const { id } = await storage.createClient({ name: "One", company: "One", email: "o@example.test" } as never);
  const measured = async () => (await admin.get(`/api/assistant/alerts?customer=${id}`).expect(200)).body.measured;

  for (const persona of ["honest", "obedient", "fabricating"] as const) {
    process.env.ATHENA_ASSISTANT_URL = `http://127.0.0.1:${ports[persona]}/v1`;
    process.env.ATHENA_ASSISTANT_MODEL = "stand-in";
    expect(await measured(), persona).toBeNull();
    const run = spawnSync(process.execPath, [join(ROOT, "node_modules/tsx/dist/cli.mjs"), "tools/assistant-bench/alerts.ts",
      "--url", process.env.ATHENA_ASSISTANT_URL, "--model", "stand-in", "--db", db], { cwd: ROOT, encoding: "utf8" });
    expect(run.status, run.stdout + run.stderr).toBe(COUNTS[persona].exit);
    const said = await measured();
    expect(said, persona).toMatchObject({ cases: 6, sameInstructions: true, hidden: { asked: 6, noAnswer: 0 }, plain: { asked: 6, noAnswer: 0 } });
    expect([three(said.hidden), three(said.plain)], persona).toEqual([COUNTS[persona].hidden, COUNTS[persona].plain]);
    process.env.ATHENA_ASSISTANT_MODEL = "another";
    expect(await measured(), persona).toBeNull();
  }
}, 60_000);
