import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { errorMessage } from "@/lib/loaded";
import { NewsShown } from "@/components/SinceLastVisit";
import { SCAN_NEWS, isScanNews, newsAsked } from "@shared/since-last-visit";
import { Plus, Search, Filter, Calendar, MapPin, Shield, AlertTriangle, CheckCircle, XCircle, Pencil, FileText, Square, Trash2, ToggleRight } from "lucide-react";
import { format } from "date-fns";
import { Link, useSearch } from "wouter";
import { ScanPermissionsPanel } from "@/components/ScanPermissions";
import GlassCard from "@/components/GlassCard";
import EmptyPage from "@/components/look/EmptyPage";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import SampleDataNotice from "@/components/SampleDataNotice";
import { useToast } from "@/hooks/use-toast";
import { useAthenaWords } from "@/lib/athenaVoice";
import { WORDS } from "@shared/athena-words";
import { apiRequest, queryClient } from "@/lib/queryClient";
import BackendStops from "@/components/BackendStops";
import NoStopPanel from "@/components/NoStopPanel";
import { backendToo, failsafeOnly, noStopCanBeSent, notKnownToEngine, unfinishedRunOf, whileRunsAreOpen } from "@/lib/engineRuns";
import { RunningSince } from "@/components/ReadingAge";
import { NOT_KNOWN_LABEL, readingNote, recordedBy } from "@/lib/notKnownCopy";
import { invalidateTestsAndFindings } from "@/lib/invalidate";
import { readStopAnswer, runNamedIn, stopToast } from "@/lib/stopAnswer";
import StopReport, { useStopReports } from "@/components/StopReport";
import type { Test, Client, Site, CreateTest } from "@shared/schema";
import { countsNotRecorded, reportedTotal } from "@shared/latest-scans";
import {
  NOT_KNOWN_STATUS, adoptedFromRecord, backendScanIdOf, engineRunIdOf, isEngineRecord, notKnownMarkOf, notKnownRecordedOf,
} from "@shared/engine-record";
import { StatusPill, type StatusTone } from "@/components/mythos/atoms";
import {
  DASHBOARD_DIRECT, SOURCE_FILTER_ALL, SOURCE_FILTER_BACKEND, SOURCE_FILTER_DIRECT, SOURCE_FILTER_LABEL, SOURCE_FILTER_NONE,
} from "@/lib/sourceLabels";
import { ADOPTED_FROM_RECORD, NOT_LINKED_TO_CLIENT, RECORD_PENDING_PILL, recordPill } from "@/lib/backendRecordCopy";
import { backendVerdictTone } from "@/lib/backendVerdictTone";

/**
 * The row's pill for where a scan's record is (lib/sourceLabels.ts,
 * lib/backendRecordCopy.ts): Athena-Backend's record for a scan started through
 * it -- its verdict label once collected, its status word for a run that did
 * not finish, "pending" before -- and this dashboard's direct record for a scan
 * it dispatched itself. None for a test no engine run stands behind.
 */
export function recordSourcePill(test: Pick<Test, "findings">): { tone: StatusTone; text: string; source: "backend" | "direct" } | null {
  if (backendScanIdOf(test.findings) !== null) {
    const snapshot = (test.findings as { backend?: { status?: unknown; verdict?: unknown; verdictLabel?: unknown } }).backend;
    if (snapshot && typeof snapshot.status === "string") {
      const label = typeof snapshot.verdictLabel === "string" ? snapshot.verdictLabel
        : typeof snapshot.verdict === "string" ? snapshot.verdict : snapshot.status;
      // The colour follows the backend's verdict word (lib/backendVerdictTone.ts): never green for a verdict that is not READY.
      return { tone: backendVerdictTone(snapshot.verdict), text: recordPill(label), source: "backend" };
    }
    return { tone: "progress", text: RECORD_PENDING_PILL, source: "backend" };
  }
  if (isEngineRecord(test.findings)) return { tone: "neutral", text: DASHBOARD_DIRECT, source: "direct" };
  return null;
}

/**
 * Radix Select forbids an empty string as an item value, so optional fields use
 * the sentinel "none". Convert it back to null before sending to the API.
 */
function normalizeOptional(value: FormDataEntryValue | null): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  return text === "" || text === "none" ? null : text;
}

/**
 * The engine run behind a test, as a person reads it: "run <id>", or what is
 * said of a run the engine gave no id. null when the test is a person's.
 *
 * Decided by the rule the server guards an edit by (shared/engine-record.ts),
 * never by the run id alone: read by its run id, a scan the engine finished
 * without one was offered to edit as a person's test -- its counts and severity
 * editable, the run's JSON in its notes box -- and its summary-only edit sent a
 * severity the server then refused.
 */
