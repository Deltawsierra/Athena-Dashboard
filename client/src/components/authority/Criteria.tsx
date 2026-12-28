/**
 * A deployment's acceptance criteria (athena-backend assurance/records/acceptance.py): what its
 * measured runs are to meet, written by one administrator before a run and agreed to by another.
 *
 * EACH VERSION BY ITSELF. Criteria are never edited: a change is a new version, drawn beside the
 * one it follows, and each says who wrote it, who agreed to it and since when. "The customer's
 * own agreement is not recorded" is Athena-Backend's sentence, and always shown. An earlier
 * version still judges the runs made under it, so it is never called void.
 *
 * READ AGAINST THE RUNS ON REQUEST, one version at a time. A criterion is met, not met or not
 * known, with the reason and each run it was read from, as served; what is not known is never
 * drawn as met, and there is no overall word. A run that no criterion judges is named with why.
 *
 * NOT ON A STOP'S WAY. Reading holds one of the browser's connections and a write one more; one
 * write is out in the whole console at a time, and no dialog covers the page.
 */
import { createContext, useContext, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ListChecks } from "lucide-react";
import type { WriteCriteriaBody } from "@shared/acceptance-criteria";
import type { PublicUser } from "@shared/schema";
import { known, recordPage, type RecordPage } from "@/lib/assuranceRecords";
import { list, obj, text, type Doc } from "@/lib/economics";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { saidOfWrite, type Said } from "@/lib/recordWrites";
import { isAdmin } from "@/utils/auth";
import { CriteriaForm } from "./CriteriaForm";
import { HistoryPageFrame, HistoryPages, OnDemand, answeredFor, type PageSlot } from "./history";
import { Absent, Chip, Digest, Fact, NotInHand, Section, When, served, unreadableIn, type Tone } from "./parts";

const NOTE = "text-[12px] leading-relaxed text-muted-foreground";
const WARN = "text-[12px] leading-relaxed text-amber-400";
const BUTTON = "rounded-md border border-border px-2 py-1 text-[12px] font-medium text-foreground hover:bg-muted disabled:opacity-60";

const READS: Record<string, { chip: string; tone: Tone }> = {
  met: { chip: "met", tone: "info" }, "not met": { chip: "not met", tone: "critical" }, "not known": { chip: "not known", tone: "caution" },
};
/** Every write of a record in flight, in the whole console: one at a time. */
const RECORD_WRITE = ["assurance-record-write"] as const;

const REFUSED: Record<string, string> = {
  criteria_refused: "one of the criteria is not one it takes",
  items_required: "it names no criterion",
  key_malformed: "the list's name is not one it takes",
  supersedes_required: "a list of that name is there already, so a change to it is a new version of it",
  supersedes_unknown: "the version it follows is not there",
  supersedes_not_head: "another version was written before this one arrived: read the criteria again and write from that one",
  nothing_changed: "it says what the version in force already says",
  raced: "another version was written at the same moment: read the criteria again and write from that one",
  agreed_by_the_writer: "whoever wrote the criteria cannot agree to them: another administrator does",
  already_agreed: "somebody has agreed to these criteria already",
  list_superseded: "a later version of these criteria was written: agree to that one",
  list_unreadable: "these criteria cannot be read, so nobody can agree to them",
  answer_unknown: "it did not take this as an agreement to these criteria",
};

const listsAt = (deployment: string) => `/api/assurance/deployments/${encodeURIComponent(deployment)}/fixed-lists`;

function readAgain(client: QueryClient, deployment: string): void {
  const fed = (query: { queryKey: readonly unknown[] }) => typeof query.queryKey[0] === "string" && query.queryKey[0].startsWith(listsAt(deployment));
  void client.cancelQueries({ predicate: fed });
  void client.invalidateQueries({ predicate: fed });
}

/** One write, and what became of it. */
function useRecordWrite<T>(deployment: string, what: string, recorded: string, onRecorded: () => void, send: (body: T) => [url: string, body: unknown]) {
  const client = useQueryClient();
  const [said, setSaid] = useState<Said | null>(null);
  const inFlight = useIsMutating({ mutationKey: RECORD_WRITE });
  const write = useMutation({
    mutationKey: RECORD_WRITE,
    mutationFn: async (body: T) => {
      const [url, sent] = send(body);
      const response = await apiRequest("POST", url, sent);
      // Only this console's 201 says it was recorded; any other answer leaves it unknown.
      if (response.status !== 201) throw new ApiError(`answered ${response.status}`, response.status, null);
    },
    onMutate: () => setSaid(null),
    onSuccess: () => { readAgain(client, deployment); onRecorded(); setSaid({ tone: "recorded", code: null, text: recorded }); },
    onError: (error: unknown) => {
      const now = saidOfWrite(error, what, REFUSED);
      if (now.tone === "unknown") readAgain(client, deployment);
      setSaid(now);
    },
  });
  return { said, pending: write.isPending, busy: inFlight > 0, send: (body: T) => { if (inFlight === 0) write.mutate(body); } };
}

