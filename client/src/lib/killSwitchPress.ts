/** One press of the kill switch, and what came of it. Only the switch is sent, and nothing is read first. */
import { saidOfPress, type Pressed } from "@shared/kill-switch-said";
import { apiFetch } from "@/lib/queryClient";

export async function pressKillSwitch(): Promise<Pressed> {
  try {
    const response = await apiFetch("PATCH", "/api/ai-control", { killSwitchEnabled: true });
    return saidOfPress(response.status, await response.json().catch(() => null));
  } catch (cause) {
    return {
      engaged: false, took: false,
      said: `No answer arrived, so whether the kill switch is engaged is not known: ${cause instanceof Error ? cause.message : String(cause)}. Press it again.`,
    };
  }
}
