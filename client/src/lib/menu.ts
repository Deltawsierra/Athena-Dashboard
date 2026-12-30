/**
 * Where each page of this console stands: the one list the rail, the menu of a phone, the page finder
 * and the tab strips are all drawn from (components/AppShell.tsx, components/PageFinder.tsx).
 *
 * Athena is the defending side: test before release, repair what was found, look again after the release, recover
 * after an incident, and show the evidence. The groups follow that work. Every address is the one the
 * page always had; only where it is listed is decided here.
 *
 * THE RULES, held by tests/the-menu-has-a-place-for-every-page.test.tsx:
 *   - the stops come first and stand outside the groups, so none is ever folded away;
 *   - a group has at most MOST_AT_ONCE entries, and one group is open at a time;
 *   - a tab strip has at most MOST_AT_ONCE tabs;
 *   - every page that has an address is in exactly one place.
 */
import {
  Activity, AlertTriangle, Archive, BellRing, BookA, Bug, Boxes, Brain, ClipboardList, Coins, FileCheck2, FileSearch, FileSignature, FileText, FolderOpen, Gauge, GitBranch, Inbox,
  ArrowLeftRight, KeyRound, Landmark, ListChecks, ListTodo, LifeBuoy, MessageSquare, OctagonX, Scale, ScanEye, ScanLine, ScrollText, SearchCheck, Settings as SettingsIcon, ShieldAlert,
  ShieldQuestion, Siren, SlidersHorizontal, Trash2, UserCheck, Users, UserSearch, Waypoints, Wrench, type LucideIcon, ToggleRight,
} from "lucide-react";

export const MOST_AT_ONCE = 7;

/** One page behind an entry, as its tab strip lists it. */
export interface MenuTab {
  path: string;
  label: string;
  /** What else a person may call it: the finder looks here too. */
  words?: string;
}

export interface MenuEntry extends MenuTab {
  icon: LucideIcon;
  /** For administrators alone: absent for everybody else, as its route is. */
  admin?: boolean;
  /** The pages that share this entry, its own first. Absent where the entry is one page. */
  tabs?: readonly MenuTab[];
}

export interface MenuGroup {
  key: string;
  label: string;
  entries: readonly MenuEntry[];
}

/**
 * The screens under /authority, by the key in their address. A label is the page's title as well.
 * `words` holds what a screen was called before.
 */
const SCREENS = {
  release: { label: "Release decision", words: "release gate go live approve" },
  workflows: { label: "Approved workflows", words: "authority approvals" },
  contracts: { label: "What each tool may do", words: "tool contracts permissions" },
  criteria: { label: "Acceptance criteria", words: "pass limits" },
  runs: { label: "Measured results", words: "measured runs metrics" },
  lists: { label: "Checklists", words: "fixed lists fraud follow-through" },
  looked: { label: "Test coverage", words: "what was looked at stages" },
  connections: { label: "Connections", words: "ways in routes suppliers" },
  outside: { label: "Results from other tools", words: "outside reports scanners" },
  records: { label: "Open tasks", words: "records to act on promised fixes copies devices failure cards people affected suppliers today" },
  repairs: { label: "Repair plans", words: "plans of repairs remediation" },
  handovers: { label: "From Achilles", words: "handovers red team got through handed over weak spot both sides learning loop" },
  learned: { label: "What we learned", words: "lessons learning loop which check which repair holds order contract hold take back" },
  outcomes: { label: "Time to fix and false alarms", words: "time and wrong alarms outcomes" },
  gateway: { label: "Gateway", words: "blocking watching firewall" },
  unanswered: { label: "When the gateway does not answer", words: "without an answer delay fail open closed" },
  chains: { label: "Who allowed each action", words: "authority chains effects" },
  reach: { label: "What it can reach", words: "reach map blast radius" },
  watched: { label: "Records still arriving", words: "what still arrives quiet collector" },
  recovery: { label: "Recovery records", words: "incident steps scope" },
  back: { label: "Back to service", words: "way back gates retests owed" },
  own: { label: "Incidents in our products", words: "our own incidents" },
  incident: { label: "Was this a break-in?", words: "incident judgments what happened who did it breach" },
  taken: { label: "Keys of an incident", words: "stolen leaked taken keys still accepted issuer refused revoked rotate" },
  destinations: { label: "Where data may go", words: "data rules held classes fields tickets e-mail outside connectors" },
  obligations: { label: "Laws it is bound by", words: "legal obligations law regulation version replaced superseded why" },
  package: { label: "One workflow, one package", words: "assurance package auditor recommendation limits print" },
  agreement: { label: "Which agreement a test runs under", words: "agreement a b watch only enforce contract versions counts as evidence" },
  crossovers: { label: "Crossovers", words: "crossover pairs harm good work not done watched held back twice" },
  traces: { label: "Who can read what the AI was asked?", words: "logs trace store prompts answers keys links access" },
  keys: { label: "What stops working if I turn this key off?", words: "keys revoke rotate dependents dns name uses" },
} as const;

