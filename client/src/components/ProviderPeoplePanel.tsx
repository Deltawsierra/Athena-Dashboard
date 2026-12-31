/**
 * Who the identity provider has signed in here, for an administrator: the people it
 * knows and nobody here does, each to be given an account by name or let go of, and
 * the people who have one (server/routes.ts, "WHO THE PROVIDER KNOWS"). Drawn only
 * where there is a provider, or somebody left from when there was.
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { IdCard } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/loaded";
import { apiRequest, queryClient } from "@/lib/queryClient";

const KEY = "/api/provider-identities";
interface Person {
  id: string; subject: string; issuer: string; name: string | null; email: string | null;
  username: string | null; lastSeenAt: string; timesSeen: number;
}

const whenOf = (iso: string) => (Number.isNaN(Date.parse(iso)) ? "a time not given" : new Date(iso).toLocaleString(undefined, { timeZoneName: "short" }));

function Waiting({ person, onDone, onFailed }: { person: Person; onDone: () => void; onFailed: (why: string) => void }) {
  const [username, setUsername] = useState("");
  const [role, setRole] = useState("user");
  const accept = useMutation({
    mutationFn: async () => { await apiRequest("POST", `${KEY}/${person.id}/accept`, { username: username.trim(), role }); },
    onSuccess: onDone, onError: (cause: Error) => onFailed(`No account was made: ${cause.message}`),
  });
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (username.trim()) accept.mutate(); }}>
      <Input className="h-8 w-44 text-[12px]" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="User name here" aria-label="User name here" data-testid={`input-accept-${person.id}`} />
      <select className="h-8 rounded-md border border-border/60 bg-surface-1 px-2 text-[12px]" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">
        <option value="user">user</option>
        <option value="admin">admin</option>
      </select>
      <Button type="submit" size="sm" disabled={accept.isPending || !username.trim()} data-testid={`button-accept-${person.id}`}>Give an account</Button>
    </form>
  );
}

export default function ProviderPeoplePanel() {
  const read = useQuery<{ label: string | null; people: Person[] }>({ queryKey: [KEY] });
  const [said, setSaid] = useState<string | null>(null);
  const reread = () => {
    void queryClient.invalidateQueries({ queryKey: [KEY] });
    void queryClient.invalidateQueries({ queryKey: ["/api/users"] });
  };
  const letGo = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `${KEY}/${id}`); },
    onSuccess: () => { setSaid("Done. Any session they had open here has ended."); reread(); },
    onError: (cause: Error) => setSaid(`Not known to be done: ${cause.message}`),
  });
  const people = Array.isArray(read.data?.people) ? read.data.people : [];
  if (!read.isError && read.data?.label == null && people.length === 0) return null;
  const waiting = people.filter((one) => one.username === null);
  const here = people.filter((one) => one.username !== null);
  const naming = (one: Person) => (
    <span className="min-w-0">
      <span className="font-medium text-foreground">{one.name ?? "No name given"}</span>{" "}
      <span className="break-all text-muted-foreground">{one.email ?? "no address given"} · id {one.subject}{one.issuer.startsWith("saml:") && ` at ${one.issuer.slice(5)}, by SAML`} · last seen {whenOf(one.lastSeenAt)}</span>
    </span>
  );
  return (
    <div className="p-4" data-testid="provider-people">
      <div className="mb-3 flex items-center gap-2">
        <IdCard className="h-4 w-4 text-primary" />
        <p className="text-[13px] font-semibold text-foreground">People from {read.data?.label ?? "the identity provider"}</p>
      </div>
      <p className="mb-3 text-[12px] text-muted-foreground">
        The name and address are what the provider says, for you to know a person by; a SAML provider's are not read. Somebody waiting holds nothing here until you give them an account.
      </p>
      {read.isError && <p className="mb-2 text-[12px] text-sev-medium">Who is waiting could not be read: {errorMessage(read.error)}.</p>}
      {said !== null && <p className="mb-2 text-[12px]" role="status" data-testid="text-provider-said">{said}</p>}
      {read.isSuccess && waiting.length === 0 && <p className="mb-2 text-[12px] text-muted-foreground">Nobody is waiting.</p>}
      <ul className="space-y-2">
        {waiting.map((one) => (
          <li key={one.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border/50 bg-surface-1/40 px-3 py-2 text-[12px]" data-testid={`waiting-${one.id}`}>
            {naming(one)}
            <Waiting person={one} onDone={() => { setSaid(null); reread(); }} onFailed={setSaid} />
            <button type="button" className="text-muted-foreground underline-offset-2 hover:underline" onClick={() => letGo.mutate(one.id)}>Dismiss</button>
          </li>
        ))}
        {here.map((one) => (
          <li key={one.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border/50 px-3 py-2 text-[12px]" data-testid={`linked-${one.id}`}>
            {naming(one)}
            <span className="text-foreground">account {one.username}</span>
            <button type="button" className="ml-auto text-destructive underline-offset-2 hover:underline" onClick={() => letGo.mutate(one.id)} data-testid={`button-unlink-${one.id}`}>
              End their access through it
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
