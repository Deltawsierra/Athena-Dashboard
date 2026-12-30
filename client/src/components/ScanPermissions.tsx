/**
 * What one scan may do: before it starts (`StartPermissions`, in the start form), and while it runs and after
 * (`ScanPermissionsPanel`). Only what differs from the Permissions page stands out; the rest folds away. Athena-Backend
 * decides, and asks again at the moment of use: this draws its answer. Turning a permission off stops no scan, the
 * panel says so, and no stop waits for anything here.
 */
import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { errorMessage, loaded, notInHand } from "@/lib/loaded";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { dayWords, momentWords } from "@/lib/timeWords";
import { cn } from "@/lib/utils";
import { systemOfScan } from "@shared/ai-systems";
import {
  EMAIL_PERMISSION, START_PERMISSION, type OwnPermissions, type PageAnswer, type PermissionDefault, type ScanPanel, type ScanPanelRow,
} from "@shared/scan-permissions";

/** On or off in a word beside the switch, so that no state is told by its color alone. */
export function OnOff({ on, label, disabled, onChange, testId }: {
  on: boolean; label: string; disabled: boolean; onChange?: (on: boolean) => void; testId: string;
}) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span className={cn("w-7 text-right text-[12px]", on ? "font-semibold" : "text-muted-foreground")} aria-hidden>{on ? "On" : "Off"}</span>
      <Switch checked={on} disabled={disabled} onCheckedChange={onChange} aria-label={label} data-testid={testId} />
    </span>
  );
}

/** The one question before something is turned on or unlocked: one sentence, one line for the reason. */
export function AskWhy({ question, says, yes, no, busy, onYes, onNo }: {
  question: string; says: string; yes: string; no: string; busy: boolean; onYes: (why: string) => void; onNo: () => void;
}) {
  const [why, setWhy] = useState("");
  return (
    <div className="mt-3 rounded-md border border-primary/50 p-3" role="group" aria-label={question} data-testid="ask-why">
      <p className="text-[13px]"><strong className="font-semibold">{question}</strong> {says}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input autoFocus value={why} maxLength={500} onChange={(event) => setWhy(event.target.value)} aria-label="Why" placeholder="Why, in one line"
          className="min-w-0 flex-1 basis-52" data-testid="input-why"
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (why.trim() !== "" && !busy) onYes(why.trim());
          }} />
        <Button type="button" size="sm" disabled={busy || why.trim() === ""} onClick={() => onYes(why.trim())} data-testid="button-turn-on">{yes}</Button>
        <Button type="button" size="sm" variant="outline" onClick={onNo} data-testid="button-leave">{no}</Button>
      </div>
    </div>
  );
}

const Quiet = ({ children, testId }: { children: ReactNode; testId?: string }) =>
  <p className="text-[12px] text-muted-foreground" data-testid={testId}>{children}</p>;

