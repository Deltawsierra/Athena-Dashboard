import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * SAFETY: no control of a stop hangs under the success of a read.
 *
 * Every element of the console whose press sends a stop -- a Stop, a pause, a stand-down or
 * terminate, a signature on one, a revoke, the kill switch -- is found in the source by what
 * it sends. Then what it is drawn under is followed up to its component: each condition it
 * stands behind, each early return before it, and what disables it. A condition that rests on
 * whether a read succeeded, failed or is under way is refused, unless it is in RIGHT below
 * with the reason it is right: a control that is not offered because the thing is known to
 * have ended, say. A control in a component drawn by another is followed there too.
 *
 * It is about reads, not roles: a role that may not press a control may hide it.
 * tests/no-failed-read-takes-the-control-of-a-stop-away.test.tsx presses each of them.
 */

const CLIENT = path.resolve(__dirname, "../client/src");

/** What sends a stop, by the request's own text. */
const SENDS = [
  /\/abort[`"']/, /\/backend-stop[`"']/, /["'`]\/api\/(scans|replicas)\/stop-all["'`]/, /["'`]\/api\/achilles\/(stop-all|customers\/\$\{[^}]+\}\/stop)["'`]/, /paused: true/, /killSwitchEnabled: true/, /["'`]\/api\/failsafe\/commands["'`]/, /\/signatures[`"']/, /commands\/\$\{[^}]+\}\/cancel/,
  /assurance\/claims\/\$\{[^}]+\}\/transition/, /["'`]DELETE["'`], `\/api\/api-keys\//,
];

/** Conditions that rest on a read and are right, by file and the condition's own text, each with why. */
const RIGHT: Record<string, string> = {
  // The cards and tables of the Assurance page are drawn from five reads together, or not at all. Exactly when they are
  // not, PausesApart lists every deployment that was read, each with its Pause and its claims, and PauseById takes an id.
  "pages/Assurance.tsx reachable": "drawn apart when this is not",
  "pages/Assurance.tsx registryFailure": "drawn apart when this is not",
  "pages/Assurance.tsx registriesLoading": "drawn apart when this is not",
  "pages/Assurance.tsx !viewsDrawn && deployments.length > 0": "the list drawn apart, exactly when the views are not",
  "pages/Assurance.tsx !deploymentsWhole": "one way more, offered when the list is not in hand",
  // A scan's own Stop goes only when a read, or the start's own answer, said the scan has ended, or that no Stop reaches it.
  "pages/AthenaScan.tsx mayBeRunning && !failsafeOnly && !backendToo": "an unread scan may be running, and keeps it",
  "pages/AthenaScan.tsx mayBeRunning && backendToo": "both Stops, in the place of the one that is not drawn then; a read that fails takes neither away",
  "pages/PentestScan.tsx mayBeRunning && !failsafeOnly && !backendToo": "an unread scan may be running, and keeps it",
  "pages/PentestScan.tsx mayBeRunning && backendToo": "both Stops, in the place of the one that is not drawn then; a read that fails takes neither away",
  // Nothing was ever read, so no scan is known to be running; or nothing is listed at all.
  "pages/Tests.tsx isLoading": "true only while the list was never read",
  "components/RunningScans.tsx !retestList && !engineUnread": "returns nothing only where no retest is listed",
  "components/RunningScans.tsx running.length === 0 && retests.length === 0 && !scansUnread && !engineUnread": "returns nothing only where nothing is listed",
  // A retest is drawn under its finding when that is listed, and in a list of its own when it is not.
  "components/RetestPanel.tsx decisions": "a retest of a finding that is not listed is in `apart`",
  "components/RetestPanel.tsx apart": "every open retest whose finding is not listed",
  "components/RetestPanel.tsx apart.length > 0": "every open retest whose finding is not listed",
  'components/RetestPanel.tsx decisions$.state === "loading" && apart.length === 0': "no open retest is known",
  // A signature is made over the command's own bytes: a command never read has none to sign. One last read as a stop keeps
  // its Submit, and one last read as a start keeps its Cancel (`cancelStale`), whatever became of the read after it.
  "pages/Failsafe.tsx !shown": "there are no bytes to sign",
  "pages/Failsafe.tsx cancelStale": "the Cancel of a start last read as open",
  "pages/Failsafe.tsx open && data": "a Cancel; a start's is kept by `cancelStale`, and a stop's would undo a stop",
  "pages/Failsafe.tsx data && command.inForce === true": "a cancel never ends a stop in force, and is refused",
};

