/**
 * How each answer to a question about a handed-in record is shown (components/asked/Question.tsx). The words of the
 * engine are printed as served. The first sentence is made from its counts: a count that did not come reads "not
 * known", and nothing here is called safe, only "nothing on record against it".
 */
import { Fact, Moment, type Tone } from "@/components/authority/parts";
import { NOTE, Say, lines } from "@/components/records/parts";
import { whole } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { Card, HEADING, Looked, Points, Steps, Verdict, countsOf, many, n, names, sentence } from "./Question";

const GRID = "grid gap-2 md:grid-cols-2";
const one = (value: unknown): string[] => (text(value) === null ? [] : [text(value)!]);
/** A count that has to be there for a sentence to say "none". */
const none = (value: unknown): boolean => whole(value) === 0;
const word = (value: unknown, absent = "not named"): string => text(value) ?? absent;
const at = (iso: unknown) => <Moment iso={text(iso)} absent="a time that is not known" />;

/** When somebody last looked, and who: the engine gives both, or null where nobody is on record. */
function looked(value: unknown) {
  if (value === null) return "never, on this record";
  const last = obj(value);
  return last === null ? at(value) : <>{at(last.at)}{text(last.by) === null ? "" : `, by ${text(last.by)}`}</>;
}
const MAY: Record<string, string> = {
  can_prepare: "can prepare", can_execute: "can carry out", can_assume: "can act as", can_administer: "can administer", can_delegate: "can hand on", can_replenish: "can renew", depends_on: "depends on",
};
export function AuthorityView({ made }: { made: Doc }) {
  const rows = list(made.lines).map(obj), first = rows.filter((row) => row?.first === true);
  return (
    <>
      <Verdict tone={none(made.shown_first) ? "neutral" : "warning"}>{none(made.shown_first) ? `None of the ${many(made.links, "access right")} you sent needs a look first.` : `${n(made.shown_first)} of ${many(made.links, "access right")} need a look first.`}</Verdict>
      <Looked at={[`${many(made.links, "access right")} on the record`, ...countsOf(made.counts)]} not={one(made.cannot_tell)} />
      <Steps none="No access right on this record needs a look first." steps={first.map((row) => ({
        who: text(row?.owner), what: <>Look at {word(row?.who)}, which {MAY[word(row?.may)] ?? word(row?.may)} {word(row?.on)}.</>, because: lines(row?.reads).join("; "),
      }))} />
      <ul className={GRID}>{rows.map((row, i) => (
        <Card key={i} title={<>{word(row?.who)} {MAY[word(row?.may)] ?? word(row?.may)} {word(row?.on)}</>} chip={row?.first === true ? "look first" : null} tone="warning" testId="authority-line">
          <Fact label="Reads"><span className="text-foreground">{names(row?.reads) || "nothing on record against it"}</span></Fact>
          <Fact label="Answers for it"><Say value={row?.owner} absent="nobody" /></Fact>
          <Fact label="Last looked at">{looked(row?.last_looked_at)}</Fact>
        </Card>
      ))}</ul>
    </>
  );
}

