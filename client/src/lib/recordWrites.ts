/**
 * What became of a write to Athena-Backend's record, in words, from this console's answer to it
 * (server/assurance-records.ts `write`): recorded, refused, not sent, or not known. Said from
 * the answer's status and its code; a refusal's own words are quoted only where the console's
 * server passed them on as such.
 */
import { REFUSAL_CODE } from "@shared/scope-declaration";
import { ApiError, UnauthorizedError } from "@/lib/queryClient";

export interface Said {
  tone: "recorded" | "refused" | "not_sent" | "unknown";
  text: string;
  code: string | null;
}

/** `what`: "these criteria". `refused`: each code this write can meet, in words that say what to do. */
export function saidOfWrite(error: unknown, what: string, refused: Record<string, string>): Said {
  const unknown = (why: string, code: string | null = null): Said =>
    ({ tone: "unknown", code, text: `Whether Athena-Backend recorded ${what} is not known: ${why}. They are being read again: look at them before sending this again.` });
  if (error instanceof UnauthorizedError) return { tone: "not_sent", code: null, text: "Not sent: your session with this console has ended. Sign in again, then send it again." };
  if (!(error instanceof ApiError)) return unknown("this console did not answer");
  const body = error.body ?? {};
  const code = typeof body.code === "string" && REFUSAL_CODE.test(body.code) ? body.code : null;
  // Where this console passes the backend's own words on (server/assurance-records.ts `quote`), they are what is said.
  if (typeof body.said === "string" && Object.hasOwn(body, "backendStatus")) {
    // A code this form has plain words for is said in them alone: they say what to do next.
    if (code !== null && Object.hasOwn(refused, code)) return { tone: "refused", code, text: refused[code] };
    return { tone: "refused", code, text: `Athena-Backend refused it, in its own words: “${body.said}”. Nothing was recorded.` };
  }
  if (error.status === 503 && code === "outcome_unknown") {
    return unknown(typeof body.backendStatus === "number" ? `it answered ${body.backendStatus}, which is neither a recording nor a refusal` : "no answer came back", code);
  }
  if (error.status === 503 && code === "backend_sign_in_required") {
    return { tone: "not_sent", code, text: "Not recorded: Athena-Backend does not take your sign-in, or it has ended. Sign in to Athena-Backend again, then send it again." };
  }
  if (error.status === 503) return { tone: "not_sent", code, text: "Not sent: this console could not reach Athena-Backend, or its kill switch is engaged." };
  if (Object.hasOwn(body, "backendStatus") && [400, 403, 404, 409].includes(error.status)) {
    const known = code !== null && Object.hasOwn(refused, code) ? refused[code]
      : error.status === 403 ? "it takes an administrator's role on Athena-Backend, and you do not have one there"
        : error.status === 404 ? "it has no such record for you"
          : `it answered ${error.status}${code === null ? " and named no code for why" : ` with a code this console does not know: ${code}`}`;
    return { tone: "refused", code, text: `Athena-Backend refused it: ${known}. Nothing was recorded.` };
  }
  if (error.status === 403) return { tone: "not_sent", code, text: "Not sent: it takes an administrator of this console." };
  if (error.status === 400) return { tone: "not_sent", code, text: "Not sent: this console could not read it as one Athena-Backend takes." };
  return unknown(`this console answered ${error.status}`, code);
}