interface Control { file: string; line: number; what: string; under: string[] }
type Fn = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;
const isFn = (node: ts.Node): node is Fn => ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node);

/** A component: a function declared at the top of a file whose name starts with a capital. */
function componentsOf(tree: ts.SourceFile): Map<string, ts.FunctionDeclaration> {
  const found = new Map<string, ts.FunctionDeclaration>();
  for (const one of tree.statements) if (ts.isFunctionDeclaration(one) && one.name && /^[A-Z]/.test(one.name.text) && one.body) found.set(one.name.text, one);
  return found;
}

const each = (node: ts.Node, visit: (node: ts.Node) => void): void => { visit(node); ts.forEachChild(node, (child) => each(child, visit)); };
/** Every identifier used in an expression, a property's own name aside. */
function namesIn(node: ts.Node): string[] {
  const names: string[] = [];
  each(node, (one) => {
    if (ts.isIdentifier(one) && !(ts.isPropertyAccessExpression(one.parent) && one.parent.name === one) && !(ts.isPropertyAssignment(one.parent) && one.parent.name === one)) names.push(one.text);
  });
  return names;
}

/** What a read's own answer says of the read, not of what was read. */
const OF_THE_READ = new Set(["isError", "isLoading", "isPending", "isSuccess", "isFetching", "isLoadingError", "isRefetchError", "status", "state", "error", "fetchStatus", "message"]);
const READS = /^(useQuery|useQueries|useInfiniteQuery|loaded|both|served|useSomeUnread)$/;

/** Whether an expression of a component rests on how a read went. `handed`: its props that do, by what draws it. */
function restingOn(component: ts.FunctionDeclaration, handed: Set<string>): (expression: ts.Node) => boolean {
  const holds = new Set<string>(), rests = new Set<string>(handed);
  const isRead = (node: ts.Node | undefined): boolean => {
    if (node === undefined) return false;
    if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return isRead(node.expression);
    return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && READS.test(node.expression.text);
  };
  /** Whether an expression rests on a read's success: a read's own field, a read handed on whole, or a name that does. */
  const resting = (expression: ts.Node): boolean => {
    let found = false;
    each(expression, (node) => {
      if (found || !ts.isIdentifier(node)) return;
      const inProperty = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node;
      if (inProperty || (ts.isPropertyAssignment(node.parent) && node.parent.name === node)) return;
      if (rests.has(node.text)) found = true;
      else if (holds.has(node.text)) {
        const of = node.parent;
        // `read.data` names what was read; `read.isError` is of the read; the read itself, handed on, may be either.
        if (!(ts.isPropertyAccessExpression(of) && of.expression === node) || OF_THE_READ.has(of.name.text)) found = true;
      }
    });
    return found;
  };
  // Until nothing more is found: what is made of a name that rests on a read rests on it too.
  for (let before = -1; before !== holds.size + rests.size;) {
    before = holds.size + rests.size;
    each(component.body!, (node) => {
      if (!ts.isVariableDeclaration(node) || node.initializer === undefined || isFn(node.initializer)) return;
      const memo = ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression) && /^use(Memo|Callback)$/.test(node.initializer.expression.text) ? node.initializer.arguments[0] : node.initializer;
      if (ts.isIdentifier(node.name)) {
        if (isRead(node.initializer)) { (/useSomeUnread/.test(node.initializer.getText().slice(0, 14)) ? rests : holds).add(node.name.text); return; }
        if (ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression) && /^use(Mutation|State|Ref)$/.test(node.initializer.expression.text)) return;
        if (resting(memo)) rests.add(node.name.text);
      } else if (ts.isObjectBindingPattern(node.name) && isRead(node.initializer)) {
        for (const one of node.name.elements) {
          const from = (one.propertyName ?? one.name).getText();
          if (OF_THE_READ.has(from) && ts.isIdentifier(one.name)) rests.add(one.name.text);
        }
      }
    });
  }
  return resting;
}

/** The names in a component whose use sends a stop: a mutation or a function that makes the request, and what calls one. */
function sendersOf(component: ts.FunctionDeclaration, outer: Set<string>, props: Set<string>): Set<string> {
  const senders = new Set<string>([...Array.from(outer), ...Array.from(props)]);
  for (let before = -1; before !== senders.size;) {
    before = senders.size;
    each(component.body!, (node) => {
      if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || node.initializer === undefined || senders.has(node.name.text)) return;
      const made = node.initializer;
      const mutation = ts.isCallExpression(made) && ts.isIdentifier(made.expression) && made.expression.text === "useMutation";
      if (!mutation && !isFn(made)) return;
      if (SENDS.some((one) => one.test(made.getText())) || (isFn(made) && namesIn(made.body).some((name) => senders.has(name)))) senders.add(node.name.text);
    });
  }
  return senders;
}

