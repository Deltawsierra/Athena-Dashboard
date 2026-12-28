/**
 * The records of a deployment that people act on, in one place: what needs somebody today, then
 * each record in full. One screen among the authority screens (pages/Authority.tsx), which
 * checks the control plane and picks the deployment; the record shown is in the address.
 *
 * It starts and stops nothing, and no Stop is on it or waits for it: it polls nothing, the first
 * page reads one record at a time, and on every other one reading and one form are open at once.
 */
import { Link, useSearch } from "wouter";
import { cn } from "@/lib/utils";
import Copies from "./Copies";
import Devices from "./Devices";
import FailureCards from "./FailureCards";
import FixPromises from "./FixPromises";
import PeopleCounts from "./PeopleCounts";
import Suppliers from "./Suppliers";
import Today from "./Today";
import { RECORDS, recordHref, recordOf, type RecordKey } from "./parts";

const SCREEN: Record<RecordKey, (props: { deployment: string }) => JSX.Element> = {
  today: Today, promises: FixPromises, copies: Copies, devices: Devices, cards: FailureCards, people: PeopleCounts, suppliers: Suppliers,
};

export default function RecordsScreen({ deployment }: { deployment: string }) {
  const record = recordOf(new URLSearchParams(useSearch()).get("record"));
  const Shown = SCREEN[record];
  return (
    <div className="space-y-4" data-record={record}>
      <nav className="flex flex-wrap gap-2" aria-label="Records of this deployment">
        {RECORDS.map((one) => (
          <Link
            key={one.key} href={recordHref(deployment, one.key)} aria-current={record === one.key ? "page" : undefined} data-testid={`record-tab-${one.key}`}
            className={cn("rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors", record === one.key ? "border-primary/40 bg-primary/15 text-primary" : "border-border/60 text-muted-foreground hover:bg-surface-1/50 hover:text-foreground")}
          >
            {one.label}
          </Link>
        ))}
      </nav>
      <Shown key={record} deployment={deployment} />
    </div>
  );
}
