/**
 * What an old address of this console answers when its page is in another product's own console now:
 * /replicas and everything under it (Minotaur), /authority/exercises and /authority/reapprovals
 * (Achilles). One sentence, and the link where the operator set one (server/other-consoles.ts).
 *
 * The one read here is of those links. No stop is on this page: the way to the Stops page is a plain
 * link that waits for nothing.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ExternalLink } from "lucide-react";

import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";
import { loaded } from "@/lib/loaded";
import { plainHttps, type OtherConsoles } from "@shared/other-consoles";

const PRODUCTS = {
  minotaur: { name: "Minotaur", its: "Minotaur's own console", pages: "Replicas, companies, saved tests and what was tested", setting: "ATHENA_MINOTAUR_CONSOLE_URL" },
  achilles: { name: "Achilles", its: "Achilles' own console", pages: "Stop exercises, and the approvals that a stop canceled", setting: "ATHENA_ACHILLES_CONSOLE_URL" },
} as const;

export default function MovedOut({ to }: { to: keyof typeof PRODUCTS }) {
  const { name, its, pages, setting } = PRODUCTS[to];
  const consoles$ = loaded(useQuery<OtherConsoles>({ queryKey: ["/api/other-consoles"] }));
  const address = consoles$.state === "ready" ? plainHttps(consoles$.data[to]) : null;
  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8" data-testid={`moved-to-${to}`}>
      <PageHeader title={`This is in ${its} now`} description={`${pages} are there. That console has a sign-in of its own.`} />
      <GlassCard hover={false} className="max-w-2xl">
        {address !== null ? (
          <a href={address} rel="noreferrer" className="inline-flex items-center gap-2 font-medium text-primary underline-offset-2 hover:underline" data-testid="link-other-console">
            Open {its} <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        ) : (
          <p className="text-sm" data-testid="other-console-address">
            {consoles$.state === "loading" ? "Looking up its address…"
              : consoles$.state === "error" ? `Its address could not be read: ${consoles$.message}`
                : `Its address is not set here. Ask whoever runs this console for it: they can set ${setting}, and this page then has the link.`}
          </p>
        )}
        <p className="mt-3 text-sm text-muted-foreground">
          {name} can still be stopped from here:{" "}
          <Link href="/stops" className="font-medium text-primary underline-offset-2 hover:underline" data-testid="link-moved-stops">open Stops</Link>.
        </p>
      </GlassCard>
    </div>
  );
}
