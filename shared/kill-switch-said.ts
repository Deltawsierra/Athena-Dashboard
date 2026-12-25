/**
 * What a press of the kill switch came to, in words, from the answer of the switch's own route
 * (server/routes.ts PATCH /api/ai-control): for each place that presses it with nothing else of
 * the console at hand (client/src/lib/killSwitchPress.ts, server/stop-page.ts). Engaged only
 * where the answer says so; a press the server refused is said as refused, never as sent.
 */
export interface Pressed {
  engaged: boolean;
  said: string;
}

const ended = (words: string) => words.replace(/\.$/, "");

export function saidOfPress(status: number, answer: unknown): Pressed {
  const body = (answer !== null && typeof answer === "object" ? answer : {}) as
    { killSwitchEnabled?: unknown; engaged?: unknown; message?: unknown; error?: unknown; stops?: { sent?: unknown; accepted?: unknown } | null };
  const reason = [body.message, body.error].find((one): one is string => typeof one === "string" && one !== "");
  if (body.engaged === true || (status >= 200 && status < 300 && body.killSwitchEnabled === true)) {
    const stops = typeof body.stops?.sent === "number" && typeof body.stops.accepted === "number"
      ? ` Scan stops sent: ${body.stops.sent}; accepted by the engine: ${body.stops.accepted}.` : "";
    return { engaged: true, said: `The kill switch is engaged.${stops}${reason === undefined ? "" : ` ${reason}`}` };
  }
  const why = reason === undefined ? "" : ` This server says: ${ended(reason)}.`;
  if (status === 401 || status === 403) {
    return {
      engaged: false,
      said: `Refused: the kill switch was not engaged, and no stop was sent.${why} ${status === 401
        ? "Nobody is signed in on this browser: sign in as an administrator, then press it again."
        : "It takes this press from an administrator only."}`,
    };
  }
  return { engaged: false, said: `The kill switch was not engaged (status ${status}).${why} Press it again.` };
}
