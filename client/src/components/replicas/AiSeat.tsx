/**
 * The seat for a model that reads the words too. With nobody there, one line says so. With a model
 * there, a first press shows all that would go out and the most it can cost, and a second one sends
 * exactly that, by its digest. The rules' reading stands meanwhile, and a stop ends the call.
 */
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { ApiError } from "@/lib/queryClient";
import { seatFor, sendToSeat, type AskedJob, type Reading, type Seat, type Talk, type WouldSend } from "@/lib/replicaPrompt";
import { OPEN_STATES } from "@shared/replicas";
import { Panel, StepNow, StopReplica, Word } from "./parts";
import { refusalWords } from "./SayWhatToBuild";
import { useLatest } from "./useLatest";

const RULES = "The words are read by fixed rules.";

/** What stands in the request for a model, by its names. The form's own questions are counted here and stand whole below. */
function contentOf(request: WouldSend["request"]): Array<[string, string]> {
  try {
    const held = JSON.parse(request.messages[0].content) as Record<string, unknown>;
    return Object.entries(held).map(([name, value]) => [name.replace(/_/g, " "),
      name === "questions" && Array.isArray(value) ? `the ${value.length} questions of the form, with their answers` : typeof value === "string" ? value : value !== null && typeof value === "object" && Object.keys(value).length === 0 ? "none" : JSON.stringify(value)]);
  } catch {
    return [];
  }
}

function Reads({ id, onReading }: { id: string; onReading: (reading: Reading) => void }) {
  const job = useQuery<AskedJob>({
    queryKey: ["/api/replicas/jobs", id],
    refetchInterval: (query) => (query.state.data === undefined || OPEN_STATES.has(query.state.data.state) ? 1_500 : false),
  });
  const over = job.data !== undefined && !OPEN_STATES.has(job.data.state);
  const reading = over ? job.data?.result?.reading : undefined;
  useEffect(() => { if (reading) onReading(reading); }, [reading]); // eslint-disable-line react-hooks/exhaustive-deps
  if (reading) return <p role="status" className="text-sm text-foreground" data-testid="ai-line">A model has read the words as well. What it read is marked in the table above.</p>;
  return (
    <Panel title="The model reads the words" testId="ai-reads">
      <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-foreground">
        {job.data && <Word>{job.data.state}</Word>}
        <StepNow step={job.data?.step} />
        {over ? `Nothing was taken from it${job.data?.why ? `: ${job.data.why}` : ""}. The answers of the rules stand.` : job.isError ? `Where it stands could not be read: ${errorMessage(job.error)}` : "The answers of the rules stand until it is done."}
      </div>
      {!over && <div className="mt-3"><StopReplica id={id} name="the model's reading" /></div>}
    </Panel>
  );
}

export default function AiSeat({ asked, onReading }: { asked: Talk["asked"]; onReading: (reading: Reading) => void }) {
  const { held } = useLatest<Seat>("seat", () => seatFor(asked, null));
  const [shown, setShown] = useState(false);
  const send = useMutation({ mutationFn: (what: WouldSend) => sendToSeat(asked, what) });
  const line = (words: string) => <p className="text-sm text-foreground" data-testid="ai-line">{words}</p>;

  if (send.data) return <Reads id={send.data.id} onReading={onReading} />;
  if (held === null) return line(`${RULES} Asking whether a model is connected.`);
  if (held.data === undefined) {
    return line(held.error instanceof ApiError && held.error.status === 409
      ? `${RULES} A model is set and cannot be asked: ${refusalWords(held.error)}.`
      : `${RULES} Whether a model is connected could not be asked: ${errorMessage(held.error)}`);
  }
  if (held.data.seat === "empty") return line(`${RULES} No AI takes part.`);

  const what = held.data.would_send;
  if (!shown) {
    return (
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {line(`${RULES} A model is connected, and nothing was sent to it.`)}
        <Button variant="outline" onClick={() => setShown(true)} data-testid="button-show-sending">Let the model read them too</Button>
      </div>
    );
  }
  const fact = (name: string, value: string) => <div key={name} className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[180px_minmax(0,1fr)]"><dt className="text-muted-foreground">{name}</dt><dd className="min-w-0 break-words text-foreground">{value}</dd></div>;
  return (
    <Panel title="This would go out" about="Read it for names that must not leave. Nothing was sent yet." testId="would-send">
      <p className="text-xl font-semibold text-foreground" data-testid="most-it-costs">At most {what.most_usd} US dollars</p>
      <p className="mt-1 text-sm text-muted-foreground">Spent or set aside for this copy: {what.spent_usd.copy} of {what.limits_usd.copy} US dollars.{what.spent_usd.month !== undefined && ` In this month: ${what.spent_usd.month} of ${what.limits_usd.month}.`}</p>
      <dl className="mt-4 space-y-2 text-sm">
        {fact("To", `${what.to}, the model ${what.request.model}`)}
        {contentOf(what.request).map(([name, value]) => fact(name === "text" ? "Your words" : name.charAt(0).toUpperCase() + name.slice(1), value))}
        {fact("Rules for the model", what.request.system)}
      </dl>
      <details className="mt-4 text-sm"><summary className="cursor-pointer text-primary">The whole request, as it would go</summary>
        <pre tabIndex={0} aria-label="The whole request" className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground">{JSON.stringify(what.request, null, 1)}</pre>
      </details>
      {send.isError && <p role="alert" className="mt-4 text-sm text-sev-high">Not known to have gone out: {errorMessage(send.error)}</p>}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button disabled={send.isPending} onClick={() => send.mutate(what)} data-testid="button-send">{send.isPending ? "Sending" : "Yes, send exactly this"}</Button>
        <Button variant="outline" onClick={() => setShown(false)}>Do not send it</Button>
      </div>
    </Panel>
  );
}
