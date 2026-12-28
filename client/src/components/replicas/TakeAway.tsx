/** Take a replica away: one question that names it, and what stays. The record that it existed is kept by the service, and is shown here. */
import { useMutation } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/loaded";
import { apiRequest } from "@/lib/queryClient";
import type { Replica } from "@/lib/replicas";
import { momentWords } from "@/lib/timeWords";
import { Panel, replicasChanged } from "./parts";

export function TakeAway({ id, name }: { id: string; name: string }) {
  const take = useMutation({ mutationFn: async () => { await apiRequest("DELETE", `/api/replicas/${id}`); }, onSettled: replicasChanged });
  return (
    <div className="space-y-2" data-testid="take-away">
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" disabled={take.isPending} data-testid="button-take-away"><Trash2 aria-hidden="true" />{take.isPending ? "Taking it away" : "Take this replica away"}</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Take away {name}, {id.slice(0, 8)}?</AlertDialogTitle>
            <AlertDialogDescription>
              The copy is deleted, and no press brings it back. The record that it existed stays: what was said of it, how it was built, its accounts and its answer key.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={() => take.mutate()} data-testid="button-confirm-take-away">Take it away</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {take.isError && <p role="alert" className="text-sm text-sev-high">Not known to be taken away: {errorMessage(take.error)}</p>}
    </div>
  );
}

/** What stands after a copy was taken away: the service's last look, entry by entry. */
export function WhatStays({ sheet }: { sheet: NonNullable<Replica["last_sheet"]> }) {
  const copy = sheet.copy ?? "not known";
  return (
    <Panel title="This copy was taken away" about={`${copy.startsWith("removed") ? "The copy was" : "The copy:"} ${copy}. ${sheet.looked_at ? `Looked at ${momentWords(sheet.looked_at)}.` : ""}`} testId="what-stays">
      <p className="text-sm text-foreground">The record that it existed stays.</p>
      {(sheet.kept ?? []).length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">{sheet.kept!.map((one) => <li key={one.what} className="text-foreground">{one.what}: <span className="text-muted-foreground">{one.seen}</span></li>)}</ul>
      )}
    </Panel>
  );
}
