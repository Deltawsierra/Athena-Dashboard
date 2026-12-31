/**
 * The one line of the Permissions page that this console keeps itself (server/athena-voice.ts): whether Athena may
 * speak with character. Off is one press and sets plain for everybody. On asks for a reason, like its neighbours, and
 * lets each person choose again. It allows no scan and no assistant anything, and no customer is ever asked for it.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";

import GlassCard from "@/components/GlassCard";
import { AskWhy, OnOff } from "@/components/ScanPermissions";
import { errorMessage, loaded, notInHand } from "@/lib/loaded";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { dayWords } from "@/lib/timeWords";
import { isAdmin } from "@/utils/auth";
import type { VoiceAnswer } from "@shared/athena-words";
import type { PublicUser } from "@shared/schema";

const TITLE = "Athena may speak with character";

export default function VoicePermission() {
  const [asked, setAsked] = useState(false);
  const stands$ = loaded(useQuery<VoiceAnswer>({ queryKey: ["/api/athena-voice"] }));
  const who = useQuery<{ user: PublicUser | null }>({ queryKey: ["/api/auth/check"] });
  const mine = isAdmin(who.data?.user ?? null);
  const save = useMutation({
    mutationFn: async (said: { allowed: boolean; why?: string }) => (await apiRequest("POST", "/api/athena-voice", said)).json() as Promise<VoiceAnswer>,
    onSuccess: (answer) => queryClient.setQueryData(["/api/athena-voice"], answer),
    onError: () => void queryClient.invalidateQueries({ queryKey: ["/api/athena-voice"] }),
  });
  const stands = stands$.state === "ready" ? stands$.data : null;
  return (
    <GlassCard hover={false} bodyClassName="p-0">
      <section aria-label="This console" className="px-5 pb-4 pt-4" data-testid="permission-athena-voice">
        <h2 className="text-lg font-semibold">This console</h2>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <div className="min-w-0 flex-1 basis-40">
            <p className="text-[15px] font-medium">{TITLE}</p>
            <p className="text-[13px] text-muted-foreground">
              Her greeting, empty lists, short confirmations and her answers in the chat. On, each person chooses in the account menu. Off, they are plain for everybody. Stops, reports, findings and answers about alerts are always plain.
            </p>
            {stands === null ? <p className="mt-1 text-[12px]">{notInHand(stands$, "how it stands")}</p>
              : stands.changed ? <p className="mt-1 text-[12px] text-muted-foreground">{stands.changed.by}, {dayWords(stands.changed.at)}{stands.changed.why && `: ${stands.changed.why}`}</p>
                : stands.because !== null && <p className="mt-1 text-[12px]">{stands.because}</p>}
            {who.isSuccess && !mine && <p className="mt-1 text-[12px] text-muted-foreground">Only an administrator of this console changes this.</p>}
          </div>
          {stands !== null && <OnOff on={stands.allowed} label={TITLE} testId="switch-athena-voice" disabled={!mine || save.isPending} onChange={(on) => (on ? setAsked(true) : save.mutate({ allowed: false }))} />}
        </div>
        {asked && (
          <AskWhy busy={save.isPending} question={`Turn on "${TITLE}"?`} says="Each person then chooses for themselves." yes="Turn on" no="Leave off"
            onYes={(why) => { setAsked(false); save.mutate({ allowed: true, why }); }} onNo={() => setAsked(false)} />
        )}
        {save.isError && <p role="alert" className="mt-2 text-[13px] text-bad">{errorMessage(save.error)}</p>}
      </section>
    </GlassCard>
  );
}