const ENDED: Record<string, [string, Tone]> = {
  "the access ended with the contract": ["No access on this record outlived its contract.", "positive"], "the access outlived the contract": ["Yes: access outlived the contract.", "critical"],
  "a contract still runs": ["A contract still runs, so its access is not over yet.", "neutral"], "not known": ["Whether access outlived a contract is not known.", "warning"],
};
export function SupplierView({ made }: { made: Doc }) {
  const after = obj(made.after_the_end), things = list(after?.things).map(obj), said = ENDED[word(after?.verdict, "not known")] ?? ENDED["not known"];
  const open = things.filter((thing) => !["shown not to work", "a contract still runs"].includes(word(thing?.reads)));
  if (after === null) return <><Verdict tone="neutral">No contract was sent, so whether access outlived one is not known.</Verdict><Points title="What it reaches, by this record" items={list(made.reaches).map(obj).map((thing) => word(thing?.label ?? thing?.thing))} /></>;
  return (
    <>
      <Verdict tone={said[1]}>{word(made.supplier, "The supplier")}: {said[0]}</Verdict>
      <Looked at={[`${things.length} keys and accounts of ${word(made.supplier, "the supplier")}`, ...countsOf(after.counts)]} not={["what stands on no record that was sent", ...things.filter((thing) => thing?.last_try === null).map((thing) => `${word(thing?.label ?? thing?.thing)} was not tried`)]} />
      <Steps none="No access on this record is left to end." steps={open.map((thing) => ({
        who: names(thing?.answers_for_it) || null, because: text(thing?.reads),
        what: <>End the access of {word(thing?.label ?? thing?.thing)}, then try it again and write down that it fails.</>,
      }))} />
      <ul className={GRID}>{things.map((thing, i) => {
        const tried = obj(thing?.last_try);
        return (
          <Card key={i} title={word(thing?.label ?? thing?.thing)} chip={text(thing?.reads)} tone={thing?.reads === "works after the end" ? "critical" : thing?.reads === "shown not to work" ? "positive" : "warning"} testId="supplier-thing">
            <Fact label="Given for">{names(thing?.contracts) || "no contract on record"}</Fact>
            <Fact label="Days since the end">{n(thing?.days_since_the_end)}</Fact>
            <Fact label="Last tried">{tried === null ? "never, on this record" : <>{at(tried.at)}, {tried.worked === true ? "it worked" : tried.worked === false ? "it failed" : "what came of it is not known"}</>}</Fact>
          </Card>
        );
      })}</ul>
    </>
  );
}

const OPEN: Record<string, Tone> = { "still open": "critical", "not known": "warning", "taken back": "positive" };
export function StillOpenView({ made }: { made: Doc }) {
  const counts = obj(made.counts), things = list(made.things).map(obj);
  const label = new Map(things.map((thing) => [text(thing?.thing), word(thing?.label ?? thing?.thing)]));
  return (
    <>
      <Verdict tone={made.closed === true ? "positive" : whole(counts?.["still open"]) === 0 ? "warning" : "critical"}>
        {made.closed === true ? "Nothing on this record is still open: each was tried, and each fails." : `Not closed: ${n(counts?.["still open"])} still open, ${n(counts?.["not known"])} not known, ${n(counts?.["taken back"])} taken back.`}
      </Verdict>
      {text(made.where_harm_is_done_now) !== null && <p className={NOTE}>{text(made.where_harm_is_done_now)}</p>}
      <Looked at={[`${things.length} things that ${word(made.taken_over, "the account")} could reach, by this record`, text(made.since) === null ? "since when is not known" : `since ${word(made.since).slice(0, 16).replace("T", " ")} UTC`]} not={[...lines(made.not_closed_because), ...one(made.cannot_tell)]} />
      <Steps none="No step is left on this record." steps={list(made.order).map(obj).map((step) => ({
        who: text(step?.who), what: <>{word(step?.do).replace(/^./, (first) => first.toUpperCase())}: {label.get(text(step?.thing)) ?? word(step?.thing)}{text(step?.how) === null ? "" : `, ${text(step?.how)}`}.</>, because: text(step?.because),
      }))} />
      <ul className={GRID}>{things.map((thing, i) => (
        <Card key={i} title={word(thing?.label ?? thing?.thing)} chip={text(thing?.reads) ?? "not known"} tone={OPEN[word(thing?.reads)] ?? "warning"} testId="open-thing">
          <p className={NOTE}>{sentence(word(thing?.because, "why was not said"))}</p>
          <Fact label="Reached by">{lines(thing?.path).join(" → ") || "not known"}</Fact>
          {list(thing?.tried).map(obj).map((tried, k) => <Fact key={k} label="Tried">{at(tried?.at)}{text(tried?.system) === null ? "" : ` on ${text(tried?.system)}`}: {word(tried?.result, "not known")}</Fact>)}
        </Card>
      ))}</ul>
      <Points title="Goes on only with an approval" items={lines(made.only_with_an_approval)} />
    </>
  );
}

