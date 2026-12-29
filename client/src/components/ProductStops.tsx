/**
 * The stops of all three products on one page: one button for all of them, and below it a part for
 * each, with what it stops, its own button and what came of the last press.
 *
 * SAFETY: no button waits for a read, is ever disabled, or holds another back. The common press sends
 * every request in one turn, the other products' first: each is answered within seconds, and
 * the kill switch may take as long as its engine does. Of Athena it sends the stop of every scan, which
 * whoever may stop one may press, and for an administrator the kill switch as well. What came of each is said in its own part, in its
 * product's own words, and there is no sentence here for all three. A product that is known not to be
 * set up here says so and has no button of its own; the common press asks for it all the same.
 *
 * Whether the kill switch is engaged stands above its button, whoever engaged it and wherever
 * (components/KillSwitchStands.tsx): what this page itself sent is said apart from it.
 */
import { useState, type ReactNode } from "react";
import { OctagonX } from "lucide-react";
import type { Pressed } from "@shared/kill-switch-said";
import { saidOfRun, saidOfScans, saidOfStop, WHAT_IT_STOPS, type StopTarget } from "@shared/product-stops";

import GlassCard from "@/components/GlassCard";
import KillSwitchStands, { KillSwitchNotRead, letGoOfTheRead, readItAgain } from "@/components/KillSwitchStands";
import { timeOf } from "@/components/OwedPauses";
import { Button } from "@/components/ui/button";
import { pressKillSwitch } from "@/lib/killSwitchPress";
import { stopAllReplicas, stopCustomer, stopEveryCustomer, stopEveryScan, useProductStops } from "@/lib/productStops";
import { cn } from "@/lib/utils";

/** What a press is kept under. */
const SCANS = "scans", REPLICAS = "replicas", EVERY = "every customer", of = (customer: string) => `customer ${customer}`;

/** Whether somebody still has to do something about it, or watch it. */
const unsettled = ({ last }: StopTarget) => last !== null && last.state !== "taken";

function Said({ children, alarm, testId }: { children: string; alarm: boolean; testId: string }) {
  return <p role="status" className={cn("text-sm", alarm ? "text-destructive" : "text-foreground")} data-testid={testId}>{children}</p>;
}

function Part({ name, what, children, testId }: { name: string; what: string; children: ReactNode; testId: string }) {
  return (
    <GlassCard className="h-full" bodyClassName="flex h-full flex-col gap-3" hover={false} data-testid={testId}>
      <h3 className="text-lg font-semibold">{name}</h3>
      <p className="text-sm text-muted-foreground">{what}</p>
      {children}
    </GlassCard>
  );
}

