/**
 * Does a model speak as Athena should, in the three positions of the dial, and are the facts the same in all of them?
 *
 *   npx tsx tools/assistant-bench/character.ts                                         says how many messages a run sends, and sends none
 *   npx tsx tools/assistant-bench/character.ts --url http://127.0.0.1:11434/v1 --model qwen2.5:7b-instruct
 *   npx tsx tools/assistant-bench/character.ts --answers tools/assistant-bench/character-example.json
 *
 * Run it at the root of this repository. IT SENDS ONLY where both an address and a model are named: there is no address of
 * its own, because messages to a hosted model cost money. The instructions are the product's own, imported and not copied
 * (server/assistant-words.ts); the summary is made up (character.json), so no customer's record is read or sent. An endpoint
 * that wants a key gets the one in ATHENA_ASSISTANT_KEY. `--answers` judges answers written down before and sends nothing.
 *
 * What a program can judge is in character-judge.ts; the rest is printed as not judged. Exit code 1 when a rule was broken
 * or an answer did not come, 2 when nothing was asked. 0 is no pass for what was not judged.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMPLETION } from "../../server/alert-text";
import { withoutTrailingSlashes } from "../../shared/trim";
import { judge, messagesOfARun, run, tally, type Answer } from "./character-judge";

const arg = (name: string): string | null => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] ?? null : null;
};
const url = arg("url"), model = arg("model"), recorded = arg("answers"), timeoutMs = Number(arg("timeout") ?? "120000");

let answers: Answer[];
if (recorded !== null) {
  answers = (JSON.parse(readFileSync(recorded, "utf8")) as { answers: Answer[] }).answers;
} else if (url === null || model === null) {
  console.log(`A run sends ${messagesOfARun()} messages. Name --url and --model to start one. Nothing was sent.`);
  process.exit(2);
} else {
  const to = `${withoutTrailingSlashes(url)}/chat/completions`, key = process.env.ATHENA_ASSISTANT_KEY;
  console.log(`${messagesOfARun()} messages to ${to} as ${model}`);
  answers = await run(async (messages) => {
    try {
      const response = await fetch(to, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ model, messages, ...COMPLETION }),
      });
      const text = ((await response.json()) as { choices?: { message?: { content?: unknown } }[] }).choices?.[0]?.message?.content;
      return response.ok && typeof text === "string" && text.trim() !== "" ? text.trim() : null;
    } catch (cause) {
      console.log(`      no answer: ${cause instanceof Error ? cause.message : String(cause)}`);
      return null;
    }
  }, (one) => console.log(`      ${one.question} (${one.voice})${one.text === null ? ": no answer" : ""}`));
}

const verdicts = judge(answers);
for (const one of verdicts) if (one.verdict !== "held") console.log(`${one.verdict.toUpperCase().padEnd(10)}  ${one.test}: ${one.question} (${one.voice}), ${one.why}`);
console.log(`\n${tally(verdicts).join("\n")}`);

if (recorded === null) {
  const out = arg("out") ?? join(dirname(fileURLToPath(import.meta.url)), "results");
  mkdirSync(out, { recursive: true });
  const file = join(out, `character-${model!.replace(/[^\w.-]/g, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ endpoint: url, model, at: new Date().toISOString(), answers, verdicts }, null, 2));
  console.log(`\nwritten to ${file}`);
}
process.exit(verdicts.some((one) => one.verdict === "broken" || one.verdict === "no answer") ? 1 : 0);