/** Where a node stands in its component: every condition it is behind. `held` says whether another branch holds a control too. */
function conditionsOver(node: ts.Node, component: ts.FunctionDeclaration, holdsControl: (node: ts.Node) => boolean): ts.Expression[] {
  const over: ts.Expression[] = [];
  for (let child: ts.Node = node, at = node.parent; at !== undefined && at !== component.parent; child = at, at = at.parent) {
    if (ts.isConditionalExpression(at) && child !== at.condition) {
      if (!holdsControl(child === at.whenTrue ? at.whenFalse : at.whenTrue)) over.push(at.condition);
    } else if (ts.isBinaryExpression(at) && child === at.right && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken].includes(at.operatorToken.kind)) {
      over.push(at.left);
    } else if (ts.isIfStatement(at) && child !== at.expression) {
      // `if (unread) return <a Stop/>; return <a Stop/>;`: whichever way the read went, a control is drawn.
      const after = ts.isBlock(at.parent) ? at.parent.statements.slice(at.parent.statements.indexOf(at) + 1) : [];
      const other = child === at.thenStatement ? [...(at.elseStatement ? [at.elseStatement] : []), ...after] : [at.thenStatement];
      if (!other.some(holdsControl)) over.push(at.expression);
    } else if (ts.isCallExpression(at) && child !== at.expression && ts.isPropertyAccessExpression(at.expression) && /^(map|flatMap)$/.test(at.expression.name.text)) {
      // Drawn once for each of a list: a list that empties when a read fails takes each of them away.
      over.push(at.expression.expression);
    } else if (ts.isBlock(at)) {
      // An early return before it that draws no control takes it away.
      for (const before of at.statements.slice(0, at.statements.indexOf(child as ts.Statement))) {
        if (ts.isIfStatement(before) && !holdsControl(before.thenStatement)) {
          let returns = false;
          each(before.thenStatement, (one) => { if (ts.isReturnStatement(one)) returns = true; });
          if (returns) over.push(before.expression);
        }
      }
    }
  }
  return over;
}