function Row({ row, busy, onSet }: { row: ScanPanelRow; busy: boolean; onSet: (on: boolean | null, why?: string) => void }) {
  const [asking, setAsking] = useState<true | null | "closed">("closed");
  /** What a press would leave: on, off, or back to normal. Only one that allows more asks why. */
  const press = (on: boolean | null) => (!row.on && (on ?? row.normal) ? setAsking(on as true | null) : onSet(on));
  const mayBack = row.normal ? row.may_turn_on || row.on : row.may_turn_off;
  return (
    <li className="py-3" data-testid={`scan-permission-${row.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-[14px] font-medium">{row.title}</p>
          <Quiet>
            {row.said}{row.differs && `, normally ${row.normal ? "on" : "off"}`}.
            {row.changed && row.locked === null && ` ${row.changed.by}, ${momentWords(row.changed.at)}${row.changed.why ? `: ${row.changed.why}` : ""}`}
          </Quiet>
          {row.locked && (
            <Quiet testId="locked-by"><Lock className="mr-1 inline h-3 w-3" aria-hidden />Locked off by {row.locked.by}, {dayWords(row.locked.at)}{row.locked.why && `: ${row.locked.why}`}</Quiet>
          )}
        </div>
        <div className="flex items-center gap-3">
          {row.differs && mayBack && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => press(null)} data-testid={`back-${row.id}`}>Back to normal</Button>
          )}
          {!row.at_start && (
            <OnOff on={row.on} label={row.title} testId={`switch-scan-${row.id}`} onChange={press}
              disabled={busy || row.locked !== null || !(row.on ? row.may_turn_off : row.may_turn_on)} />
          )}
        </div>
      </div>
      {asking !== "closed" && (
        <AskWhy question={`Turn on "${row.title}" for this scan?`} says={row.asks} yes="Turn on" no="Leave off" busy={busy}
          onYes={(why) => { setAsking("closed"); onSet(asking, why); }} onNo={() => setAsking("closed")} />
      )}
    </li>
  );
}

function Hands({ panel }: { panel: ScanPanel }) {
  return (
    <div className="border-t border-border pt-3">
      <h4 className="text-[13px] font-semibold">Not in this scan's hands</h4>
      <dl className="mt-1 space-y-1 text-[12px]" data-testid="not-in-its-hands">
        {panel.not_in_its_hands.map((one) => (
          <div key={one.what} className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">{one.what}</dt>
            <dd className="min-w-0 break-words">
              {one.value ?? (one.ends ? `${one.starts ? `${momentWords(one.starts)} to ` : "until "}${momentWords(one.ends)}` : "none set")}
            </dd>
          </div>
        ))}
      </dl>
      <Quiet>{panel.not_signed} <Link href="/engagements" className="underline">Engagements</Link></Quiet>
    </div>
  );
}

/** The panel of a scan that Athena-Backend has on record. */
export function ScanPermissionsPanel({ scan }: { scan: string }) {
  const panel$ = loaded(useQuery<ScanPanel>({ queryKey: [`/api/assurance/scan-permissions/scans/${scan}`] }));
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: async ({ row, on, why }: { row: ScanPanelRow; on: boolean | null; why?: string }) =>
      (await apiRequest("PUT", `/api/assurance/scan-permissions/scans/${scan}/${row.id}`, { on, version: row.version, ...(why ? { why } : {}) })).json() as Promise<ScanPanel>,
    onSuccess: (panel) => queryClient.setQueryData([`/api/assurance/scan-permissions/scans/${scan}`], panel),
    onError: () => void queryClient.invalidateQueries({ queryKey: [`/api/assurance/scan-permissions/scans/${scan}`] }),
  });
  if (panel$.state !== "ready") return <Quiet testId="scan-permissions-not-in-hand">{notInHand(panel$, "what this scan may do")}</Quiet>;
  const panel = panel$.data;
  // What differs stands out, and so does what is locked or was not done.
  const apart = panel.permissions.filter((row) => row.differs);
  const normal = panel.permissions.filter((row) => !row.differs);
  const draw = (rows: ScanPanelRow[]) => rows.map((row) => (
    <Row key={`${row.id}-${row.version}`} row={row} busy={save.isPending} onSet={(on, why) => save.mutate({ row, on, why })} />
  ));
  return (
    <section aria-label="Permissions of this scan" className="space-y-3" data-testid="scan-permissions">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-semibold">Permissions of this scan</h3>
        <span className="text-[12px]" data-testid="differ-count">{apart.length === 0 ? "All as normal" : `${apart.length} ${apart.length === 1 ? "differs" : "differ"} from normal`}</span>
      </div>
      {panel.not_done.length > 0 && (
        <div className="rounded-md border border-warn/60 px-3 py-2 text-[13px]" data-testid="not-done">
          <p className="font-medium">Not done, because a permission was off</p>
          <ul className="mt-1 space-y-0.5">
            {panel.not_done.map((one) => <li key={one.permission}>{one.said} {one.why}, {momentWords(one.at)}.</li>)}
          </ul>
        </div>
      )}
      {save.isError && <p role="alert" className="text-[13px] text-bad" data-testid="scan-permission-refused">{errorMessage(save.error)}</p>}
      {apart.length > 0 && <ul className="divide-y divide-border">{draw(apart)}</ul>}
      {normal.length > 0 && (
        <>
          <Button type="button" variant="ghost" size="sm" className="-ml-3" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="show-normal">
            {open ? "Hide" : "Show"} the {normal.length} that {normal.length === 1 ? "is" : "are"} as normal
          </Button>
          {open && <ul className="divide-y divide-border">{draw(normal)}</ul>}
        </>
      )}
      <Hands panel={panel} />
      <Quiet>{panel.running_said} {panel.off_said}</Quiet>
    </section>
  );
}

/** What of the start form is this scan's own: `value` holds only what differs from the page. */
export function StartPermissions({ testType = "penetration_test", emailTyped, value, onChange }: {
  testType?: string; emailTyped: boolean; value: OwnPermissions; onChange: (value: OwnPermissions) => void;
}) {
  const page$ = loaded(useQuery<PageAnswer>({ queryKey: ["/api/assurance/scan-permissions"] }));
  const [asking, setAsking] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  if (page$.state !== "ready") return <Quiet testId="start-permissions-not-in-hand">{notInHand(page$, "what a scan may do")}</Quiet>;
  if (!page$.data.served) return null;
  const kind = START_PERMISSION[systemOfScan(testType)];
  // Whether this kind may start is said only where it is off: whoever fills in the form means to start it.
  const rows = page$.data.permissions.filter((one) => (one.of_a_scan && !one.at_start) || (one.id === kind && !one.on));
  const set = (one: PermissionDefault, on: boolean, why?: string) => {
    const { [one.id]: _was, ...rest } = value;
    onChange(on === one.on ? rest : { ...rest, [one.id]: { on, ...(why ? { why } : {}) } });
  };
  // An address typed for the report is this scan's yes to the email, where the person may give one.
  const byAddress = (one: PermissionDefault) => one.id === EMAIL_PERMISSION && emailTyped && !one.on && one.may_turn_on_for_one_scan && value[one.id] === undefined;
  const stands = (one: PermissionDefault) => value[one.id]?.on ?? (byAddress(one) || one.on);
  const said = (one: PermissionDefault) =>
    one.locked ? `Locked off for every scan${one.changed ? ` by ${one.changed.by}, ${dayWords(one.changed.at)}` : ""}.`
      : one.held_by_old_switch ? "Off on the AI Control page since before the update."
        : byAddress(one) ? "On for this scan: an address is typed. Normally off."
          : value[one.id] ? `${value[one.id].on ? "On" : "Off"} for this scan, normally ${one.on ? "on" : "off"}.`
            : one.on ? "On by default." : "Off by default.";
  const loud = (one: PermissionDefault) => stands(one) !== one.on || (one.at_start && !one.on) || (one.id === EMAIL_PERMISSION && emailTyped && !stands(one));
  const draw = (one: PermissionDefault) => (
    <li key={one.id} className="py-2.5" data-testid={`start-permission-${one.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-[13px] font-medium">{one.title}</p>
          <Quiet>{said(one)}</Quiet>
        </div>
        {value[one.id] && <Button type="button" size="sm" variant="outline" onClick={() => set(one, one.on)}>Back to normal</Button>}
        <OnOff on={stands(one)} label={`${one.title}, for this scan`} testId={`switch-start-${one.id}`}
          disabled={one.locked || one.held_by_old_switch === true || (!stands(one) && !one.on && !one.may_turn_on_for_one_scan)}
          onChange={(on) => {
            if (!on && byAddress(one)) onChange({ ...value, [one.id]: { on: false } });
            else if (on && !one.on) setAsking(one.id);
            else set(one, on);
          }} />
      </div>
      {asking === one.id && (
        <AskWhy question={`Turn on "${one.title}" for this scan?`} says={one.asks} yes="Turn on" no="Leave off" busy={false}
          onYes={(why) => { setAsking(null); set(one, true, why); }} onNo={() => setAsking(null)} />
      )}
    </li>
  );
  const apart = rows.filter(loud);
  const normal = rows.filter((one) => !loud(one));
  return (
    <section aria-label="Permissions of this scan" className="space-y-1 rounded-md border border-border p-3" data-testid="start-permissions">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[13px] font-semibold">Permissions of this scan</h3>
        <Link href="/permissions" className="text-[12px] underline">What holds for all scans</Link>
      </div>
      {apart.length > 0 && <ul className="divide-y divide-border">{apart.map(draw)}</ul>}
      {normal.length > 0 && (
        <Button type="button" variant="ghost" size="sm" className="-ml-3" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="show-start-normal">
          {open ? "Hide" : "Show"} the {normal.length} that {normal.length === 1 ? "is" : "are"} as normal
        </Button>
      )}
      {open && <ul className="divide-y divide-border">{normal.map(draw)}</ul>}
    </section>
  );
}
