/**
 * A page with nothing on it yet, because nothing was ever recorded: what is missing, one sentence of the myth, why
 * it is worth beginning, one button and the first steps.
 *
 * NEVER for a list that could not be read, that was narrowed to nothing, or of which some rows were lost: each of
 * those is said in its own words, without a picture. The picture is decoration, and is loaded on such a page alone.
 */
import type { ReactNode } from "react";

import { arcPath, keyPath } from "@/components/look/marks";
import picture from "@assets/look/athena-empty.avif";
import pictureWebp from "@assets/look/athena-empty.webp";

const KEY = keyPath(210, 210, 190, 204, 0, 360, 60);

export default function EmptyPage({ title, myth, children, action, steps, testId }: {
  title: string;
  /** One sentence, from a source that is named where it is written. */
  myth: string;
  /** Why the page is empty and what fills it. */
  children: ReactNode;
  action?: ReactNode;
  steps?: ReadonlyArray<readonly [string, string]>;
  testId?: string;
}) {
  return (
    <section className="nothing" data-testid={testId}>
      <div className="nothing-picture" aria-hidden="true">
        <picture><source srcSet={picture} type="image/avif" /><img src={pictureWebp} alt="" loading="lazy" decoding="async" /></picture>
        <svg viewBox="0 0 420 420" fill="none" stroke="hsl(var(--gold))"><path d={arcPath(210, 210, 209, 0, 359.9)} /><path d={arcPath(210, 210, 186, 0, 359.9)} /><path strokeWidth="1.3" d={KEY} /></svg>
      </div>
      <div className="grid justify-items-start gap-3.5">
        <h2 className="section-title">{title}</h2>
        <p className="myth">{myth}</p>
        <div className="max-w-[52ch] text-[15px] leading-[22px] text-muted-foreground">{children}</div>
        {action}
        {steps && (
          <ol className="steps">
            {steps.map(([what, more], n) => <li key={what}><span className="step" aria-hidden="true">{n + 1}</span><b className="font-medium">{what}</b><span className="text-muted-foreground">{more}</span></li>)}
          </ol>
        )}
      </div>
    </section>
  );
}

/** She won the city with an olive tree, and Poseidon struck the rock: Apollodorus, Library 3.14.1. */
export const OLIVE_TREE = "Athena did not win her city with a spear. She planted one olive tree.";
/** Burned by the Persians, the tree had a new shoot a day later: Herodotus 8.55. */
export const NEW_SHOOT = "The day after her olive tree was burned, it had put out a new shoot.";