const LOADED: Record<string, Tone> = { "look at it": "critical", "not known": "warning", "nothing on record against it": "neutral" };
export function LoadedView({ made }: { made: Doc }) {
  const counts = obj(made.counts), parts = list(made.parts).map(obj), look = counts?.["look at it"], unknown = counts?.["not known"];
  return (
    <>
      <Verdict tone={none(look) ? (none(unknown) ? "neutral" : "warning") : "critical"}>
        {parts.length === 0 ? "No part that was loaded is on this record. That does not show that nothing was loaded." : none(look) && none(unknown) ? `${many(parts.length, "loaded part")} on this record, and nothing on record against any of them.` : `Of ${many(parts.length, "loaded part")}, ${n(look)} to look at and ${n(unknown)} not known.`}
      </Verdict>
      <p className={NOTE}><Say value={made.signed_is_not_harmless} absent="Signed says who put a name to a file, not that it is harmless." /> <Say value={made.after_is_not_because} absent="" /></p>
      <Looked at={list(made.programs).map(obj).map((program) => `${word(program?.id)}: ${word(program?.signature, "signature not known")}, ${many(program?.parts, "part")} on this record, started by ${word(program?.started_by, "somebody not known")}`)} not={[...lines(made.not_known), ...one(made.cannot_tell)]} />
      <Steps none="No part on this record has to be looked at." steps={list(made.steps).map(obj).map((step) => ({ who: text(step?.who), what: <>{word(step?.path)}: {lines(step?.do).join("; then ")}.</> }))} />
      <ul className={GRID}>{parts.map((part, i) => {
        const did = obj(part?.did_after);
        return (
          <Card key={i} title={word(part?.path)} chip={text(part?.reads) ?? "not known"} tone={LOADED[word(part?.reads)] ?? "warning"} testId="loaded-part">
            <Fact label="Loaded by"><Say value={part?.program} />, {at(part?.loaded_at)}</Fact>
            <Fact label="Signature"><Say value={part?.signature} absent="not known" /></Fact>
            <Fact label="File"><Say value={part?.file} absent="not known" /></Fact>
            <Fact label="Folder"><Say value={part?.folder} absent="not known" /></Fact>
            <Points title="Because" items={lines(part?.because)} />
            <Points title="Not known" items={lines(part?.not_known)} />
            <Points title="What the program did after it" items={list(did?.records).map(obj).map((row) => `${word(row?.did)} ${word(row?.what)}, ${word(row?.record)}`)} none={did?.known === true ? "Nothing on this record." : "Not known."} />
          </Card>
        );
      })}</ul>
    </>
  );
}

