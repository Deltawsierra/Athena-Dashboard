/**
 * Finding text is data (item 55, the dashboard half): an inventory over the
 * client's source, read with the TypeScript compiler API (never a regex over
 * source), of every place text could become markup, script, a link, or a saved
 * file's name -- and the hostile inputs for the one thing that names a saved
 * file (lib/appFile.ts safeFileName).
 *
 * Fails for, anywhere in client/src (the shadcn kit in components/ui included):
 *   - a markup or script sink: `dangerouslySetInnerHTML`, `srcDoc`, an
 *     assignment to innerHTML, outerHTML or srcdoc, insertAdjacentHTML,
 *     document.write(ln), createContextualFragment, DOMParser's
 *     parseFromString, eval, `new Function`, a timer handed a string;
 *   - window.open: the desktop app opens no URL (electron-main.cjs), and a
 *     page that opened one would open what a target chose;
 *   - a computed `src` on an iframe, frame, script, embed or object;
 *   - a computed `href` on a link, or an assignment to `.href`, that is not on
 *     HREF_ALLOWED below, exact, with why it is the app's own address -- a URL
 *     from a finding is TargetUrl's text with a copy button, never a link;
 *   - a saved file's name (`.download = ...`) that is not safeFileName(...);
 *   - a CSV export (a "text/csv" or ".csv" string) anywhere but the one file that
 *     may write one, CSV_WRITER below, which makes its text by the one rule for a
 *     CSV (shared/inert-csv.ts, held by
 *     tests/an-exported-cell-starts-no-formula-and-reads-back-exactly.test.ts) and
 *     nothing else: no other file of the client reads that rule either.
 * An HREF_ALLOWED entry that no longer matches fails too.
 *
 * Every renderer of finding text is driven with the hostile payload (script
 * tag, img onerror, an unclosed tag, a formula, a 200 KB string, a
 * right-to-left override) on every screen by
 * tests/a-hostile-finding-renders-inert-on-every-screen.test.tsx; the exports
 * there (the incident pack) and here (every save's name).
 */
import { describe, expect, it } from "vitest";
import ts from "typescript";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

import { FILE_NAME_MAX, safeFileName } from "@/lib/appFile";

/* ---- the hostile inputs, for the one thing that names a saved file ------------- */

const HOSTILE: Array<{ name: string; input: string }> = [
  { name: "a script tag", input: `<script>alert(1)</script>.json` },
  { name: "an img with onerror", input: `<img src=x onerror="alert(1)">.json` },
  { name: "an unclosed tag", input: `<b class="x.json` },
  { name: "a formula", input: `=HYPERLINK("http://outside-host.example/","x").json` },
  { name: "a formula behind a plus", input: "+cmd|' /C calc'!A0.csv" },
  { name: "a formula behind an at sign", input: "@SUM(1+1)*cmd.json" },
  { name: "a formula behind a dash", input: "-2+3+cmd.json" },
  { name: "a formula behind a tab", input: "\t=1+1.json" },
  { name: "a formula behind a carriage return", input: "\r=1+1.json" },
  { name: "a right-to-left override", input: "invoice-‮gnp.exe" },
  { name: "zero-width and bidi isolates", input: "a​b⁦c⁩d﻿.json" },
  { name: "a path", input: "../../etc/passwd" },
  { name: "a Windows path", input: "..\\..\\Windows\\System32\\x.dll" },
  { name: "NULs and control characters", input: "a\u0000b\u0007c\u001Fd.json" },
  { name: "unpaired surrogates", input: "a\uD800b\uDC00c.json" },
  { name: "a reserved device name", input: "CON.json" },
  { name: "a hidden-file name", input: ".bashrc" },
  { name: "a very long string", input: `${"A".repeat(200 * 1024)}.json` },
];

