/**
 * The surface everything in this console sits on: flat at the top and round at the bottom, as her shield is,
 * with one quiet line around it. It does not move when the pointer crosses it, it shines for nobody, and no
 * colour on its edge means anything but for a caller that says so. What stands in it is held apart, each by itself
 * (components/Part.tsx): one that an answer leaves without something it is drawn from says so, and the others stay.
 */
import { Children, type ReactNode } from "react";

import Part from "@/components/Part";
import { cn } from "@/lib/utils";

interface GlassCardProps {
  children: ReactNode;
  className?: string;
  /** Layout classes for the padded content wrapper (the card body), e.g.
   *  "flex items-center gap-4". Outer `className` styles the card shell. */
  bodyClassName?: string;
  /** Said by many pages, from when a card lifted under the pointer: it changes nothing now. */
  hover?: boolean;
  glow?: boolean;
  /**
   * Marks a surface carrying a judgement rather than a measurement -- an
   * approval, a verified chain, a signature that checked out: its edge is gold.
   */
  ruling?: boolean;
  /**
   * Forwarded explicitly, because TypeScript does not excess-check JSX
   * attributes whose names are not valid identifiers. A `data-testid` passed
   * to this component therefore typechecked cleanly and was dropped on the
   * floor, and the test that looked for it failed with no hint why.
   */
  "data-testid"?: string;
}

export default function GlassCard({ children, className = "", bodyClassName = "", ruling = false, "data-testid": testId }: GlassCardProps) {
  return (
    <div className={cn("relative min-w-0 rounded-xl border border-card-border bg-card", ruling && "border-gold", className)} data-testid={testId}>
      <div className={cn("card-body p-6", bodyClassName)}>{Children.map(children, (one) => (typeof one === "object" ? <Part>{one}</Part> : one))}</div>
    </div>
  );
}
