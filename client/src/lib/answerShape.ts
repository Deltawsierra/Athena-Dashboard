/**
 * What an answer has to hold before a page draws from it. An answer that came whole in form and lacks a list or a
 * part (an older server, a proxy's page, half an answer) is not that list empty and not that part at zero: the read
 * fails with a sentence that names what lacks, and the page says "could not be read" as it does of any failed read.
 *
 * Named here is only what a page cannot be drawn without. What a page reads part by part and says by itself is not:
 * the kill switch's settings (pages/AIControlPanel.tsx) and every list a stop is pressed from say it where they are
 * read, so that no answer takes a stop away.
 */
type Need = "text" | "list" | "list or null" | "part" | Parts | Rows;
interface Parts { readonly [part: string]: Need }
/** A list, and what each row of it has to hold. */
type Rows = readonly [Parts];

const DEPLOYMENT = "/api/assurance/deployments/[^/]+";
/** A map of rules is shown whole or not at all: one that is switched on has every list. */
const RULE_MAP: Need = { rules: [{ addresses: "list", coming: "list" }], rows: [{ records: "list", notShown: "list" }], periods: "list" };
const NEEDS: ReadonlyArray<readonly [RegExp, Need]> = ([
  ["/api/(clients|sites|tests|users|users/assignable|classifiers|ai-health|api-keys)", "list"],
  ["/api/documents", [{ title: "text", documentType: "text" }]],
  ["/api/logs", [{ action: "text", timestamp: "text" }]],
  ["/api/loaded-models", "list or null"],
  ["/api/(sample-data|engine/runs)", "part"],
  ["/api/clients/[^/]+/sites-and-runs", { client: "part", sites: "list", runs: "list or null" }],
  ["/api/compliance/[^/]+", { summary: "part", rows: [{ state: "text" }] }],
  ["/api/findings/summary", { open: "part", byMonth: "list", byEnvironment: "list", byClient: "list", topOpen: "list" }],
  ["/api/findings", { findings: "list", counts: "part" }],
  ["/api/record/engagements", { engagements: "list or null", scans: "list or null", deployments: "list or null" }],
  ["/api/record/clients/[^/]+/findings", { findings: "list", deployments: "list" }],
  ["/api/failsafe/state", { awaitingSignatures: "list", ready: "list", recent: "list" }],
  ["/api/assurance/(deployments|assets|providers|unknowns|findings)", "list"],
  ["/api/assurance/rule-map", { state: "text" }],
  [`${DEPLOYMENT}/approved-workflows`, { approved: [{ tools: "list" }] }],
  [`${DEPLOYMENT}/recovery-records`, { deployment: "text", incidents: "list" }],
  [`${DEPLOYMENT}/decision-history`, { deployment: "text", transitions: "list" }],
  [`${DEPLOYMENT}/decision-support`, { claims: { contradicted: "list", stale: "list", unknown: "list" } }],
  [`${DEPLOYMENT}/authority-chains`, { chains: "list", verdictCensus: "part" }],
  [`${DEPLOYMENT}/coverage-manifest`, "part"],
] as Array<[string, Need]>).map(([path, need]) => [new RegExp(`^${path}$`), need] as const);

const isRows = (need: Need): need is Rows => Array.isArray(need);

/** The first part of `need` that `body` does not hold, by name; null when it holds them all. */
function without(body: unknown, need: Need, name: string): string | null {
  if (need === "text") return typeof body === "string" ? null : name;
  if (need === "list or null" && body === null) return null;
  if (need === "list" || need === "list or null") return Array.isArray(body) ? null : name;
  if (typeof body !== "object" || body === null) return name;
  if (need === "part") return null;
  if (isRows(need)) return Array.isArray(body) ? body.map((row) => without(row, need[0], "a row")).find((lacks) => lacks !== null) ?? null : name;
  for (const [part, inner] of Object.entries(need)) {
    const lacks = without((body as Record<string, unknown>)[part], inner, part);
    if (lacks !== null) return lacks;
  }
  return null;
}

/** What `body`, answered on `url`, lacks for a page to be drawn from it, as a sentence; null when it lacks nothing that is named here. */
export function lackingIn(url: string, body: unknown): string | null {
  const path = url.split("?")[0];
  const need = NEEDS.find(([pattern]) => pattern.test(path))?.[1];
  const lacks = need === undefined ? null
    : without(body, need, "") ?? (path === "/api/assurance/rule-map" && (body as { state: string }).state === "on" ? without(body, RULE_MAP, "") : null);
  return lacks === null ? null : `this server's answer lacks ${lacks === "" ? "what this page is drawn from" : `"${lacks}"`}`;
}