describe("a saved file's name from finding text (safeFileName)", () => {
  for (const { name, input } of HOSTILE) {
    it(`${name}: a plain name, no path, no hidden or reordering character, no leading formula`, () => {
      const out = safeFileName(input);
      expect(out.length).toBeGreaterThan(0);
      expect(out.length).toBeLessThanOrEqual(FILE_NAME_MAX);
      expect(out).not.toMatch(/[<>:"/\\|?*]/);
      expect(out).not.toMatch(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/);
      expect(out).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
      expect(out).not.toMatch(/^[=+\-@.\s]/);
      expect(out).not.toMatch(/[.\s]$/);
      expect(out).not.toMatch(/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i);
    });
  }

  it("keeps an ordinary name as it is, and the extension of a long one", () => {
    expect(safeFileName("incident-pack-af1.json")).toBe("incident-pack-af1.json");
    expect(safeFileName("Q3 report.pdf")).toBe("Q3 report.pdf");
    expect(safeFileName(`${"A".repeat(500)}.json`)).toBe(`${"A".repeat(FILE_NAME_MAX - 5)}.json`);
    expect(safeFileName("invoice-‮gnp.exe")).toBe("invoice-gnp.exe");
    expect(safeFileName("<script>alert(1)</script>.json")).toBe("_script_alert(1)__script_.json");
  });

  it("removes a lone high surrogate and a lone low surrogate, and keeps a valid pair", () => {
    expect(safeFileName("a\uD83Db.json")).toBe("ab.json");
    expect(safeFileName("a\uDE00b.json")).toBe("ab.json");
    expect(safeFileName("a\uD83D\uDE00b.json")).toBe("a\uD83D\uDE00b.json");
  });

  it("is parsed by an engine with no regular-expression lookbehind (no lookbehind in lib/appFile.ts)", () => {
    const source = readFileSync(join(ROOT, "client", "src", "lib", "appFile.ts"), "utf8");
    expect(source).not.toMatch(/\(\?<[!=]/);
  });

  it("falls back when nothing is left, and cleans the fallback too", () => {
    expect(safeFileName("‮​...", "incident-pack.json")).toBe("incident-pack.json");
    expect(safeFileName("", "=bad/name.json")).toBe("bad_name.json");
    expect(safeFileName("   ")).toBe("download");
  });
});

/* ---- the inventory ---------------------------------------------------------------- */

const ROOT = resolve(import.meta.dirname, "..");
const CLIENT_SRC = join(ROOT, "client", "src");

/**
 * Each computed href, or assignment to `.href`, that is the app's own address,
 * with why. Exact: the file, and the attribute's or assignment's own text.
 */
const HREF_ALLOWED: Array<{ file: string; text: string; why: string }> = [
  { file: "client/src/components/SinceLastVisit.tsx", text: "href={`/findings?${findingNewsQuery(which, one.clientId, since)}`}", why: "a fixed path of this app; the client's id, the word and the time are written by URLSearchParams" },
  { file: "client/src/components/SinceLastVisit.tsx", text: "href={`/tests?${scanNewsQuery(\"ended\", since)}`}", why: "a fixed path of this app; the time is written by URLSearchParams" },
  { file: "client/src/components/SinceLastVisit.tsx", text: "href={`/tests?${scanNewsQuery(\"amiss\", since)}`}", why: "a fixed path of this app; the time is written by URLSearchParams" },
  { file: "client/src/components/SinceLastVisit.tsx", text: "href={`/tests?${scanNewsQuery(\"unknown\", since)}`}", why: "a fixed path of this app; the time is written by URLSearchParams" },
  { file: "client/src/components/assistant/BesideAnswer.tsx", text: "href={one.href}", why: "the Risks page, a client's and a finding's id only as encoded query values made on the server (server/assistant-alerts.ts withAlertsBeside)" },
  { file: "client/src/components/auditor/Packages.tsx", text: "href={hrefOf(deployment)}", why: "a route of this app, the deployment's and the package's id only as encoded query values (components/auditor/Packages.tsx hrefOf)" },
  { file: "client/src/components/auditor/Packages.tsx", text: "href={hrefOf(deployment, uuid)}", why: "a route of this app, the deployment's and the package's id only as encoded query values (components/auditor/Packages.tsx hrefOf)" },
  { file: "client/src/pages/Compliance.tsx", text: "href={tab.path}", why: "the pages that share this one's place in the menu: fixed routes of this app (lib/menu.ts)" },
  { file: "client/src/components/PageStrip.tsx", text: "href={tab.path}", why: "the pages that share an entry of the menu: fixed routes of this app (lib/menu.ts)" },
  { file: "client/src/pages/WeakenedGuards.tsx", text: "href={guardPage}", why: "a route of this app from the one list of its pages (lib/menu.ts), looked up by what was served and never that itself" },
  { file: "client/src/pages/Permissions.tsx", text: "href={one.href}", why: "what is set elsewhere: a fixed list of this app's own routes in the page itself" },
  { file: "client/src/pages/BankWords.tsx", text: "href={source.address}", why: "where a meaning was read, from the shared core's pinned word file, held to https on the server (server/bank-words.ts address)" },
  { file: "client/src/pages/BankWords.tsx", text: "href={address}", why: "a publication's address in the shared core's pinned word file, held to https on the server (server/bank-words.ts address)" },
  { file: "client/src/components/HeldLine.tsx", text: "href={more.length > 0 ? \"/stops\" : first.href}", why: "the line under the bar: routes of this app, a deployment's id only as an encoded query value (lib/stopped.ts)" },
  { file: "client/src/components/HeldLine.tsx", text: "href={said.held.length === 1 ? said.held[0].href : \"/stops\"}", why: "the same line's routes, where it is said later (lib/stopped.ts)" },
  { file: "client/src/components/StartAnswers.tsx", text: "href={line.href}", why: "the start page's own answers: routes of this app, a deployment's id only as an encoded query value (lib/startAnswers.ts)" },
  { file: "client/src/components/watch/Watch.tsx", text: "href={`/authority/release?deployment=${encodeURIComponent(row.uuid)}`}", why: "the app's own route, a deployment's id only as an encoded query value" },
  { file: "client/src/components/watch/Watch.tsx", text: "href={one.href}", why: "routes of this app from a constant list, a deployment's id only as an encoded query value (lib/watch.ts about)" },
  { file: "client/src/pages/Overview.tsx", text: "href={`/authority/release?deployment=${encodeURIComponent(row.uuid)}`}", why: "the app's own route, a deployment's id only as an encoded query value" },
  { file: "client/src/pages/MovedOut.tsx", text: "href={address}", why: "the operator's own setting, held to a plain https address on the server and again here (shared/other-consoles.ts plainHttps)" },
  { file: "client/src/components/AppFileLink.tsx", text: "href={path}", why: "a path on this app's own origin (appFilePath), saved inside the app" },
  { file: "client/src/components/AppShell.tsx", text: "href={item.path}", why: "the app's own navigation routes, a constant list" },
  { file: "client/src/pages/Assurance.tsx", text: "href={`/authority/records?deployment=${encodeURIComponent(d.uuid)}`}", why: "this app's own page of a deployment's records; the deployment rides only as an encoded query value" },
  { file: "client/src/components/records/RecordsScreen.tsx", text: "href={recordHref(deployment, one.key)}", why: "the tabs of the same page: a constant list, the deployment encoded (recordHref)" },
  { file: "client/src/components/records/Today.tsx", text: "href={recordHref(deployment, record)}", why: "the same page, one record of it (recordHref)" },
  { file: "client/src/components/records/Today.tsx", text: "href={recordHref(deployment, \"suppliers\")}", why: "the same page, one record of it (recordHref)" },
  { file: "client/src/components/records/Today.tsx", text: "href={recordHref(deployment, \"people\")}", why: "the same page, one record of it (recordHref)" },
  { file: "client/src/components/economics/exposure/ExposureScreen.tsx", text: "href={viewHref(one.key, at)}", why: "the tabs of the same page: a constant list, the ids encoded (viewHref)" },
  { file: "client/src/components/economics/exposure/Glance.tsx", text: "href={viewHref(view, at)}", why: "the same page, the detail of one question (viewHref)" },
  { file: "client/src/components/economics/exposure/parts.tsx", text: "href={viewHref(view, at)}", why: "another page of the same deployment, named by a constant, the ids encoded (viewHref)" },
  { file: "client/src/components/economics/exposure/Reports.tsx", text: "href={page}", why: "this server's own route of a page to print, its names constants and its ids encoded; the page runs under a policy that lets nothing in it run (server/economics.ts relayPage)" },
  { file: "client/src/components/economics/exposure/First.tsx", text: 'href={viewHref("first", { ...at, scenario: null, simulation: null })}', why: "the same page without a round, the ids encoded (viewHref)" },
  { file: "client/src/components/economics/exposure/First.tsx", text: 'href={firstHref(at, { round: text(one.round) ?? "" })}', why: "the same page with one round of questions, its number encoded (firstHref)" },
  { file: "client/src/components/economics/exposure/Places.tsx", text: 'href={firstHref(at, { pack: text(one.pack) ?? "", template: text(one.template) ?? "", place: id })}', why: "the questions of a ready scenario, its names and the place's digest encoded (firstHref)" },
  { file: "client/src/components/economics/exposure/Places.tsx", text: 'href={`${viewHref("ways", at)}&part=${encodeURIComponent(part)}`}', why: "this console's own page of the ways to a bank, the part's id encoded" },
  { file: "client/src/pages/Assurance.tsx", text: "href={repairHref(f.deploymentUuid, f.uuid)}", why: "the page of the finding's plan, both ids encoded (lib/repairPlan.ts)" },
  { file: "client/src/components/DataRuleSaid.tsx", text: "href={`/authority/destinations?deployment=${encodeURIComponent(deployment)}`}", why: "this app's own page of where data may go; the deployment rides only as an encoded query value" },
  { file: "client/src/components/authority/RepairPlans.tsx", text: "href={repairHref(deployment, finding)}", why: "the same page, both ids encoded (repairHref)" },
  { file: "client/src/components/authority/RepairPlans.tsx", text: "href={repairHref(deployment, text(one.uuid)!)}", why: "the same page of another finding, both ids encoded (repairHref)" },
  { file: "client/src/components/authority/RepairPlans.tsx", text: "href={repairHref(deployment)}", why: "every plan of the deployment, its id encoded (repairHref)" },
  { file: "client/src/components/authority/RepairPlans.tsx", text: "href={recordsAt(doing.deployment, `repair-plans/${encodeURIComponent(uuid)}/text`)}", why: "this server's own route of a page to print, its ids encoded; it is passed on as plain text alone (server/economics.ts relayText)" },
  { file: "client/src/components/authority/BackToService.tsx", text: "href={recordsAt(doing.deployment, `${LIST}/${encodeURIComponent(finding)}/text`)}", why: "this server's own route of a page to print, its ids encoded; it is passed on as plain text alone (server/economics.ts relayText)" },
  { file: "client/src/components/authority/BackToService.tsx", text: "href={backHref(deployment, text(incident.finding)!)}", why: "the page of one incident's way back, both ids encoded (lib/recovery.ts)" },
  { file: "client/src/components/authority/BackToService.tsx", text: "href={backHref(deployment)}", why: "every way back of the deployment, its id encoded (backHref)" },
  { file: "client/src/components/authority/RecoveryRecords.tsx", text: "href={backHref(deployment, incident.finding)}", why: "the way back of the incident on the card, both ids encoded (backHref)" },
  { file: "client/src/pages/Kept.tsx", text: 'href={one.key === "" ? "/kept" : `/kept/${one.key}`}', why: "the page's own screens, each a constant of this file" },
  { file: "client/src/pages/Alerts.tsx", text: 'href={one.key === "" ? "/alerts" : `/alerts/${one.key}`}', why: "the page's own screens, each a constant of this file" },
  { file: "client/src/components/asked/BeforeAKeyIsOff.tsx", text: "href={recordsAt(deployment, `dependents/${encodeURIComponent(ref)}/text`)}", why: "this server's own route of a page to print, its ids encoded; it is passed on as plain text" },
  { file: "client/src/components/asked/WasItABreakIn.tsx", text: "href={recordsAt(deployment, `incident-records?${query}=${encodeURIComponent(ref)}`)}", why: "this server's own route of the record as JSON: query is one of two words of this file, and the id is encoded" },
  { file: "client/src/components/own/OwnIncidents.tsx", text: "href={recordsAt(deployment, `${LIST}/${encodeURIComponent(id)}/text`)}", why: "this server's own route of a page to print, its ids encoded; it is passed on as plain text" },
  { file: "client/src/components/handovers/GotThroughElsewhere.tsx", text: "href={hrefOf(deployment, one.handover)}", why: "this app's own page of one weak spot, both ids encoded (lib/handovers.ts hrefOf)" },
  { file: "client/src/components/handovers/Handovers.tsx", text: "href={hrefOf(deployment, handover)}", why: "the same page, both ids encoded (hrefOf)" },
  { file: "client/src/components/handovers/Handovers.tsx", text: "href={hrefOf(deployment)}", why: "the list of the same page, its id encoded (hrefOf)" },
  { file: "client/src/components/handovers/Handovers.tsx", text: "href={repairHref(deployment, finding)}", why: "the page of the finding's plan, both ids encoded (repairHref)" },
  { file: "client/src/components/handovers/Handovers.tsx", text: "href={achilles}", why: "the operator's own setting at Athena-Backend, shown only where it is a plain https address (shared/other-consoles.ts plainHttps)" },
  { file: "client/src/components/handovers/Yes.tsx", text: "href={href}", why: "where a task is done: routes of this app, constants of that file, the ids encoded (repairHref)" },
  { file: "client/src/pages/Login.tsx", text: "href={PROVIDER_START}", why: "this server's own route that begins a sign-in, a constant" },
  { file: "client/src/pages/Login.tsx", text: "href={samlStart(window.location)}", why: "this server's own route that begins a sign-in, a constant, with the page somebody is at encoded behind it (lib/providerSignIn.ts samlStart)" },
  { file: "client/src/pages/StopsOnly.tsx", text: "href={through === \"saml\" ? SAML_START : PROVIDER_START}", why: "the same routes, for signing in again" },
  {
    file: "client/src/components/OwedPauses.tsx",
    text: "href={`/assurance?deployment=${encodeURIComponent(one.deploymentUuid)}`}",
    why: "the app's own assurance screen; the deployment rides only as an encoded query value",
  },
  {
    file: "client/src/components/authority/RecoveryRecords.tsx",
    text: "href={`/authority/recovery?deployment=${encodeURIComponent(deployment)}&finding=${encodeURIComponent(incident.finding)}`}",
    why: "the app's own route; the finding's id rides only as an encoded query value",
  },
  {
    file: "client/src/components/authority/RecoveryRecords.tsx",
    text: "href={`/authority/recovery?deployment=${encodeURIComponent(deployment)}`}",
    why: "the app's own route; the deployment rides only as an encoded query value",
  },
  {
    file: "client/src/components/authority/CitingChains.tsx",
    text: "href={`/authority/reach?deployment=${encodeURIComponent(deployment)}&chain=${encodeURIComponent(chain.uuid)}`}",
    why: "the app's own reach map; the deployment and the chain ride only as encoded query values",
  },
  { file: "client/src/pages/Economics.tsx", text: "href={downloadUrl(target, doc)}", why: "the app's own report route with &download=1, handed to the receipt panel" },
  {
    file: "client/src/pages/Engagements.tsx",
    text: "href={`/athena?test=${encodeURIComponent(scan.test.id)}`}",
    why: "the app's own scan screen; the test's id rides only as an encoded query value",
  },
  {
    file: "client/src/pages/Engagements.tsx",
    text: "href={`/assurance?deployment=${encodeURIComponent(deployment.uuid)}`}",
    why: "the app's own assurance screen; the deployment rides only as an encoded query value",
  },
  { file: "client/src/pages/Deployments.tsx", text: "href={`/clients/${encodeURIComponent(d.id)}`}", why: "this app's own page of one client, by its id" },
  { file: "client/src/pages/Overview.tsx", text: "href={link.href}", why: "a panel's link to the app's own list screens, each a constant route at its caller" },
  {
    file: "client/src/pages/Risks.tsx",
    text: "href={`/athena?test=${encodeURIComponent(one.test.id)}`}",
    why: "the app's own scan screen; the test's id rides only as an encoded query value",
  },
  { file: "client/src/pages/Authority.tsx", text: "href={screen.href}", why: "a route of this app from the one list of its pages (lib/menu.ts), a deployment's id only as an encoded query value (hrefFor)" },
  { file: "client/src/pages/Ask.tsx", text: "href={tab.path}", why: "a route of this app from the one list of its pages (lib/menu.ts)" },
  { file: "client/src/components/economics/sections.tsx", text: "href={href}", why: "the app's own report route (pages/Economics.tsx downloadUrl), never a served URL" },
  { file: "client/src/lib/appFile.ts", text: "link.href = url", why: "a Blob URL this page made from the bytes it read" },
  { file: "client/src/components/economics/ReceiptDownload.tsx", text: "link.href = url", why: "a Blob URL this page made from the receipt's bytes" },
  { file: "client/src/pages/Assurance.tsx", text: "a.href = url", why: "a Blob URL this page made from a JSON export (three exports, one text)" },
];

/** The one file that may write a CSV, and its two mentions of one, exactly. */
const CSV_WRITER = { file: "client/src/lib/csvFile.ts", texts: ['"text/csv;charset=utf-8"', "`${name}.csv`"] };

const MARKUP_ATTRIBUTES = new Set(["dangerouslySetInnerHTML", "srcDoc", "srcdoc"]);
const MARKUP_PROPERTIES = new Set(["innerHTML", "outerHTML", "srcdoc"]);
const MARKUP_CALLS = new Set(["insertAdjacentHTML", "createContextualFragment", "parseFromString", "write", "writeln"]);
const FRAMING_TAGS = new Set(["iframe", "frame", "script", "embed", "object"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [full] : [];
  });
}

const nameText = (name: ts.Node): string => (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) ? name.text : name.getText());

interface Hit { file: string; line: number; rule: string; text: string }

function inventory(file: string, where: string): Hit[] {
  const text = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const hits: Hit[] = [];
  const hit = (node: ts.Node, rule: string, shown = node.getText()) =>
    hits.push({ file: where, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, rule, text: shown });
  const propertyOf = (node: ts.Expression): string | null => {
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
    return null;
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node)) {
      const name = nameText(node.name);
      if (MARKUP_ATTRIBUTES.has(name)) hit(node, "markup attribute");
      const computed = node.initializer !== undefined && ts.isJsxExpression(node.initializer);
      if (computed && name === "href") hit(node, "href");
      if (computed && name === "src") {
        const tag = (node.parent.parent as ts.JsxOpeningLikeElement).tagName.getText();
        if (FRAMING_TAGS.has(tag)) hit(node, "framing src");
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const property = propertyOf(node.left);
      if (property !== null && MARKUP_PROPERTIES.has(property)) hit(node, "markup property");
      if (property === "href") hit(node, "href");
      if (property === "download") {
        const right = node.right;
        const sanitised = ts.isCallExpression(right) && right.expression.getText() === "safeFileName";
        if (!sanitised) hit(node, "file name not through safeFileName");
      }
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const property = ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
      const bare = ts.isIdentifier(callee) ? callee.text : null;
      if (property !== null && MARKUP_CALLS.has(property)) {
        const write = property === "write" || property === "writeln";
        if (!write || /^document$/.test((callee as ts.PropertyAccessExpression).expression.getText())) hit(node, "markup call");
      }
      if (bare === "eval") hit(node, "eval");
      if (callee.getText() === "window.open" || bare === "open") hit(node, "window.open");
      if ((bare === "setTimeout" || bare === "setInterval") && node.arguments[0]
        && (ts.isStringLiteralLike(node.arguments[0]) || ts.isTemplateExpression(node.arguments[0]))) hit(node, "string timer");
    }
    if (ts.isNewExpression(node) && node.expression.getText() === "Function") hit(node, "new Function");
    const csv = (text: string) => /text\/csv/i.test(text) || /\.csv\b/i.test(text);
    if (ts.isStringLiteralLike(node) && csv(node.text)) hit(node, "csv export");
    if (ts.isTemplateExpression(node) && csv([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join("\n"))) hit(node, "csv export");
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

describe("finding text reaches no markup sink, no link of its own, and no file name unsanitised", () => {
  const hits = sourceFiles(CLIENT_SRC).flatMap((file) => inventory(file, relative(ROOT, file).split(sep).join("/")));

  it("reads the whole client tree (the inventory finds the allowed links it should)", () => {
    expect(hits.filter((one) => one.rule === "href").length).toBeGreaterThanOrEqual(HREF_ALLOWED.length);
  });

  it("has no markup or script sink, no window.open and no framing src", () => {
    const sinks = hits.filter((one) => !["href", "file name not through safeFileName", "csv export"].includes(one.rule));
    expect(sinks.map((one) => `${one.file}:${one.line}: ${one.rule}: ${one.text.slice(0, 160)}`)).toEqual([]);
  });

  it("writes a CSV in one file alone, whose whole text is made by the one rule for a CSV", () => {
    expect(hits.filter((one) => one.rule === "csv export").map((one) => `${one.file}: ${one.text}`)).toEqual(
      CSV_WRITER.texts.map((text) => `${CSV_WRITER.file}: ${text}`),
    );
    const writer = readFileSync(join(ROOT, CSV_WRITER.file), "utf8");
    // Every Blob it makes holds inertCsv's answer and nothing else, and it is saved through saveBlob.
    expect(writer.match(/new Blob\(/g)).toHaveLength(1);
    expect(writer).toContain("saveBlob(new Blob([inertCsv(columns, rows)], {");
    const readers = sourceFiles(CLIENT_SRC).filter((file) => !/settings/i.test(relative(CLIENT_SRC, file)))
      .filter((file) => /@shared\/inert-csv/.test(readFileSync(file, "utf8"))).map((file) => relative(ROOT, file).split(sep).join("/"));
    expect(readers).toEqual([CSV_WRITER.file]);
  });

  it("names every saved file through safeFileName", () => {
    const names = hits.filter((one) => one.rule === "file name not through safeFileName");
    expect(names.map((one) => `${one.file}:${one.line}: ${one.text}`)).toEqual([]);
  });

  it("links only to the app's own addresses, each allowed by name", () => {
    const loose = hits.filter((one) => one.rule === "href"
      && !HREF_ALLOWED.some((entry) => entry.file === one.file && entry.text === one.text));
    expect(loose.map((one) => `${one.file}:${one.line}: ${one.text}`)).toEqual([]);
  });

  it("keeps no allowed link that no longer matches", () => {
    for (const entry of HREF_ALLOWED) {
      expect(hits.some((one) => one.rule === "href" && one.file === entry.file && one.text === entry.text), `${entry.file}: ${entry.text}`).toBe(true);
    }
  });
});