const HOLDS: Record<string, Tone> = { "does not hold": "critical", "not looked at": "warning", "not known": "warning", "looked at only": "warning", holds: "positive" };
const SESSION: Record<string, string> = { new: "a new session", existing: "a session that was there", none: "no session" };
/** One side of a difference: an address family, a session, or a region by its name. */
const side = (value: unknown): string => ({ ipv4: "IPv4", ipv6: "IPv6", ...SESSION }[word(value)] ?? word(value));
const way = (line: Doc | null) => [text(line?.family) === "ipv6" ? "IPv6" : text(line?.family) === "ipv4" ? "IPv4" : "address family not said", SESSION[word(line?.session)] ?? "session not said", text(line?.region) ?? ""].filter((part) => part !== "").join(", ");
export function ProtectionView({ made }: { made: Doc }) {
  const counts = obj(made.counts) ?? {}, all = Object.values(counts).reduce<number | null>((sum, count) => (sum === null || whole(count) === null ? null : sum + whole(count)!), 0), holds = whole(counts.holds);
  const routes = list(made.routes).map(obj), open = routes.flatMap((route) => list(route?.lines).map(obj).filter((line) => line?.reads !== "holds").map((line) => ({ route, line })));
  return (
    <>
      <Verdict tone={!none(counts["does not hold"]) ? "critical" : all !== null && all > 0 && holds === all ? "positive" : "warning"}>
        {all === null || holds === null ? "On how many ways in it works is not known." : all === 0 ? "No way in is on this record, so whether it works is not known." : !none(counts["does not hold"]) ? `No: it does not work on ${n(counts["does not hold"])} of ${many(all, "way")} in.`
          : holds === all ? `It was verified on each of the ${many(all, "way")} in on this record, and it worked.` : `Not known for all: it was verified on ${holds} of ${many(all, "way")} in.`}
      </Verdict>
      <Points title="Where one way in differs from another" testId="protection-differs" items={list(made.differs).map(obj).map((gap) => `${word(gap?.route)}: it works for ${side(gap?.holds_for)}, and for ${side(gap?.and_for)} it reads “${word(gap?.it_reads, "not known")}”`)} />
      <Looked at={countsOf(counts)} not={[...lines(made.not_known), ...lines(made.looks_at_no_route), ...one(made.cannot_tell)]} />
      <Steps none="Each way in on this record was verified." steps={[...open.filter(({ line }) => line?.reads === "does not hold"), ...open.filter(({ line }) => line?.reads !== "does not hold")].map(({ route, line }) => ({
        who: text(line?.verified_by), because: text(line?.because), what: line?.reads === "does not hold" ? <>Close {word(route?.route)} over {way(line)}, then try it again.</> : <>Try {word(route?.route)} over {way(line)}.</>,
      }))} />
      {routes.map((route, i) => (
        <section key={i} className="space-y-2">
          <h4 className={HEADING}>{word(route?.route)}: {word(route?.control, "the protection was not named")}</h4>
          <ul className={GRID}>{list(route?.lines).map(obj).map((line, k) => (
            <Card key={k} title={way(line)} chip={text(line?.reads) ?? "not known"} tone={HOLDS[word(line?.reads)] ?? "warning"} testId="protection-line">
              <p className={NOTE}>{sentence(word(line?.because, "why was not said"))}</p>
              {list(line?.let_past_by_the_platform).length > 0 && <Fact label="Let past before it">{names(line?.let_past_by_the_platform)}</Fact>}
            </Card>
          ))}</ul>
        </section>
      ))}
    </>
  );
}

const DOES: Record<string, string> = {
  blocks: "blocks", asks_for_a_token: "asks for a token", sends_elsewhere: "sends elsewhere", only_counts: "only counts", adds_to_a_score: "adds to a score", lets_past: "lets past", by_its_own_rules: "by its own rules", off: "off", not_known: "not known",
};
export function FirewallView({ made }: { made: Doc }) {
  const each = obj(made.each_request), counts = obj(each?.counts), got = obj(made.requests);
  return (
    <>
      <Verdict tone={each === null ? "neutral" : none(counts?.["not stopped"]) ? "neutral" : "warning"}>{each === null ? "No request of its log is in the export, so what was stopped is not known." : `Of the requests in its log: ${n(counts?.stopped)} stopped, ${n(counts?.["not stopped"])} not stopped, ${n(counts?.["not known"])} not known.`}</Verdict>
      <Looked at={[`${many(got?.received, "line")} of its log came, ${n(got?.not_read)} could not be read, ${n(got?.of_another_policy)} of another policy`, ...lines(made.says)]} not={lines(made.not_known)} />
      <ul className={GRID}>{list(made.rules).map(obj).map((rule, i) => <Card key={i} title={word(rule?.name)} chip={DOES[word(rule?.does, "not_known")] ?? "not known"} tone={rule?.does === "blocks" ? "positive" : "warning"} testId="firewall-rule">{text(rule?.never_asked_because_of) !== null && <Fact label="Never asked because of"><Say value={rule?.never_asked_because_of} /></Fact>}{list(rule?.goes_past_it).length > 0 && <Fact label="Some requests go past it by">{names(rule?.goes_past_it)}</Fact>}</Card>)}</ul>
      <Points title="Each request" items={list(each?.requests).map(obj).map((row) => `${word(row?.request)}: ${word(row?.reads, "not known")}, ${word(row?.because, "why was not said")}`)} />
      {whole(each?.left_out) !== null && whole(each?.left_out)! > 0 && <p className={NOTE}>{many(each?.left_out, "more request")} not listed here.</p>}
    </>
  );
}

