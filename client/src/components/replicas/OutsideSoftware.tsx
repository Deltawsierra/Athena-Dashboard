/**
 * Software from outside: the permission for it is checked by the replica service, and its answer is
 * shown. No file is asked for, and none is sent: such software waits for a machine of its own.
 */
import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { apiRequest } from "@/lib/queryClient";
import { Panel, Word } from "./parts";

type Permission = { allowed_by: string; purpose: string; until: string; released_by: string; look_up_packages: boolean };
const FIELDS: Array<[Exclude<keyof Permission, "look_up_packages">, string, string]> = [
  ["allowed_by", "Who allows it", "text"], ["purpose", "What for", "text"],
  ["released_by", "Who hands the software over", "text"], ["until", "Last day of the permission", "date"],
];
const INPUT = "mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function OutsideSoftware() {
  const id = useId();
  const [permission, setPermission] = useState<Permission>({ allowed_by: "", purpose: "", until: "", released_by: "", look_up_packages: false });
  const ask = useMutation({
    mutationFn: async (): Promise<{ state: string; why: string }> => (await apiRequest("POST", "/api/replicas/outside", { permission })).json(),
  });
  const set = (next: Partial<Permission>) => { setPermission((old) => ({ ...old, ...next })); ask.reset(); };
  return (
    <Panel title="Software from outside" about="A copy of software that is not ours needs a permission. This checks the permission only: nothing is uploaded, and there is no place here to hand a file in." testId="outside-software">
      <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map(([name, label, type]) => (
            <label key={name} htmlFor={`${id}-${name}`} className="block text-sm font-medium text-foreground">{label}
              <input id={`${id}-${name}`} type={type} required maxLength={type === "date" ? undefined : 500} value={permission[name]} onChange={(e) => set({ [name]: e.target.value })} className={INPUT} data-testid={`permission-${name}`} />
            </label>
          ))}
        </div>
        <label className="flex items-start gap-2.5 text-sm text-foreground">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[hsl(var(--primary))]" checked={permission.look_up_packages} onChange={(e) => set({ look_up_packages: e.target.checked })} />
          The names and versions of its packages may be looked up outside
        </label>
        <Button type="submit" disabled={ask.isPending || FIELDS.some(([name]) => permission[name].trim() === "")} data-testid="button-check-permission">{ask.isPending ? "Checking" : "Check the permission"}</Button>
      </form>
      <div role="status" className="mt-5 text-sm empty:hidden" data-testid="outside-answer">
        {ask.isError && <p className="text-sev-high">{errorMessage(ask.error)}</p>}
        {ask.data && <p className="leading-relaxed text-foreground"><span className="mb-2 block">The permission was read, and is in force until {permission.until}. The software:</span><Word>{ask.data.state}</Word><span className="mt-2 block text-muted-foreground">Why: {ask.data.why}.</span></p>}
      </div>
    </Panel>
  );
}
