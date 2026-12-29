/**
 * What a few pages still ask for by its old name. The brass it used to be made of is gone: a divider and the
 * corners of a card draw nothing, a badge is the owl or the company's M, and the frame of a round figure is one
 * thin line of gold. New pages take components/look/marks.tsx.
 */
import type { ReactNode } from "react";

import { HouseMark, Owl } from "@/components/look/marks";
import { cn } from "@/lib/utils";

export function Divider(_: { variant?: "key" | "laurel" | "astrolabe"; className?: string }) {
  return null;
}

export function Corners(_: { size?: number }) {
  return null;
}

export function Emblem({ kind, size = 40, className }: { kind: "markMedallion" | "owlMedallion" | "helmet" | "star"; size?: number; className?: string }) {
  return <span className={cn("inline-flex shrink-0", className)}>{kind === "markMedallion" ? <HouseMark size={size} /> : <Owl size={size} />}</span>;
}

export function RingFrame({ children, className }: { variant?: "ring" | "laurel"; children: ReactNode; className?: string }) {
  return <div className={cn("flex items-center justify-center rounded-full border border-gold p-[9%]", className)}>{children}</div>;
}
