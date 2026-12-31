/**
 * Permissions: what every scan may do that has no setting of its own, one switch each. Everybody signed in reads it;
 * an administrator of Athena-Backend changes it. Off is one press. On asks once, in one sentence, with one line for the
 * reason. A lock only holds a permission off. The history is every change with who, when and why.
 *
 * What is set on another page is shown read-only with its link, and a switch for something that does not exist yet is
 * not shown. No stop is a switch here and none waits for this page. The last line, whether Athena may speak with
 * character, is this console's own (components/VoicePermission.tsx) and is there whatever the backend serves.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Lock, LockOpen } from "lucide-react";

import GlassCard from "@/components/GlassCard";
import PageHeader from "@/components/PageHeader";
import PageStrip from "@/components/PageStrip";
import VoicePermission from "@/components/VoicePermission";
import { AskWhy, OnOff } from "@/components/ScanPermissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage, loaded, notInHand } from "@/lib/loaded";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { dayWords, momentWords } from "@/lib/timeWords";
import { SampleModeBanner, isSampleMode, permissionsSample } from "@/sample";
import type { PageAnswer, PermissionDefault, PermissionHistory, PermissionsPage } from "@shared/scan-permissions";

/** Set elsewhere: shown with the way there. */
const ELSEWHERE = [
  { what: "Stops, the kill switch and the failsafe", href: "/stops" },
  { what: "Hosts, window and status of a test", href: "/engagements" },
  { what: "What Athena may do alone", href: "/alerts/acting-alone" },
  { what: "The gateway", href: "/authority/gateway" },
  { what: "Where data may go", href: "/authority/destinations" },
  { what: "How long records are kept", href: "/kept" },
  { what: "Most tests at once", href: "/ai-control" },
];

type Change = { on?: boolean; locked?: boolean; who_may?: string; why?: string; end_own?: boolean; bound_to?: string };
type Asked = "on" | "unlock" | null;

function Differs({ one, mine, busy, onEnd, onSystem }: {
  one: PermissionDefault; mine: boolean; busy: boolean; onEnd: () => void; onSystem: BackToNormal;
}) {
  const [open, setOpen] = useState(false);
  const { scans, systems, customers } = one;
  if (scans.count + systems.count + customers.count === 0) return null;
  const own = scans.count + customers.count;
  const said = [
    scans.count > 0 ? `${scans.count} ${scans.count === 1 ? "scan differs" : "scans differ"}` : null,
    systems.count > 0 ? `${systems.count} ${systems.count === 1 ? "system differs" : "systems differ"}` : null,
    customers.count > 0 ? `${customers.count} ${customers.count === 1 ? "customer differs" : "customers differ"}` : null,
  ].filter(Boolean).join(", ");
  return (
    <div className="mt-1.5">
      <button type="button" className="text-[12px] font-medium underline" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={`differs-${one.id}`}>{said}</button>
      {open && (
        <ul className="mt-1.5 space-y-1.5 text-[12px]" data-testid={`differing-${one.id}`}>
          {systems.named.map((each) => (
            <li key={each.uuid} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{each.name}: {each.on ? "on" : "off"} for this system{each.since === null && ", as it was before this page"}</span>
              {mine && !one.on && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onSystem("systems", each.uuid, each.version)}>Back to normal</Button>}
            </li>
          ))}
          {customers.named.map((each) => (
            <li key={each.uuid} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{each.name ?? "one customer"}: {each.on ? "on" : "off"} for this customer{each.off_here && ", but turned off in this console, which wins"}</span>
              {mine && !one.on && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onSystem("customers", each.uuid, each.version)}>Back to normal</Button>}
            </li>
          ))}
          {customers.count > customers.named.length && <li>and {customers.count - customers.named.length} more customers</li>}
          {scans.named.map((each) => <li key={each.uuid} className="break-words">{each.target}: {each.on ? "on" : "off"} for this scan ({each.status})</li>)}
          {scans.count > scans.named.length && <li>and {scans.count - scans.named.length} more scans</li>}
        </ul>
      )}
      {mine && !one.on && own > 0 && (
        <p className="mt-1.5 text-[12px] text-muted-foreground">
          {own === 1 ? "It keeps its own setting." : "They keep their own setting."}{" "}
          <button type="button" className="font-medium text-foreground underline" disabled={busy} onClick={onEnd} data-testid={`end-own-${one.id}`}>End {own === 1 ? "it" : "these"} too</button>
        </p>
      )}
    </div>
  );
}

