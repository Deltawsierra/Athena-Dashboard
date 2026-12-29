/**
 * Questions about records a person hands in after something went wrong, answered by the engine (athena-engine
 * engine/authority_records.py, supplier_reach.py, after_a_break_in.py, loaded_parts.py, route_manifest.py,
 * fleet_parts.py, decoys.py, timeline_export.py, firewall_coverage.py and what reads a CSV or an access log):
 *
 *   POST /api/engine/asked/<question>      one of QUESTIONS below
 *
 * The body is the question's own record, as the engine reads it, in one piece. What is wrong with it is said by
 * the engine, in its words. The answer goes to the page as {answer: {answer, page}, readAt}, the same for each.
 *
 * NOTHING IS KEPT. No line of what was handed in is written here, and none of it is logged. The engine keeps
 * none of it either, but for one thing: where a supplier reaches something that exposes a person, it raises its
 * notice of that; and of a log handed in for looked-for it keeps the paths and how often, never a line, until the end
 * its rule sets. A record holds names and dates of keys, never a key.
 *
 * WHO MAY ASK: anybody signed in, as for the engine's other questions. The engine sees this console's key, and
 * takes a client's or an operator's.
 *
 * SAFETY: none of these is a stop and none is on a stop's path. Each but looked-for writes nothing and starts nothing,
 * so an engaged kill switch lets it through: that is when it is asked. It ends after its own time (server/engine.ts
 * OWN_LIST_MS), and no file a stop goes through imports this one.
 */
import { asyncHandler } from "./auth";
import * as engine from "./engine";
import { notRead } from "./engine-lists";
import { ENGINE_NOT_SERVED, ENGINE_REFUSED, ENGINE_REFUSED_KEY, ENGINE_UNREADABLE, LOGS_MOST } from "@shared/engine-lists";

/** Each question: where the engine takes it, what it is called where it could not be answered, and whether the engine keeps a count of it. */
export const QUESTIONS: Record<string, { path: string; what: string; keeps?: true }> = {
  authority: { path: "/api/ask/authority", what: "who holds access" },
  supplier: { path: "/api/supplier-reach", what: "what a supplier still reaches" },
  "break-in": { path: "/api/ask/break-in", what: "what is still open after a break-in" },
  loaded: { path: "/api/ask/loaded", what: "what a program loaded" },
  "route-manifest": { path: "/api/ask/route-manifest", what: "where a protection holds" },
  firewall: { path: "/api/defend-log/firewall", what: "what the firewall stopped" },
  fleet: { path: "/api/ask/fleet", what: "whether every part is the expected one" },
  decoys: { path: "/api/ask/decoys", what: "who touched a decoy" },
  timeline: { path: "/api/ask/timeline", what: "what a tool's export says, in order" },
  assistants: { path: "/api/ask/assistants", what: "which assistants came" },
  "from-csv": { path: "/api/ask/from-csv", what: "a CSV export as records" },
  "looked-for": { path: "/api/looked-for", what: "which paths visitors looked for", keeps: true },
};
/** Whether the kill switch lets it through: a question of these which writes and starts nothing. */
export const isAsked = (method: string, path: string): boolean => {
  const at = /^\/api\/engine\/asked\/([a-z-]{1,40})$/.exec(path);
  return method === "POST" && at !== null && Object.hasOwn(QUESTIONS, at[1]) && QUESTIONS[at[1]].keeps !== true;
};

export const askedHandler = asyncHandler(async (req, res) => {
  const say = (status: number, code: string, error: string) => void res.status(status).json({ error, code });
  const question = Object.hasOwn(QUESTIONS, req.params.question) ? QUESTIONS[req.params.question] : null;
  if (question === null) return say(404, "no_such_question", "This console asks no such question.");
  const { path, what, keeps } = question, body: unknown = req.body;
  if (body === null || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length === 0) return say(400, "refused_here", "Nothing was sent: the record is one object, as in the example.");
  // The firewall's export is lines, sent on as they are; every other record is one object.
  const lines = path === QUESTIONS.firewall.path ? (body as { export?: unknown }).export : undefined;
  if (path === QUESTIONS.firewall.path && (typeof lines !== "string" || lines.trim() === "")) return say(400, "refused_here", "Nothing was sent: hand in the export and its lines.");
  if (Buffer.byteLength(typeof lines === "string" ? lines : JSON.stringify(body)) > LOGS_MOST) return say(413, "refused_here", `Nothing was sent: at most ${LOGS_MOST.toLocaleString("en-US")} bytes go in one question.`);
  let got: engine.OwnListAnswer;
  try {
    got = await engine.ownList(path, what, typeof lines === "string" ? lines : body);
  } catch (cause) {
    return notRead(res, cause, what);
  }
  const { status, answer } = got;
  if (status === 401 || status === 403) return say(502, ENGINE_REFUSED_KEY, `The engine refused this console's key for ${what}.`);
  if (status === 404) return say(502, ENGINE_NOT_SERVED, `This engine does not answer ${what} yet.`);
  if (status >= 400 && status < 500) return say(409, ENGINE_REFUSED, `The engine did not take it${whyNot(answer?.detail)}.`);
  if (status === 503) return say(503, "engine_busy", "The engine has no process free for this question just now. Nothing was kept of it: ask again in a moment.");
  if (status !== (keeps === true ? 201 : 200) || answer === null) return say(502, ENGINE_UNREADABLE, `The engine's answer of ${what} could not be read.`);
  // Two of them answer without the frame that the questions have around their answer.
  const framed = path.startsWith("/api/ask/") || keeps === true ? answer : { answer, page: (answer.after_the_end as { page?: unknown } | null | undefined)?.page ?? null };
  if (!("answer" in framed)) return say(502, ENGINE_UNREADABLE, `The engine's answer of ${what} could not be read.`);
  res.setHeader("Cache-Control", "no-store");
  res.json({ answer: framed, readAt: new Date().toISOString() });
});

/** The engine's words for what does not fit: a sentence, or a list that names each field. What was handed in is not repeated. */
function whyNot(detail: unknown): string {
  if (typeof detail === "string") return `, in its own words: “${detail.slice(0, 500)}”`;
  if (!Array.isArray(detail)) return ": a part of it is not in the form it reads";
  const fields = detail.slice(0, 5).map((one: { loc?: unknown; msg?: unknown } | null) =>
    `${Array.isArray(one?.loc) ? one.loc.filter((part) => part !== "body").join(" › ") : "a field"}: ${typeof one?.msg === "string" ? one.msg.slice(0, 200) : "not in the form it reads"}`);
  return `: ${fields.join("; ")}${detail.length > 5 ? `; and ${detail.length - 5} more` : ""}`;
}
