/**
 * What became of each Stop that went with "everything taken back" (lib/stopAfterTakingBack.ts): stopped, owed, or not
 * known. The Stops go straight on; nothing here holds one up, and Stop on the Stops page is as it was.
 */
import { useCallback, useRef, useState } from "react";
import { Link } from "wouter";

import { readOwedStops } from "@/components/OwedStop";
import { invalidateTestsAndFindings } from "@/lib/invalidate";
import { queryClient } from "@/lib/queryClient";
import { STOPS_GO_WITHIN, namedByTheAnswer, pressStop, runningAsInHand, type Became, type StopRow } from "@/lib/stopAfterTakingBack";
import type { CustomerContract, TakenAnswer } from "@shared/customer-contracts";
import type { Test } from "@shared/schema";

/** `unread`: which tests run could not be read in full, so there may be more than the rows. */
export type StopsSent = { rows: StopRow[]; unread: boolean };

export function useStopsAfterTakingBack() {
  const [stops, setStops] = useState<StopsSent | null>(null);
  const latest = useRef(0);
  const clear = useCallback(() => { latest.current += 1; setStops(null); }, []);
  /** Stop what runs for `customer`: at the answer to the taking back, whatever it is, or without it after a moment. */
  const go = useCallback((customer: string, contracts: CustomerContract[], answer: Promise<TakenAnswer>) => {
    const mine = (latest.current += 1);
    const pressed = new Set<string>();
    const say = (change: (before: StopsSent) => StopsSent) => { if (latest.current === mine) setStops((before) => change(before ?? { rows: [], unread: false })); };
    const put = (one: StopRow) => say((before) => ({
      ...before, rows: before.rows.some(({ key }) => key === one.key) ? before.rows.map((old) => (old.key === one.key ? one : old)) : [...before.rows, one],
    }));
    const press = (rows: StopRow[]) => rows.forEach((one) => {
      if (pressed.has(one.key)) return;
      pressed.add(one.key);
      if (one.id !== null) {
        void pressStop(one.id).then((came) => { put({ ...one, ...came }); readOwedStops(); void invalidateTestsAndFindings(); });
      }
      put(one);
    });
    const inHand = () => {
      const rows = runningAsInHand(customer, contracts, queryClient.getQueryData<Test[]>(["/api/tests"]));
      press(rows ?? []);
      say((before) => ({ ...before, unread: rows === null }));
    };
    setStops({ rows: [], unread: false });
    const soon = setTimeout(inHand, STOPS_GO_WITHIN.ms);
    answer.then((taken) => {
      clearTimeout(soon);
      if (taken.still_running === null) {
        inHand();
        say((before) => ({ ...before, unread: true }));
      } else {
        say((before) => ({ ...before, unread: false }));
        void namedByTheAnswer(taken.still_running, press);
      }
    }, () => { clearTimeout(soon); inHand(); });
  }, []);
  return { stops, go, clear };
}

const WORDS: Record<Became, string> = { asked: "Stop sent", stopped: "Stopped", owed: "Owed", not_known: "Not known" };

export default function TakenBackStops({ stops }: { stops: StopsSent }) {
  const page = <Link href="/stops" className="font-medium underline">Stops page</Link>;
  return (
    <div className="mt-3 text-[13px]" data-testid="taken-back-stops">
      {stops.rows.length > 0 && (
        <>
          <h3 className="font-medium">This customer's running tests</h3>
          <ul className="mt-1 divide-y divide-border">
            {stops.rows.map((one) => (
              <li key={one.key} className="py-2" data-testid={`taken-back-stop-${one.key}`} data-became={one.became}>
                <span className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="[overflow-wrap:anywhere]">{one.target}</span><span className={one.became === "stopped" ? "font-semibold" : "font-semibold text-bad"}>{WORDS[one.became]}</span></span>
                <span className="block text-[12px] text-muted-foreground">{one.says}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {stops.unread ? <p className="mt-1" data-testid="taken-back-unread">Which tests run for this customer could not be read, so there may be {stops.rows.length > 0 ? "more" : "some"}. Look on the {page}.</p>
        : stops.rows.length === 0 ? <p>No running test of this customer is known here. All that run are on the {page}.</p>
          : stops.rows.some(({ became }) => became !== "stopped") && <p className="mt-1">What is not stopped can be stopped again on the {page}.</p>}
    </div>
  );
}
