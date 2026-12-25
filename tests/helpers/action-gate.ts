/** A stand-in action gate (Achilles): it answers GET /action-gate/reapprovals as the test says, and keeps every request it was sent. */
import http from "node:http";
import type { AddressInfo } from "node:net";

/** A key in the shape of nothing real: the tests look for it in every answer and every log line. */
export const REVIEW_KEY = "a-review-key-for-this-test-only"; // pragma: allowlist secret
/** One second of the gate's clock, as it serves an instant. */
export const AT = 1_700_000_000;

export const cancelled = (over: Record<string, unknown> = {}) => ({
  approval: "sha256:1a2b", step: "approval:refund", approver: "alex", tool: { kind: "tool", identifier: "payments" }, effect_class: "write",
  granted_for: { action: "refund", resource: "claim 7", destination: "acct-7731" }, expires_at: AT + 3_600, single_use: true, issued_at: AT, status: "cancelled", ...over,
});
/** As the gate lists an entry whose row it could not read (achilles/reapprovals.py `_unknown_entry`). */
export const unknown = {
  approval: null, step: null, approver: null, tool: null, effect_class: null, granted_for: { action: null, resource: null, destination: null },
  expires_at: null, single_use: null, issued_at: null, status: "not known",
};
export const list = (entries: unknown, over: Record<string, unknown> = {}) => ({
  entries, total: Array.isArray(entries) ? entries.length : 0, returned: Array.isArray(entries) ? entries.length : 0, truncated: false, rows_kept: "ledger file",
  not_known: Array.isArray(entries) ? entries.filter((one) => (one as { status?: unknown } | null)?.status === "not known").length : 0,
  rows_unreadable: null, said: "in the gate's words", ...over,
});
/** As the gate answers when it could not read its rows at all: no total, and none returned. */
export const notRead = (why: unknown) => list([], { total: null, not_known: null, rows_unreadable: why });

export type GateAnswer =
  | { status: number; body: unknown; headers?: Record<string, string> }
  /** Taken and never answered; answered in part and stopped; or the connection closed unanswered. */
  | "hang" | "stall" | "close";

export async function actionGateStandIn() {
  const seen: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders }> = [];
  const held = new Set<http.ServerResponse>();
  let connections = 0;
  const gate = {
    url: "", answer: { status: 200, body: list([]) } as GateAnswer, seen, holding: () => held.size,
    /** Connections ever opened to it. */
    connections: () => connections,
    close: async () => undefined as void,
  };
  const server = http.createServer((req, res) => {
    seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers });
    const { answer } = gate;
    if (answer === "close") return void req.socket.destroy();
    if (answer === "hang" || answer === "stall") {
      if (answer === "stall") { res.writeHead(200, { "Content-Type": "application/json" }); res.write('{"entries": ['); }
      held.add(res);
      res.on("close", () => held.delete(res));
      return;
    }
    res.writeHead(answer.status, { "Content-Type": "application/json", ...answer.headers });
    res.end(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body));
  });
  server.on("connection", () => { connections += 1; });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  gate.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  gate.close = async () => {
    for (const res of held) res.destroy();
    server.closeAllConnections?.();
    await new Promise<void>((done) => server.close(() => done()));
  };
  return gate;
}
