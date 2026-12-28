/**
 * Where the evidence behind a claim or a measured run comes from, in the one word Athena-Backend
 * gives it (athena-backend assurance/claim_place.py), with what that word means.
 *
 * THE WORD IS THE BACKEND'S and is never worked out here, from a claim's strength or its place. One
 * this console does not know is shown as that. No word makes a claim true, and none is drawn green.
 */
import { known } from "@/lib/assuranceRecords";
import { obj, text } from "@/lib/economics";
import { Chip, type Tone } from "./parts";

/** Each word, the weakest first, and what it means to somebody who does not run the service. */
export const PLACES: Record<string, { means: string; tone: Tone }> = {
  "not shown": { means: "No test stands behind it now. That does not say that it is wrong.", tone: "caution" },
  "published research": { means: "Somebody published it. Nobody tried it on this system.", tone: "caution" },
  "a lab test": { means: "It was tried in a lab, or in another place that is not the product as it is used.", tone: "caution" },
  "a test of the product itself": { means: "A test reached the product itself. That it was at the customer, in production, is not shown.", tone: "info" },
  "a test at the customer": { means: "An independent observer tested the system the customer runs, and that evidence was checked.", tone: "info" },
};

/** The word and why, as either answer spells them; null where what was served has no word. */
export function placeOf(served: unknown): { word: string; because: string | null } | null {
  const place = obj(served), word = text(place?.word);
  return word === null || word === "" ? null : { word, because: text(place?.because) };
}

/** `served` undefined: an older Athena-Backend, which `NoPlaces` says once for the whole list. */
export function ComesFrom({ served }: { served: unknown }) {
  if (served === undefined) return null;
  const place = placeOf(served);
  if (place === null) return <p className="mt-1 text-[12px] text-amber-400" data-testid="comes-from" data-word="">Where its evidence comes from could not be read.</p>;
  const meant = known(PLACES, place.word);
  return (
    <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] text-muted-foreground" data-testid="comes-from" data-word={place.word}>
      <span>Evidence from:</span>
      <Chip tone={meant?.tone ?? "neutral"}>{meant === null ? `not recognized here: ${place.word}` : place.word}</Chip>
      <span className="[overflow-wrap:anywhere]">{place.because === null ? "why was not said" : place.because}</span>
    </div>
  );
}

/** What the words mean, once above a list; or that this Athena-Backend gives none yet. */
export function PlacesMeant({ rows }: { rows: ReadonlyArray<unknown> }) {
  if (rows.length === 0) return null;
  if (rows.every((one) => one === undefined)) {
    return <p className="mb-2 text-[12px] text-muted-foreground" data-testid="places-not-said">This Athena-Backend does not say yet where the evidence comes from. A newer version does.</p>;
  }
  return (
    <details className="mb-2 text-[12px] text-muted-foreground" data-testid="places-meant">
      <summary className="cursor-pointer font-medium text-primary">What the words after “Evidence from” mean</summary>
      <dl className="mt-1 space-y-1 border-l border-border/60 pl-3">
        {Object.entries(PLACES).map(([word, { means }]) => (
          <div key={word}><dt className="inline font-medium text-foreground">{word}: </dt><dd className="inline">{means}</dd></div>
        ))}
      </dl>
    </details>
  );
}
