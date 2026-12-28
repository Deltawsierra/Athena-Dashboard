/** Every replica of this console, the newest first, with a Stop on each one whose job is not over. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { NotInHand, served } from "@/components/authority/parts";
import { errorMessage } from "@/lib/loaded";
import type { JobRow } from "@/lib/replicas";
import { programName } from "@/lib/replicaPrompt";
import { dayWords, momentWords } from "@/lib/timeWords";
import { OPEN_STATES } from "@shared/replicas";
import { StepNow, StopReplica, TD, TH, Word } from "./parts";

export const blindWords = (blind: boolean | null): string => (blind === null ? "not known" : blind ? "Blind" : "Not blind");
/** Who pressed for it here, or the name of the key the service was asked with; a build from before either is not known. */
export const byWords = (row: JobRow): string => row.pressed_by ?? (row.by ? `the key ${row.by}` : "not known");
export const builtWords = (row: JobRow): string =>
  row.built_on ? dayWords(row.built_on) : OPEN_STATES.has(row.state) ? `asked for ${momentWords(row.asked_at)}` : "not built";

export default function ReplicaList({ mayBuild }: { mayBuild: boolean }) {
  const list = useQuery<{ replicas: JobRow[]; there_are: number }>({
    queryKey: ["/api/replicas"],
    refetchInterval: (query) => (query.state.data?.replicas.some((one) => OPEN_STATES.has(one.state)) ? 2_000 : 15_000),
  });
  const rows = list.data?.replicas;
  if (rows === undefined) return <NotInHand source={served(list)} what="the replicas" />;
  return (
    <div className="space-y-3">
      {list.isError && (
        <p role="status" className="text-sm text-muted-foreground">The list could not be read again: {errorMessage(list.error)} What is shown is from the last reading.</p>
      )}
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-12 text-center" data-testid="no-replicas">
          <p className="text-base font-medium text-foreground">No replica has been built yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            A replica is a running copy of a sample program, sealed off from every network.
            {mayBuild ? " Say in your own words what to build, or fill in a form." : ""}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-card-border/60 bg-card/50 shadow-sm">
          <table className="w-full" data-testid="replica-list">
            <caption className="sr-only">Replicas, the newest first</caption>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={TH}>Sample</th>
                <th scope="col" className={TH}>State</th>
                <th scope="col" className={`${TH} hidden md:table-cell`}>Built on</th>
                <th scope="col" className={`${TH} hidden md:table-cell`}>Blind</th>
                <th scope="col" className={`${TH} hidden md:table-cell`}>Built by</th>
                <th scope="col" className={TH}><span className="sr-only">Stop</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map((row) => (
                <tr key={row.id} data-testid={`replica-${row.id}`} className="hover:bg-surface-1/40">
                  <td className={TD}>
                    <Link href={`/replicas/${encodeURIComponent(row.id)}`} className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline">
                      {programName(row.sample) ?? "sample not known"}
                    </Link>
                    <span className="mt-0.5 block font-mono text-xs text-muted-foreground" title={row.id}>{row.id.slice(0, 8)}</span>
                    <span className="mt-1 block text-xs leading-relaxed text-muted-foreground md:hidden">
                      {builtWords(row)}<br />{blindWords(row.blind)}, by {byWords(row)}
                    </span>
                  </td>
                  <td className={TD}>
                    <Word>{row.state}</Word>
                    <StepNow step={row.step} className="mt-1 block text-xs" />
                    {row.why && <span className="mt-1 block max-w-xs text-xs leading-relaxed text-muted-foreground">{row.why}</span>}
                  </td>
                  <td className={`${TD} hidden md:table-cell`}>{builtWords(row)}</td>
                  <td className={`${TD} hidden md:table-cell`}>{blindWords(row.blind)}</td>
                  <td className={`${TD} hidden md:table-cell`}>{byWords(row)}</td>
                  <td className={`${TD} text-right`}>
                    {OPEN_STATES.has(row.state) && <StopReplica id={row.id} name={`${programName(row.sample) ?? "replica"} ${row.id.slice(0, 8)}`} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data !== undefined && list.data.there_are > rows.length && (
        <p className="text-sm text-muted-foreground">The newest {rows.length} of {list.data.there_are} are shown.</p>
      )}
    </div>
  );
}