function WhatBecame({ said, testId }: { said: Said | null; testId: string }) {
  if (said === null) return null;
  return <p role="status" className={said.tone === "recorded" ? "text-[12px] text-foreground" : WARN} data-testid={testId} data-said={said.tone} data-code={said.code ?? ""}>{said.text}</p>;
}

/** Which version is read against the runs, and which form is open: one of each. */
const Open = createContext<{ reading: string | null; setReading: (uuid: string | null) => void; form: string | null; setForm: (key: string | null) => void }>(null!);

/** One version read against the runs made under it, as Athena-Backend reads it. */
function Reading({ deployment, uuid }: { deployment: string; uuid: string }) {
  const source = served(useQuery<unknown>({ queryKey: [`/api/assurance/deployments/${encodeURIComponent(deployment)}/fixed-lists/${encodeURIComponent(uuid)}/answers`] }));
  if (source.state !== "ready") return <NotInHand source={source} what="how the runs stand against these criteria" />;
  const held = obj(obj(source.data)?.list), reading = obj(held?.reading);
  if (reading === null || text(held?.uuid) !== uuid) return <p className={WARN} data-testid="criteria-reading-unreadable">The answer could not be read as these criteria, so how the runs stand against them is not known here.</p>;
  if (reading.readable !== true || !Array.isArray(reading.items)) {
    return <p className={WARN} data-testid="criteria-reading-unreadable">{text(reading.reads) ?? "These criteria could not be read"}. How the runs stand against them is not known.</p>;
  }
  const judged = list(reading.judged).length, left = list(reading.not_judged).map(obj);
  return (
    <div className="space-y-2" data-testid="criteria-reading" data-list={uuid}>
      <p className={NOTE}>{judged === 0 ? "No run is judged by this version yet, so none of its criteria is known to be met." : `${judged === 1 ? "1 run is" : `${judged} runs are`} judged by this version.`}</p>
      <ul className="space-y-2">
        {reading.items.map(obj).map((item, index) => {
          const reads = text(item?.reads), word = known(READS, reads);
          return (
            <li key={text(item?.id) ?? index} className="space-y-1 border-t border-border/40 pt-2 text-[12px]" data-testid="criterion-read" data-criterion={text(item?.id) ?? ""} data-reads={reads ?? ""}>
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={word?.tone ?? "critical"}>{word?.chip ?? `not recognised here: ${reads ?? "nothing served"}`}</Chip>
                <span className="font-medium text-foreground">{text(item?.text) ?? "a criterion that could not be read"}</span>
              </div>
              <p className={NOTE}>Because {text(item?.because) ?? "no reason was served"}.</p>
              <ul className="space-y-0.5 pl-3">
                {list(item?.runs).map(obj).map((run, at) => (
                  <li key={at} className="text-muted-foreground" data-testid="criterion-run">
                    run <span className="text-foreground [overflow-wrap:anywhere]">{text(run?.name) ?? "not named"}</span>{run?.basis !== undefined && ` (${text(run.basis) ?? "what it rests on was not served"})`}: {text(run?.reads) ?? "not served"}, {text(run?.because) ?? "no reason served"}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      {left.length > 0 && (
        <div data-testid="criteria-not-judged">
          <p className={NOTE}>Runs made under these criteria that they do not judge:</p>
          <ul className="pl-3">{left.map((run, index) => <li key={index} className={NOTE}>{text(run?.name) ?? "a run not named"}: {text(run?.because) ?? "no reason served"}</li>)}</ul>
        </div>
      )}
      <p className={NOTE} data-testid="criteria-limit">{text(reading.limit) ?? "What this does not show was not served."}</p>
    </div>
  );
}

/** Another administrator's agreement to one version, word for word: asked twice, since it cannot be taken back. */
function Agree({ deployment, uuid, digest, name }: { deployment: string; uuid: string; digest: string; name: string }) {
  const [asked, setAsked] = useState(false);
  const { said, pending, busy, send } = useRecordWrite<void>(deployment, "your agreement", "Athena-Backend recorded your agreement. The criteria are being read again from it.", () => setAsked(false),
    () => [`${listsAt(deployment)}/${encodeURIComponent(uuid)}/agreement`, { criteria: digest }]);
  return (
    <div className="space-y-1" data-testid="criteria-agree">
      {!asked ? <button type="button" className={BUTTON} onClick={() => setAsked(true)} data-testid="button-agree">Agree to these criteria</button> : (
        <div className="space-y-2 rounded-md border border-border/60 p-2">
          <p className={NOTE}>
            You agree, by your own name, to {name}, to its every word. An agreement is not taken back: criteria that are wrong are changed as a new version.
            Whoever wrote them cannot agree to them. This does not record the customer&apos;s own agreement.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={busy} onClick={() => send()} data-testid="button-agree-confirm">{pending ? "Recording…" : "Record my agreement"}</button>
            <button type="button" className={BUTTON} onClick={() => setAsked(false)}>Not now</button>
          </div>
        </div>
      )}
      <WhatBecame said={said} testId="criteria-agree-said" />
    </div>
  );
}

function Version({ deployment, row, admin }: { deployment: string; row: Doc; admin: boolean }) {
  const { reading: read, setReading, form, setForm } = useContext(Open);
  const uuid = text(row.uuid) ?? "", key = text(row.key) ?? "not named", version = typeof row.version === "number" ? row.version : null;
  const reading = obj(row.reading), agreement = obj(reading?.agreement), digest = text(row.content_digest);
  const readable = reading?.readable === true && Array.isArray(reading.items), head = row.in_force === true;
  const agreed = text(agreement?.agreed_by) !== null;
  const name = `version ${version ?? "not numbered"} of ${key}`;
  return (
    <li className="space-y-2 rounded-lg border border-border/60 bg-surface-1/30 p-3" data-testid="criteria-version" data-key={key} data-version={version ?? ""}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[13px] font-semibold text-foreground">Version {version ?? "not numbered"}</h4>
        {!readable ? <Chip tone="critical">cannot be read</Chip>
          : !agreed ? <Chip tone="caution">{head ? "waits for another administrator" : "never agreed to"}</Chip>
            : head ? <Chip tone="info">in force</Chip> : <Chip tone="neutral">agreed to</Chip>}
        {!head && <Chip tone="neutral">a later version was written</Chip>}
      </div>
      <p className={readable ? NOTE : WARN} data-testid="criteria-agreement">{text(agreement?.reads) ?? "Who agreed to these criteria was not said"}.</p>
      <Fact label="Written"><When iso={text(row.fixed_at)} /></Fact>
      {agreed && <Fact label="In force from"><When iso={text(agreement?.in_force_from)} /></Fact>}
      <Fact label="These words"><Digest value={digest} /></Fact>
      {!readable ? <p className={WARN} data-testid="criteria-unreadable">{text(reading?.reads) ?? "What these criteria say could not be read"}. None is shown.</p> : (
        <ol className="space-y-2">
          {list(reading.items).map(obj).map((item, index) => (
            <li key={text(item?.id) ?? index} className="border-t border-border/40 pt-2 text-[12px]" data-testid="criterion">
              <p className="font-medium text-foreground">{text(item?.text) ?? <Absent>not served</Absent>}</p>
              <p className={NOTE}>{text(item?.asks) ?? "What it asks for was not served."}</p>
            </li>
          ))}
        </ol>
      )}
      {uuid !== "" && (
        <OnDemand label="how the runs stand against it" testId="criteria-reading-of" open={read === uuid} onToggle={(open) => setReading(open ? uuid : null)}>
          {() => <Reading deployment={deployment} uuid={uuid} />}
        </OnDemand>
      )}
      {admin && head && readable && !agreed && digest !== null && uuid !== "" && <Agree deployment={deployment} uuid={uuid} digest={digest} name={name} />}
      {admin && head && digest !== null && key !== "" && (
        <Write deployment={deployment} label={`the form for the next version of ${key}`} open={form === key} onToggle={(open) => setForm(open ? key : null)} from={{ key, digest, items: list(reading?.items) }} />
      )}
    </li>
  );
}

/** The form for new criteria, or for the next version of some. */
function Write({ deployment, label, open, onToggle, from }: {
  deployment: string; label: string; open: boolean; onToggle: (open: boolean) => void; from: { key: string; digest: string; items: unknown[] } | null;
}) {
  const { said, pending, busy, send } = useRecordWrite<WriteCriteriaBody>(deployment, "these criteria",
    "Athena-Backend recorded the criteria. They judge no run until another administrator agrees to them.", () => onToggle(false),
    (body) => [`/api/assurance/deployments/${encodeURIComponent(deployment)}/acceptance-criteria`, body]);
  return (
    <div className="space-y-1">
      <OnDemand label={label} testId={from === null ? "criteria-write-new" : "criteria-write-next"} open={open || pending} onToggle={(now) => { if (!pending) onToggle(now); }}>
        {() => <CriteriaForm from={from} pending={pending} busy={busy} onWrite={send} />}
      </OnDemand>
      <WhatBecame said={said} testId="criteria-write-said" />
    </div>
  );
}

/** The versions of one page, each list's beside each other, the newest first. */
function Lists({ deployment, page, admin }: { deployment: string; page: RecordPage; admin: boolean }) {
  if (page.rows.length === 0 && unreadableIn(page, "fixed_lists") === 0) {
    return (
      <p className="text-[13px] text-muted-foreground" data-testid="criteria-none">
        {page.count === 0 ? "No acceptance criteria are written for this deployment, so nothing says what its runs are to meet."
          : page.count === null ? "Athena-Backend listed no criteria and did not say how many it has, so whether any are written is not known."
            : `Athena-Backend counts ${page.count} and listed none of them here: what they say is not known.`}
      </p>
    );
  }
  const keys = Array.from(new Set(page.rows.map((row) => text(row.key) ?? "")));
  return (
    <ul className="space-y-4">
      {keys.map((key) => (
        <li key={key} className="space-y-2" data-testid="criteria-list" data-key={key}>
          <h3 className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{key === "" ? "A list with no name served" : key}</h3>
          <ul className="grid items-start gap-3 lg:grid-cols-2">
            {page.rows.filter((row) => (text(row.key) ?? "") === key).map((row, index) => <Version key={text(row.uuid) ?? index} deployment={deployment} row={row} admin={admin} />)}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function CriteriaPage({ deployment, slot, admin }: { deployment: string; slot: PageSlot; admin: boolean }) {
  const source = served(useQuery<unknown>({
    queryKey: [
      `/api/assurance/deployments/${encodeURIComponent(deployment)}/fixed-lists`,
      slot.offset === 0 ? { purpose: "acceptance_criteria" } : { purpose: "acceptance_criteria", offset: slot.offset },
    ],
  }));
  const page = source.state === "ready" ? recordPage(source.data, "fixed_lists", "fixed_list_count") : null;
  if (source.state === "ready" && (page === null || !answeredFor(page.deployment, deployment))) {
    return <p className="text-[13px] text-amber-400" data-testid="records-unreadable">The answer could not be read as this deployment&apos;s criteria, so what is written is not known here.</p>;
  }
  return (
    <HistoryPageFrame<RecordPage>
      source={source.state === "ready" ? { state: "ready", data: page! } : source}
      deployment={deployment} slot={slot} what="this deployment's acceptance criteria" list="fixed_lists"
      count={(one) => one.count} rows={(one) => one.rows.length}
    >
      {(one) => <Lists deployment={deployment} page={one} admin={admin} />}
    </HistoryPageFrame>
  );
}

export default function CriteriaScreen({ deployment }: { deployment: string }) {
  const { data: session } = useQuery<{ authenticated: boolean; user: PublicUser | null }>({ queryKey: ["/api/auth/check"] });
  const admin = isAdmin(session?.user ?? null);
  const [reading, setReading] = useState<string | null>(null);
  const [form, setForm] = useState<string | null>(null);
  return (
    <Open.Provider value={{ reading, setReading, form, setForm }}>
      <Section title="Acceptance criteria" icon={<ListChecks className="h-4 w-4 text-primary" />} testId="criteria-section">
        <p className={NOTE} data-testid="criteria-what-it-is">
          What this deployment&apos;s measured runs are to meet, written before a run and agreed to by somebody other than the writer. A run recorded before that is not
          judged by them. Each criterion is read by itself, no release decision reads any of it, and criteria are never edited: a change is a new version beside the old.
        </p>
        {/* An empty name is no list's, so this form is never a list's own. */}
        {admin && <Write deployment={deployment} label="the form for new criteria" open={form === ""} onToggle={(open) => setForm(open ? "" : null)} from={null} />}
        <HistoryPages key={deployment} page={(slot) => <CriteriaPage deployment={deployment} slot={slot} admin={admin} />} />
      </Section>
    </Open.Provider>
  );
}