/** Every control of a stop in `files`, with the conditions on a read that it stands under. */
function controlsIn(files: Record<string, string>): Control[] {
  const trees = Object.entries(files).map(([file, code]) => ({ file, tree: ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) }));
  const components = trees.flatMap(({ file, tree }) => Array.from(componentsOf(tree), ([name, node]) => ({ file, tree, name, node, text: node.getText() })));
  const named = new Set(components.map((one) => one.name));
  /** The functions outside the components that send a stop: a file's own, and those of the library files, wherever they are used. */
  const senders = new Map(trees.map(({ file, tree }) => [file, tree.statements.flatMap((one) =>
    ts.isFunctionDeclaration(one) && one.name && !/^[A-Z]/.test(one.name.text) && SENDS.some((sent) => sent.test(one.getText())) ? [one.name.text] : [])]));
  const shared = Array.from(senders).flatMap(([file, names]) => (file.endsWith(".ts") ? names : []));
  const outer = new Map(trees.map(({ file }) => [file, new Set([...shared, ...senders.get(file)!])]));
  /** The components that hold a control; the props by which one is handed the sending of a stop, and those by which it is told how a read went. */
  const holders = new Set<string>(), props = new Map<string, Set<string>>(), told = new Map<string, Set<string>>();
  const known = () => holders.size + [props, told].reduce((n, map) => n + Array.from(map.values()).reduce((m, one) => m + one.size, 0), 0);
  const add = (map: Map<string, Set<string>>, of: string, one: string) => { map.set(of, (map.get(of) ?? new Set<string>()).add(one)); };
  let found: Array<Control & { key: string }> = [];
  for (let before = -1; before !== known();) {
    before = known();
    found = [];
    for (const { file, tree, name, node, text } of components) {
      // Only what sends a stop, is handed one to send, or draws something that holds a control.
      if (!SENDS.some((one) => one.test(text)) && !props.has(name) && !Array.from(outer.get(file)!).some((one) => text.includes(one)) && !Array.from(holders).some((one) => text.includes(`<${one}`))) continue;
      const senders = sendersOf(node, outer.get(file)!, props.get(name) ?? new Set());
      const controls: ts.JsxOpeningLikeElement[] = [];
      const isControl = (one: ts.Node): one is ts.JsxOpeningLikeElement => {
        if (!ts.isJsxOpeningElement(one) && !ts.isJsxSelfClosingElement(one)) return false;
        const tag = one.tagName.getText();
        if (holders.has(tag)) return true;
        return one.attributes.properties.some((attribute) => {
          if (!ts.isJsxAttribute(attribute) || attribute.initializer === undefined || !ts.isJsxExpression(attribute.initializer) || attribute.initializer.expression === undefined) return false;
          const given = attribute.initializer.expression, called = attribute.name.getText();
          if (!/^on[A-Z]/.test(called) || !(isFn(given) || ts.isIdentifier(given) || ts.isCallExpression(given)) || !namesIn(given).some((used) => senders.has(used))) return false;
          if (named.has(tag)) add(props, tag, called);
          return true;
        });
      };
      /** The names of what is kept in a variable and holds a control. */
      const kept = new Set<string>();
      const holdsControl = (one: ts.Node) => { let holds = false; each(one, (inner) => { if (isControl(inner) || (ts.isIdentifier(inner) && kept.has(inner.text))) holds = true; }); return holds; };
      each(node.body!, (one) => { if (ts.isVariableDeclaration(one) && ts.isIdentifier(one.name) && one.initializer && !isFn(one.initializer) && holdsControl(one.initializer)) kept.add(one.name.text); });
      const resting = restingOn(node, told.get(name) ?? new Set());
      each(node.body!, (one) => {
        if (!ts.isJsxOpeningElement(one) && !ts.isJsxSelfClosingElement(one)) return;
        const tag = one.tagName.getText();
        if (!named.has(tag)) return;
        for (const given of one.attributes.properties) {
          if (ts.isJsxAttribute(given) && given.initializer && ts.isJsxExpression(given.initializer) && given.initializer.expression && !isFn(given.initializer.expression) && resting(given.initializer.expression)) add(told, tag, given.name.getText());
        }
      });
      each(node.body!, (one) => { if (isControl(one)) controls.push(one); });
      if (controls.length === 0) continue;
      holders.add(name);
      for (const control of controls) {
        // A control kept in a variable stands where the variable is made, and where it is used.
        const places: ts.Node[] = [control];
        for (let at: ts.Node = control; at !== node; at = at.parent) {
          if (ts.isVariableDeclaration(at) && ts.isIdentifier(at.name)) {
            const held = at.name.text;
            each(node.body!, (use) => { if (ts.isIdentifier(use) && use.text === held && ts.isJsxExpression(use.parent)) places.push(use); });
          }
        }
        const disabled = control.attributes.properties.flatMap((one) =>
          ts.isJsxAttribute(one) && one.name.getText() === "disabled" && one.initializer !== undefined && ts.isJsxExpression(one.initializer) && one.initializer.expression ? [one.initializer.expression] : []);
        const under = [...places.flatMap((place) => conditionsOver(place, node, holdsControl)), ...disabled].filter(resting).map((one) => one.getText().replace(/\s+/g, " "));
        // A request under way that disables the press that makes it again.
        const waiting = disabled.filter((one) => /\.isPending|\bsending\b/.test(one.getText()) && !/!isSt(?:op|art)\(/.test(one.getText())).map((one) => `disabled while a request is out: ${one.getText().replace(/\s+/g, " ")}`);
        const line = tree.getLineAndCharacterOfPosition(control.getStart()).line + 1;
        found.push({ key: `${file}:${line}`, file, line, what: `${name}: <${control.tagName.getText()}>`, under: Array.from(new Set([...under, ...waiting])) });
      }
    }
  }
  return found.map(({ key: _key, ...one }) => one);
}

function clientFiles(dir = CLIENT): Record<string, string> {
  const files: Record<string, string> = {};
  for (const one of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, one.name);
    if (one.isDirectory()) Object.assign(files, clientFiles(full));
    // The settings page and its sample are not read by this sweep.
    else if (/\.tsx?$/.test(one.name) && !/settings/i.test(one.name)) files[path.relative(CLIENT, full).split(path.sep).join("/")] = fs.readFileSync(full, "utf8");
  }
  return files;
}
const refused = (controls: Control[], right = RIGHT) => controls.flatMap((one) => one.under.filter((under) => right[`${one.file} ${under}`] === undefined).map((under) => `${one.file}:${one.line} ${one.what} is drawn under: ${under}`));