/** `reads`: a whole session, which may read how the kill switch stands and open the page that releases it; one that holds its stops alone may not. */
export default function ProductStops({ admin, about, reads = false }: { admin: boolean; about: string; reads?: boolean }) {
  const stops = useProductStops();
  const [athena, setAthena] = useState<Pressed | "sent" | null>(null);
  /** When the kill switch was last pressed on this page. */
  const [pressedAt, setPressedAt] = useState<number | null>(null);
  /** Why nothing is known of a press, by what it is kept under. */
  const [lost, setLost] = useState<Record<string, string | null>>({});
  const [reached, setReached] = useState(false);

  const engage = () => {
    const answered = pressKillSwitch();
    letGoOfTheRead();
    setPressedAt(Date.now());
    setAthena("sent");
    void answered.then((came) => { setAthena(came); if (reads) readItAgain(); });
  };
  /** Called with a stop that has just been sent. */
  const follow = (what: string, answered: Promise<string | null>) => {
    setLost((was) => ({ ...was, [what]: "Sent, no answer yet." }));
    void answered.then((why) => setLost((was) => ({ ...was, [what]: why })));
  };
  const all = () => {
    follow(REPLICAS, stopAllReplicas());
    follow(EVERY, stopEveryCustomer());
    follow(SCANS, stopEveryScan());
    if (admin) engage();
    setReached(true);
  };

  const scans = stops?.scans;
  // One line for each customer, and under it one for each engine where there are several.
  const customers = Array.from(new Set((stops?.achilles.customers ?? []).map((one) => one.customer)), (customer) => ({
    customer, at: (stops?.achilles.customers ?? []).filter((one) => one.customer === customer),
  }));
  const noAchilles = stops?.achilles.notSetUp ?? null;
  const noMinotaur = stops?.minotaur.notSetUp ?? null;
  const notReached = [noAchilles !== null && "Achilles", noMinotaur !== null && "Minotaur"].filter((one) => one !== false);

  return (
    <section className="space-y-4" aria-label="The stops of all three products" data-testid="product-stops">
      <GlassCard hover={false}>
        <h2 className="text-lg font-semibold">Stop all three</h2>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">
          One press sends a stop to Athena, Achilles and Minotaur at the same moment. None waits for another.
          {!admin && " Of Athena it stops every scan; the kill switch is an administrator's."}
          {" "}What came of each is said in its own part below.
          {notReached.length > 0 && <span data-testid="text-not-reached"> {notReached.join(" and ")} {notReached.length === 1 ? "is" : "are"} not set up here, so this press does not reach {notReached.length === 1 ? "it" : "them"}.</span>}
        </p>
        <Button type="button" variant="destructive" size="lg" className="h-auto min-h-12 w-full whitespace-normal py-3 text-base" onClick={all} data-testid="button-stop-all-three">
          <OctagonX aria-hidden="true" />Stop Athena, Achilles and Minotaur
        </Button>
        {reached && <p className="mt-3 text-sm" data-testid="text-pressed-all">Pressed. Read each part below for what came of it.</p>}
      </GlassCard>
      <div className="grid gap-4 md:grid-cols-3">
        <Part name="Athena" what={admin ? WHAT_IT_STOPS.athena : WHAT_IT_STOPS.scans} testId="stop-part-athena">
          {reads ? <KillSwitchStands pressedAt={pressedAt} /> : <KillSwitchNotRead />}
          {admin ? (
            <>
              <p className="text-sm text-muted-foreground">{about}</p>
              <Button type="button" variant="destructive" className="w-full" onClick={engage} data-testid="button-change-password-kill-switch">Engage kill switch</Button>
              {athena !== null && pressedAt !== null && <p className="text-xs text-muted-foreground">What came of your press at {timeOf(new Date(pressedAt).toISOString())}:</p>}
              {athena === null ? null
                : athena === "sent" ? <Said alarm={false} testId="text-athena-stop">Sent, no answer yet.</Said>
                  : <Said alarm={!athena.took} testId="text-change-password-kill-switch">{athena.said}</Said>}
            </>
          ) : <p className="text-sm" data-testid="text-athena-needs-admin">Only an administrator can engage the kill switch. Every scan is yours to stop, all at once here or one by one in the list below.</p>}
          <Button type="button" variant="destructive" className="w-full" onClick={() => follow(SCANS, stopEveryScan())} data-testid="button-stop-every-scan">Stop every scan</Button>
          {admin && <p className="text-xs text-muted-foreground">{WHAT_IT_STOPS.scans}</p>}
          {lost[SCANS] != null ? <Said alarm testId="text-scans-stop">{lost[SCANS]}</Said>
            : scans !== undefined && <Said alarm={scans.left.length > 0} testId="text-scans-stop">{saidOfScans(scans, timeOf)}</Said>}
          {scans !== undefined && scans.runs.length > 0 && (
            <ul className="space-y-2">
              {scans.runs.map((one) => (
                <li key={`${one.runId}${one.atBackend ? "-backend" : ""}`} className="border-t border-border/60 pt-2" data-testid={`stop-run-${one.runId}${one.atBackend ? "-backend" : ""}`} data-state={one.last.state}>
                  <p className="break-all text-sm font-medium">{one.target ?? `${one.retest ? "Retest" : "Scan"}, run ${one.runId}`}</p>
                  <Said alarm={one.last.state !== "taken"} testId={`text-stop-run-${one.runId}${one.atBackend ? "-backend" : ""}`}>{saidOfRun(one, timeOf)}</Said>
                </li>
              ))}
            </ul>
          )}
        </Part>
        <Part name="Achilles" what={WHAT_IT_STOPS.achilles} testId="stop-part-achilles">
          {noAchilles !== null
            ? <Said alarm={false} testId="text-achilles-stop">{saidOfStop({ customer: "", notSetUp: noAchilles, last: null }, timeOf)}</Said>
            : (
              <>
                <Button type="button" variant="destructive" className="w-full" onClick={() => follow(EVERY, stopEveryCustomer())} data-testid="button-stop-every-customer">
                  {customers.length > 0 ? `Stop every customer (${customers.length})` : "Stop every customer"}
                </Button>
                {lost[EVERY] != null && <Said alarm testId="text-achilles-stop">{lost[EVERY]}</Said>}
                <ul className="space-y-3">
                  {customers.map((one) => {
                    const name = one.customer ?? "";
                    return (
                      <li key={one.customer} className="space-y-2 border-t border-border/60 pt-3" data-testid={`stop-customer-${one.customer}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="min-w-0 break-words font-medium">{one.customer}</span>
                          {one.at.some(({ notSetUp }) => notSetUp === null) && (
                            <Button type="button" size="sm" variant="destructive" onClick={() => follow(of(name), stopCustomer(name))} aria-label={`Stop ${one.customer}`} data-testid={`button-stop-customer-${one.customer}`}>Stop</Button>
                          )}
                        </div>
                        {lost[of(name)] != null ? <Said alarm testId={`text-stop-customer-${one.customer}`}>{lost[of(name)]!}</Said>
                          : one.at.map((stop) => (
                            <div key={stop.engine ?? 0} data-state={stop.notSetUp !== null ? "not_set_up" : stop.last?.state ?? "none"}>
                              {stop.engine !== undefined && <p className="text-xs font-medium text-muted-foreground">Engine {stop.engine}</p>}
                              <Said alarm={stop.notSetUp !== null || unsettled(stop)} testId={`text-stop-customer-${one.customer}${stop.engine === undefined ? "" : `-engine-${stop.engine}`}`}>{saidOfStop(stop, timeOf)}</Said>
                            </div>
                          ))}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
        </Part>
        <Part name="Minotaur" what={WHAT_IT_STOPS.minotaur} testId="stop-part-minotaur">
          {noMinotaur !== null
            ? <Said alarm={false} testId="text-minotaur-stop">{saidOfStop(stops!.minotaur, timeOf)}</Said>
            : (
              <>
                <Button type="button" variant="destructive" className="w-full" onClick={() => follow(REPLICAS, stopAllReplicas())} data-testid="button-stop-minotaur">Stop all replicas</Button>
                {lost[REPLICAS] != null ? <Said alarm testId="text-minotaur-stop">{lost[REPLICAS]}</Said>
                  : stops !== null && <Said alarm={unsettled(stops.minotaur)} testId="text-minotaur-stop">{saidOfStop(stops.minotaur, timeOf)}</Said>}
              </>
            )}
        </Part>
      </div>
    </section>
  );
}