function engineRunOf(findings: unknown): string | null {
  if (!isEngineRecord(findings)) return null;
  const runId = engineRunIdOf(findings);
  return runId !== null ? `run ${runId}` : "a run it gave no id";
}

/** A person's notes on a test: the `details` of its findings, when there are any. */
function notesOf(findings: unknown): string | null {
  if (!findings || typeof findings !== "object") return null;
  const details = (findings as { details?: unknown }).details;
  return typeof details === "string" ? details : null;
}

/** What the list shows when it was asked for what is new. */
const NEWS_SAID = { ended: "scans that ended", amiss: "scans that ended and not as they should", unknown: "scans put down as not known to the engine" } as const;
/** The status filter's value for "Not known to the engine" (lib/engineRuns.ts notKnownToEngine): no status word is spelled so. */
const NOT_KNOWN_FILTER = "not-known";

/** A time the server wrote, as this browser shows times; the text as sent when it is not one. */
function shownTime(at: string): string {
  const time = new Date(at);
  return Number.isNaN(time.getTime()) ? at : time.toLocaleString(undefined, { timeZoneName: "short" });
}

/** What the row says of a scan the engine does not know: who recorded it and when, or since when the reading stands. */
function notKnownNoteOf(test: Test): string {
  if (test.status === NOT_KNOWN_STATUS) {
    const recorded = notKnownRecordedOf(test.findings);
    return recordedBy(recorded?.by ?? null, recorded ? shownTime(recorded.at) : "a time not recorded");
  }
  const reading = notKnownMarkOf(test.findings);
  return readingNote(reading ? shownTime(reading.since) : "a time not recorded");
}

/** `findings` is free-form JSON; show the details field when there is one. */
function renderFindings(findings: unknown): string {
  if (isEngineRecord(findings)) {
    // An engine scan's results are the engine's; its notes are a person's.
    const results = (findings as { results?: unknown }).results;
    const notes = notesOf(findings);
    const n = Array.isArray(results) ? results.length : 0;
    const recorded = results !== undefined && !Array.isArray(results)
      ? "its results could not be read"
      : `${n} result${n === 1 ? "" : "s"} recorded by the engine`;
    const runId = engineRunIdOf(findings);
    return `${runId !== null ? `Engine run ${runId}` : "Engine run with no id"}: ${recorded}.${notes ? ` Notes: ${notes}` : ""}`;
  }
  const notes = notesOf(findings);
  if (notes !== null) return notes;
  return JSON.stringify(findings);
}

