/**
 * Whether Athena-Backend's gateway refuses requests or only watches, who turned that on, until
 * when, and the one press that turns it off (server/gateway.ts).
 *
 * SAFETY: turning it off is a stop. One press sends it and nothing is asked first. The button
 * is there while this page is still reading, when the reading failed, and when the gateway is
 * said to be watching already, and it is never disabled: what a page believes never stands
 * before a press. The press and the reading share nothing.
 *
 * NOTHING HERE TURNS IT ON. Two people sign a record with keys of their own, which this console
 * does not hold. What is shown of them is what Athena-Backend serves; what it did not say is
 * said to be that, never read as "watching" or as "nobody".
 */
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { list, obj, text, type Doc } from "@/lib/economics";
import { known, whole } from "@/lib/assuranceRecords";
import { apiFetch } from "@/lib/queryClient";
import { Absent, Chip, Fact, NotInHand, Section, When, served } from "./parts";

const READ = ["/api/assurance/gateway"] as const;
const NOTE = "text-[12px] leading-relaxed text-muted-foreground";
const WARN = "text-[12px] leading-relaxed text-amber-400";

/** The attack types a record may list (athena-backend audit/gateway_record.py TYPES), in words. */
const TYPES: Record<string, string> = {
  command_injection: "command injection", path_traversal: "path traversal", request_rate: "too many requests",
  sql_injection: "SQL injection", xss: "cross-site scripting",
};

type Said = { tone: "text-foreground" | "text-sev-high" | "text-amber-400"; words: string };

/** Send the off, and what came of it in words. Nothing is read first. */
async function turnOff(): Promise<Said> {
  let answer: Response;
  try {
    answer = await apiFetch("POST", "/api/assurance/gateway/watch", {});
  } catch (cause) {
    return { tone: "text-sev-high", words: `No answer came (${cause instanceof Error ? cause.message : String(cause)}): whether blocking is off is not known. Press again to send it again.` };
  }
  const said = obj(await answer.json().catch(() => null));
  const why = (text(said?.error) ?? text(said?.message) ?? `this server answered HTTP ${answer.status}`).replace(/\.$/, "");
  if (answer.ok && said?.state === "off") return { tone: "text-foreground", words: "Off: the gateway only watches. Each process of the backend follows within about a second." };
  if (said?.state === "owed") return { tone: "text-amber-400", words: `Off in part: ${why}. Press again to send it again.` };
  if (said?.state === "not_known") return { tone: "text-sev-high", words: `Whether blocking is off is not known: ${why}. Press again to send it again.` };
  return { tone: "text-sev-high", words: `Not turned off: ${why}. Press again to send it again.` };
}

/** The press itself, for this screen and for every page that has the stops (components/StopList.tsx). It reads nothing. */
export function GatewayOff({ onAnswered }: { onAnswered?: () => void }) {
  const [sent, setSent] = useState<{ count: number; said: Said | null } | null>(null);
  const last = useRef(0);
  const press = () => {
    const mine = (last.current += 1);
    setSent((was) => ({ count: was !== null && was.said === null ? was.count + 1 : 1, said: null }));
    void turnOff().then((said) => {
      if (mine === last.current) setSent({ count: 1, said });
      onAnswered?.();
    });
  };
  return (
    <div className="space-y-1">
      <Button type="button" size="sm" variant="destructive" onClick={press} data-testid="button-gateway-off">
        <ShieldOff className="mr-1.5 h-4 w-4" />
        Turn blocking off
      </Button>
      <p className={NOTE}>One press by one administrator. The gateway goes on judging and recording requests, and refuses none.</p>
      <div role="status">
        {sent !== null && sent.said === null && <p className={WARN} data-testid="gateway-off-sent">{sent.count === 1 ? "Sent" : `Sent ${sent.count} times`}: the backend has not answered yet.</p>}
        {sent !== null && sent.said !== null && <p className={`text-[12px] font-semibold ${sent.said.tone}`} data-testid="gateway-off-said">{sent.said.words}</p>}
      </div>
    </div>
  );
}

