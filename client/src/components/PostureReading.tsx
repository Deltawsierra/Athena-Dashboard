/**
 * How much of a source was read for a posture (cloud, secrets, repositories, and the list of them), beside its checks.
 *
 * A check is as good as what was read for it. Where a part was not read whole, or nobody said how much was read, its
 * passes are not drawn as passes: they read "not known, has to be read again", and the part is named. The words of a
 * part's standing are the backend's. Nothing here reads a source again.
 */
import { Moment } from "@/components/authority/parts";

export interface ReadingRow { resource: string; standing: string; standingWords: string; readAnewSince: string | null; why: string | null; pages: number | null }
export interface CatalogReading { standing: string; standingWords: string; lastReadAt: string | null; resources: ReadingRow[] }

export const READ_AGAIN = "Not known, has to be read again";
/** The names of parts as a reader knows them: "access_keys" as "access keys". */
const named = (resource: string) => resource.replace(/_/g, " ") || "a part without a name";

/** Whether a pass over `resource` may be drawn as one: only where its part was read whole. */
export const readWhole = (reading: ReadingRow[] | null | undefined, resource: string): boolean => {
  const of = (reading ?? []).filter((one) => one.resource === resource);
  return of.length > 0 && of.every((one) => one.standing === "whole");
};

function NotRead({ rows }: { rows: ReadingRow[] }) {
  return (
    <ul className="mt-1 space-y-1" data-testid="parts-not-read">
      {rows.map((one, i) => (
        <li key={i} className="text-[12px] leading-snug text-foreground">
          <span className="font-medium">{named(one.resource)}</span>: {one.standing === "must_be_read_anew" ? "has to be read again" : "not known"}
          {one.readAnewSince !== null && <>, since <Moment iso={one.readAnewSince} /></>}
          {(one.why ?? one.standingWords) !== "" && <span className="block text-muted-foreground">{one.why ?? one.standingWords}</span>}
        </li>
      ))}
    </ul>
  );
}

/** `reading`: null where the backend did not say; left out by an older server of this console. */
export default function PostureReading({ reading }: { reading: ReadingRow[] | null | undefined }) {
  if (reading === null || reading === undefined || reading.length === 0) {
    return <p className="mt-2 text-[12px] text-amber-400" data-testid="reading-not-known">How much was read is not known, so what a check did not find here is not known either.</p>;
  }
  const missing = reading.filter((one) => one.standing !== "whole");
  return (
    <div className="mt-2" data-testid="how-much-was-read">
      <p className={missing.length > 0 ? "text-[12px] text-amber-400" : "text-[12px] text-muted-foreground"}>
        Read whole: {reading.length - missing.length} of {reading.length} parts.{missing.length > 0 ? " The rest is not known and has to be read again:" : ""}
      </p>
      {missing.length > 0 && <NotRead rows={missing} />}
    </div>
  );
}

/** One line for each connected domain, from the list of them: it asks no source. */
export function WholePosture({ domains }: { domains: Array<{ name: string; label: string; configured: boolean; reading?: CatalogReading | null }> }) {
  const connected = domains.filter((one) => one.configured);
  if (connected.length === 0) return null;
  return (
    <ul className="mb-3 space-y-1 text-[12px] text-foreground" data-testid="whole-posture">
      {connected.map(({ name, label, reading }) => {
        const missing = (reading?.resources ?? []).filter((one) => one.standing !== "whole");
        return (
          <li key={name}>
            <span className="font-medium">{label}</span>:{" "}
            {reading === null || reading === undefined ? <span className="text-amber-400">how much was read is not known</span>
              : reading.standing === "whole" && missing.length === 0 ? <>read whole{reading.lastReadAt !== null && <>, last on <Moment iso={reading.lastReadAt} /></>}</>
                : <span className="text-amber-400">not known, has to be read again{missing.length > 0 ? `: ${missing.map((one) => named(one.resource)).join(", ")}` : ""}</span>}
          </li>
        );
      })}
    </ul>
  );
}
