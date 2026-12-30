/** Whether the assistant is told the summary of this deployment: one switch for the installation, off until an administrator turns it on. */
import { useQuery } from "@tanstack/react-query";
import { ListChecks } from "lucide-react";
import GlassCard from "@/components/GlassCard";
import Switch from "@/components/assistant/Switch";
import { NOTE } from "@/components/records/parts";
import { apiRequest } from "@/lib/queryClient";
import { loaded } from "@/lib/loaded";
import type { SummarySwitch } from "@shared/assistant-alerts";

export default function SummaryCard() {
  const stands = loaded(useQuery<SummarySwitch>({ queryKey: ["/api/assistant/deployment"] }));
  return (
    <GlassCard data-testid="summary-card">
      <Switch
        id="summary" title="What the assistant knows of this deployment" icon={<ListChecks className="h-5 w-5" aria-hidden="true" />} stands={stands}
        send={{ on: (boundTo) => apiRequest("POST", "/api/assistant/deployment/on", { boundTo }), off: () => apiRequest("POST", "/api/assistant/deployment/off", {}) }}
      >
        {stands.state === "ready" && !stands.data.on && stands.data.sentBefore && (
          <p className="text-[13px] font-medium text-look" data-testid="summary-sent-before">Until this update, the names of your sites and the counts of clients, tests and findings went to the assistant with every message; that is off now.</p>
        )}
        <p className={NOTE}>The summary holds how many clients, sites and tests there are, the findings by severity, and the names of the sites of the newest tests. It is one switch for everyone here.</p>
      </Switch>
    </GlassCard>
  );
}