const typeWords = (value: unknown): string => known(TYPES, text(value)) ?? text(value) ?? "one that could not be read";

function Changes({ rows }: { rows: unknown[] }) {
  return (
    <ul className="space-y-0.5 text-[12px] text-muted-foreground" data-testid="gateway-changes">
      {rows.slice(0, 10).map((one, index) => {
        const row = obj(one);
        if (row === null) return <li key={index} className={WARN}>A change that could not be read.</li>;
        const by = list(row.signed_by).map(text).filter((name): name is string => name !== null);
        const who = by.length > 0 ? by.join(" and ") : text(row.by);
        return (
          <li key={index}>
            <When iso={text(row.at)} />: {row.mode === "ENFORCING" ? "blocking" : row.mode === "SHADOW" ? "watching" : "not known"}.{" "}
            {text(row.said) ?? "Why was not said"}{who !== null && <>, by {who}</>}.
          </li>
        );
      })}
    </ul>
  );
}

function Stands({ doc }: { doc: Doc }) {
  const blocks = typeof doc.blocks === "boolean" ? doc.blocks : null;
  const signed = list(doc.approved_by).map(text).filter((name): name is string => name !== null);
  const types = Array.isArray(doc.types) ? doc.types : null;
  const changes = list(doc.changes), counted = whole(doc.changes_recorded);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {blocks === null ? <Chip tone="caution" testId="gateway-mode">not known</Chip>
          : blocks ? <Chip tone="warning" testId="gateway-mode">blocking</Chip> : <Chip tone="neutral" testId="gateway-mode">watching only</Chip>}
        <span className="text-[13px] text-foreground" data-testid="gateway-why">{text(doc.detail) ?? "Athena-Backend did not say why."}</span>
      </div>
      {blocks === true && (
        <>
          <Fact label="What it may refuse">{types === null || types.length === 0 ? <span data-testid="gateway-no-list">whatever the engine would refuse: there is no list</span> : types.map(typeWords).join(", ")}</Fact>
          <Fact label="Turned on by">
            {signed.length === 0 ? <span className="text-sev-high" data-testid="gateway-nobody">nobody by name: a setting did</span> : <span data-testid="gateway-signed">{signed.join(" and ")}</span>}
          </Fact>
          <Fact label="Until">{doc.ends_at === null || doc.ends_at === undefined ? <Absent>no end was served</Absent> : <When iso={text(doc.ends_at)} />}</Fact>
        </>
      )}
      <p className={NOTE}>
        Two people turn blocking on. Each signs one record with a key of their own, for the attack types it lists and until the day it ends, after the gateway has watched
        those types on 14 days. This console holds no such key, so it cannot turn it on.
      </p>
      {changes.length > 0 ? <Changes rows={changes} /> : <p className={NOTE}>{counted === 0 ? "No change is on record." : "Whether it ever changed is not known."}</p>}
    </>
  );
}

export function GatewayView({ answer }: { answer: unknown }) {
  const doc = obj(answer);
  if (doc === null || (doc.mode !== "SHADOW" && doc.mode !== "ENFORCING")) {
    return <p className={WARN} data-testid="gateway-unreadable">The answer could not be read, so whether the gateway blocks is not known here.</p>;
  }
  return <Stands doc={doc} />;
}

export default function GatewayModeScreen() {
  const client = useQueryClient();
  const source = served(useQuery<unknown>({ queryKey: READ }));
  return (
    <Section title="Gateway" icon={<ShieldCheck className="h-4 w-4 text-primary" />} testId="gateway-section">
      <GatewayOff onAnswered={() => { void client.invalidateQueries({ queryKey: READ }); }} />
      {source.state === "ready" ? <GatewayView answer={source.data} /> : <NotInHand source={source} what="how the gateway stands" />}
    </Section>
  );
}
