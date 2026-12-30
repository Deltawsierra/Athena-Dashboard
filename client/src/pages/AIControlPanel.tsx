import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { loaded } from "@/lib/loaded";
import { timeOf } from "@/components/OwedPauses";
import { Shield, Power, AlertTriangle, Settings, Activity, Zap, X, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest, apiFetch, throwIfResNotOk } from "@/lib/queryClient";
import type { AIControlSetting } from "@shared/schema";
import type { PageAnswer } from "@shared/scan-permissions";
import { Link } from "wouter";
import { count, engineSweepSentence, everyStopTook, leadOf, stopSentence, type EngineSweep, type KillSwitchStops, type StopReport } from "@shared/kill-switch-said";
import { AI_SYSTEMS, DEFAULT_ACTIVE_SYSTEMS, MAX_CONCURRENT_TESTS, MIN_CONCURRENT_TESTS } from "@shared/ai-systems";
import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";

/**
 * What the kill switch's records came to, as the read of the switch's state
 * serves it (GET /api/ai-control): how many are still being written, and each
 * that could not be written, with a count of any past those listed. A field
 * that is there but cannot be read makes the whole account not known -- never
 * read as written.
 */
type RecordsSaid =
  | { state: "read"; beingWritten: number; failures: string[]; notListed: number; failed: number }
  | { state: "not known" };
function recordsSaid(settings: unknown): RecordsSaid {
  const served = (settings ?? {}) as { killSwitchRecordsBeingWritten?: unknown; writeFailures?: unknown; writeFailuresNotListed?: unknown };
  const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
  const { killSwitchRecordsBeingWritten: beingWritten, writeFailures: failures, writeFailuresNotListed: notListed } = served;
  if (beingWritten !== undefined && !isCount(beingWritten)) return { state: "not known" };
  if (notListed !== undefined && !isCount(notListed)) return { state: "not known" };
  if (failures !== undefined && !(Array.isArray(failures) && failures.every((one) => typeof one === "string"))) return { state: "not known" };
  const listed = (failures as string[] | undefined) ?? [];
  return {
    state: "read", beingWritten: beingWritten ?? 0, failures: listed, notListed: notListed ?? 0,
    failed: listed.length + (notListed ?? 0),
  };
}