export function FleetView({ made }: { made: Doc }) {
  const parts = list(made.parts).map(obj), others = list(made.not_on_the_list).map(obj);
  return (
    <>
      <Verdict tone={whole(made.expected) !== null && made.expected === made.as_expected && others.length === 0 ? "neutral" : "warning"}>{n(made.as_expected)} of {many(made.expected, "part")} of {word(made.fleet, "the fleet")} report as expected.</Verdict>
      <Looked at={countsOf(made.counts)} not={[...others.map((part) => `${word(part?.part)} reports and is on no list`), ...(none(made.reports_dated_ahead) ? [] : [`${many(made.reports_dated_ahead, "report")} dated ahead`]), ...one(made.cannot_tell)]} />
      <Steps none="Every part on the list reports as expected." steps={parts.filter((part) => lines(part?.reads).some((reads) => reads !== "as expected")).map((part) => ({ who: text(part?.owner), what: <>Look at {word(part?.part)}.</>, because: names(part?.reads) }))} />
    </>
  );
}

export function DecoysView({ made }: { made: Doc }) {
  const log = obj(made.log);
  return (
    <>
      <Verdict tone={none(made.alerts_in_all) ? "neutral" : "warning"}>{none(made.alerts_in_all) ? "No touch of a decoy is on this record, but for those that were expected." : `${many(made.alerts_in_all, "touch", "touches")} nobody expected, ${n(made.more_than_a_request)} of them more than a request.`}</Verdict>
      <Looked at={[`${n(log?.read)} of ${many(log?.lines, "log line")} read`, `${many(made.events, "event")} handed in`, `${many(made.expected_touches, "expected touch", "expected touches")}`]} not={[...one(made.addresses), ...one(made.cannot_tell)]} />
      <Points title="Each touch, the strongest first" items={list(made.alerts).map(obj).map((alert) => `${word(alert?.decoy)}: ${word(alert?.shows)}, ${word(alert?.at, "time not known").slice(0, 16).replace("T", " ")} UTC, from ${word(alert?.address, "an address not known")} (${word(alert?.record)})`)} />
      <Steps none="Nothing has to be done by this record." steps={none(made.alerts_in_all) ? [] : [{ who: null, what: "Find out who sent each request: an address does not prove it." }, { who: null, what: "If the decoy's content went out, look at what else the same account or address reached." }]} />
    </>
  );
}

export function TimelineView({ made }: { made: Doc }) {
  return (
    <>
      <Verdict tone="neutral">{many(made.in_the_time_asked_for, "event")} of {word(made.made_from, "the export")}, in order. This is {word(made.counts_as, "what the tool said")}.</Verdict>
      <Looked at={[`${many(made.read, "line")} read by ${word(made.tool, "a tool")}`]} not={[`${many(made.not_read, "line")} could not be read`, `${many(made.without_a_zone, "line")} had a time without a zone`, ...one(made.cannot_tell)]} />
      <ol className="space-y-1 border-l-2 border-border pl-3" data-testid="timeline-events">{list(made.events).map(obj).map((event, i) => <li key={i} className="text-[13px] text-foreground [overflow-wrap:anywhere]">{at(event?.at)}: {word(event?.said)} <span className="text-muted-foreground">({word(event?.time_of, "kind of time not known")}, {word(event?.place)})</span></li>)}</ol>
    </>
  );
}
