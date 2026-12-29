import type { Config } from "tailwindcss";

/**
 * A hue of Tailwind's as one colour of ours (client/src/styles/athena.css). The pages ask for `amber-400` or
 * `emerald-500` where they mean "look at this" or "fine", and there are four states and no fifth: every step of
 * a hue is the one value the state has in the theme, and a tint of it is written with an opacity.
 */
const every = (token: string) => {
  const one = `hsl(var(--${token}) / <alpha-value>)`;
  return { DEFAULT: one, ...Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((step) => [step, one])) };
};

export default {
  darkMode: ["class"],
  content: ["./client/index.html", "./client/src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      borderRadius: {
        // A card is a shield: flat at the top, round at the bottom. A control is 10 px, a chip is round.
        xl: "10px 10px 28px 28px",
        lg: "10px",
        md: "10px",
        sm: "6px",
      },
      colors: {
        // Flat / base colors (regular buttons)
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        border: "hsl(var(--border) / <alpha-value>)",
        input: "hsl(var(--input) / <alpha-value>)",
        card: {
          DEFAULT: "hsl(var(--card) / <alpha-value>)",
          foreground: "hsl(var(--card-foreground) / <alpha-value>)",
          border: "hsl(var(--card-border) / <alpha-value>)",
        },
        popover: {
          DEFAULT: "hsl(var(--popover) / <alpha-value>)",
          foreground: "hsl(var(--popover-foreground) / <alpha-value>)",
          border: "hsl(var(--popover-border) / <alpha-value>)",
        },
        primary: {
          DEFAULT: "hsl(var(--primary) / <alpha-value>)",
          foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
          border: "hsl(var(--primary) / <alpha-value>)",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary) / <alpha-value>)",
          foreground: "hsl(var(--secondary-foreground) / <alpha-value>)",
          border: "hsl(var(--input) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted) / <alpha-value>)",
          foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
          border: "hsl(var(--input) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent) / <alpha-value>)",
          foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
          border: "hsl(var(--input) / <alpha-value>)",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
          border: "hsl(var(--destructive) / <alpha-value>)",
        },
        ring: "hsl(var(--ring) / <alpha-value>)",
        chart: {
          "1": "hsl(var(--chart-1) / <alpha-value>)",
          "2": "hsl(var(--chart-2) / <alpha-value>)",
          "3": "hsl(var(--chart-3) / <alpha-value>)",
          "4": "hsl(var(--chart-4) / <alpha-value>)",
          "5": "hsl(var(--chart-5) / <alpha-value>)",
        },
        // The grounds above the page: the menu, a panel, and what is raised on one.
        "surface-0": "hsl(var(--surface-0) / <alpha-value>)",
        "surface-1": "hsl(var(--surface-1) / <alpha-value>)",
        "surface-2": "hsl(var(--surface-2) / <alpha-value>)",
        thead: "hsl(var(--thead) / <alpha-value>)",
        hovered: "hsl(var(--hovered) / <alpha-value>)",
        chosen: "hsl(var(--chosen) / <alpha-value>)",
        // Gold, the metal of the house: a thin line. As text it is a step lighter or darker (textColor below).
        gold: {
          DEFAULT: "hsl(var(--gold) / <alpha-value>)",
          dim: "hsl(var(--gold-dim) / <alpha-value>)",
        },
        // The four states, and what was watched.
        ok: "hsl(var(--ok) / <alpha-value>)",
        look: "hsl(var(--look) / <alpha-value>)",
        bad: "hsl(var(--bad) / <alpha-value>)",
        unk: "hsl(var(--unk) / <alpha-value>)",
        trail: "hsl(var(--trail) / <alpha-value>)",
        leaf: "hsl(var(--leaf) / <alpha-value>)",
        emerald: every("ok"),
        green: every("ok"),
        amber: every("look"),
        orange: every("look"),
        yellow: every("look"),
        red: every("bad"),
        rose: every("bad"),
        sky: every("muted-foreground"),
        slate: every("muted-foreground"),
        violet: every("text-primary"),
        indigo: every("text-primary"),
        fuchsia: every("text-primary"),
        teal: every("text-primary"),
        // Severity: five steps on three colours, told apart by the sign and the word (components/mythos/atoms.tsx).
        sev: {
          critical: "hsl(var(--bad) / <alpha-value>)",
          high: "hsl(var(--bad) / <alpha-value>)",
          medium: "hsl(var(--look) / <alpha-value>)",
          low: "hsl(var(--muted-foreground) / <alpha-value>)",
          info: "hsl(var(--muted-foreground) / <alpha-value>)",
        },
      },
      // Text alone: a fill, a tint or a border of the same name keeps the colour above.
      textColor: {
        primary: { DEFAULT: "hsl(var(--text-primary) / <alpha-value>)" },
        // The stop's red is a ground, never a word on one: what went wrong is said in the colour of "bad".
        destructive: { DEFAULT: "hsl(var(--bad) / <alpha-value>)" },
        gold: { DEFAULT: "hsl(var(--text-gold) / <alpha-value>)" },
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        serif: ["var(--font-serif)"],
        mono: ["var(--font-mono)"],
      },
    },
  },
  plugins: [require("tailwindcss-animate"), require("@tailwindcss/typography")],
} satisfies Config;