/** Where the text of one of the assistant's two goes, what still holds from before this page kept it, and why it is off here. */
function OfTheAssistant({ one, mine, busy, onTakeOver }: { one: PermissionDefault; mine: boolean; busy: boolean; onTakeOver: () => void }) {
  if (one.assistant === undefined) return null;
  const { goes, before, off_here } = one.assistant;
  return (
    <div className="mt-1 space-y-1 text-[12px]">
      <p className="[overflow-wrap:anywhere]" data-testid={`goes-${one.id}`}>{goes === null ? "No assistant is set, so there is nothing to turn on." : one.on ? goes : `Once it is on: ${goes}`}</p>
      {off_here !== null && <p data-testid={`off-here-${one.id}`}>Athena-Backend has it on. It is off in this console, and off wins: {off_here}</p>}
      {before.length > 0 && (
        <p data-testid={`before-${one.id}`}>
          On since before the update, as it was turned on in this console, for {before.length > 3 ? `${before.length} customers` : before.join(", ")}.{" "}
          {mine && <button type="button" className="font-medium underline" disabled={busy} onClick={onTakeOver} data-testid={`take-over-${one.id}`}>Keep it on this page</button>}
        </p>
      )}
      <p className="text-muted-foreground">Anyone signed in can turn it off on the <Link href="/ai-chat" className="underline">assistant's page</Link>{one.of_a_customer && ", where one customer is turned on as well"}.</p>
    </div>
  );
}

type BackToNormal = (of: "systems" | "customers", uuid: string, version: number) => void;

function OneDefault({ one, page, busy, onChange, onSystem, onTakeOver }: {
  one: PermissionDefault; page: PermissionsPage; busy: boolean; onChange: (change: Change) => void; onSystem: BackToNormal; onTakeOver: () => void;
}) {
  const [asked, setAsked] = useState<Asked>(null);
  const forAll = one.of_a_scan ? " for all scans" : one.of_a_customer ? " for all customers" : "";
  const single = one.of_a_scan ? "scan" : "customer";
  const mine = page.you.may_change_defaults;
  const fixed = one.cannot !== null && !one.on && !one.locked;
  return (
    <li className="px-5 py-4" data-testid={`permission-${one.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-[15px] font-medium">{one.title}</p>
          <p className="text-[13px] text-muted-foreground">{one.what}</p>
          {one.held_by_old_switch && <p className="mt-1 text-[12px]" data-testid={`old-switch-${one.id}`}>Off since before the update, as it was set on the AI Control page.</p>}
          {one.changed && (
            <p className="mt-1 text-[12px] text-muted-foreground">
              {one.locked && <><Lock className="mr-1 inline h-3 w-3" aria-hidden /><span className="font-medium text-foreground">Locked off. </span></>}
              {one.changed.by}, {dayWords(one.changed.at)}{one.changed.why && `: ${one.changed.why}`}
            </p>
          )}
          {one.cannot !== null && (
            <p className="mt-1 text-[12px]" data-testid={`cannot-${one.id}`}>{one.on ? "Does not work here yet. " : "Off for everybody. "}{one.cannot}.</p>
          )}
          {one.contract && <p className="mt-1 text-[12px] text-muted-foreground" data-testid={`contract-${one.id}`}>{one.contract.says}{one.contract.needed && <> <Link href="/engagements/contracts" className="underline">Customers' contracts</Link></>}</p>}
          <OfTheAssistant one={one} mine={mine} busy={busy} onTakeOver={onTakeOver} />
          <Differs one={one} mine={mine} busy={busy} onEnd={() => onChange({ on: false, end_own: true })} onSystem={onSystem} />
        </div>
        <div className="flex flex-col items-end gap-2">
          {/* What nobody can turn on has no switch: one that does nothing is never shown. */}
          {fixed ? <span className="text-[12px] text-muted-foreground">Off</span> : <OnOff on={one.on} label={`${one.title}${forAll && `,${forAll}`}`} testId={`switch-${one.id}`} disabled={!mine || busy || one.locked || (!one.on && one.assistant?.goes === null)}
            onChange={(on) => (on ? setAsked("on") : onChange({ on: false }))} />}
          {mine && !fixed && (one.locked
            ? <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsked("unlock")} data-testid={`unlock-${one.id}`}><LockOpen className="mr-1.5 h-3.5 w-3.5" aria-hidden />Unlock</Button>
            : <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onChange({ on: false, locked: true })} data-testid={`lock-${one.id}`}><Lock className="mr-1.5 h-3.5 w-3.5" aria-hidden />Lock off</Button>)}
        </div>
      </div>
      {!fixed && !one.locked && (one.of_a_scan || one.of_a_customer) && (
        <label className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
          Where it is off, who may turn it on for one {single}
          <select value={one.who_may} disabled={!mine || busy} onChange={(event) => onChange({ who_may: event.target.value })} data-testid={`who-may-${one.id}`}
            className="h-8 max-w-full rounded-md border border-input bg-background px-2 text-[12px] text-foreground disabled:opacity-70">
            {Object.entries(page.who_may).map(([id, said]) => <option key={id} value={id}>{said}</option>)}
          </select>
        </label>
      )}
      {asked !== null && (
        <AskWhy busy={busy} question={asked === "on" ? `Turn on "${one.title}"${forAll}?` : `Unlock "${one.title}"?`}
          says={asked === "on" ? one.asks : one.of_a_scan || one.of_a_customer ? `It stays off. A ${single}'s own setting may then turn it on.` : "It stays off until somebody turns it on."}
          yes={asked === "on" ? "Turn on" : "Unlock"} no={asked === "on" ? "Leave off" : "Leave locked"}
          onYes={(why) => { setAsked(null); onChange(asked === "on" ? { on: true, why, ...(one.assistant?.bound_to ? { bound_to: one.assistant.bound_to } : {}) } : { locked: false, why }); }} onNo={() => setAsked(null)} />
      )}
    </li>
  );
}

