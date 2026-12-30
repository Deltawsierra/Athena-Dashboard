/**
 * One switch over what the assistant is told (server/assistant-switches.ts): how it stands, where the text goes, one press
 * each way, and who pressed. Where Athena-Backend keeps it, a yes needs a reason and the one for all is given on the
 * Permissions page; else turning it on is an administrator's. Turning it off is anyone's who is signed in, and is
 * offered whenever it is not known to be off, so that no failed read takes it away.
 */
import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { AskWhy } from "@/components/ScanPermissions";
import { Chip, Moment } from "@/components/authority/parts";
import { BUTTON, NOTE, WARN, useAdmin } from "@/components/records/parts";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { errorMessage, type Loaded } from "@/lib/loaded";
import type { SwitchState } from "@shared/assistant-alerts";

export const readAgain = () => Promise.all([
  queryClient.invalidateQueries({ queryKey: ["/api/assistant/alerts"] }), queryClient.invalidateQueries({ queryKey: ["/api/assistant/deployment"] }),
  queryClient.invalidateQueries({ queryKey: ["/api/chat"] }), queryClient.invalidateQueries({ queryKey: ["/api/assurance/scan-permissions"] }),
]);

interface Props {
  /** The start of the test ids. */
  id: "alerts" | "summary";
  title: string;
  icon: ReactNode;
  stands: Loaded<SwitchState>;
  /** Presses it, on or off; `boundTo` is the endpoint and model this page showed. */
  send: { on: (boundTo: string, why?: string) => Promise<Response>; off: () => Promise<Response> };
  /** Beside the buttons, and under the sentence. */
  beside?: ReactNode;
  children?: ReactNode;
  /** Whether there is anything to switch. */
  ready?: boolean;
}

export default function Switch({ id, title, icon, stands, send, beside, children, ready = true }: Props) {
  const admin = useAdmin(), now = stands.state === "ready" ? stands.data : null;
  const [asking, setAsking] = useState(false);
  const press = useMutation({ mutationFn: async ({ on, why }: { on: boolean; why?: string }) => { await (on ? send.on(now?.goes?.boundTo ?? "", why) : send.off()); }, onSettled: readAgain });
  const atBackend = now?.kept === "backend", mayTurnOn = atBackend ? now?.mayTurnOn === true && id === "alerts" : admin && now?.kept !== "nobody";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">{icon}{title}</h2>
        {now !== null && <Chip tone={now.on ? "caution" : "neutral"} testId={`${id}-state`}>{now.on ? "On" : "Off"}</Chip>}
      </div>
      {ready && (
        <div className="flex flex-wrap items-end gap-3">
          {beside}
          {(now === null || now.on) && <button type="button" className={BUTTON} disabled={press.isPending} onClick={() => press.mutate({ on: false })} data-testid={`${id}-off`}>Turn off</button>}
          {now !== null && !now.on && now.goes !== null && mayTurnOn && <button type="button" className={BUTTON} disabled={press.isPending} onClick={() => (atBackend ? setAsking(true) : press.mutate({ on: true }))} data-testid={`${id}-on`}>Turn on</button>}
        </div>
      )}
      {asking && now !== null && !now.on && (
        <AskWhy question="Turn it on for this customer?" says={now.goes?.sentence ?? ""} yes="Turn on" no="Leave off" busy={press.isPending}
          onYes={(why) => { setAsking(false); press.mutate({ on: true, why }); }} onNo={() => setAsking(false)} />
      )}
      {stands.state === "error" && <p className={WARN}>Whether it is on could not be read: {stands.message}</p>}
      {press.isError && <p role="alert" className={WARN} data-testid={`${id}-press-failed`}>{errorMessage(press.error)}</p>}
      {now !== null && (
        <>
          {now.goes === null
            ? <p className={NOTE}>No assistant is set, so nothing can be turned on.</p>
            : <p className="text-[13px] text-foreground [overflow-wrap:anywhere]" data-testid={`${id}-goes`}>{now.on ? now.goes.sentence : `Once this is on, ${now.goes.sentence.charAt(0).toLowerCase()}${now.goes.sentence.slice(1)}`}</p>}
          {!now.on && <p className={NOTE}>{now.because}{now.goes !== null && !mayTurnOn && !atBackend ? " Only an administrator turns this on. Anyone signed in can turn it off." : ""}</p>}
          {atBackend && (
            <p className={NOTE} data-testid={`${id}-page`}>
              {now.before ? "It is on as it was turned on here before the Permissions page kept it. " : ""}
              {id === "alerts" ? "What holds for all customers is set on the " : "It is set on the "}<Link href="/permissions" className="underline">Permissions page</Link>.
            </p>
          )}
          {children}
          <details className="text-[12px] text-muted-foreground">
            <summary className="cursor-pointer">Who turned it on or off</summary>
            {now.history === null ? <p className={WARN}>The history could not be read.</p> : now.history.length === 0 ? <p className="pt-2">Nobody yet.</p> : (
              <ul className="space-y-1 pt-2" data-testid={`${id}-history`}>{now.history.map((one, i) => (
                <li key={i}><Moment iso={one.at} />: {one.normal ? "set back to normal" : one.on ? "turned on" : "turned off"} by {one.by ?? "Athena"}{one.on && one.goes ? `, for ${one.goes}` : ""}{one.because && !one.normal ? `. ${one.because}` : ""}</li>
              ))}</ul>
            )}
          </details>
        </>
      )}
    </div>
  );
}