export default function AIControlPanel() {
  const { toast } = useToast();
  const [isKillSwitchConfirmOpen, setIsKillSwitchConfirmOpen] = useState(false);

  // Read error-first (lib/loaded.ts). Every change below invalidates and
  // refetches these settings, and a refetch that failed used to leave the last
  // answer in place -- the kill switch drawn in a state nobody had read since,
  // right under "Could not load the AI control settings".
  const settings$ = loaded(useQuery<AIControlSetting>({
    queryKey: ["/api/ai-control"],
    // While the kill switch's records are being written, or its flag is in the server's memory only, read the state
    // again until they are, or it is stored (recordsSaid, heldInMemoryOnly).
    refetchInterval: (query) => {
      const state = query.state.data as { killSwitchRecordsBeingWritten?: unknown; killSwitchNotStored?: unknown } | undefined;
      return state?.killSwitchRecordsBeingWritten !== undefined || state?.killSwitchNotStored !== undefined ? 1_000 : false;
    },
  }));
  const settings = settings$.state === "ready" ? settings$.data : undefined;
  const isLoading = settings$.state === "loading";
  const settingsFailed = settings$.state === "error";
  // Whether the settings are in hand. When they are not, no control is drawn
  // in a state nobody read: not the kill switch as off, not a system as
  // offline, not a limit at a default the record may not hold.
  const known = settings !== undefined && settings !== null;
  // An answer that lacks a part is not that part at a default: each is read by itself, and what is not there is said
  // as not read. None of it is asked by the kill switch, which is sent the same whatever could be read.
  const served = (settings ?? {}) as { systemStatus?: unknown; killSwitchEnabled?: unknown; activeSystems?: unknown; maxConcurrentTests?: unknown };
  const status = typeof served.systemStatus === "string" ? served.systemStatus : null;
  const switchRead = known && typeof served.killSwitchEnabled === "boolean";
  /** The systems switched on; null where the answer does not say. A list on record as null is an empty one. */
  const systems: string[] | null = !known ? null
    : served.activeSystems === null ? []
      : Array.isArray(served.activeSystems) ? served.activeSystems.filter((one): one is string => typeof one === "string") : null;
  const limitRead = known && typeof served.maxConcurrentTests === "number";

  const updateMutation = useMutation({
    mutationFn: async (data: Partial<AIControlSetting>) => {
      return await apiRequest("PATCH", "/api/ai-control", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-control"] });
      toast({
        title: "Settings Updated",
        description: "AI control settings have been updated successfully.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Update Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  // What the server did when the switch was last sent on from this page: which
  // running scans it sent a stop, and which the engine accepted. The page says
  // that and nothing more -- it used to say "All AI operations have been
  // terminated" over a scan that was still running, because the switch told
  // the engine nothing.
  const [stopReport, setStopReport] = useState<StopReport | null>(null);

  // Its own mutation, never held back by another control: while any other
  // setting was saving, the shared mutation's pending state disabled "Confirm
  // Shutdown". Nor is it disabled while its own request is out: sending the
  // switch on twice sends the stops twice, which is harmless.
  const engage = useMutation({
    mutationFn: async () => {
      const response = await apiFetch("PATCH", "/api/ai-control", {
        killSwitchEnabled: true,
        systemStatus: "shutdown",
        activeSystems: [],
      });
      // A switch that could not be stored still sent every stop, and the
      // server's 500 says what each came to: that is read, not thrown away.
      const answered = (await response.clone().json().catch(() => null)) as
        (AIControlSetting & {
          stops?: KillSwitchStops; engineRuns?: EngineSweep; engaged?: boolean; message?: string; recordsBeingWritten?: number;
          superseded?: string; stored?: boolean;
        }) | null;
      if (!response.ok && answered?.engaged === false && answered.stops) {
        return { ...answered, notEngaged: answered.message ?? "the setting could not be saved" };
      }
      // Engaged, every stop sent, and the other fields sent with it refused
      // (the account behind the session could not authorise them): the switch
      // is on, and that is what this says -- with why the rest was not saved.
      if (!response.ok && answered?.engaged === true && answered.stops) {
        return {
          ...answered, notSaved: answered.message ?? "the other settings sent with it were not saved",
          // Engaged, but only in the server's memory: its flag could not be stored.
          ...(answered.stored === false ? { memoryOnly: answered.message ?? "its flag could not be stored" } : {}),
        };
      }
      await throwIfResNotOk(response);
      return answered as AIControlSetting & {
        stops?: KillSwitchStops; engineRuns?: EngineSweep; notEngaged?: string; notSaved?: string; recordsBeingWritten?: number;
        superseded?: string; memoryOnly?: string;
      };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/ai-control"] });
      const offSinceSuperseded = result.notEngaged !== undefined && Boolean(result.superseded);
      const memoryOnly = "memoryOnly" in result && result.memoryOnly ? result.memoryOnly : undefined;
      const report: StopReport | null = result.stops
        ? {
          stops: result.stops, engineRuns: result.engineRuns, notEngaged: result.notEngaged,
          ...(typeof result.recordsBeingWritten === "number" ? { recordsBeingWritten: result.recordsBeingWritten } : {}),
          ...(offSinceSuperseded ? { offSinceSuperseded } : {}),
          ...(memoryOnly ? { memoryOnly } : {}),
        }
        : null;
      setStopReport(report);
      toast({
        title: result.notEngaged === undefined
          ? (memoryOnly ? "Kill switch engaged in this dashboard's memory only" : "Kill switch engaged")
          : offSinceSuperseded ? "The kill switch was switched off again by a later change" : "The kill switch was not engaged",
        description: report
          ? [
              report.notEngaged ?? "",
              "notSaved" in result && result.notSaved ? result.notSaved : "",
              result.superseded ? `A later change was saved after this one: ${result.superseded}.` : "",
              stopSentence(report.stops, leadOf(report)),
              report.engineRuns ? engineSweepSentence(report.engineRuns) : "",
              report.recordsBeingWritten !== undefined && report.recordsBeingWritten > 0
                ? `Every stop was sent first; ${count(report.recordsBeingWritten, "record")} of them ` +
                  `${report.recordsBeingWritten === 1 ? "is" : "are"} being written, and this page says what came of them.`
                : "",
            ].filter(Boolean).join(" ")
          : "The server did not say what it stopped.",
        variant: report && report.notEngaged === undefined && !("notSaved" in result && result.notSaved) && everyStopTook(report)
          ? undefined : "destructive",
      });
    },
    onError: (error: Error) => {
      toast({ title: "The kill switch was not engaged", description: error.message, variant: "destructive" });
    },
  });

  const handleKillSwitch = () => {
    if (!isKillSwitchConfirmOpen) {
      setIsKillSwitchConfirmOpen(true);
      return;
    }

    engage.mutate();
    setIsKillSwitchConfirmOpen(false);
  };

  const handleReactivate = () => {
    // The report is about the engagement this page sent; it says nothing about a later one.
    setStopReport(null);
    updateMutation.mutate({
      killSwitchEnabled: false,
      systemStatus: "active",
      activeSystems: [...DEFAULT_ACTIVE_SYSTEMS],
    });
  };

  const handleToggleSystem = (system: string) => {
    // A list that could not be read is not changed: what is written replaces it whole.
    if (systems === null) return;
    const newSystems = systems.includes(system) ? systems.filter((s) => s !== system) : [...systems, system];
    
    updateMutation.mutate({ activeSystems: newSystems });
  };

  const handleUpdateMaxTests = (value: number) => {
    updateMutation.mutate({ maxConcurrentTests: value });
  };

  // Whether a kind of scan may start is a permission at Athena-Backend now, changed on the Permissions page. An older
  // backend keeps none, and then these switches hold as before. Nothing of the kill switch waits for this read.
  const permissions$ = useQuery<PageAnswer>({ queryKey: ["/api/assurance/scan-permissions"] });
  const starts = permissions$.data?.served === true ? permissions$.data.permissions.filter((one) => one.at_start) : null;

  // The systems the server switches (shared/ai-systems.ts), and what switching
  // each off does. "Threat Detection" was offered beside them and governed
  // nothing -- this build does no threat detection -- so it is not offered.
  const ICONS: Record<string, typeof Shield> = { "penetration-testing": Shield, "vulnerability-scanner": Activity };
  const EFFECT: Record<string, string> = {
    "penetration-testing": "Off: no penetration test (the scan screens' scans) can be started, and no finding of one retested.",
    "vulnerability-scanner": "Off: no vulnerability scan can be started, and no finding of one retested.",
  };
  const systemOptions = AI_SYSTEMS.map((one) => ({ ...one, icon: ICONS[one.id] ?? Shield, effect: EFFECT[one.id] ?? "" }));
  // Ids on record that are not a system this build switches (the installer's
  // old ids, or anything written through the API): shown, not guessed at.
  const unknownSystems = (systems ?? []).filter((id) => !systemOptions.some((one) => one.id === id));

  // No full-page spinner while the settings load: it hid the kill switch
  // until they answered, so a read that hung held the stop out of reach. The
  // switch is drawn at once, in no state, and sends the shutdown either way.

  const isEmergency = Boolean(served.killSwitchEnabled) || status === "shutdown";
  // The server holds the switch engaged in its memory only: its flag could not
  // be stored (GET /api/ai-control's killSwitchNotStored says why). Engaged
  // here -- every write but a stop is refused -- but not on the record.
  const notStoredWhy = (settings as (AIControlSetting & { killSwitchNotStored?: unknown }) | undefined)?.killSwitchNotStored;
  const heldInMemoryOnly = typeof notStoredWhy === "string" ? notStoredWhy : null;
  // And one stored by itself after that, until these settings are changed again (killSwitchStoredAt).
  const { killSwitchPressedAt: pressedAt, killSwitchStoredAt: storedAt } =
    (settings ?? {}) as { killSwitchPressedAt?: unknown; killSwitchStoredAt?: unknown };
  const saidAt = (at: unknown) => timeOf(typeof at === "string" ? at : null);
  const records = recordsSaid(settings);
  // The status as recorded. It used to read "Offline" for anything but
  // "active", so the installer's "operational" showed as offline.
  const statusLabel = !known
    ? "—"
    : isEmergency
      ? "Shut down"
      : status === null ? "Could not be read"
      : status === "active" || status === "operational"
        ? "Operational"
        : status.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <div>
      <div className="mx-auto max-w-[1240px] px-4 py-6 md:px-8 space-y-8">
        <div>
          <div className="flex items-center justify-between">
            <PageHeader
            className="min-w-0 flex-1"
            title="AI Control Panel"
            icon={<Settings />}
            description="Stop what is running, and decide which scans may start"
          />

            <div
            >
              <Badge 
                variant={isEmergency ? "destructive" : "default"}
                className="text-lg px-4 py-2"
                data-testid="badge-system-status"
              >
                {isEmergency ? "SHUTDOWN" : status?.toUpperCase() || "UNKNOWN"}
              </Badge>
            </div>
          </div>
        </div>

        {settingsFailed && (
          <GlassCard className="border border-bad/50">
            <CardContent className="pt-6 text-sm text-muted-foreground" data-testid="text-settings-failed">
              Could not load the AI control settings: {settings$.state === "error" ? settings$.message : ""}
            </CardContent>
          </GlassCard>
        )}

        {/* Emergency Kill Switch */}
        <div>
          <GlassCard className="border-2 border-bad/50">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="w-6 h-6" />
                Emergency Controls
              </CardTitle>
              <CardDescription>
                Refuse every write except stops, and send a stop to every engine scan recorded as running and
                every run the engine lists as live by a run id
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* The server's account of the stops this page sent, shown
                  whatever the settings read says since: it is a record of what
                  happened, not a reading of the switch. */}
              {stopReport?.notEngaged !== undefined && (
                <p className="text-sm p-3 rounded-lg border border-destructive" data-testid="text-kill-switch-not-engaged">
                  {stopReport.notEngaged}
                </p>
              )}
              {heldInMemoryOnly !== null && (
                <p className="text-sm p-3 rounded-lg border border-destructive" data-testid="text-kill-switch-not-stored">
                  Engaged at {saidAt(pressedAt)}, held in this dashboard&apos;s memory only: its flag could not be stored
                  ({heldInMemoryOnly}). Every write here but a stop is refused, but another dashboard on this database
                  does not see it, and a restart of this dashboard forgets it, until it is stored: by itself, as soon as
                  the database takes writes.
                </p>
              )}
              {heldInMemoryOnly === null && settings?.killSwitchEnabled === true && typeof storedAt === "string" && (
                <p className="text-sm p-3 rounded-lg border border-bad/50" data-testid="text-kill-switch-stored-late">
                  Engaged at {saidAt(pressedAt)}, stored at {saidAt(storedAt)}. Every dashboard on this database sees it, and
                  a restart keeps it.
                </p>
              )}
              {records.state === "not known" && (
                <p className="text-sm p-3 rounded-lg border border-destructive" data-testid="text-kill-switch-records-not-known">
                  Whether the kill switch&apos;s records were written is not known: the server&apos;s account of them could
                  not be read.
                </p>
              )}
              {records.state === "read" && records.beingWritten > 0 && (
                <p className="text-sm p-3 rounded-lg border border-bad/50" data-testid="text-kill-switch-records-being-written">
                  {count(records.beingWritten, "record")} of the kill switch {records.beingWritten === 1 ? "is" : "are"} still
                  being written: {records.beingWritten === 1 ? "it is" : "each is"} said here once it is written or could not be.
                </p>
              )}
              {records.state === "read" && records.failed > 0 && (
                <p className="text-sm p-3 rounded-lg border border-destructive" data-testid="text-kill-switch-write-failures">
                  Every stop was sent first; {count(records.failed, "record")} of the kill switch could not be written (
                  {[...records.failures, ...(records.notListed > 0 ? [`${records.notListed} more, not listed here`] : [])].join("; ")}).
                </p>
              )}
              {stopReport?.memoryOnly !== undefined && (
                <p className="text-sm p-3 rounded-lg border border-destructive" data-testid="text-kill-switch-memory-only">
                  {stopReport.memoryOnly}
                </p>
              )}
              {stopReport && (
                <p className="text-sm p-3 rounded-lg border border-bad/50" data-testid="text-kill-switch-stops">
                  {stopSentence(stopReport.stops, leadOf(stopReport))}
                </p>
              )}
              {stopReport?.engineRuns && (
                <p className="text-sm p-3 rounded-lg border border-bad/50" data-testid="text-kill-switch-engine-runs">
                  {engineSweepSentence(stopReport.engineRuns)}
                </p>
              )}
              {isEmergency ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-4 rounded-lg bg-bad/10 border border-destructive">
                    <div className="flex items-center gap-3">
                      <Power className="w-6 h-6 text-destructive" />
                      <div>
                        <p className="font-semibold text-destructive">Kill switch engaged</p>
                        <p className="text-sm text-muted-foreground" data-testid="text-kill-switch-engaged">
                          Writes are refused while it is engaged, except stops: a scan&apos;s Stop, and a failsafe
                          pause, stand-down or terminate, stay available.
                          {!stopReport &&
                            " This page has not sent it in this session, so it does not say what was stopped; each" +
                              " stop sent when it was engaged is in the audit log."}
                        </p>
                      </div>
                    </div>
                  </div>
                  <Button
                    onClick={() => engage.mutate()}
                    variant="destructive"
                    size="lg"
                    className="w-full"
                    data-testid="button-resend-stops"
                  >
                    <Power className="w-5 h-5 mr-2" />
                    {engage.isPending ? "Sending the stops…" : "Send the stops again"}
                  </Button>
                  <Button
                    onClick={handleReactivate}
                    variant="default"
                    size="lg"
                    className="w-full"
                    data-testid="button-reactivate"
                    disabled={updateMutation.isPending}
                  >
                    <Zap className="w-5 h-5 mr-2" />
                    Reactivate All Systems
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  {!switchRead && (
                    <p className="text-sm text-muted-foreground" data-testid="text-kill-switch-unknown">
                      {isLoading
                        ? "Kill switch state not read yet: the settings are still loading."
                        : known ? "Kill switch state unknown: this server's answer does not say whether it is engaged."
                          : "Kill switch state unknown: the settings could not be read."}{" "}
                      Activating it still sends the shutdown.
                    </p>
                  )}
                  {!isKillSwitchConfirmOpen ? (
                    <Button
                      onClick={handleKillSwitch}
                      variant="destructive"
                      size="lg"
                      className="w-full"
                      data-testid="button-kill-switch"
                    >
                      <Power className="w-5 h-5 mr-2" />
                      Activate Kill Switch
                    </Button>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-4 rounded-lg bg-bad/10 border border-destructive">
                        <p className="font-semibold text-destructive flex items-center gap-2">
                          <AlertTriangle className="w-5 h-5" />
                          Confirm Emergency Shutdown
                        </p>
                        <p className="text-sm text-muted-foreground mt-1">
                          Every write except a stop is refused, and every engine scan recorded as running -- and every
                          other run the engine lists as live by a run id -- is sent a stop. This page then says which the
                          engine accepted, which it could not be reached for, and any live run it listed with no run id,
                          which no stop can name.
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          onClick={handleKillSwitch}
                          variant="destructive"
                          className="flex-1"
                          data-testid="button-confirm-kill-switch"
                        >
                          <Check className="w-4 h-4 mr-2" />
                          {engage.isPending ? "Engaging…" : "Confirm Shutdown"}
                        </Button>
                        <Button
                          onClick={() => setIsKillSwitchConfirmOpen(false)}
                          variant="outline"
                          className="flex-1"
                          data-testid="button-cancel-kill-switch"
                        >
                          <X className="w-4 h-4 mr-2" />
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </GlassCard>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {/* Active Systems Control */}
          <div>
            <GlassCard>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Activity className="w-5 h-5" />
                  Active Systems
                </CardTitle>
                <CardDescription>
                  Enforced when a scan starts: a scan whose system is switched off is refused. A scan already
                  running is not stopped by a switch -- use its Stop or the kill switch -- and no switch ever holds
                  back a stop.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {starts !== null && (
                  <div className="space-y-2 text-sm" data-testid="starts-moved">
                    {starts.map((one) => <p key={one.id} className="flex justify-between gap-4"><span>{one.title}</span><span>{one.on ? "On" : one.locked ? "Locked off" : "Off"}</span></p>)}
                    <p className="text-xs text-muted-foreground">Changed on the <Link href="/permissions" className="underline">Permissions page</Link>, for all scans or for one.</p>
                  </div>
                )}
                {starts === null && systemOptions.map((system, index) => {
                  const isActive = systems?.includes(system.id) ?? false;
                  const Icon = system.icon;
                  
                  return (
                    <div
                      key={system.id}
                      className="flex items-center justify-between p-3 rounded-lg border hover-elevate"
                      data-testid={`system-${system.id}`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon className={`w-5 h-5 ${isActive ? 'text-primary' : 'text-muted-foreground'}`} />
                        <div>
                          <Label htmlFor={`system-${system.id}`} className="cursor-pointer">
                            {system.label}
                          </Label>
                          <p className="text-xs text-muted-foreground">{system.effect}</p>
                        </div>
                      </div>
                      <Switch
                        id={`system-${system.id}`}
                        checked={isActive}
                        onCheckedChange={() => handleToggleSystem(system.id)}
                        disabled={systems === null || isEmergency || updateMutation.isPending}
                        data-testid={`switch-${system.id}`}
                      />
                    </div>
                  );
                })}
                {starts === null && known && systems === null && (
                  <p className="text-sm text-muted-foreground" data-testid="text-systems-not-read">
                    Which systems are switched on could not be read, so no switch here is drawn in a state that is known, and none can be changed.
                  </p>
                )}
                {starts === null && unknownSystems.length > 0 && (
                  <p className="text-sm text-muted-foreground" data-testid="text-unknown-systems">
                    Also on record, and not a system this build switches, so it governs nothing:{" "}
                    {unknownSystems.join(", ")}.
                  </p>
                )}
              </CardContent>
            </GlassCard>
          </div>

          {/* System Settings */}
          <div>
            <GlassCard>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Settings className="w-5 h-5" />
                  System Configuration
                </CardTitle>
                <CardDescription>
                  Enforced when a scan starts. Stops are never limited.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="max-tests">Max Concurrent Tests</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="max-tests"
                      type="number"
                      min={MIN_CONCURRENT_TESTS}
                      max={MAX_CONCURRENT_TESTS}
                      value={limitRead ? settings.maxConcurrentTests : ""}
                      onChange={(e) => handleUpdateMaxTests(parseInt(e.target.value))}
                      disabled={!limitRead || isEmergency || updateMutation.isPending}
                      data-testid="input-max-tests"
                    />
                    <span className="text-sm text-muted-foreground whitespace-nowrap">tests</span>
                  </div>
                  {known && !limitRead && <p className="text-sm text-muted-foreground" data-testid="text-limit-not-read">The limit could not be read.</p>}
                  <p className="text-sm text-muted-foreground" data-testid="text-max-tests-effect">
                    A scan is refused while this many engine scans are running (as the engine lists them; as recorded here when it cannot be asked).
                  </p>
                </div>
              </CardContent>
            </GlassCard>
          </div>
        </div>

        {/* System Status Info */}
        <div>
          <GlassCard>
            <CardHeader>
              <CardTitle>System Information</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Active Systems</p>
                  <p className="text-2xl font-bold" data-testid="text-active-count">
                    {/* Only the systems this page lists, so the count agrees
                        with the switches above; an id it does not know is
                        not an active system it can show. */}
                    {starts !== null ? `${starts.filter((one) => one.on).length} / ${starts.length}` : systems !== null
                      ? `${systemOptions.filter((o) => systems.includes(o.id)).length} / ${systemOptions.length}`
                      : known ? "Could not be read" : "—"}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">System Status</p>
                  <p className="text-2xl font-bold" data-testid="text-status">
                    {statusLabel}
                  </p>
                </div>
              </div>
            </CardContent>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