export default function Tests() {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [clientFilter, setClientFilter] = useState<string>("all");
  // By source (lib/sourceLabels.ts): the backend's record, this dashboard's direct record, or no engine run at all.
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  // `?news=` and `?since=` narrow it to the scans that ended since then (the start page's counts link so).
  const search = useSearch();
  const [news, setNews] = useState(() => newsAsked(search, SCAN_NEWS));
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingTest, setEditingTest] = useState<Test | null>(null);
  const [permissionsOf, setPermissionsOf] = useState<string | null>(null);
  const { toast } = useToast();
  const say = useAthenaWords();

  const {
    data: tests = [],
    isLoading,
    isError: testsFailed,
    error: testsError,
    dataUpdatedAt: testsReadAt,
  } = useQuery<Test[]>({
    queryKey: ["/api/tests"],
    refetchInterval: whileRunsAreOpen,
  });

  const { data: clients = [] } = useQuery<Client[]>({
    queryKey: ["/api/clients"],
  });

  const { data: sites = [] } = useQuery<Site[]>({
    queryKey: ["/api/sites"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: CreateTest) => apiRequest("POST", "/api/tests", data),
    onSuccess: () => {
      // Not only the list: the findings summary and every other answer
      // computed from tests (lib/invalidate.ts).
      void invalidateTestsAndFindings();
      toast({ title: say(WORDS.testCreated) });
      setIsCreateDialogOpen(false);
    },
    onError: (error) => {
      toast({ title: "Failed to create test", description: error.message, variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<Test> }) =>
      apiRequest("PATCH", `/api/tests/${id}`, data),
    onSuccess: () => {
      void invalidateTestsAndFindings();
      toast({ title: say(WORDS.testChanged) });
      setIsEditDialogOpen(false);
      setEditingTest(null);
    },
    onError: (error) => {
      toast({ title: "Failed to update test", description: error.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    // `force`: a scan no Stop can reach (failsafeOnly) is deleted only when
    // asked in so many words; the server refuses it otherwise.
    mutationFn: async ({ id, force }: { id: string; force?: boolean }) => {
      const response = await apiRequest("DELETE", `/api/tests/${id}${force ? "?force=1" : ""}`);
      return (await response.json().catch(() => ({}))) as { stops?: Array<{ runId: string; stopped: boolean; sentAgain?: boolean }>; detail?: string };
    },
    onSuccess: (result) => {
      void invalidateTestsAndFindings();
      const owed = (result.stops ?? []).some((one) => one.sentAgain === true);
      // Say what came of its stop: that the engine accepted it, or that it is owed and sent again. Never "stopped" for one only asked for.
      const stopped = (result.stops ?? []).filter((one) => one.stopped && one.sentAgain !== true).map((one) => one.runId);
      toast({
        title: owed ? "Test deleted, its scan is not confirmed stopped" : "Test deleted successfully",
        ...(owed ? { variant: "destructive" as const } : {}),
        ...(stopped.length > 0
          ? { description: `Its engine run ${stopped.join(", ")} was sent a stop first, and the engine accepted it.` }
          : result.detail ? { description: owed ? result.detail : `Its record is deleted; ${result.detail}.` } : {}),
      });
    },
    onError: (error) => {
      toast({ title: "Failed to delete test", description: error.message, variant: "destructive" });
    },
  });

  // A running engine scan's Stop, on its row. It existed only on the scan
  // screen that started the scan, so once that page was left -- or for a scan
  // someone else started -- this list showed the scan with Edit and Delete
  // and no way to stop it. The abort route asks the engine and says if it did
  // not stop; nothing here decides that a scan has stopped.
  // Each Stop's press, the engine's answer, and what the row last reported, kept apart (StopReport).
  const stopReports = useStopReports();
  const stopMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiRequest("POST", `/api/scans/${id}/abort`, undefined);
      return (await response.json()) as unknown;
    },
    onSuccess: (result, id) => {
      queryClient.invalidateQueries({ queryKey: [`/api/scans/${id}`] });
      void invalidateTestsAndFindings();
      const what = runNamedIn(result);
      stopReports.answered(id, result, what);
      toast(stopToast(readStopAnswer(result, what)));
    },
    onError: (error, id) => {
      stopReports.refused(id, error.message);
      toast({ title: "Not stopped", description: error.message, variant: "destructive" });
    },
  });

  const stopDirectly = (id: string) => {
    // The stop first; the press is recorded after it has been started, never before.
    stopMutation.mutate(id);
    stopReports.pressed(id);
  };

  const handleCreateTest = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const findingsText = formData.get("findings") as string || "";
    // The route's own schema's type: no `executedBy` (the server records who
    // ran it from the session, and refuses a body that names it) and no
    // `completedAt` (the server stamps it when a test is created completed).
    const data: CreateTest = {
      clientId: formData.get("clientId") as string,
      siteId: normalizeOptional(formData.get("siteId")),
      testType: formData.get("testType") as string,
      status: formData.get("status") as string,
      severity: normalizeOptional(formData.get("severity")),
      summary: formData.get("summary") as string || null,
      findings: findingsText ? { details: findingsText } : null,
      vulnerabilitiesFound: parseInt(formData.get("vulnerabilitiesFound") as string) || 0,
      criticalCount: parseInt(formData.get("criticalCount") as string) || 0,
      highCount: parseInt(formData.get("highCount") as string) || 0,
      mediumCount: parseInt(formData.get("mediumCount") as string) || 0,
      lowCount: parseInt(formData.get("lowCount") as string) || 0,
    };
    createMutation.mutate(data);
  };

  const handleEditTest = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingTest) return;
    const formData = new FormData(e.currentTarget);
    const findingsText = formData.get("findings") as string || "";
    if (engineRunOf(editingTest.findings)) {
      // An engine scan: only what a person writes. The form sent the whole
      // findings back as `details`, which wrote over the run id -- a running
      // scan lost its Stop and its results were never filed. Its status,
      // severity and counts are the engine's, and the server refuses a change
      // to them (and keeps the run's keys whatever is sent).
      updateMutation.mutate({
        id: editingTest.id,
        data: {
          summary: formData.get("summary") as string || null,
          testType: formData.get("testType") as string,
          findings: findingsText.trim() ? { details: findingsText } : null,
        },
      });
      return;
    }
    const data: Partial<Test> = {
      summary: formData.get("summary") as string || null,
      testType: formData.get("testType") as string,
      status: formData.get("status") as string,
      severity: normalizeOptional(formData.get("severity")),
      findings: findingsText ? { details: findingsText } : null,
      vulnerabilitiesFound: parseInt(formData.get("vulnerabilitiesFound") as string) || 0,
      criticalCount: parseInt(formData.get("criticalCount") as string) || 0,
      highCount: parseInt(formData.get("highCount") as string) || 0,
      mediumCount: parseInt(formData.get("mediumCount") as string) || 0,
      lowCount: parseInt(formData.get("lowCount") as string) || 0,
    };
    updateMutation.mutate({ id: editingTest.id, data });
  };

  const filteredTests = tests.filter((test) => {
    if (news !== null && !isScanNews(news.which, test, news.since)) return false;
    const matchesSearch = test.summary?.toLowerCase().includes(searchQuery.toLowerCase()) ||
                         (test.testType ?? "").toLowerCase().includes(searchQuery.toLowerCase());
    // "Not known to the engine": a scan a person recorded so, or one whose reading stands
    // while it may still be running (lib/engineRuns.ts notKnownToEngine) -- by its own rule, not its status word.
    const matchesStatus = statusFilter === "all"
      || (statusFilter === NOT_KNOWN_FILTER ? notKnownToEngine(test) : test.status === statusFilter);
    const matchesClient = clientFilter === "all" || test.clientId === clientFilter;
    const matchesSource = sourceFilter === "all" || (recordSourcePill(test)?.source ?? "none") === sourceFilter;

    return matchesSearch && matchesStatus && matchesClient && matchesSource;
  });

  const getStatusColor = (status: string) => {
    switch (status) {
      case "completed":
        return "default";
      case "in-progress":
        return "secondary";
      case "pending":
        return "outline";
      case "failed":
        return "destructive";
      default:
        return "outline";
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "completed":
        return <CheckCircle className="w-4 h-4" />;
      case "failed":
        return <XCircle className="w-4 h-4" />;
      case "in-progress":
        return <AlertTriangle className="w-4 h-4" />;
      default:
        return null;
    }
  };

  const getSeverityColor = (severity: string | null) => {
    switch (severity) {
      case "critical":
        return "destructive";
      case "high":
        return "destructive";
      case "medium":
        return "secondary";
      case "low":
        return "outline";
      default:
        return "outline";
    }
  };

  // The engine run behind the test being edited, if there is one: its status,
  // severity, counts and results are the engine's, not the form's.
  const editingRun = editingTest ? engineRunOf(editingTest.findings) : null;

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-primary border-r-transparent"></div>
      </div>
    );
  }

  return (
    <div>
      <div className="mx-auto max-w-[1240px] px-4 py-6 md:px-8 space-y-8">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <PageHeader
            className="min-w-0 flex-1"
            title="Security Tests"
            icon={<Shield />}
            description="Comprehensive test tracking with detailed results and vulnerability analysis"
          />

            <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
              <DialogTrigger asChild>
                <Button data-testid="button-create-test">
                  <Plus className="w-4 h-4 mr-2" />
                  Create Test
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Create New Test</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleCreateTest} className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="clientId">Client *</Label>
                      <Select name="clientId" required>
                        <SelectTrigger data-testid="select-client">
                          <SelectValue placeholder="Select client" />
                        </SelectTrigger>
                        <SelectContent>
                          {clients.map((client) => (
                            <SelectItem key={client.id} value={client.id}>
                              {client.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="siteId">Site (Optional)</Label>
                      <Select name="siteId">
                        <SelectTrigger data-testid="select-site">
                          <SelectValue placeholder="Select site" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {sites.map((site) => (
                            <SelectItem key={site.id} value={site.id}>
                              {site.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="testType">Test Type *</Label>
                      <Select name="testType" required>
                        <SelectTrigger data-testid="select-test-type">
                          <SelectValue placeholder="Select type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="penetration-test">Penetration Test</SelectItem>
                          <SelectItem value="vulnerability-scan">Vulnerability Scan</SelectItem>
                          <SelectItem value="code-review">Code Review</SelectItem>
                          <SelectItem value="social-engineering">Social Engineering</SelectItem>
                          <SelectItem value="compliance-audit">Compliance Audit</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="status">Status *</Label>
                      <Select name="status" required defaultValue="pending">
                        <SelectTrigger data-testid="select-status">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="pending">Pending</SelectItem>
                          <SelectItem value="in-progress">In Progress</SelectItem>
                          <SelectItem value="completed">Completed</SelectItem>
                          <SelectItem value="failed">Failed</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="severity">Severity</Label>
                    <Select name="severity">
                      <SelectTrigger data-testid="select-severity">
                        <SelectValue placeholder="Select severity" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        <SelectItem value="critical">Critical</SelectItem>
                        <SelectItem value="high">High</SelectItem>
                        <SelectItem value="medium">Medium</SelectItem>
                        <SelectItem value="low">Low</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="summary">Summary</Label>
                    <Input name="summary" placeholder="Test summary..." data-testid="input-summary" />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="findings">Findings</Label>
                    <Textarea
                      name="findings"
                      placeholder="Detailed findings..."
                      rows={4}
                      data-testid="input-findings"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="vulnerabilitiesFound">Total Vulnerabilities</Label>
                      <Input
                        type="number"
                        name="vulnerabilitiesFound"
                        defaultValue="0"
                        min="0"
                        data-testid="input-vulnerabilities"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="criticalCount">Critical Count</Label>
                      <Input
                        type="number"
                        name="criticalCount"
                        defaultValue="0"
                        min="0"
                        data-testid="input-critical"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="highCount">High</Label>
                      <Input
                        type="number"
                        name="highCount"
                        defaultValue="0"
                        min="0"
                        data-testid="input-high"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="mediumCount">Medium</Label>
                      <Input
                        type="number"
                        name="mediumCount"
                        defaultValue="0"
                        min="0"
                        data-testid="input-medium"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="lowCount">Low</Label>
                      <Input
                        type="number"
                        name="lowCount"
                        defaultValue="0"
                        min="0"
                        data-testid="input-low"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" disabled={createMutation.isPending} data-testid="button-submit">
                      {createMutation.isPending ? "Creating..." : "Create Test"}
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <div>
          <SampleDataNotice counts={["tests", "findings"]} />
        </div>

        <div>
          <GlassCard>
            <div className="flex flex-col md:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search tests by summary or type..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                  data-testid="input-search"
                />
              </div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-48" data-testid="select-filter-status">
                  <Filter className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="Filter by status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="in-progress">In Progress</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value={NOT_KNOWN_FILTER} data-testid="option-filter-not-known">{NOT_KNOWN_LABEL}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={clientFilter} onValueChange={setClientFilter}>
                <SelectTrigger className="w-full md:w-48" data-testid="select-filter-client">
                  <Filter className="w-4 h-4 mr-2" />
                  <SelectValue placeholder="Filter by client" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Clients</SelectItem>
                  {clients.map((client) => (
                    <SelectItem key={client.id} value={client.id}>
                      {client.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {/* By source (lib/sourceLabels.ts), as the Risks page filters: a plain select. */}
              <label className="flex flex-col gap-1 md:w-64">
                <span className="sr-only">{SOURCE_FILTER_LABEL}</span>
                <select
                  value={sourceFilter}
                  onChange={(e) => setSourceFilter(e.target.value)}
                  aria-label={SOURCE_FILTER_LABEL}
                  className="rounded-lg border border-border/60 bg-surface-1/50 px-3 py-2 text-[13px] text-foreground"
                  data-testid="select-filter-source"
                >
                  <option value="all">{SOURCE_FILTER_ALL}</option>
                  <option value="backend">{SOURCE_FILTER_BACKEND}</option>
                  <option value="direct">{SOURCE_FILTER_DIRECT}</option>
                  <option value="none">{SOURCE_FILTER_NONE}</option>
                </select>
              </label>
            </div>
          </GlassCard>
        </div>

        {news !== null && <NewsShown says={NEWS_SAID[news.which]} since={news.since} onAll={() => setNews(null)} />}

        <div>
          <div className="grid gap-6">
            {/* A failed read of the list again takes no row away: a running scan's Stop is on its row. */}
            {testsFailed && tests.length > 0 && (
              <p className="text-[13px] text-muted-foreground" data-testid="text-tests-as-last-read">
                Could not load tests: {errorMessage(testsError)}. The rows below are as last read, and a Stop is sent all the same.
              </p>
            )}
            {/* The rows there are, whatever became of the last read; without any, why. */}
            {filteredTests.length > 0 ? (
              filteredTests.map((test, index) => {
                const client = clients.find((c) => c.id === test.clientId);
                const site = sites.find((s) => s.id === test.siteId);
                const recordPillFor = recordSourcePill(test);
                const directReport = (
                  <StopReport
                    report={stopReports.reports[test.id]}
                    status={`its record says ${test.status}`}
                    readAt={testsReadAt > 0 ? testsReadAt : null}
                    testId={`stop-report-${test.id}`}
                  />
                );

                return (
                  <div
                    key={test.id}
                  >
                    <GlassCard className="hover-elevate">
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="min-w-0 flex-1 basis-56 space-y-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-xl font-semibold" data-testid={`text-test-type-${test.id}`}>
                                {(test.testType ?? "type not said").replace(/[-_]/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                              </h3>
                              <Badge variant={getStatusColor(test.status)} data-testid={`badge-status-${test.id}`}>
                                {getStatusIcon(test.status)}
                                <span className="ml-1">{test.status === NOT_KNOWN_STATUS ? NOT_KNOWN_LABEL : test.status}</span>
                              </Badge>
                              {/* The reading stands on a scan that may still be running: said beside its status, which is unchanged. */}
                              {test.status !== NOT_KNOWN_STATUS && notKnownToEngine(test) && (
                                <span data-testid={`pill-not-known-${test.id}`}>
                                  <StatusPill tone="neutral">{NOT_KNOWN_LABEL}</StatusPill>
                                </span>
                              )}
                              {test.severity && (
                                <Badge variant={getSeverityColor(test.severity)} data-testid={`badge-severity-${test.id}`}>
                                  {test.severity}
                                </Badge>
                              )}
                              {recordPillFor && (
                                <span data-testid={`pill-record-source-${test.id}`} data-source={recordPillFor.source}>
                                  <StatusPill tone={recordPillFor.tone}>{recordPillFor.text}</StatusPill>
                                </span>
                              )}
                            </div>
                            <RunningSince test={test} testId={`text-running-since-${test.id}`} />
                            {test.summary && (
                              <p className="text-muted-foreground" data-testid={`text-summary-${test.id}`}>
                                {test.summary}
                              </p>
                            )}
                            {/* Adopted from the record (server/backend-adoption.ts): said by source, beside the row. */}
                            {adoptedFromRecord(test.findings) && (
                              <p className="text-[12px] text-muted-foreground" data-testid={`text-adopted-${test.id}`}>{ADOPTED_FROM_RECORD}</p>
                            )}
                            {/* Not known to the engine: who recorded it and when, or since when the reading stands. */}
                            {notKnownToEngine(test) && (
                              <p className="text-[12px] text-muted-foreground" data-testid={`text-not-known-${test.id}`}>
                                {notKnownNoteOf(test)}
                              </p>
                            )}
                            {!backendToo(test) && directReport}
                          </div>
                          <div className="flex gap-2">
                            {unfinishedRunOf(test) && !backendToo(test) && (
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => stopDirectly(test.id)}
                                data-testid={`button-stop-${test.id}`}
                              >
                                <Square className="w-4 h-4 mr-1" />
                                {stopMutation.isPending && stopMutation.variables === test.id ? "Stopping… (press to resend)" : "Stop"}
                              </Button>
                            )}
                            {backendScanIdOf(test.findings) !== null && (
                              <Button size="icon" variant="ghost" aria-label="Permissions of this scan" title="Permissions of this scan"
                                onClick={() => setPermissionsOf(backendScanIdOf(test.findings))} data-testid={`button-permissions-${test.id}`}>
                                <ToggleRight className="w-4 h-4" />
                              </Button>
                            )}
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => {
                                setEditingTest(test);
                                setIsEditDialogOpen(true);
                              }}
                              aria-label="Change this test"
                              data-testid={`button-edit-${test.id}`}
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button size="icon" variant="ghost" aria-label="Delete this test" data-testid={`button-delete-${test.id}`}>
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Delete Test</AlertDialogTitle>
                                  <AlertDialogDescription data-testid={`text-delete-warning-${test.id}`}>
                                    {failsafeOnly(test) && !noStopCanBeSent(test)
                                      ? "This scan may still be running. The engine gave it an id no Stop is offered " +
                                        "for (only space), but a stop can still reach it by that id: deleting it sends " +
                                        "that stop first, and deletes the test only once the engine accepts it; if it " +
                                        "does not, nothing is deleted. This action cannot be undone."
                                      : noStopCanBeSent(test)
                                      ? "This scan may still be running, and the engine gave it no run id a stop can " +
                                        "name, so no stop can be sent: deleting it only removes its record here, and " +
                                        "the run, if it is running, goes on. Stop it from the Failsafe console first " +
                                        "(pause, stand down or terminate the engine). Deleting it anyway sends no stop. " +
                                        "This action cannot be undone."
                                      : unfinishedRunOf(test)
                                      ? `This scan's engine run ${unfinishedRunOf(test)} may still be running. Deleting ` +
                                        "it sends the engine a stop first, and deletes the test only once the engine " +
                                        "accepts the stop; if it does not, nothing is deleted and the scan keeps its " +
                                        "Stop. This action cannot be undone."
                                      : "Are you sure you want to delete this test? This action cannot be undone."}
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction
                                    onClick={() => deleteMutation.mutate({ id: test.id, force: noStopCanBeSent(test) })}
                                    data-testid={`button-confirm-delete-${test.id}`}
                                  >
                                    {noStopCanBeSent(test) ? "Delete without a stop" : "Delete"}
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        </div>

                        {/* Athena-Backend has a stop of its own for it: both are here, neither
                            waits for the other, and what each answered is said apart. */}
                        {backendToo(test) && (
                          <BackendStops
                            testId={test.id}
                            findings={test.findings}
                            directTestId={`button-stop-${test.id}`}
                            onDirect={() => stopDirectly(test.id)}
                            directPending={stopMutation.isPending && stopMutation.variables === test.id}
                            directReport={directReport}
                          />
                        )}

                        {/* The engine gave this scan no run id a stop can name: no
                            Stop here, and what stops it said in its place. */}
                        {failsafeOnly(test) && (
                          <div className="space-y-2">
                            {!backendToo(test) && <NoStopPanel testId={test.id} />}
                            <p className="text-sm text-muted-foreground" data-testid={`text-no-stop-record-${test.id}`}>
                              This app cannot ask the engine about a scan with no run id, so its record stays running
                              after the engine has stopped it, and counts toward Max Concurrent Tests whenever the
                              engine&apos;s list of live runs cannot be read. Once it has stopped, delete this record to
                              free its place.
                            </p>
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="flex items-center gap-2 text-sm">
                            <Calendar className="w-4 h-4 text-muted-foreground" />
                            <span className="text-muted-foreground">Started:</span>
                            <span data-testid={`text-started-${test.id}`}>
                              {Number.isNaN(new Date(test.startedAt ?? Number.NaN).getTime()) ? "not said" : format(new Date(test.startedAt), "MMM dd, yyyy")}
                            </span>
                          </div>
                          {client ? (
                            <div className="flex items-center gap-2 text-sm">
                              <span className="text-muted-foreground">Client:</span>
                              <span className="font-medium" data-testid={`text-client-${test.id}`}>
                                {client.name}
                              </span>
                            </div>
                          ) : test.clientId === null ? (
                            // A scan adopted from the backend record under an engagement no client here names: no client is made up for it.
                            <div className="flex items-center gap-2 text-sm">
                              <span className="text-muted-foreground">Client:</span>
                              <span className="text-muted-foreground" data-testid={`text-client-${test.id}`}>{NOT_LINKED_TO_CLIENT}</span>
                            </div>
                          ) : null}
                          {site && (
                            <div className="flex items-center gap-2 text-sm">
                              <MapPin className="w-4 h-4 text-muted-foreground" />
                              <span className="text-muted-foreground">Site:</span>
                              <span data-testid={`text-site-${test.id}`}>{site.name}</span>
                            </div>
                          )}
                        </div>

                        {/* By the counts too: a test recorded with only "Critical
                            Count: 2" has a total of 0, and hid its criticals here. */}
                        {reportedTotal(test) > 0 && (
                          <div className="border-t border-border pt-4">
                            <div className="flex items-center gap-2 mb-3">
                              <AlertTriangle className="w-4 h-4 text-primary" />
                              <span className="font-semibold" data-testid={`text-found-${test.id}`}>
                                {reportedTotal(test)} Vulnerabilities Found
                              </span>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                              {test.criticalCount > 0 && (
                                <div className="text-sm">
                                  <span className="text-muted-foreground">Critical:</span>{" "}
                                  <span className="font-semibold text-destructive" data-testid={`text-critical-${test.id}`}>
                                    {test.criticalCount}
                                  </span>
                                </div>
                              )}
                              {test.highCount > 0 && (
                                <div className="text-sm">
                                  <span className="text-muted-foreground">High:</span>{" "}
                                  <span className="font-semibold" data-testid={`text-high-${test.id}`}>
                                    {test.highCount}
                                  </span>
                                </div>
                              )}
                              {test.mediumCount > 0 && (
                                <div className="text-sm">
                                  <span className="text-muted-foreground">Medium:</span>{" "}
                                  <span data-testid={`text-medium-${test.id}`}>{test.mediumCount}</span>
                                </div>
                              )}
                              {test.lowCount > 0 && (
                                <div className="text-sm">
                                  <span className="text-muted-foreground">Low:</span>{" "}
                                  <span data-testid={`text-low-${test.id}`}>{test.lowCount}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {test.findings != null && (
                          <div className="border-t border-border pt-4">
                            <div className="flex items-center gap-2 mb-2">
                              <FileText className="w-4 h-4 text-muted-foreground" />
                              <span className="font-semibold">Findings</span>
                            </div>
                            <p className="text-sm text-muted-foreground" data-testid={`text-findings-${test.id}`}>
                              {renderFindings(test.findings)}
                            </p>
                          </div>
                        )}
                      </div>
                    </GlassCard>
                  </div>
                );
              })
            ) : testsFailed && tests.length === 0 ? (
              // A failed read is not an empty record: say so, not "No Tests Found".
              <GlassCard>
                <div className="text-center py-12">
                  <Shield className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                  <p className="text-muted-foreground">
                    Could not load tests: {errorMessage(testsError)}
                  </p>
                </div>
              </GlassCard>
            ) : searchQuery || statusFilter !== "all" || clientFilter !== "all" || sourceFilter !== "all" ? (
              <GlassCard>
                <h3 className="text-base font-semibold">{say(WORDS.noTestFits.head, tests.length)}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{say(WORDS.noTestFits.line, tests.length)}</p>
              </GlassCard>
            ) : (
              <EmptyPage title="No test on record yet"
                action={<Button asChild><Link href="/athena">Scan an AI system</Link></Button>}
                steps={[["Choose a system", "of a client on record"], ["Run a scan", "it can be stopped at any time"], ["Read what it found", "and test each repair again"]]}>
                {say(WORDS.noTestYet)}
              </EmptyPage>
            )}
          </div>
        </div>

        {/* What one scan may do, and what it did not do because of it. */}
        <Dialog open={permissionsOf !== null} onOpenChange={(open) => { if (!open) setPermissionsOf(null); }}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>What this scan may do</DialogTitle></DialogHeader>
            {permissionsOf !== null && <ScanPermissionsPanel scan={permissionsOf} />}
          </DialogContent>
        </Dialog>

        {/* Edit Dialog */}
        <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit Test</DialogTitle>
            </DialogHeader>
            {editingTest && (
              <form onSubmit={handleEditTest} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="testType">Test Type *</Label>
                    <Select name="testType" required defaultValue={editingTest.testType}>
                      <SelectTrigger data-testid="select-edit-test-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="penetration-test">Penetration Test</SelectItem>
                        <SelectItem value="vulnerability-scan">Vulnerability Scan</SelectItem>
                        <SelectItem value="code-review">Code Review</SelectItem>
                        <SelectItem value="social-engineering">Social Engineering</SelectItem>
                        <SelectItem value="compliance-audit">Compliance Audit</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {editingRun ? (
                    <div className="space-y-2">
                      <Label>Status</Label>
                      <p className="text-sm pt-2" data-testid="text-edit-status">{editingTest.status}</p>
                    </div>
                  ) : (
                  <div className="space-y-2">
                    <Label htmlFor="status">Status *</Label>
                    <Select name="status" required defaultValue={editingTest.status}>
                      <SelectTrigger data-testid="select-edit-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pending">Pending</SelectItem>
                        <SelectItem value="in-progress">In Progress</SelectItem>
                        <SelectItem value="completed">Completed</SelectItem>
                        <SelectItem value="failed">Failed</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  )}
                </div>

                {editingRun && (
                  <p className="text-sm text-muted-foreground rounded-lg border border-border p-3" data-testid="text-edit-engine-owned">
                    Recorded by the engine from {editingRun}: its status, severity and counts
                    {editingTest.status !== "completed"
                      ? " (none until it completes)"
                      : countsNotRecorded(editingTest)
                        ? " (counts not recorded)"
                        : ` (${reportedTotal(editingTest)} found; ${editingTest.criticalCount} critical, ${editingTest.highCount} high, ${editingTest.mediumCount} medium, ${editingTest.lowCount} low)`}
                    {" "}and its results are the engine&apos;s, and are not edited here. The summary, the test type and
                    the notes are yours.
                  </p>
                )}

                {!editingRun && (
                <div className="space-y-2">
                  <Label htmlFor="severity">Severity</Label>
                  <Select name="severity" defaultValue={editingTest.severity ?? "none"}>
                    <SelectTrigger data-testid="select-edit-severity">
                      <SelectValue placeholder="Select severity" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      <SelectItem value="critical">Critical</SelectItem>
                      <SelectItem value="high">High</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="low">Low</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="summary">Summary</Label>
                  <Input
                    name="summary"
                    placeholder="Test summary..."
                    defaultValue={editingTest.summary || ""}
                    data-testid="input-edit-summary"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="findings">{editingRun ? "Notes" : "Findings"}</Label>
                  <Textarea
                    name="findings"
                    placeholder={editingRun ? "Your notes on this scan..." : "Detailed findings..."}
                    rows={4}
                    defaultValue={
                      editingRun
                        ? notesOf(editingTest.findings) ?? ""
                        : editingTest.findings != null ? renderFindings(editingTest.findings) : ""
                    }
                    data-testid="input-edit-findings"
                  />
                </div>

                {!editingRun && (
                <>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="vulnerabilitiesFound">Total Vulnerabilities</Label>
                    <Input
                      type="number"
                      name="vulnerabilitiesFound"
                      defaultValue={editingTest.vulnerabilitiesFound}
                      min="0"
                      data-testid="input-edit-vulnerabilities"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="criticalCount">Critical Count</Label>
                    <Input
                      type="number"
                      name="criticalCount"
                      defaultValue={editingTest.criticalCount}
                      min="0"
                      data-testid="input-edit-critical"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="highCount">High</Label>
                    <Input
                      type="number"
                      name="highCount"
                      defaultValue={editingTest.highCount}
                      min="0"
                      data-testid="input-edit-high"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="mediumCount">Medium</Label>
                    <Input
                      type="number"
                      name="mediumCount"
                      defaultValue={editingTest.mediumCount}
                      min="0"
                      data-testid="input-edit-medium"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lowCount">Low</Label>
                    <Input
                      type="number"
                      name="lowCount"
                      defaultValue={editingTest.lowCount}
                      min="0"
                      data-testid="input-edit-low"
                    />
                  </div>
                </div>
                </>
                )}

                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setIsEditDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={updateMutation.isPending} data-testid="button-edit-submit">
                    {updateMutation.isPending ? "Updating..." : "Update Test"}
                  </Button>
                </div>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
