// @vitest-environment jsdom
/**
 * How long a page test waits for what it expects is set in one place, tests/setup.ts:
 * five seconds, where the library's own is one. A test that loads a real page over a
 * real server took longer than a second on a busy machine, and failed although the page
 * was right. A wait that is met ends at once, so a longer one slows no test that passes.
 *
 * A wait is sometimes the claim itself: a Stop asked for at once, or a page read again on
 * a press and not by its next poll. Such a wait keeps a number of its own, named with why
 * below, and so does one that waits for something not to appear. None is a longer wait
 * for what the shared one now covers.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getConfig, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it } from "vitest";

const SHARED_MS = 5_000;

const STOP = 'toEqual(["POST /api/scans/t-run/abort"])', STAND_DOWN = 'toContain("POST /api/failsafe/commands")';
/** The waits that are the claim, by the start of what each expects. The first is read again on a refusal, on a dialog that polls every three seconds. */
const AT_ONCE: Array<{ file: string; claims: string[] }> = [
  { file: "a-stop-in-force-is-shown-on-the-console-for-what-it-is", claims: ['signatureReads("pause-raced")', 'relays("pause-raced")'] },
  { file: "a-citing-chains-read-holds-no-stop-and-no-stop-screen-asks-it", claims: [`sent).${STOP}`, `sent).${STAND_DOWN}`] },
  { file: "a-reach-map-read-never-holds-the-stop-control-or-the-failsafe-panel", claims: [`posts).${STOP}`, `posts).${STAND_DOWN}`] },
  { file: "a-scope-read-never-holds-the-stop-control-or-the-failsafe-panel", claims: [`posts).${STOP}`, `posts).${STAND_DOWN}`] },
  { file: "a-scope-declaration-never-holds-the-stop-control-or-the-failsafe-panel", claims: [`posts.slice(before)).${STOP}`, `posts).${STAND_DOWN}`] },
  { file: "an-observed-effect-read-never-holds-the-stop-control-or-the-failsafe-panel", claims: [`posts).${STOP}`, `posts).${STAND_DOWN}`] },
];

function Late({ after }: { after: number }) {
  const [shown, setShown] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setShown(true), after); return () => clearTimeout(timer); }, [after]);
  return shown ? <p>the answer</p> : null;
}

describe("a page test's wait", () => {
  it("is five seconds unless the test says otherwise, so an answer after one is waited for", async () => {
    expect(getConfig().asyncUtilTimeout).toBe(SHARED_MS);
    render(<Late after={1_200} />);
    expect(await screen.findByText("the answer")).toBeTruthy();
  });

  it("ends before the test itself is cut, so a wait that fails says what it waited for", () => {
    const { config } = (globalThis as unknown as { __vitest_worker__: { config: { testTimeout: number } } }).__vitest_worker__;
    expect(config.testTimeout).toBeGreaterThan(SHARED_MS * 2);
  });

  it("is written in no test file: only a shorter one that is the claim, or a longer one for a longer job", () => {
    const files = readdirSync(__dirname).filter((name) => /\.test\.tsx$/.test(name) && name !== "a-page-test-waits-five-seconds-set-in-one-place.test.tsx");
    const same = files.filter((name) => /timeout: 5_?000\b/.test(readFileSync(join(__dirname, name), "utf8")));
    expect(same).toEqual([]);
  });

  it("keeps its own second where the wait is the claim: a longer one would let the page's next poll, or a held read, pass for it", () => {
    const lost = AT_ONCE.flatMap(({ file, claims }) => {
      const lines = readFileSync(join(__dirname, `${file}.test.tsx`), "utf8").split("\n");
      return claims.filter((claim) => {
        const found = lines.filter((line) => line.includes(`waitFor(() => expect(${claim}`));
        return found.length === 0 || !found.every((line) => line.includes("{ timeout: 1_000 }"));
      }).map((claim) => `${file}: ${claim}`);
    });
    expect(lost).toEqual([]);
  });
});
