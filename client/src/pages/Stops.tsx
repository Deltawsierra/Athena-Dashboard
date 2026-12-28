/**
 * Every way this console has to stop something, on one page: all three products by one
 * press and each by its own (components/ProductStops.tsx), the kill switch among them, each
 * scan and retest that may be running, each deployment's Pause, and the way to the
 * failsafe console. Nothing on it waits for a page's reads (components/StopList.tsx).
 */
import { Link } from "wouter";

import GlassCard from "@/components/GlassCard";
import ProductStops from "@/components/ProductStops";
import StopList from "@/components/StopList";

export default function Stops({ admin }: { admin: boolean }) {
  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6 md:px-8" data-testid="stops-page">
      <div>
        <h1 className="text-2xl font-bold">Stops</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Everything this console can stop, in one place. It is drawn from this server&apos;s memory, so it is here when other pages cannot be read.
        </p>
      </div>
      <ProductStops admin={admin} about="It is released on the AI Control page." />
      <StopList admin={admin} />
      <GlassCard>
        <h2 className="text-lg font-semibold">The engine itself</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {admin
            ? <>To pause the engine, stand it down or terminate it, open the{" "}
              <Link href="/failsafe" className="font-medium text-primary underline-offset-2 hover:underline" data-testid="link-stops-failsafe">Failsafe console</Link>.
              Each needs its operators&apos; own signatures.</>
            : "An administrator can engage the kill switch, pause a deployment, or pause the engine."}
        </p>
      </GlassCard>
    </div>
  );
}
