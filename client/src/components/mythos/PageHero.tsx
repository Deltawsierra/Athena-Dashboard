/**
 * The head of a page as eleven pages ask for it. It is the one head every page has (components/PageHeader.tsx):
 * the pictures it used to carry are on the sign-in, the start page and the empty pages now, and a page where
 * somebody works has none. What it was told about a picture, a rail of verbs and a sign-off is not drawn.
 */
import type { ReactNode } from "react";
import PageHeader from "@/components/PageHeader";

export type HeroBackground = "vista" | "sunburst" | "storm" | "library" | "owl-seal" | "council" | "astrolabe";

interface PageHeroProps {
  title: string;
  subtitle: string;
  background?: HeroBackground;
  verbs?: string[];
  signoff?: { gold: string[]; muted: string };
  children?: ReactNode;
}

export default function PageHero({ title, subtitle, children }: PageHeroProps) {
  return <PageHeader title={title} description={subtitle}>{children}</PageHeader>;
}