export type ScreenKey = keyof typeof SCREENS;
export const isScreen = (name: string | undefined): name is ScreenKey => name !== undefined && Object.hasOwn(SCREENS, name);
export const screenLabel = (key: ScreenKey): string => SCREENS[key].label;

const screen = (key: ScreenKey): MenuTab => ({ path: `/authority/${key}`, ...SCREENS[key] });
/** An entry of one or more of those screens: it opens the first. */
const screens = (icon: LucideIcon, keys: readonly ScreenKey[], label?: string): MenuEntry => ({
  ...screen(keys[0]), ...(label === undefined ? {} : { label }), icon, ...(keys.length > 1 ? { tabs: keys.map(screen) } : {}),
});

const PROTECTION: MenuTab = { path: "/ask/protection", label: "Does it work on every way in?", words: "ipv6 region session firewall stopped rule manifest" };

/** Above the groups, on every page. The stops first: nothing folds them away. */
export const PINNED: readonly MenuEntry[] = [
  { path: "/stops", label: "Stops", icon: OctagonX, words: "stop pause emergency kill switch achilles minotaur" },
  { path: "/failsafe", label: "Failsafe", icon: ShieldAlert, admin: true, words: "pause stand down terminate resume engine" },
  // Many a page names it as where the kill switch is.
  { path: "/ai-control", label: "AI Control", icon: SlidersHorizontal, admin: true, words: "kill switch release limits" },
  { path: "/dashboard", label: "Overview", icon: Landmark, words: "start home" },
];

export const GROUPS: readonly MenuGroup[] = [
  {
    key: "release", label: "Check before release", entries: [
      screens(ShieldQuestion, ["release", "workflows", "contracts", "criteria", "runs", "lists"]),
      { path: "/clients", label: "Deployments", icon: Boxes, words: "clients sites systems" },
      { path: "/athena", label: "Scan an AI system", icon: ScanEye, words: "athena agent" },
      { path: "/pentest", label: "Penetration test", icon: ScanLine, words: "pentest scanner web" },
      { path: "/tests", label: "Tests", icon: ListChecks, words: "scans results history" },
      {
        path: "/engagements", label: "Engagements", icon: ClipboardList, words: "scope authorization testing window", tabs: [
          { path: "/engagements", label: "Engagements", words: "scope authorization testing window" },
          { path: "/engagements/contracts", label: "Customers' contracts", words: "contract signed agreed register take back permission clause" },
        ],
      },
      screens(Gauge, ["looked", "connections", "outside"]),
    ],
  },
  {
    key: "repair", label: "Fix what was found", entries: [
      { path: "/findings", label: "Findings and risks", icon: AlertTriangle, words: "vulnerabilities issues severity" },
      screens(ArrowLeftRight, ["handovers", "learned"]),
      screens(ListTodo, ["records"]),
      screens(Wrench, ["repairs", "outcomes"]),
      screens(KeyRound, ["keys"], "Before a key goes off"),
      { path: "/classify-cve", label: "CVE lookup", icon: Bug, words: "cve classifier vulnerability loaded models" },
    ],
  },
  {
    key: "operation", label: "After release", entries: [
      { ...screens(Waypoints, ["gateway", "unanswered"]), tabs: [screen("gateway"), screen("unanswered"), PROTECTION] },
      {
        path: "/alerts", label: "Alerts", icon: BellRing, words: "alert policy table", tabs: [
          { path: "/alerts", label: "The table" },
          { path: "/alerts/acting-alone", label: "What Athena may do alone", words: "steps ladder slow hold refuse by itself autonomy judge cases" },
          { path: "/alerts/finding", label: "A finding", words: "how far a finding went" },
          { path: "/alerts/repair", label: "A repair", words: "whether a repair held" },
          { path: "/alerts/logs", label: "Logs that came in", words: "batches decoys timeline paths looked for" },
          { path: "/alerts/files", label: "Files that came in", words: "admissions admitted withdraw models signatures packages supplier" },
          { path: "/alerts/visitors", label: "AI assistants that visit", words: "known assistants limit crawler shopping agent" },
        ],
      },
      screens(GitBranch, ["chains", "reach"], "Actions and reach"),
      {
        path: "/kept/routes", label: "AI use at work", icon: UserSearch, tabs: [
          { path: "/kept/routes", label: "AI routes", words: "models asked for" },
          { path: "/kept/assistants", label: "Assistants", words: "employees computers copilots" },
          { path: "/kept/confirmations", label: "Confirmations", words: "payee call back consent fraud" },
          { path: "/kept/people", label: "Notices about people", words: "exposed person privacy" },
        ],
      },
      screens(Inbox, ["watched"]),
      { path: "/ai-health", label: "System health", icon: Activity, words: "ai health cpu memory detection" },
      { path: "/classifiers", label: "Classifiers", icon: Brain, words: "detection models accuracy" },
    ],
  },
  {
    key: "incident", label: "After an incident", entries: [
      { ...screens(SearchCheck, ["incident"]), tabs: [screen("incident"), screen("taken"), { path: "/ask/open", label: "What is still open after it?", words: "taken over account take back sessions closed" }] },
      { path: "/ask/access", label: "Who still has access?", icon: UserCheck, words: "authority supplier contract ended leavers rights" },
      screens(ScrollText, ["traces"], "Who reads the AI's log?"),
      { path: "/ask/loaded", label: "What did it load?", icon: FileSearch, words: "program dll library signature signed files endpoint" },
      screens(LifeBuoy, ["recovery", "back"], "Recovery"),
      { path: "/economics", label: "What an incident costs", icon: Coins, words: "economics economic exposure loss insurance money" },
      screens(Siren, ["own"]),
    ],
  },
  {
    key: "audit", label: "Show an auditor", entries: [
      { path: "/assurance", label: "Assurance record", icon: ShieldQuestion, words: "decisions evidence gaps claims receipt aibom" },
      screens(FileSignature, ["package", "agreement", "crossovers"]),
      {
        path: "/compliance", label: "Compliance", icon: Scale, words: "controls asvs framework",
        tabs: [{ path: "/compliance", label: "Compliance", words: "controls asvs framework" }, screen("obligations")],
      },
      { path: "/evidence", label: "Evidence", icon: FileCheck2, admin: true, words: "evidence pack proof" },
      { path: "/rule-map", label: "Evidence and rules", icon: ScrollText, admin: true, words: "rule map regulation law" },
      { path: "/documents", label: "Documents", icon: FolderOpen, words: "files reports upload" },
      { path: "/audit-logs", label: "Audit logs", icon: FileText, admin: true, words: "activity who did what" },
    ],
  },
  {
    key: "administration", label: "Administration", entries: [
      { path: "/admin", label: "Teams", icon: Users, admin: true, words: "people users accounts roles" },
      {
        path: "/permissions", label: "Permissions", icon: ToggleRight, words: "what a scan may do allow turn on off lock defaults email tickets start", tabs: [
          { path: "/permissions", label: "Permissions", words: "what a scan may do allow turn on off lock defaults email tickets start" },
          { path: "/permissions/weakened", label: "Weakened guards", words: "guard turned off lowered paused second person seen" },
        ],
      },
      { path: "/settings", label: "Settings", icon: SettingsIcon, admin: true, words: "configuration keys" },
      {
        path: "/kept", label: "What is kept", icon: Archive, words: "retention records how long",
        tabs: [{ path: "/kept", label: "What is kept", words: "retention records how long" }, screen("destinations")],
      },
      { path: "/bank-words", label: "A bank's own words", icon: BookA, admin: true, words: "banking terms glossary publications" },
      { path: "/deletion", label: "Deletion", icon: Trash2, admin: true, words: "delete client erase" },
      { path: "/ai-chat", label: "AI Chat", icon: MessageSquare, words: "assistant ask" },
    ],
  },
];

