/**
 * Until when each kind of record about a deployment arrived (athena-backend
 * assurance/watched.py): gate decisions, sign-ins, scans, and the engines asking for their
 * commands, each with the last one's instant, as served.
 *
 * IT JUDGES NOTHING, and neither does the backend. A quiet week and a collector that died
 * look the same, so an old instant is shown as old and is not called a gap, and nothing is
 * drawn as good. "Never arrived" and "cannot be told" are two things and have two words.
 * A person's own entry moves no row and is counted apart.
 *
 * The engines come first: a stop sent through Athena-Backend reaches an engine only when it
 * asks. READ, NEVER ACTED ON: it polls nothing, and no Stop is on it or waits for it.
 */
import { useQuery } from "@tanstack/react-query";
import { Radio } from "lucide-react";
import { SamplePanelLabel } from "@/sample";
import { obj, text, type Doc } from "@/lib/economics";
import { notKeptYet } from "@/lib/exposure";
import { known, recordPage, sentence, whole, type RecordPage } from "@/lib/assuranceRecords";
import { spanWords } from "@/lib/timeWords";
import { Absent, Chip, Count, Fact, NotInHand, NotServed, Section, UnreadableRows, When, served, type Tone } from "./parts";

const KINDS = "kinds";
/** A row's standing, in words. None is a verdict. */
const STANDING: Record<string, { chip: string; tone: Tone }> = {
  arrived: { chip: "has arrived", tone: "info" },
  never_arrived: { chip: "none ever arrived", tone: "caution" },
  cannot_be_told: { chip: "cannot be told", tone: "warning" },
};
const NOTE = "text-[12px] leading-relaxed text-muted-foreground";

function Standing({ row }: { row: Doc }) {
  const word = text(row.standing), is = known(STANDING, word);
  return <Chip tone={is?.tone ?? "neutral"} testId="standing">{is?.chip ?? (word === null ? "its standing was not said" : `not recognised here: ${word}`)}</Chip>;
}

/** An instant, and how long before the answer was read that was, by the backend's one clock. */
function Since({ iso, read }: { iso: string | null; read: string | null }) {
  const before = Date.parse(read ?? "") - Date.parse(iso ?? "");
  // One that cannot be read, or that lies after the reading, stands as served and is counted from nothing.
  return <><When iso={iso} absent="none" />{before >= 0 && <span className="text-muted-foreground"> ({spanWords(before)} before this was read)</span>}</>;
}

/** Whether the engines still ask for their commands: what a stop sent through Athena-Backend depends on. */
function Engines({ page }: { page: RecordPage }) {
  const row = obj(page.doc.engine_listens), read = text(page.doc.read_at);
  if (row === null) {
    return <NotServed testId="engines-left-out">Whether the engines still ask Athena-Backend for their commands is {text(page.doc.engine_listens_left_out) ?? "not served"}.</NotServed>;
  }
  const why = text(row.why), note = text(row.note);
  return (
    <div className="space-y-1 rounded-md border border-border/60 p-3" data-testid="engine-listens">
      <div className="flex flex-wrap items-baseline gap-2 text-[13px]">
        <span className="font-medium text-foreground">{sentence(text(row.says) ?? "engines asking for their commands").replace(/\.$/, "")}</span>
        <Standing row={row} />
      </div>
      {row.standing === "arrived" && (
        <>
          <Fact label="Engines that ever asked"><Count value={whole(row.engines)} /></Fact>
          <Fact label="The last to ask"><Since iso={text(row.last_asked_at)} read={read} /></Fact>
          <Fact label="Silent the longest, since"><Since iso={text(row.longest_silent_since)} read={read} /></Fact>
        </>
      )}
      {why !== null && why !== "" && <p className="text-[12px] text-amber-400" data-testid="why">{sentence(why)}</p>}
      {note !== null && <p className={NOTE}>{note}</p>}
      <p className={NOTE}>This is about every engine that asks Athena-Backend, not about this deployment alone.</p>
    </div>
  );
}

