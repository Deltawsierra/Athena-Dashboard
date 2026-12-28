/**
 * The AI routes somebody asked for (athena-engine engine/defender/ai_watch.py), at four stages kept apart:
 * asked for, answered, answered by a model, did something. Each stage is only what its own record shows.
 * A stage without a record reads "not known", with why, and never zero. Read only.
 */
import { useQuery } from "@tanstack/react-query";
import { Route as RouteIcon } from "lucide-react";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { CARD, NOTE, Say, WARN, counted } from "@/components/records/parts";
import { Chip, Section, dayWords } from "@/components/authority/parts";
import { CannotTell, EngineRead } from "./parts";

const STAGES = [["asked_for", "Asked for"], ["answered", "Answered"], ["answered_by_model", "Answered by a model"], ["did_something", "Did something"]] as const;

function Stage({ name, label, stage }: { name: string; label: string; stage: Doc | null }) {
  const state = text(stage?.state), count = whole(stage?.count), undone = whole(stage?.not_completed);
  const says = state === "recorded" ? (count === null ? "recorded, how often was not said" : counted(count, "time")) : state === "none_recorded" ? "none in what was read" : "not known";
  return (
    <div className="min-w-0 rounded-md border border-border/50 p-2" data-testid="stage" data-stage={name} data-state={state ?? ""}>
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={`text-[14px] font-semibold ${says === "not known" ? "text-amber-400" : "text-foreground"}`}>{says}</p>
      {text(stage?.because) !== null && <p className={NOTE}>{sentence(text(stage?.because)!)}</p>}
      {undone !== null && undone > 0 && <p className={NOTE}>{undone} more did not complete.</p>}
    </div>
  );
}

export function RoutesView({ answer }: { answer: Doc }) {
  const routes = list(answer.routes).map(obj), logs = whole(answer.logs_read);
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold text-foreground" data-testid="routes-count">
        {routes.length === 0 ? (logs === 0 ? "Not known: the engine has read no log yet." : "No AI route is on record in what was read.") : `${counted(routes.length, "AI route")} on record.`}
      </p>
      <p className={NOTE}>{logs === null ? "How many logs were read was not said." : `Logs read: ${logs}.`} {whole(answer.watched) !== null && `Each request in them is compared with ${whole(answer.watched)} paths that AI services answer on.`}</p>
      {text(answer.not_compared_because) !== null && <p className={WARN}>Requests are not compared now: {text(answer.not_compared_because)}</p>}
      <ul className="space-y-3">
        {routes.map((one, i) => {
          const stages = obj(one?.stages), first = text(one?.first_seen), last = text(one?.last_seen);
          return (
            <li key={text(one?.path) ?? i} className={CARD} data-testid="ai-route">
              <div className="flex flex-wrap items-center gap-2"><code className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{text(one?.path) ?? "a path that could not be read"}</code>{one?.ours === true && <Chip tone="neutral">stated as your own</Chip>}{text(one?.kind) !== null && <span className={NOTE}>{text(one?.kind)!.replace(/_/g, " ")}</span>}</div>
              <p className={NOTE}>{first === null ? "No log that was read holds a request for it." : <>First seen {dayWords(first)}, last seen {last === null ? "on a day that was not said" : dayWords(last)}</>}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">{STAGES.map(([name, label]) => <Stage key={name} name={name} label={label} stage={obj(stages?.[name])} />)}</div>
            </li>
          );
        })}
      </ul>
      <CannotTell value={answer.cannot_tell} />
    </div>
  );
}

export default function AiRoutes() {
  const query = useQuery<unknown>({ queryKey: ["/api/engine/ai-routes"], retry: false });
  return <Section title="AI routes" icon={<RouteIcon className="h-4 w-4 text-primary" />} testId="routes-section"><p className={NOTE}>A request alone says little. The four stages are kept apart: that a path was asked for does not say that a model answered, or did anything.</p><EngineRead query={query} what="which AI routes were asked for">{(answer) => <RoutesView answer={answer} />}</EngineRead></Section>;
}