describe("no control of a stop hangs under the success of a read", () => {
  const planted = (body: string, head = "") => refused(controlsIn({ "planted.tsx": `${head}export function Page() {
    const listQ = useQuery({ queryKey: ["/api/things"] });
    const list$ = loaded(listQ);
    const { data: named = [], isError: failed } = useQuery({ queryKey: ["/api/names"] });
    const stop = useMutation({ mutationFn: async (id: string) => apiRequest("POST", \`/api/scans/\${id}/abort\`) });
    const press = (id: string) => stop.mutate(id);
    ${body}
  }` }), {});

  it.each([
    ["a branch of a read that failed", 'return failed ? <p>unread</p> : <Button onClick={() => press("a")}>Stop</Button>;', "failed"],
    ["an early return", 'if (list$.state !== "ready") return null; return <Button onClick={() => press("a")}>Stop</Button>;', 'list$.state !== "ready"'],
    ["a list that empties when its read fails", 'const rows = list$.state === "ready" ? list$.data : []; return <ul>{rows.map((one) => <Button onClick={() => press(one)}>Stop</Button>)}</ul>;', "rows"],
    ["a flag made of several reads", 'const reads = [listQ]; const loading = reads.some((one) => one.data === undefined); return <>{!loading && <Button onClick={() => press("a")}>Stop</Button>}</>;', "!loading"],
    ["a control kept in a variable", 'const control = listQ.isSuccess && <Button onClick={() => press("a")}>Stop</Button>; return <div>{control}</div>;', "listQ.isSuccess"],
    ["what disables it", 'return <Button disabled={listQ.isLoading} onClick={() => press("a")}>Stop</Button>;', "listQ.isLoading"],
    ["a component that holds one", 'return failed ? null : <Row onStop={() => press("a")} />;', "failed", "function Row({ onStop }) { return <Button onClick={() => onStop()}>Stop</Button>; } "],
    ["a component told how the read went", 'return <Row lost={failed} onStop={() => press("a")} />;', "lost", "function Row({ lost, onStop }) { return lost ? null : <Button onClick={() => onStop()}>Stop</Button>; } "],
  ])("one planted under %s is refused", (_where, body, under, head = "") => {
    const said = planted(body, head);
    expect(said.map((one) => one.split(" is drawn under: ")[1])).toEqual([under]);
  });

  it("one disabled while its own request is out is refused; and ones that hang under none of it are not", () => {
    expect(planted('return <Button disabled={stop.isPending} onClick={() => press("a")}>Stop</Button>;')).toHaveLength(1);
    expect(planted('return <div>{failed && <p>unread</p>}{named.map((one) => <Button onClick={() => press(one)}>Stop</Button>)}</div>;')).toEqual([]);
    expect(planted('return failed ? <Button onClick={() => press("a")}>Stop</Button> : <Button onClick={() => press("b")}>Stop</Button>;')).toEqual([]);
    expect(planted('return listQ.data ? <Button onClick={() => press("a")}>Stop</Button> : null;')).toEqual([]);
    // What starts, reads or edits is no control of a stop.
    expect(planted('const go = useMutation({ mutationFn: async () => apiRequest("POST", "/api/scans") }); return failed ? null : <Button onClick={() => go.mutate()}>Start</Button>;')).toEqual([]);
  });

  it("holds over the console, and each condition let through is still there", () => {
    // One pass over the client's source: seconds, more on a loaded machine.
    const found = controlsIn(clientFiles());
    // The sweep found them: the pages and parts that hold a control of a stop, each at least once.
    for (const holder of ["DeploymentPause", "RunningScans", "BackendStops", "RetestStatusPanel", "AthenaScan", "PentestScan", "Tests", "ApiKeysPanel", "ClaimMove", "CommandConsole", "FailsafeConsole", "AIControlPanel", "KillSwitchPress", "ProductStops", "CrashStops", "Assurance"]) {
      expect(found.some((one) => one.what.startsWith(`${holder}:`)), holder).toBe(true);
    }
    expect(refused(found)).toEqual([]);
    const met = new Set(found.flatMap((one) => one.under.map((under) => `${one.file} ${under}`)));
    expect(Object.keys(RIGHT).filter((one) => !met.has(one)), "let through, and no longer there").toEqual([]);
  }, 120_000);
});