function Kind({ row, read }: { row: Doc; read: string | null }) {
  const why = text(row.why);
  return (
    <li className="space-y-1 border-t border-border/40 pt-2" data-testid="kind" data-kind={text(row.kind) ?? ""}>
      <div className="flex flex-wrap items-baseline gap-2 text-[13px]">
        <span className="font-medium text-foreground">{sentence(text(row.says) ?? text(row.kind) ?? "a kind that was not named").replace(/\.$/, "")}</span>
        <Standing row={row} />
      </div>
      {row.standing === "arrived" && (
        <div className="grid gap-x-4 md:grid-cols-2">
          <Fact label="The last one arrived"><Since iso={text(row.last_arrived_at)} read={read} /></Fact>
          <Fact label="It is about"><When iso={text(row.last_about)} absent="no instant named" /></Fact>
          <Fact label="Records"><Count value={whole(row.records)} /></Fact>
        </div>
      )}
      {why !== null && why !== "" && <p className="text-[12px] text-amber-400" data-testid="why">{sentence(why)}</p>}
    </li>
  );
}

function WatchedView({ page }: { page: RecordPage }) {
  const { doc } = page, read = text(doc.read_at), typed = whole(doc.typed_outcomes);
  return (
    <div className="space-y-3">
      <p className={NOTE}>Read <When iso={read} />, by Athena-Backend&apos;s clock.</p>
      <Engines page={page} />
      <p className="text-[13px] text-foreground" data-testid="nobody-said">
        {doc.expected === null ? sentence(text(doc.expected_note) ?? "nobody has written down which kinds have to arrive")
          : "Athena-Backend serves a list of what has to arrive, which this version of the console does not read: whether a kind is late is not said here."}
      </p>
      <UnreadableRows from={page} list={KINDS} label="kinds of record" />
      <ul className="space-y-2">{page.rows.map((row, i) => <Kind key={text(row.kind) ?? i} row={row} read={read} />)}</ul>
      {text(doc.note) !== null && <p className={NOTE} data-testid="quiet">{text(doc.note)}</p>}
      <p className={NOTE} data-testid="typed">
        {typed === null ? <Absent>How many outcomes a person entered by hand could not be read.</Absent>
          : <>{typed} entered by hand: {text(doc.typed_outcomes_note) ?? "these move no row above"}.</>}
      </p>
    </div>
  );
}

const NOT_ONE = "The answer could not be read as a list of kinds, so until when anything arrived is not known here.";

/** The sample of this screen: an answer drawn in place of a read, by the same code. */
export function WatchedSampleScreen({ answer }: { answer: unknown }) {
  return (
    <Section title="What still arrives" icon={<Radio className="h-4 w-4 text-primary" />} testId="watched-section">
      <SamplePanelLabel />
      <WatchedView page={recordPage(answer, KINDS, "")!} />
    </Section>
  );
}

export default function WatchedScreen({ deployment }: { deployment: string }) {
  const query = useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/watched`] });
  const source = served(query);
  const page = source.state === "ready" ? recordPage(source.data, KINDS, "") : null;
  return (
    <Section title="What still arrives" icon={<Radio className="h-4 w-4 text-primary" />} testId="watched-section">
      {notKeptYet(query.error) ? <p className={NOTE} data-testid="not-kept-yet">Not known: this Athena-Backend does not say yet until when each kind of record arrived. A newer version does.</p>
        : source.state !== "ready" ? <NotInHand source={source} what="until when each kind of record arrived" />
        : page === null ? <p className="text-[13px] text-amber-400" data-testid="records-unreadable">{NOT_ONE}</p>
          : page.deployment !== deployment ? <p className="text-[13px] text-amber-400" data-testid="other-deployment">The answer is about another deployment, so it is not shown.</p>
            : <WatchedView page={page} />}
    </Section>
  );
}
