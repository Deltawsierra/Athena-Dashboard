/**
 * Replicas: sealed, running copies of sample programs, to try security products on (server/replicas.ts).
 *
 *   /replicas          the list          /replicas/map    what was tested, and what never was
 *   /replicas/new      say what to build /replicas/<id>   one replica
 *   /replicas/saved    the saved tests   /replicas/saved/<id>  one of them
 *
 * "Stop all" stands in the head of each of them and waits for no read: only a console known to have
 * no replica service at all is without it.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Copy } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { NotInHand, served } from "@/components/authority/parts";
import { StopAllReplicas } from "@/components/replicas/parts";
import ReplicaList from "@/components/replicas/ReplicaList";
import ReplicaPage from "@/components/replicas/ReplicaPage";
import SavedTests from "@/components/replicas/saved/SavedTests";
import WaysToBuild from "@/components/replicas/WaysToBuild";
import WhatWasTested from "@/components/replicas/WhatWasTested";
import { cn } from "@/lib/utils";
import { REPLICAS_NOT_CONFIGURED, REPLICA_ID, type ReplicasAbout } from "@shared/replicas";

const TABS: Array<[string, string]> = [["", "Replicas"], ["new", "New replica"], ["saved", "Saved tests"], ["map", "What was tested"]];

function Shown({ screen, about }: { screen: string; about: ReplicasAbout }) {
  if (screen === "new") {
    return about.mayBuild ? <WaysToBuild person={about.person ?? "nobody"} /> : <p className="text-sm text-foreground" data-testid="may-not-build">{about.whyNotBuild}</p>;
  }
  if (screen === "saved") return <SavedTests mayBuild={about.mayBuild} />;
  if (screen === "map") return <WhatWasTested mayBuild={about.mayBuild} />;
  if (REPLICA_ID.test(screen)) return <ReplicaPage id={screen} mayBuild={about.mayBuild} mayOpenKeys={about.mayOpenKeys} />;
  return screen === "" ? <ReplicaList mayBuild={about.mayBuild} /> : <p className="text-sm text-foreground">There is no replica of that name.</p>;
}

export default function Replicas({ params }: { params: { screen?: string } }) {
  const screen = params.screen ?? "";
  const about = useQuery<ReplicasAbout>({ queryKey: ["/api/replicas/about"] });
  const none = about.data?.configured === false;
  return (
    <div className="mx-auto max-w-[1400px] space-y-6 p-4 md:p-6">
      <PageHeader
        title="Replicas"
        icon={<Copy className="h-8 w-8" aria-hidden="true" />}
        description="Sealed, running copies of sample programs, built to try security products on. A copy can carry one teaching weakness, and its answer key is kept apart."
        actions={none ? undefined : <StopAllReplicas />}
      />
      {none ? <p className="text-sm text-foreground" data-testid="replicas-not-configured">{REPLICAS_NOT_CONFIGURED}</p> : (
        <>
          <nav aria-label="Replicas" className="-mx-4 overflow-x-auto border-b border-border px-4 md:mx-0 md:px-0">
            <ul className="flex gap-1">
              {TABS.map(([name, label]) => {
                const here = name === screen || (name === "" && REPLICA_ID.test(screen));
                return (
                  <li key={name}>
                    <Link href={name === "" ? "/replicas" : `/replicas/${name}`} aria-current={here ? "page" : undefined} data-testid={`tab-${name || "list"}`}
                      className={cn("-mb-px block whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors",
                        here ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          {about.data === undefined ? <NotInHand source={served(about)} what="what you may do here" /> : <Shown screen={screen} about={about.data} />}
        </>
      )}
    </div>
  );
}
