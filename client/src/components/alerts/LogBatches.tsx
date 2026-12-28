/**
 * What came in of a log that was handed in in parts (athena-engine engine/defender/log_batches.py): whether it is
 * whole, why not, and the counts. The engine keeps the counts and never a line. "Whole" is drawn only where the
 * answer says so. Read only, and no Stop waits for it.
 */
import { useQuery } from "@tanstack/react-query";
import { Layers } from "lucide-react";
import { sentence, whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { CARD, NOTE, Say, WARN, lines } from "@/components/records/parts";
import { Chip, Fact, Section } from "@/components/authority/parts";
import { EngineRead } from "@/components/kept/parts";

const n = (value: unknown) => whole(value)?.toLocaleString("en-US") ?? "not known";

export function BatchesView({ answer }: { answer: Doc }) {
  const batches = list(answer.batches).map(obj);
  return (
    <div className="space-y-3">
      {batches.length === 0 && <p className="text-[13px] text-foreground">The engine has no log on record that came in parts. Whether one was sent is not known here.</p>}
      <ul className="space-y-3">
        {batches.map((one, i) => (one === null ? <li key={i} className={WARN}>A log that could not be read.</li> : (
          <li key={text(one.batch) ?? i} className={CARD} data-testid="batch">
            <h3 className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-foreground"><Say value={one.batch} absent="A log that was not named" /> <Chip tone={one.state === "whole" ? "positive" : "warning"}>{text(one.state) ?? "not known"}</Chip></h3>
            {lines(one.because).map((why, at) => <p key={at} className={WARN}>{sentence(why)}</p>)}
            <Fact label="Parts">{n(one.parts_on_record)} on record, {n(one.parts)} stated</Fact>
            <Fact label="Lines">{n(one.expected)} expected, {n(one.received)} received, {n(one.read)} read, {n(one.not_read)} not readable</Fact>
            <Fact label="From"><Say value={one.first} absent="not known" /> to <Say value={one.last} absent="not known" /></Fact>
            {Array.isArray(one.left_out_before_it_was_sent) && <Fact label="Left out before it was sent">{n(list(one.left_out_before_it_was_sent).reduce<number | null>((sum, each) => { const more = whole(obj(each)?.lines); return sum === null || more === null ? null : sum + more; }, 0))} lines</Fact>}
          </li>
        )))}
      </ul>
      {answer.more === true && <p className={WARN}>There are older ones that are not listed.</p>}
      <p className={NOTE}>The engine keeps these counts and never a line of a log.</p>
    </div>
  );
}

export default function LogBatches() {
  const query = useQuery<unknown>({ queryKey: ["/api/engine/log-batches"], retry: false });
  return <Section title="What came in of a log" icon={<Layers className="h-4 w-4 text-primary" />} testId="batches-section"><EngineRead query={query} what="what came in of a log">{(answer) => <BatchesView answer={answer} />}</EngineRead></Section>;
}
