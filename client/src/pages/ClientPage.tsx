/**
 * One client: its sites, its testing window, and what Athena-Backend authorizes beside what is
 * recorded here. Sites are added here and taken out here.
 *
 * WHAT IT READS: two requests, once each, when the page opens and after a press on it: what this
 * dashboard holds (GET /api/clients/:id/sites-and-runs) and the client's engagement as
 * Athena-Backend holds it. No timer and no retry, so a stop always finds a free connection.
 *
 * GIVING authority (a site added, a window opened or lengthened, the sites named at Athena-Backend)
 * is refused by the server while the kill switch is engaged, and when Athena-Backend cannot be asked.
 * TAKING IT AWAY (a site taken out, the window closed) is a stop. Before the press the page says
 * which runs end and which entry of the scope still covers the host; what it read goes with the
 * press, so the server waits for no read of its own. Its button is never disabled, and a failure is said.
 *
 * WHAT IT DOES NOT DO: it does not check that the customer gave written permission, and says so.
 */
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";

import AuthorityOutcome, { RunStop, runName, runWords, type Outcome } from "@/components/clients/AuthorityOutcome";
import GlassCard from "@/components/GlassCard";
import { StatusPill } from "@/components/mythos/atoms";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useChangesClients } from "@/hooks/use-changes-clients";
import { errorMessage } from "@/lib/loaded";
import { ApiError, apiRequest, queryClient } from "@/lib/queryClient";
import { dayWords, momentWords } from "@/lib/timeWords";
import {
  coveredBy, hostOf, runsLosing, sameEntry, windowProblem, type AuthorityTaken, type ClientRun, type ClientSite, type ClientSitesAndRuns,
} from "@shared/client-authority";

/** GET /api/clients/:id/backend-engagement, as far as this page reads it. */
interface EngagementRead {
  backendEngagementId: number | null;
  engagement: { id: number; name: string; status: string; scopeHosts: string[]; testingWindowStart: string | null; testingWindowEnd: string | null } | null;
}