/** Where a page stands: its group (null above the groups), its entry, and the tab that is open. */
export interface Place { group: MenuGroup | null; entry: MenuEntry; tab: MenuTab }

const PLACES: readonly Place[] = [
  ...PINNED.map((entry) => ({ group: null, entry, tab: entry })),
  ...GROUPS.flatMap((group) => group.entries.flatMap((entry) => (entry.tabs ?? [entry]).map((tab) => ({ group, entry, tab })))),
];

/** Every page, in the order of the menu, as `isAdmin` may open them. */
export const placesFor = (isAdmin: boolean): readonly Place[] => PLACES.filter(({ entry }) => entry.admin !== true || isAdmin);

/** The place of the address `path`: of the pages it is, or is under, the one with the longest address. */
export function placeOf(path: string): Place | null {
  // Its bare address opens the approved workflows, as it always has.
  const at = path === "/authority" || path === "/authority/" ? "/authority/workflows" : path;
  return PLACES.filter(({ tab }) => at === tab.path || at.startsWith(`${tab.path}/`))
    .reduce<Place | null>((best, one) => (best === null || one.tab.path.length > best.tab.path.length ? one : best), null);
}

/** The tabs of the strip that `path` stands in; none where its entry is one page. */
export const tabsAt = (path: string): readonly MenuTab[] => placeOf(path)?.entry.tabs ?? [];

/**
 * A deployment id as a page will put it in a read's path or a link: letters, digits,
 * '-' and '_' only (Athena-Backend's are UUIDs). ?deployment= is whatever the link
 * says, so anything else -- "..", "/", "?", "#", "%" -- would walk the read off this
 * deployment's record onto another route; such a link reads nothing.
 */
export const DEPLOYMENT_ID = /^[0-9A-Za-z][0-9A-Za-z_-]*$/;

/** `path`, about the deployment the address in hand is about: going from one screen of the record to another keeps it. */
export function aboutTheSame(path: string, location: string, search: string): string {
  if (!path.startsWith("/authority/") || !/^\/authority(\/|$)/.test(location)) return path;
  const deployment = new URLSearchParams(search).get("deployment") ?? "";
  return DEPLOYMENT_ID.test(deployment) ? `${path}?deployment=${encodeURIComponent(deployment)}` : path;
}