const WHO: Record<string, string> = { admins: "administrators only", starters: "also people who start scans" };
function fromTo(change: PermissionHistory["changes"][number]): string {
  const { from, to } = change;
  const word = (on: boolean | null) => (on === null ? "normal" : on ? "on" : "off");
  const parts = [];
  if (from.on !== to.on) parts.push(`${word(from.on)} to ${word(to.on)}`);
  if (from.locked !== to.locked) parts.push(to.locked ? "locked off" : "unlocked");
  if (from.who_may !== to.who_may && to.who_may) parts.push(`for a single one: ${WHO[to.who_may] ?? to.who_may}`);
  return parts.join(", ") || `stays ${word(to.on)}`;
}

function History() {
  const [offset, setOffset] = useState(0);
  const history$ = loaded(useQuery<PermissionHistory>({ queryKey: ["/api/assurance/scan-permissions/history", { offset }] }));
  if (history$.state !== "ready") return <p className="px-5 pb-4 text-[13px] text-muted-foreground">{notInHand(history$, "the history")}</p>;
  const { changes, more } = history$.data;
  return (
    <div className="px-5 pb-4">
      {changes.length === 0 ? <p className="text-[13px] text-muted-foreground">Nothing was changed yet. Each permission is as it was shipped.</p> : (
        <ol className="divide-y divide-border text-[13px]" data-testid="permission-history">
          {changes.map((one) => (
            <li key={`${one.of}-${one.ref}-${one.permission}-${one.at}`} className="flex flex-wrap gap-x-3 gap-y-0.5 py-2">
              <span className="w-44 shrink-0 text-muted-foreground">{momentWords(one.at)}</span>
              <span className="min-w-0 flex-1 basis-60">
                <span className="font-medium">{one.title}</span>, {one.of === "default" ? "for all" : one.name ?? `one ${one.of}`}: {fromTo(one)}
                <span className="block text-[12px] text-muted-foreground">{one.by}{one.why && `: ${one.why}`}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {(offset > 0 || more) && (
        <div className="flex gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Newer</Button>
          <Button type="button" size="sm" variant="outline" disabled={!more} onClick={() => setOffset(offset + 50)}>Older</Button>
        </div>
      )}
    </div>
  );
}

function ThePage({ page, busy, refused, sample, onChange, onSystem, onTakeOver }: {
  page: PermissionsPage; busy: boolean; refused: string | null; sample: boolean;
  onChange: (one: PermissionDefault, change: Change) => void; onSystem: (one: PermissionDefault, ...which: Parameters<BackToNormal>) => void; onTakeOver: () => void;
}) {
  const [asked, setAsked] = useState("");
  const [history, setHistory] = useState(false);
  const wanted = asked.trim().toLowerCase();
  const found = page.permissions.filter((one) => `${one.title} ${one.what}`.toLowerCase().includes(wanted));
  const groups = Array.from(new Set(found.map((one) => one.group)));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-72 text-[13px]" data-testid="scope-said">{page.scope_said}</p>
        <Input type="search" value={asked} onChange={(event) => setAsked(event.target.value)} aria-label="Search the permissions" placeholder="Search" className="w-full sm:w-56" />
        {!sample && <Button type="button" variant="outline" aria-expanded={history} onClick={() => setHistory(!history)} data-testid="button-history">History</Button>}
      </div>
      {!page.you.may_change_defaults && <p className="text-[13px] text-muted-foreground" data-testid="only-admins">Only an administrator of Athena-Backend changes these.</p>}
      {refused !== null && <p role="alert" className="text-[13px] text-bad" data-testid="permission-refused">{refused}</p>}
      {history && <GlassCard hover={false} bodyClassName="p-0"><h2 className="px-5 pb-2 pt-4 text-lg font-semibold">History</h2><History /></GlassCard>}
      {groups.map((group) => (
        <GlassCard key={group} hover={false} bodyClassName="p-0">
          <section aria-label={group}>
            <h2 className="px-5 pb-1 pt-4 text-lg font-semibold">{group}</h2>
            <ul className="divide-y divide-border">
              {found.filter((one) => one.group === group).map((one) => (
                <OneDefault key={`${one.id}-${one.version}`} one={one} page={page} busy={busy || sample} onChange={(change) => onChange(one, change)}
                  onSystem={(...which) => onSystem(one, ...which)} onTakeOver={onTakeOver} />
              ))}
            </ul>
          </section>
        </GlassCard>
      ))}
      {found.length === 0 && <p className="text-[13px] text-muted-foreground">No permission matches.</p>}
      <GlassCard hover={false} bodyClassName="p-0">
        <section aria-label="Set elsewhere" className="px-5 py-4">
          <h2 className="text-lg font-semibold">Set elsewhere</h2>
          <ul className="mt-2 divide-y divide-border text-[13px]" data-testid="set-elsewhere">
            {ELSEWHERE.map((one) => (
              <li key={one.href} className="flex items-center justify-between gap-4 py-2"><span>{one.what}</span><Link href={one.href} className="shrink-0 underline" aria-label={`Open: ${one.what}`}>Open</Link></li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-muted-foreground" data-testid="not-asked">{page.not_asked.join(" ")}</p>
        </section>
      </GlassCard>
    </div>
  );
}

function Served() {
  const page$ = loaded(useQuery<PageAnswer>({ queryKey: ["/api/assurance/scan-permissions"] }));
  const save = useMutation({
    mutationFn: async ({ path, change, method = "PUT" }: { path: string; change: object; method?: "PUT" | "POST" }) => (await apiRequest(method, path, change)).json() as Promise<PageAnswer>,
    onSuccess: (page) => {
      queryClient.setQueryData(["/api/assurance/scan-permissions"], page);
      void queryClient.invalidateQueries({ queryKey: ["/api/assurance/scan-permissions/history"] });
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: ["/api/assurance/scan-permissions"] }),
  });
  if (page$.state !== "ready") return <p className="text-[13px] text-muted-foreground" data-testid="permissions-not-in-hand">{notInHand(page$, "the permissions")}</p>;
  if (!page$.data.served) {
    return (
      <GlassCard hover={false}><p className="text-[13px]" data-testid="permissions-not-served">
        Athena-Backend does not serve permissions yet. They come with a newer version. Until then two of them are switched on the <Link href="/ai-control" className="underline">AI Control page</Link>.
      </p></GlassCard>
    );
  }
  return (
    <ThePage page={page$.data} sample={false} busy={save.isPending} refused={save.isError ? errorMessage(save.error) : null}
      onChange={(one, change) => save.mutate({ path: `/api/assurance/scan-permissions/defaults/${one.id}`, change: { version: one.version, ...change } })}
      onSystem={(one, of, uuid, version) => save.mutate({ path: `/api/assurance/scan-permissions/${of}/${uuid}/${one.id}`, change: { version, on: null } })}
      onTakeOver={() => save.mutate({ path: "/api/assurance/scan-permissions/take-over", change: {}, method: "POST" })} />
  );
}

export default function PermissionsPageScreen() {
  return (
    <div className="mx-auto max-w-[1240px] space-y-6 px-4 pb-14 pt-6 md:px-8">
      <PageHeader title="Permissions" description="What a scan may do and what the assistant may be told: what holds for all, which one scan or one customer can differ from." />
      <PageStrip at="/permissions" label="Permissions" />
      {isSampleMode() ? <><SampleModeBanner /><ThePage page={permissionsSample()} sample busy refused={null} onChange={() => undefined} onSystem={() => undefined} onTakeOver={() => undefined} /></> : <><Served /><VoicePermission /></>}
    </div>
  );
}