const linkClass = "font-medium text-primary underline underline-offset-2";
const small = "text-[12px] text-muted-foreground";
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** A `<input type="date">` value, in the reader's own zone. */
const dateValue = (at: string | null) => {
  const day = at === null ? new Date(NaN) : new Date(at);
  return Number.isNaN(day.getTime()) ? "" : `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};
const isOpen = (start: string | null, end: string | null, now = Date.now()) =>
  start !== null && end !== null && Date.parse(start) <= now && now <= Date.parse(end);
const windowWords = (start: string | null, end: string | null) =>
  start === null || end === null ? "No testing window is set." : `${dayWords(start)} to ${dayWords(end)}, ${isOpen(start, end) ? "open now" : Date.parse(start) > Date.now() ? "not begun yet" : "over"}.`;

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block min-w-0 text-[13px]">
      <span className="mb-1 block font-medium text-foreground">{label}</span>
      {children}
      {hint}
    </label>
  );
}
const Refused = ({ error, testId }: { error: unknown; testId: string }) =>
  error ? <p role="alert" className="mt-2 break-words text-[13px] text-sev-high" data-testid={testId}>{errorMessage(error)}</p> : null;

/** Which runs end, before the press. */
function RunsThatEnd({ runs, starting, none }: { runs: ClientRun[] | null; starting: number; none: string }) {
  return (
    <div data-testid="runs-that-end">
      {runs === null ? (
        <p>Which scans and retests end is not known: this server has not read its recorded scans since it started. Athena-Backend stops the scans it knows.</p>
      ) : runs.length === 0 ? <p>{none}</p> : (
        <>
          <p className="font-medium text-foreground">{runs.length === 1 ? "This run ends. It is sent its Stop:" : `These ${runs.length} runs end. Each is sent its Stop:`}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {runs.map((run) => <li key={`${run.kind}-${run.runId ?? run.testId}`} className="break-words">{run.kind === "retest" ? "Retest" : "Scan"} of {runName(run)}</li>)}
          </ul>
        </>
      )}
      {starting > 0 && <p className="mt-1">{count(starting, "retest")} of this client {starting === 1 ? "is" : "are"} just being started, and no Stop can name {starting === 1 ? "it" : "them"} yet. Look at the Stops page after this.</p>}
    </div>
  );
}

/** A question before a stop: what it does, and one button that does it. */
function Question({ open, title, children, act, onAct, testId }: { open: string; title: string; children: ReactNode; act: string; onAct: () => void; testId: string }) {
  const pressed = useRef(false);
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" data-testid={testId}>{open}</Button>
      </AlertDialogTrigger>
      {/* After the press the focus goes to what came of it (AuthorityOutcome), and not back to a button that may be gone. */}
      <AlertDialogContent
        className="max-h-[90vh] overflow-y-auto"
        onCloseAutoFocus={(event) => { if (pressed.current) event.preventDefault(); pressed.current = false; }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-left text-[13px]" data-testid={`${testId}-question`}>{children}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={() => { onAct(); pressed.current = true; }} className={buttonVariants({ variant: "removes" })} data-testid={`${testId}-confirm`}>{act}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** What the press of an act that takes authority away came to, from its answer or its failure. */
function outcomeOf(answer: AuthorityTaken | null, failure: unknown, what: string, done: string): Outcome {
  const body = answer ?? (failure instanceof ApiError && Array.isArray(failure.body?.hosts) ? (failure.body as unknown as AuthorityTaken) : null);
  if (answer === null) {
    const heard = failure instanceof ApiError;
    return {
      title: heard ? `${what}: not done` : `${what}: not known`, bad: true,
      words: [heard ? errorMessage(failure) : `No answer came (${errorMessage(failure)}), so whether it was done is not known. Press it again, or stop each run on the Stops page.`],
      ...(body ? { taken: body } : {}),
    };
  }
  const still = answer.hosts.flatMap((host) => coveredBy(host, answer.scopeLeft ?? []));
  return {
    title: done, taken: answer, bad: !answer.recordedHere || still.length > 0,
    words: [
      answer.taken === null ? "This client has no engagement at Athena-Backend, so there was nothing to end there."
        : answer.hosts.length === 0 ? "Athena-Backend authorizes no test of this client any more."
          : still.length > 0 ? `It stays authorized at Athena-Backend: the entry ${still.join(", ")} covers it too. Take that out as well to end it.`
            : answer.scopeLeft === null ? "Athena-Backend took it. The scope it holds now could not be read from its answer: read this page again to see it."
              : "Athena-Backend no longer authorizes any test of it under this client.",
      ...(answer.recordedHere ? [] : ["This dashboard could not confirm in time that its own record changed too. Read this page again: if it is still listed, press it again."]),
    ],
  };
}

const ReadsOnly = ({ children }: { children: ReactNode }) => <p className="mt-3 text-[13px] text-muted-foreground" data-testid="text-role-changes-no-clients">{children}</p>;

function Page({ id }: { id: string }) {
  const mayChange = useChangesClients();
  const here = useQuery<ClientSitesAndRuns>({ queryKey: [`/api/clients/${id}/sites-and-runs`], staleTime: 0, gcTime: 0 });
  const there = useQuery<EngagementRead>({ queryKey: [`/api/clients/${id}/backend-engagement`], staleTime: 0, gcTime: 0 });
  const [outcome, setOutcome] = useState<(Outcome & { n: number }) | null>(null);
  const [site, setSite] = useState({ name: "", url: "", environment: "production" });
  const [dates, setDates] = useState<{ start: string; end: string } | null>(null);

  const again = () => {
    void queryClient.invalidateQueries({ queryKey: [`/api/clients/${id}/sites-and-runs`] });
    void queryClient.invalidateQueries({ queryKey: [`/api/clients/${id}/backend-engagement`] });
    void queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/sites"] });
  };
  const say = (one: Outcome) => setOutcome((before) => ({ ...one, n: (before?.n ?? 0) + 1 }));

  const addSite = useMutation({
    mutationFn: async (body: typeof site) => (await apiRequest("POST", "/api/sites", { clientId: id, ...body })).json(),
    onSuccess: () => {
      say({ title: `${site.name} was added`, words: ["It cannot be tested by that alone: see what else is needed, below."] });
      setSite({ name: "", url: "", environment: "production" });
      again();
    },
  });
  const authorize = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/clients/${id}/backend-engagement`, {})).json(),
    onSuccess: () => {
      say({ title: "Athena-Backend now names this client's sites", words: ["A scan of them can start while the testing window is open."] });
      again();
    },
  });
  const setWindow = useMutation({
    mutationFn: async (body: { start: string; end: string }) =>
      (await (await apiRequest("POST", `/api/clients/${id}/testing-window`, body)).json()) as { ended: { detail: string } | null },
    onSuccess: (answer, body) => {
      say({ title: "The testing window is set", words: [windowWords(body.start, body.end), ...(answer.ended ? [`Athena-Backend said: ${answer.ended.detail}`] : [])] });
      setDates(null);
      again();
    },
  });

  if (here.data === undefined) {
    return (
      <GlassCard hover={false}>
        {here.isError ? (
          <>
            <p role="alert" className="text-[13px]">This client could not be read: {errorMessage(here.error)}</p>
            <p className="mt-2 text-[13px]">What may be running can be stopped on the <Link href="/stops" className={linkClass}>Stops page</Link>.</p>
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={again}>Read it again</Button>
          </>
        ) : <p className={small}>Reading this client…</p>}
      </GlassCard>
    );
  }
  const { client, runs, starting } = here.data;
  // A host the answer does not name is one that could not be read, as null says.
  const sites = here.data.sites.map((one) => ({ ...one, host: one.host ?? null }));
  const engagementId = client.backendEngagementId;
  const engagement = there.data?.engagement ?? null;
  /** Null: not known, or not read yet. */
  const scope = engagementId === null ? [] : engagement?.scopeHosts ?? null;
  const scopeUnread = there.isError ? `Not known: ${errorMessage(there.error)}` : "Asking Athena-Backend…";
  const unnamed = scope === null ? [] : sites.filter((one) => one.host !== null && coveredBy(one.host, scope).length === 0);
  const extras = (scope ?? []).filter((entry) => !sites.some((one) => one.host !== null && sameEntry(one.host, entry)));
  const [start, end] = engagement ? [engagement.testingWindowStart, engagement.testingWindowEnd] : [client.testingWindowStart, client.testingWindowEnd];

  // SAFETY: a stop. It is sent at once, with what this page read, and no press of it waits for another.
  const takeAway = (path: string, body: object, what: string, done: string) => {
    const answered = apiRequest("POST", path, { backendEngagementId: engagementId, ...body });
    say({ title: `${what}: asked`, words: ["No answer yet. Each run below still has its own Stop."] });
    answered.then((response) => response.json() as Promise<AuthorityTaken>)
      .then((answer) => say(outcomeOf(answer, null, what, done)), (cause: unknown) => say(outcomeOf(null, cause, what, done)))
      .finally(again);
  };
  const takeOut = (host: string, siteIds: string[]) =>
    takeAway(`/api/clients/${id}/backend-engagement/withdraw-hosts`, { hosts: [host], siteIds, scope }, `Taking out ${host}`, `${host} was taken out`);
  /** A site whose host another site names, or that names none: only its record goes. */
  const dropRecord = (one: ClientSite) => {
    apiRequest("DELETE", `/api/sites/${one.id}`).then((response) => response.json() as Promise<AuthorityTaken>)
      .then((answer) => say(answer.hosts.length > 0 || !answer.recordedHere ? outcomeOf(answer, null, `Taking off ${one.name}`, `${one.name} was taken out`)
        : { title: `${one.name} was taken off this client`, words: ["Nothing was changed at Athena-Backend."] }), (cause: unknown) => say(outcomeOf(null, cause, `Taking off ${one.name}`, "")))
      .finally(again);
  };

  /** The question before `host` leaves the scope: which entries still cover it, which runs end, which other sites lose it. */
  const about = (host: string, but: string | null) => {
    const left = (scope ?? []).filter((entry) => !sameEntry(entry, host));
    const still = coveredBy(host, left);
    const losing = sites.filter((one) => one.id !== but && one.host !== null && coveredBy(one.host, [host]).length > 0 && coveredBy(one.host, left).length === 0);
    return (
      <>
        <p>Athena-Backend stops authorizing any test of <strong className="break-words text-foreground">{host}</strong> under this client.</p>
        {scope === null ? (
          <p data-testid="text-still-covered">Whether another entry of the scope still covers this host is not known: what Athena-Backend holds could not be read. This is sent all the same.</p>
        ) : still.length > 0 ? (
          <p className="rounded-lg border border-sev-medium/60 p-2 text-foreground" data-testid="text-still-covered">
            <strong>{host} stays authorized.</strong> The entry {still.join(", ")} covers it too, and what runs on it goes on. To end that, take {still.length === 1 ? "that entry" : "those entries"} out as well.
          </p>
        ) : engagementId !== null && <p data-testid="text-still-covered">No other entry of the scope covers it.</p>}
        {losing.length > 0 && <p>These sites were authorized by the same entry, and lose it too: {losing.map((one) => one.name).join(", ")}.</p>}
        <RunsThatEnd runs={runs === null ? null : runsLosing(runs, [host], scope)} starting={starting} none="No scan or retest recorded here is running that this ends." />
        <p>Reports and findings stay. Adding the site again does not start a stopped run again.</p>
      </>
    );
  };

  const typedHost = hostOf(site.url);
  const form = dates ?? { start: dateValue(start), end: dateValue(end) };
  const from = new Date(`${form.start}T00:00:00`), to = new Date(`${form.end}T23:59:59`);
  const problem = form.start === "" || form.end === "" ? null : windowProblem(from, to);
  const leavesNow = problem === null && form.start !== "" && form.end !== "" && from.getTime() > Date.now();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="page-title break-words">{client.name}</h1>
        <p className="mt-1 break-words text-sm text-muted-foreground">{client.company} · {client.email}{client.phone ? ` · ${client.phone}` : ""}</p>
        <p className={`mt-1 flex flex-wrap items-center gap-2 ${small}`}>
          As read at {new Date(here.dataUpdatedAt).toLocaleTimeString(undefined, { timeZoneName: "short" })}.
          <button type="button" className={linkClass} onClick={again} data-testid="button-read-again">Read again</button>
        </p>
        {here.isError && <p role="alert" className="mt-1 text-[13px]">It could not be read again ({errorMessage(here.error)}): this is as last read.</p>}
      </div>

      {outcome && <AuthorityOutcome key={outcome.n} outcome={outcome} />}

      <GlassCard hover={false}>
        <h2 className="text-lg font-semibold">Before a site can be tested</h2>
        <ul className="mt-2 space-y-2 text-[13px]" data-testid="what-is-needed">
          <li>
            <strong>The customer&apos;s written permission.</strong> This page does not check that you have it. Keep the signed copy under{" "}
            <Link href="/documents" className={linkClass}>Documents</Link>.
          </li>
          <li>
            <strong>An open testing window.</strong>{" "}
            {engagementId !== null && engagement === null ? `At Athena-Backend: ${scopeUnread}` : windowWords(start, end)}
          </li>
        </ul>
        <p className="mt-2 text-[13px]">Adding a site here gives neither of them.</p>
        <div className="mt-2 text-[13px]" data-testid="text-engagement">
          {engagementId === null ? "This client has no engagement at Athena-Backend yet, so nothing of it is authorized. Its first scan makes one."
            : engagement === null ? `Engagement ${engagementId} at Athena-Backend. ${scopeUnread}`
              : <span className="flex flex-wrap items-center gap-2">Engagement {engagement.id} at Athena-Backend <StatusPill tone={engagement.status === "running" ? "progress" : "neutral"}>{engagement.status}</StatusPill>
                {engagement.status !== "running" && "Only a running engagement authorizes testing."}</span>}
        </div>
      </GlassCard>

      <GlassCard hover={false}>
        <h2 className="text-lg font-semibold">Sites</h2>
        {sites.length === 0 && <p className={`mt-1 ${small}`}>No site is recorded for this client.</p>}
        <ul className="mt-2 space-y-2">
          {sites.map((one) => {
            const covering = one.host === null || scope === null ? [] : coveredBy(one.host, scope);
            const same = one.host === null ? [] : sites.filter((other) => other.id !== one.id && other.host === one.host);
            const running = (runs ?? []).filter((run) => run.target !== null && one.host !== null && hostOf(run.target) === one.host).length;
            return (
              <li key={one.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/60 p-3 text-[13px]" data-testid={`site-${one.id}`}>
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium text-foreground">{one.name} <span className="font-normal text-muted-foreground">· {one.environment}</span></p>
                  <p className="break-all text-muted-foreground">{one.url}</p>
                  <p className="mt-1" data-testid={`text-site-authority-${one.id}`}>
                    {one.host === null ? "No host can be read from this address, so it can never be authorized."
                      : engagementId === null ? `Recorded here. ${one.host} is not authorized yet.`
                        : scope === null ? `At Athena-Backend: ${scopeUnread}`
                          : covering.length === 0 ? `Recorded here. ${one.host} is not in the scope at Athena-Backend.`
                            : covering.some((entry) => sameEntry(entry, one.host!)) ? `${one.host} is in the scope at Athena-Backend.`
                              : `${one.host} is covered at Athena-Backend by the entry ${covering.join(", ")}.`}
                    {running > 0 && ` ${count(running, "run")} on it now.`}
                  </p>
                </div>
                {one.host === null || same.length > 0 ? (
                  <Question open="Take out" title={`Take ${one.name} off this client?`} act="Take it off" onAct={() => dropRecord(one)} testId={`button-take-out-${one.id}`}>
                    <p>{one.host === null ? "No host can be read from its address, so nothing was authorized for it."
                      : `${one.host} stays authorized: the site ${same.map((other) => other.name).join(", ")} has the same host. Nothing that runs on it ends.`}</p>
                  </Question>
                ) : (
                  <Question open="Take out" title={`Take ${one.host} out?`} act="Take it out" onAct={() => takeOut(one.host!, [one.id])} testId={`button-take-out-${one.id}`}>
                    {about(one.host, one.id)}
                  </Question>
                )}
              </li>
            );
          })}
        </ul>

        {extras.length > 0 && (
          <div className="mt-4" data-testid="authorized-not-recorded">
            <h3 className="text-[14px] font-semibold">In the scope at Athena-Backend, with no site here</h3>
            <p className={small}>Each of these goes on being authorized until it is taken out.</p>
            <ul className="mt-2 space-y-2">
              {extras.map((entry) => (
                <li key={entry} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sev-medium/60 p-3 text-[13px]">
                  <span className="min-w-0 break-all font-medium text-foreground">{entry}</span>
                  <Question open="Take out" title={`Take ${entry} out?`} act="Take it out" onAct={() => takeOut(entry, [])} testId={`button-take-out-entry-${entry}`}>{about(entry, null)}</Question>
                </li>
              ))}
            </ul>
          </div>
        )}

        {unnamed.length > 0 && (
          <div className="mt-4 text-[13px]" data-testid="recorded-not-authorized">
            <p>{unnamed.map((one) => one.host).join(", ")} {unnamed.length === 1 ? "is" : "are"} recorded here and not authorized at Athena-Backend. The next scan of this client adds {unnamed.length === 1 ? "it" : "them"} by itself, or do it now, if you have the customer&apos;s written permission.{" "}
              {engagementId === null && (client.testingWindowEnd === null ? "With no testing window set, that opens one of 90 days from today." : `The testing window recorded here goes with it: ${windowWords(client.testingWindowStart, client.testingWindowEnd)}`)}</p>
            {mayChange && (
              <Button type="button" size="sm" className="mt-2" disabled={authorize.isPending} onClick={() => authorize.mutate()} data-testid="button-authorize-sites">
                {authorize.isPending ? "Asking Athena-Backend…" : engagementId === null ? "Make the engagement at Athena-Backend" : "Add to the scope at Athena-Backend"}
              </Button>
            )}
            <Refused error={authorize.error} testId="text-authorize-refused" />
          </div>
        )}

        {!mayChange && <ReadsOnly>Administrators and operators add sites. You can take one out.</ReadsOnly>}
        {mayChange && <form
          className="mt-5 border-t border-border/50 pt-4"
          onSubmit={(event: FormEvent) => { event.preventDefault(); if (typedHost !== null && !addSite.isPending) addSite.mutate(site); }}
          data-testid="form-add-site"
        >
          <h3 className="text-[14px] font-semibold">Add a site</h3>
          <div className="mt-2 grid gap-3 md:grid-cols-[1fr_1.6fr_0.8fr]">
            <Field label="Name"><Input required maxLength={200} value={site.name} onChange={(e) => setSite({ ...site, name: e.target.value })} data-testid="input-site-name" /></Field>
            <Field label="Address">
              <Input required maxLength={2048} inputMode="url" autoComplete="off" placeholder="https://www.example.com" value={site.url} onChange={(e) => setSite({ ...site, url: e.target.value })} aria-describedby="site-host" data-testid="input-site-url" />
            </Field>
            <Field label="Environment">
              <select value={site.environment} onChange={(e) => setSite({ ...site, environment: e.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-3 text-[13px] text-foreground">
                <option value="production">Production</option><option value="staging">Staging</option><option value="development">Development</option>
              </select>
            </Field>
          </div>
          <p id="site-host" aria-live="polite" className="mt-2 break-words text-[13px]" data-testid="text-site-host">
            {site.url.trim() === "" ? "Tests are authorized by host. The host in the address is shown here before anything is sent."
              : typedHost === null ? "No host can be read from this address."
                : <>The host is <strong className="break-all">{typedHost}</strong>. {engagementId === null
                  ? "It is recorded here only: Athena-Backend authorizes nothing until this client's first scan."
                  : `Athena-Backend is asked to name it in engagement ${engagementId}, which covers every address under ${typedHost} too.`}</>}
          </p>
          <Button type="submit" size="sm" className="mt-3" disabled={typedHost === null || addSite.isPending} data-testid="button-add-site">{addSite.isPending ? "Adding…" : "Add the site"}</Button>
          <Refused error={addSite.error} testId="text-add-site-refused" />
        </form>}
      </GlassCard>

      <GlassCard hover={false}>
        <h2 className="text-lg font-semibold">Testing window</h2>
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-[13px] sm:grid-cols-[auto_1fr]" data-testid="text-window">
          <dt className="text-muted-foreground">Recorded here</dt><dd>{windowWords(client.testingWindowStart, client.testingWindowEnd)}</dd>
          <dt className="text-muted-foreground">At Athena-Backend, which decides</dt>
          <dd>{engagementId === null ? "No engagement yet." : engagement === null ? scopeUnread : windowWords(engagement.testingWindowStart, engagement.testingWindowEnd)}</dd>
        </dl>
        <form
          className="mt-3"
          onSubmit={(event: FormEvent) => { event.preventDefault(); if (problem === null && form.start !== "" && form.end !== "" && !setWindow.isPending) setWindow.mutate({ start: from.toISOString(), end: to.toISOString() }); }}
          data-testid="form-window"
        >
          {!mayChange && <ReadsOnly>Administrators and operators set the window. You can close it.</ReadsOnly>}
          <div className={mayChange ? "grid gap-3 sm:grid-cols-2 md:max-w-lg" : "hidden"}>
            <Field label="First day"><Input type="date" className="dark:[color-scheme:dark]" required value={form.start} onChange={(e) => setDates({ ...form, start: e.target.value })} data-testid="input-window-start" /></Field>
            <Field label="Last day"><Input type="date" className="dark:[color-scheme:dark]" required value={form.end} onChange={(e) => setDates({ ...form, end: e.target.value })} data-testid="input-window-end" /></Field>
          </div>
          {problem !== null && dates !== null && <p role="alert" className="mt-2 text-[13px]" data-testid="text-window-problem">{problem}</p>}
          {leavesNow && (
            <div className="mt-2 space-y-1 text-[13px]">
              <p>This window has not begun, so testing now ends until {dayWords(from)}.</p>
              <RunsThatEnd runs={runs} starting={starting} none="No scan or retest recorded here is running." />
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" className={mayChange ? undefined : "hidden"} disabled={!mayChange || setWindow.isPending || problem !== null || form.start === "" || form.end === ""} data-testid="button-set-window">{setWindow.isPending ? "Asking Athena-Backend…" : "Set the window"}</Button>
            <Question
              open="Close the window now" title="Close the testing window now?" act="Close it now" testId="button-close-window"
              onAct={() => takeAway(`/api/clients/${id}/testing-window/close`, {}, "Closing the testing window", "The testing window is closed")}
            >
              <p>Every site of this client stops being authorized, until somebody sets a new window. The sites stay on record.</p>
              <RunsThatEnd runs={runs} starting={starting} none="No scan or retest of this client is recorded here as running." />
            </Question>
          </div>
          <Refused error={setWindow.error} testId="text-window-refused" />
        </form>
      </GlassCard>

      <GlassCard hover={false}>
        <h2 className="text-lg font-semibold">Running now</h2>
        {runs === null ? <p className="mt-1 text-[13px]">Not known: this server has not read its recorded scans since it started. See the <Link href="/stops" className={linkClass}>Stops page</Link>.</p>
          : runs.length === 0 ? <p className={`mt-1 ${small}`}>No scan or retest of this client is recorded here as running, as read at {momentWords(here.dataUpdatedAt)}.</p>
            : (
              <ul className="mt-2 space-y-2">
                {runs.map((run) => (
                  <li key={`${run.kind}-${run.runId ?? run.testId}`} className="space-y-2 rounded-lg border border-border/60 p-3 text-[13px]" data-testid={`running-${run.runId ?? run.testId}`}>
                    <p className="break-all font-medium text-foreground">{runName(run)}</p>
                    <p className={small}>{runWords(run)}</p>
                    <RunStop run={run} />
                  </li>
                ))}
              </ul>
            )}
      </GlassCard>
    </div>
  );
}

/** Add a client: who it is and whom to ask. It gives no authority. */
function NewClient() {
  const mayChange = useChangesClients();
  const [, navigate] = useLocation();
  const [form, setForm] = useState({ name: "", company: "", email: "", phone: "" });
  const add = useMutation({
    mutationFn: async () => (await (await apiRequest("POST", "/api/clients", { ...form, phone: form.phone.trim() === "" ? null : form.phone })).json()) as { id: string },
    onSuccess: (made) => {
      void queryClient.invalidateQueries({ queryKey: ["/api/clients"] });
      navigate(`/clients/${made.id}`);
    },
  });
  const text = (key: keyof typeof form) => ({ value: form[key], onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }), "data-testid": `input-client-${key}` });
  return (
    <GlassCard hover={false}>
      <h1 className="page-title">Add a client</h1>
      <p className="mt-1 text-sm text-muted-foreground">This records who the client is. It authorizes no test: sites and the testing window come next, on the client&apos;s own page.</p>
      {!mayChange && <ReadsOnly>Administrators and operators add clients. Ask one of them.</ReadsOnly>}
      {mayChange && <form className="mt-4 grid gap-3 md:grid-cols-2" onSubmit={(event: FormEvent) => { event.preventDefault(); if (!add.isPending) add.mutate(); }} data-testid="form-add-client">
        <Field label="Name of the system or project"><Input required maxLength={200} {...text("name")} /></Field>
        <Field label="Company"><Input required maxLength={200} autoComplete="organization" {...text("company")} /></Field>
        <Field label="Contact's email"><Input required type="email" maxLength={254} {...text("email")} /></Field>
        <Field label="Contact's phone (optional)"><Input type="tel" maxLength={50} {...text("phone")} /></Field>
        <div className="md:col-span-2">
          <Button type="submit" disabled={add.isPending} data-testid="button-add-client">{add.isPending ? "Adding…" : "Add the client"}</Button>
          <Refused error={add.error} testId="text-add-client-refused" />
        </div>
      </form>}
    </GlassCard>
  );
}

export default function ClientPage({ id }: { id: string }) {
  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 md:px-8" data-testid="client-page">
      <Link href="/clients" className={`text-[13px] ${linkClass}`}>All clients</Link>
      {/* Drawn anew for each client: nothing of one is ever shown under another's name. */}
      {id === "new" ? <NewClient /> : <Page key={id} id={id} />}
    </div>
  );
}
